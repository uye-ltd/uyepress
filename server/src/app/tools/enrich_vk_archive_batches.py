import argparse
import asyncio
import hashlib
import json
import signal
import sys
from collections import Counter
from collections.abc import Collection, Mapping, Sequence
from contextlib import suppress
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Final, Literal, final
from urllib.parse import urlsplit, urlunsplit

import httpx
from pydantic import AwareDatetime, BaseModel, Field

from app.config import Settings, load_settings
from app.tools.import_vk_archive import (
    CacheEntry,
    EnrichBatch,
    ImportFailureError,
    LookupCache,
    LookupPart,
    Paths,
    PlannedCard,
    cache_lock,
    complete_entry,
    cover_selection_outdated,
    current_entry,
    enrich,
    latest_retry_at,
    lookup_conflict_reason,
    parse_moment,
    pending_sources,
    source_retry_at,
    validate_ledger,
)

DEFAULT_WINDOW_SIZE: Final[int] = 100
DEFAULT_PAUSE: Final[int] = 600
MAX_QUEUE_GROWTH: Final[int] = 10
PROGRESS_INTERVAL: Final[int] = 50
PENDING_EXIT: Final[int] = 2
FATAL_EXIT: Final[int] = 1
INTERRUPTED_EXIT: Final[int] = 130
TERMINATED_EXIT: Final[int] = 143
TRAWL_HEALTH_TIMEOUT: Final[float] = 5.0
TRAWL_RATE_LIMIT: Final[str] = "rate_limited: TRAWL service returned HTTP 429"
NOTES_HEADING: Final[str] = "## Hot notes"

type Phase = Literal["running", "completed", "interrupted", "failed"]


class BatchState(BaseModel, frozen=True):
    """The last completed window and the parts carried to the next batch."""

    window: int = Field(default=0, ge=0)
    next_batch: int = Field(default=1, ge=1)
    unresolved: tuple[str, ...] = ()
    window_processed: bool = False


class BatchSnapshot(BaseModel, frozen=True):
    """The work set fixed when a batch opens."""

    window: int = Field(ge=0)
    batch: int = Field(ge=1)
    taken_at: AwareDatetime
    new_card_keys: tuple[str, ...]
    work: tuple[str, ...]
    ledger_hash: str | None = None


@final
@dataclass(frozen=True, slots=True)
class BatchOptions:
    """Local output directory and limits for one invocation."""

    runs_dir: Path
    window_size: int
    chain: int
    pause: int


@final
@dataclass(frozen=True, slots=True)
class Window:
    """The frozen snapshot and the cards in that selection."""

    snapshot: BatchSnapshot
    cards: Sequence[PlannedCard]
    runs_dir: Path

    @property
    def prefix(self) -> Path:
        """Return the common filename prefix for batch artifacts."""
        return self.runs_dir / f"batch-{self.snapshot.batch:03d}"

    @property
    def parts(self) -> dict[str, LookupPart]:
        """Index all selected parts by their cache keys."""
        return _parts(self.cards)


@final
@dataclass(frozen=True, slots=True)
class Progress:
    """Snapshot of the importer's current cache outcomes for one window."""

    ready: tuple[str, ...]
    pending: tuple[str, ...]
    unprocessed: tuple[str, ...]
    failures: Mapping[str, Mapping[str, str]]
    deadlines: Mapping[str, datetime]
    trawl_deadline: datetime | None = None


def atomic_write(path: Path, content: str) -> None:
    """Publish a local artifact in one rename."""
    temporary = path.with_suffix(f"{path.suffix}.tmp")
    temporary.write_text(content)
    temporary.replace(path)


def _read_model[T: BaseModel](path: Path, model: type[T]) -> T:
    try:
        return model.model_validate_json(path.read_bytes())
    except ValueError as exc:
        raise ImportFailureError(f"Invalid batch artifact {path}: {exc}") from exc


def _part_ready(part: LookupPart, cache: LookupCache) -> bool:
    entry = cache.entries.get(part.key)
    return (
        entry is not None
        and current_entry(part, cache)
        and complete_entry(entry)
        and not cover_selection_outdated(part, cache, entry)
    )


def _pending_entry(part: LookupPart, cache: LookupCache) -> CacheEntry | None:
    return cache.entries.get(part.key) if current_entry(part, cache) else None


def _retry_at(part: LookupPart, cache: LookupCache) -> datetime | None:
    entry = _pending_entry(part, cache)
    return latest_retry_at(entry.source_outcomes.values()) if entry is not None else None


def _due(part: LookupPart, cache: LookupCache, now: datetime) -> bool:
    retry_at = _retry_at(part, cache)
    return retry_at is None or retry_at <= now


def _parts(cards: Sequence[PlannedCard]) -> dict[str, LookupPart]:
    return {part.key: part for card in cards for part in card.lookup_parts}


def _snapshot_path(directory: Path, batch: int) -> Path:
    return directory / f"batch-{batch:03d}.snapshot.json"


def _resume_window(
    snapshot: BatchSnapshot,
    cards: Sequence[PlannedCard],
    state: BatchState,
    ledger_hash: str,
) -> None:
    expected_cards = {card.release_key for card in cards[state.window : snapshot.window]}
    if (
        snapshot.batch != state.next_batch
        or not state.window <= snapshot.window <= len(cards)
        or set(snapshot.new_card_keys) != expected_cards
        or not set(snapshot.work) <= _parts(cards[: snapshot.window]).keys()
        or (snapshot.ledger_hash is not None and snapshot.ledger_hash != ledger_hash)
    ):
        raise ImportFailureError(
            f"Batch {state.next_batch:03d} snapshot does not match the current state and ledger"
        )


def _open_window(
    state: BatchState,
    cards: Sequence[PlannedCard],
    cache: LookupCache,
    options: BatchOptions,
    ledger_hash: str,
) -> Window | None:
    path = _snapshot_path(options.runs_dir, state.next_batch)
    if path.exists():
        snapshot = _read_model(path, BatchSnapshot)
        _resume_window(snapshot, cards, state, ledger_hash)
        return Window(snapshot, cards[: snapshot.window], options.runs_dir)
    if state.window_processed:
        raise ImportFailureError(f"Processed window is missing its batch snapshot at {path}")

    limit = min(state.window + options.window_size, len(cards))
    selected = cards[:limit]
    pending = tuple(part for part in _parts(selected).values() if not _part_ready(part, cache))
    now = datetime.now(UTC)
    if limit <= state.window and not any(_due(part, cache, now) for part in pending):
        return None

    snapshot = BatchSnapshot(
        window=limit,
        batch=state.next_batch,
        taken_at=now,
        new_card_keys=tuple(card.release_key for card in cards[state.window : limit]),
        work=tuple(part.key for part in pending),
        ledger_hash=ledger_hash,
    )
    atomic_write(path, snapshot.model_dump_json(indent=2) + "\n")
    return Window(snapshot, selected, options.runs_dir)


def read_progress(
    window: Window, cache: LookupCache, *, already_ready: Collection[str] = ()
) -> Progress:
    """Reconstruct progress from the importer cache, including interrupted work."""
    parts = window.parts
    pending = tuple(
        key
        for key, part in parts.items()
        if key not in already_ready and not _part_ready(part, cache)
    )
    waiting = set(pending)
    ready = tuple(
        card.release_key
        for card in window.cards
        if all(part.key not in waiting for part in card.lookup_parts)
    )
    outcomes = {
        key: entry for key in pending if (entry := _pending_entry(parts[key], cache)) is not None
    }
    failures = {
        key: sources for key, entry in outcomes.items() if (sources := pending_sources(entry))
    }
    now = datetime.now(UTC)
    deadlines = {
        key: deadline
        for key, entry in outcomes.items()
        if (deadline := latest_retry_at(entry.source_outcomes.values())) is not None
        and deadline > now
    }
    unprocessed = tuple(
        key
        for key in window.snapshot.work
        if key in waiting
        and key not in deadlines
        and (
            (entry := outcomes.get(key)) is None
            or (updated_at := parse_moment(entry.updated_at)) is None
            or updated_at < window.snapshot.taken_at
        )
    )
    trawl_deadline = max(
        (
            deadline
            for entry in outcomes.values()
            for outcome in entry.source_outcomes.values()
            if TRAWL_RATE_LIMIT in (outcome["reason"] or "")
            and (deadline := source_retry_at(outcome.get("retry_at"))) is not None
            and deadline > now
        ),
        default=None,
    )
    return Progress(ready, pending, unprocessed, failures, deadlines, trawl_deadline)


def breaker_tripped(progress: Progress, snapshot: BatchSnapshot, state: BatchState) -> bool:
    """Check queue growth and the share of unique failed work parts."""
    failed_work = set(snapshot.work).intersection(progress.failures)
    return len(progress.pending) > len(state.unresolved) + MAX_QUEUE_GROWTH or len(
        failed_work
    ) * 2 > len(set(snapshot.work))


def _quality_notes(window: Window, cache: LookupCache, progress: Progress) -> list[str]:
    parts = window.parts
    new_cards = set(window.snapshot.new_card_keys)
    scope = set(window.snapshot.work) | {
        part.key
        for card in window.cards
        if card.release_key in new_cards
        for part in card.lookup_parts
    }
    no_match: list[str] = []
    no_cover: list[str] = []
    date_notes: list[str] = []
    matches = 0
    for key in sorted(scope.difference(progress.pending)):
        entry = cache.entries[key]
        if entry.status == "no_match":
            reason = lookup_conflict_reason(parts[key], entry) or "no record identity"
            no_match.append(f"- `{key}` — {reason}")
        else:
            matches += 1
            if entry.cover is None:
                no_cover.append(f"- `{key}`")
                no_cover.extend(
                    f"  - {failure['source']}: `{failure['url']}` — {failure['reason']}"
                    for failure in entry.cover_failures
                )
            if entry.reason:
                date_notes.append(f"- `{key}` — {entry.reason}")
    return [
        "",
        f"- Matched parts in this batch: {matches}",
        "",
        f"## Parts without a match ({len(no_match)})",
        "",
        *no_match,
        "",
        f"## Matched parts without a cover ({len(no_cover)})",
        "",
        *no_cover,
        "",
        f"## Date notes ({len(date_notes)})",
        "",
        *date_notes,
    ]


def _write_report(
    window: Window, cache: LookupCache, progress: Progress, phase: Phase, notice: str = ""
) -> None:
    path = window.prefix.with_suffix(".problems.md")
    notes = path.read_text().partition(NOTES_HEADING)[2].strip() if path.exists() else ""
    lines = [
        f"# Batch {window.snapshot.batch:03d} — window {window.snapshot.window}",
        "",
        f"- Phase: {phase}",
        f"- Snapshot taken: {window.snapshot.taken_at.isoformat()}",
        f"- Work set: {len(window.snapshot.work)} parts",
    ]
    if notice:
        lines.append(f"- Notice: {notice}")
    if progress.deadlines:
        lines.append(f"- Earliest scheduled retry: {min(progress.deadlines.values()).isoformat()}")
    work = set(window.snapshot.work)
    attempts = sum(cache.entries[key].attempts for key in work.intersection(cache.entries))
    lines.append(f"- Cumulative lookup attempts for work parts: {attempts}")

    lines.extend(["", f"## Ready cards ({len(progress.ready)})", ""])
    lines.extend(f"- `{key}`" for key in progress.ready)
    lines.extend(_failure_summary(cache, progress))
    lines.extend(["", f"## Pending parts ({len(progress.pending)})", ""])
    for key in progress.pending:
        deadline = progress.deadlines.get(key)
        suffix = f" — retry after {deadline.isoformat()}" if deadline is not None else ""
        lines.append(f"- `{key}`{suffix}")
        for name, reason in progress.failures.get(key, {}).items():
            failures = cache.entries[key].source_outcomes[name].get("failures", ())
            urls = dict.fromkeys(item["url"] for item in failures if "url" in item)
            lines.append(f"  - {name}: {reason}")
            lines.extend(f"    - `{url}`" for url in urls)
    lines.extend(["", f"## Work not yet reached ({len(progress.unprocessed)})", ""])
    lines.extend(f"- `{key}`" for key in progress.unprocessed)
    lines.extend(_quality_notes(window, cache, progress))
    lines.extend(["", NOTES_HEADING, "", notes, ""])
    atomic_write(path, "\n".join(lines))


def _failure_summary(cache: LookupCache, progress: Progress) -> list[str]:
    pairs = Counter(source for sources in progress.failures.values() for source in sources)
    deadlines: dict[str, datetime] = {}
    now = datetime.now(UTC)
    for key, sources in progress.failures.items():
        for source in sources:
            outcome = cache.entries[key].source_outcomes.get(source)
            deadline = source_retry_at(outcome.get("retry_at")) if outcome is not None else None
            if (
                deadline is not None
                and deadline > now
                and (source not in deadlines or deadline > deadlines[source])
            ):
                deadlines[source] = deadline
    lines = ["", f"## Pending source pairs ({pairs.total()})", ""]
    for source, count in sorted(pairs.items()):
        deadline = deadlines.get(source)
        suffix = f" — cooldown until {deadline.isoformat()}" if deadline is not None else ""
        lines.append(f"- {source}: {count}{suffix}")
    if progress.trawl_deadline is not None:
        lines.append(f"- TRAWL service cooldown until {progress.trawl_deadline.isoformat()}")
    return lines


async def check_trawl(settings: Settings) -> None:
    """Fail before lookup when the configured TRAWL instance is unavailable."""
    if settings.deadwax.browser_backend != "trawl":
        return
    trawl = urlsplit(settings.deadwax.trawl_url)
    prefix = trawl.path.rstrip("/").removesuffix("/scrape")
    url = urlunsplit((trawl.scheme, trawl.netloc, f"{prefix}/health", "", ""))
    try:
        async with httpx.AsyncClient(timeout=TRAWL_HEALTH_TIMEOUT, trust_env=False) as client:
            response = await client.get(url)
            response.raise_for_status()
    except (httpx.HTTPError, httpx.InvalidURL) as exc:
        raise ImportFailureError("TRAWL health check failed") from exc


def _failure_message(exc: BaseException) -> str:
    if isinstance(exc, BaseExceptionGroup):
        return " | ".join(dict.fromkeys(_failure_message(error) for error in exc.exceptions))
    return f"{type(exc).__name__}: {exc}"


async def run_window(window: Window, cache: LookupCache, settings: Settings) -> Progress:
    """Process the current window's eligible parts and save progress on interruption."""
    now = datetime.now(UTC)
    parts = window.parts
    progress = read_progress(window, cache)
    waiting = set(progress.pending)
    keys = tuple(
        key for key in window.snapshot.work if key in waiting and _due(parts[key], cache, now)
    )
    already_ready = parts.keys() - waiting
    processed = 0
    _write_report(window, cache, progress, "running")
    with window.prefix.with_suffix(".log").open("a") as log:

        def record(part: LookupPart, entry: CacheEntry) -> None:
            nonlocal processed
            line = f"{part.key}: {entry.status}\n"
            log.write(line)
            log.flush()
            sys.stdout.write(line)
            sys.stdout.flush()
            processed += 1
            if processed % PROGRESS_INTERVAL == 0:
                live = read_progress(window, cache, already_ready=already_ready)
                _write_report(window, cache, live, "running")

        try:
            if keys:
                await check_trawl(settings)
                await enrich(
                    window.cards,
                    cache,
                    settings,
                    retry_no_match=False,
                    batch=EnrichBatch(keys, record),
                )
        except asyncio.CancelledError:
            _write_report(window, cache, read_progress(window, cache), "interrupted")
            raise
        except Exception as exc:
            message = _failure_message(exc)
            with suppress(OSError):
                log.write(f"Batch failed: {message}\n")
                log.flush()
            with suppress(OSError):
                _write_report(window, cache, read_progress(window, cache), "failed", message)
            raise
    return read_progress(window, cache)


def _stop_notice(
    progress: Progress, snapshot: BatchSnapshot, state: BatchState, next_pause: int | None
) -> str:
    if (
        next_pause is not None
        and progress.trawl_deadline is not None
        and progress.trawl_deadline > datetime.now(UTC) + timedelta(seconds=next_pause)
    ):
        return "TRAWL service cooldown extends beyond the next batch; chain stopped"
    if breaker_tripped(progress, snapshot, state):
        return "Mass-failure breaker stopped the chain"
    if next_pause is not None:
        next_window_at = datetime.now(UTC) + timedelta(seconds=next_pause)
        if any(deadline > next_window_at for deadline in progress.deadlines.values()):
            return "Source cooldown extends beyond the next batch; chain stopped"
    return ""


async def run_batches(paths: Paths, options: BatchOptions) -> int:
    """Run bounded windows against the shared lookup cache without applying cards."""
    ledger = paths.ledger.read_bytes()
    cards = validate_ledger(json.loads(ledger), paths)
    ledger_hash = hashlib.sha256(ledger).hexdigest()
    settings = load_settings()
    state_path = options.runs_dir / "state.json"
    with cache_lock(state_path):
        state = _read_model(state_path, BatchState) if state_path.exists() else BatchState()
        if state.window > len(cards):
            raise ImportFailureError("Completed window exceeds the number of cards in the ledger")
        for index in range(options.chain):
            if index and options.pause:
                await asyncio.sleep(options.pause)
            with cache_lock(paths.cache):
                cache = LookupCache(paths.cache)
                window = _open_window(state, cards, cache, options, ledger_hash)
                if window is None:
                    return _already_scanned(cards, cache)
                if state.window_processed:
                    progress = read_progress(window, cache)
                else:
                    progress = await run_window(window, cache, settings)
                    # Preserve completion if the report or final state write is interrupted.
                    processed_state = state.model_copy(update={"window_processed": True})
                    atomic_write(state_path, processed_state.model_dump_json(indent=2) + "\n")
                another_window = index + 1 < options.chain and window.snapshot.window < len(cards)
                next_pause = options.pause if another_window else None
                notice = _stop_notice(progress, window.snapshot, state, next_pause)
                _write_report(window, cache, progress, "completed", notice)
                state = BatchState(
                    window=window.snapshot.window,
                    next_batch=window.snapshot.batch + 1,
                    unresolved=progress.pending,
                )
                atomic_write(state_path, state.model_dump_json(indent=2) + "\n")
            sys.stdout.write(
                f"Batch {window.snapshot.batch:03d}: {len(progress.ready)} ready, "
                f"{len(progress.pending)} pending parts.\n"
            )
            if notice or state.window == len(cards):
                return PENDING_EXIT if state.unresolved else 0
    return PENDING_EXIT if state.unresolved else 0


def _already_scanned(cards: Sequence[PlannedCard], cache: LookupCache) -> int:
    remaining = tuple(part for part in _parts(cards).values() if not _part_ready(part, cache))
    if remaining:
        earliest = min(
            (deadline for part in remaining if (deadline := _retry_at(part, cache))),
            default=None,
        )
        suffix = f" Next retry after {earliest.isoformat()}." if earliest is not None else ""
        sys.stdout.write(f"{len(remaining)} pending parts.{suffix}\n")
        return PENDING_EXIT
    sys.stdout.write("All archive cards are ready.\n")
    return 0


def _limit(value: str, minimum: int) -> int:
    number = int(value)
    if number < minimum:
        raise argparse.ArgumentTypeError(f"expected a value of at least {minimum}")
    return number


def parse_args(argv: Sequence[str] | None = None) -> tuple[Paths, BatchOptions]:
    """Read archive inputs and window settings."""
    parser = argparse.ArgumentParser(description="Enrich the VK archive in resumable windows.")
    parser.add_argument("--posts", type=Path, required=True)
    parser.add_argument("--playlists", type=Path, required=True)
    parser.add_argument("--ledger", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--runs-dir", type=Path, required=True)
    parser.add_argument("--covers-dir", type=Path)
    parser.add_argument(
        "--window-size", type=lambda value: _limit(value, 1), default=DEFAULT_WINDOW_SIZE
    )
    parser.add_argument("--chain", type=lambda value: _limit(value, 1), default=1)
    parser.add_argument("--pause", type=lambda value: _limit(value, 0), default=DEFAULT_PAUSE)
    args = parser.parse_args(argv)
    return (
        Paths(
            posts=args.posts,
            playlists=args.playlists,
            ledger=args.ledger,
            cache=args.cache,
            covers=args.covers_dir or args.cache.parent / "covers",
            report=args.runs_dir / "import-report.md",
        ),
        BatchOptions(args.runs_dir, args.window_size, args.chain, args.pause),
    )


async def _run_until_stopped(paths: Paths, options: BatchOptions) -> int:
    loop = asyncio.get_running_loop()
    task = asyncio.create_task(run_batches(paths, options))
    loop.add_signal_handler(signal.SIGTERM, task.cancel)
    try:
        return await task
    finally:
        loop.remove_signal_handler(signal.SIGTERM)


def main(argv: Sequence[str] | None = None) -> int:
    """Run the batch command and report operational failures."""
    paths, options = parse_args(argv)
    try:
        return asyncio.run(_run_until_stopped(paths, options))
    except KeyboardInterrupt:
        sys.stderr.write("Archive enrichment interrupted. Resume with the same arguments.\n")
        return INTERRUPTED_EXIT
    except asyncio.CancelledError:
        sys.stderr.write("Archive enrichment terminated. Resume with the same arguments.\n")
        return TERMINATED_EXIT
    except (ImportFailureError, OSError, ValueError) as exc:
        sys.stderr.write(f"{exc}\n")
        return FATAL_EXIT


if __name__ == "__main__":
    raise SystemExit(main())
