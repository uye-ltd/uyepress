import asyncio
import json
from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from app.config import Settings
from app.config.settings import DeadwaxSettings
from app.tools import enrich_vk_archive_batches as batches
from app.tools.enrich_vk_archive_batches import BatchOptions, BatchSnapshot, BatchState, Progress
from app.tools.import_vk_archive import (
    CacheEntry,
    EnrichBatch,
    ImportFailureError,
    LookupCache,
    LookupPart,
    Paths,
    PlannedCard,
    QueueItem,
    SourceOutcome,
    cache_lock,
    release_request,
    validate_ledger,
)
from tests.tools.test_import_vk_archive import ledger_files, set_ledger_parts

type Run = tuple[Paths, BatchOptions, list[PlannedCard]]


def _arguments(paths: Paths, options: BatchOptions) -> list[str]:
    return [
        "--posts",
        str(paths.posts),
        "--playlists",
        str(paths.playlists),
        "--ledger",
        str(paths.ledger),
        "--cache",
        str(paths.cache),
        "--runs-dir",
        str(options.runs_dir),
    ]


@pytest.fixture
def run(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Run:
    paths, ledger = ledger_files(tmp_path)

    async def trawl_ready(_settings: Settings) -> None:
        return

    monkeypatch.setattr(batches, "check_trawl", trawl_ready)
    return paths, BatchOptions(tmp_path / "runs", 100, 1, 0), validate_ledger(ledger, paths)


def _put(
    cache: LookupCache,
    part: LookupPart,
    failures: Mapping[str, SourceOutcome] | None = None,
    *,
    reason: str | None = None,
) -> CacheEntry:
    outcomes: dict[str, SourceOutcome] = {
        name: {"status": "absent", "reason": None} for name in cache.sources
    }
    entry = CacheEntry(
        status="failed" if failures else "no_match",
        request=release_request(part),
        result=None if failures else {"identity": {}},
        reason=reason,
        source_outcomes=outcomes | dict(failures or {}),
        updated_at=datetime.now(UTC).isoformat(),
    )
    cache.entries[part.key] = entry
    cache.save()
    return entry


class FakeEnrich:
    def __init__(self) -> None:
        self.calls: list[list[str]] = []

    async def __call__(
        self,
        cards: Sequence[PlannedCard],
        cache: LookupCache,
        settings: Settings,
        *,
        retry_no_match: bool,
        batch: EnrichBatch,
    ) -> list[QueueItem]:
        assert not retry_no_match
        self.calls.append(list(batch.part_keys))
        for card in cards:
            for part in card.lookup_parts:
                if part.key in batch.part_keys:
                    batch.on_part(part, _put(cache, part, reason="unconfirmed"))
        return []


async def test_resumes_legacy_snapshot_without_replacing_its_work_or_notes(
    run: Run, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, options, cards = run
    options.runs_dir.mkdir()
    state_path = options.runs_dir / "state.json"
    state_path.write_text('{"window": 0, "next_batch": 3, "unresolved": []}')
    snapshot = options.runs_dir / "batch-003.snapshot.json"
    snapshot.write_text(
        json.dumps(
            {
                "batch": 3,
                "window": 2,
                "new_card_keys": ["k1", "k2"],
                "new_part_keys": ["k1", "k2"],
                "taken_at": (datetime.now(UTC) - timedelta(minutes=5)).isoformat(),
                "work": ["k1", "k2"],
            }
        )
    )
    original_snapshot = snapshot.read_bytes()
    cache = LookupCache(paths.cache)
    entry = _put(cache, cards[0].lookup_parts[0])
    entry.status = "matched"
    entry.reason = "date differs"
    cache.save()
    report_path = options.runs_dir / "batch-003.problems.md"
    report_path.write_text("# Old report\n\n## Hot notes\n\nKeep this note.\n")
    fake = FakeEnrich()
    monkeypatch.setattr(batches, "enrich", fake)

    assert await batches.run_batches(paths, options) == 0
    assert fake.calls == [["k2"]]
    assert snapshot.read_bytes() == original_snapshot
    assert BatchState.model_validate_json(state_path.read_bytes()) == BatchState(
        window=2, next_batch=4
    )
    report = report_path.read_text()
    assert "## Ready cards (2)\n\n- `k1`\n- `k2`" in report
    assert "## Parts without a match (1)" in report
    assert "## Matched parts without a cover (1)" in report
    assert "## Date notes (1)\n\n- `k1` — date differs" in report
    assert "## Hot notes\n\nKeep this note." in report


async def test_cancelled_window_keeps_completed_parts_and_refreshes_live_report(
    run: Run, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, options, cards = run
    report = options.runs_dir / "batch-001.problems.md"
    monkeypatch.setattr(batches, "PROGRESS_INTERVAL", 1)

    async def cancel_after_first(
        _cards: Sequence[PlannedCard],
        cache: LookupCache,
        _settings: Settings,
        *,
        retry_no_match: bool,
        batch: EnrichBatch,
    ) -> list[QueueItem]:
        part = cards[0].lookup_parts[0]
        batch.on_part(part, _put(cache, part))
        assert "- Phase: running" in report.read_text()
        assert "## Ready cards (1)\n\n- `k1`" in report.read_text()
        raise asyncio.CancelledError

    monkeypatch.setattr(batches, "enrich", cancel_after_first)
    with pytest.raises(asyncio.CancelledError):
        await batches.run_batches(paths, options)
    assert not (options.runs_dir / "state.json").exists()
    assert "- Phase: interrupted" in report.read_text()
    assert "## Work not yet reached (1)\n\n- `k2`" in report.read_text()
    fake = FakeEnrich()
    monkeypatch.setattr(batches, "enrich", fake)

    assert await batches.run_batches(paths, options) == 0
    assert fake.calls == [["k2"]]
    assert (options.runs_dir / "batch-001.log").read_text().splitlines() == [
        "k1: no_match",
        "k2: no_match",
    ]


async def test_final_report_failure_resumes_the_commit_without_another_lookup(
    run: Run, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, options, _ = run
    fake = FakeEnrich()
    monkeypatch.setattr(batches, "enrich", fake)
    original = batches._write_report

    def fail_final_report(
        window: batches.Window,
        cache: LookupCache,
        progress: Progress,
        phase: batches.Phase,
        notice: str = "",
    ) -> None:
        if phase == "completed":
            raise OSError("report write failed")
        original(window, cache, progress, phase, notice)

    monkeypatch.setattr(batches, "_write_report", fail_final_report)
    with pytest.raises(OSError, match="report write failed"):
        await batches.run_batches(paths, options)
    path = options.runs_dir / "state.json"
    assert BatchState.model_validate_json(path.read_bytes()) == BatchState(window_processed=True)

    monkeypatch.setattr(batches, "_write_report", original)
    assert await batches.run_batches(paths, options) == 0
    assert fake.calls == [["k1", "k2"]]
    assert BatchState.model_validate_json(path.read_bytes()) == BatchState(window=2, next_batch=2)


async def test_defers_future_deadline_and_retries_only_the_pending_part(
    run: Run, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    paths, options, cards = run
    part = cards[0].lookup_parts[0]
    cache = LookupCache(paths.cache)
    now = datetime.now(UTC)
    soon = (now + timedelta(minutes=1)).isoformat()
    later = (now + timedelta(hours=1)).isoformat()
    _put(
        cache,
        part,
        {
            "odesli": {"status": "failed", "reason": "limited", "retry_at": soon},
            "spotify": {"status": "failed", "reason": "limited", "retry_at": later},
        },
    )
    fake = FakeEnrich()
    monkeypatch.setattr(batches, "enrich", fake)

    assert await batches.run_batches(paths, options) == batches.PENDING_EXIT
    assert fake.calls == [["k2"]]
    report = (options.runs_dir / "batch-001.problems.md").read_text()
    assert f"- Earliest scheduled retry: {later}" in report
    assert "## Pending source pairs (2)" in report
    assert f"- odesli: 1 — cooldown until {soon}" in report
    assert f"- spotify: 1 — cooldown until {later}" in report
    assert "## Ready cards (1)\n\n- `k2`" in report
    assert "## Work not yet reached (0)" in report
    assert await batches.run_batches(paths, options) == batches.PENDING_EXIT
    assert not (options.runs_dir / "batch-002.snapshot.json").exists()
    assert f"Next retry after {later}" in capsys.readouterr().out

    cache = LookupCache(paths.cache)
    _put(
        cache,
        part,
        {"odesli": {"status": "failed", "reason": "retry due", "retry_at": now.isoformat()}},
    )
    assert await batches.run_batches(paths, options) == 0
    assert fake.calls == [["k2"], ["k1"]]


async def test_pending_bundle_part_keeps_entire_card_out_of_ready_list(
    run: Run, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, options, _ = run
    ledger = json.loads(paths.ledger.read_text())
    set_ledger_parts(
        ledger, [{"artist": "Artist", "title": "First"}, {"artist": "Artist", "title": "Second"}]
    )
    paths.ledger.write_text(json.dumps(ledger))
    cards = validate_ledger(ledger, paths)
    cache = LookupCache(paths.cache)
    _put(cache, cards[0].lookup_parts[0])
    _put(
        cache,
        cards[0].lookup_parts[1],
        {
            "odesli": {
                "status": "failed",
                "reason": "limited",
                "retry_at": (datetime.now(UTC) + timedelta(hours=1)).isoformat(),
            }
        },
    )
    fake = FakeEnrich()
    monkeypatch.setattr(batches, "enrich", fake)

    assert await batches.run_batches(paths, options) == batches.PENDING_EXIT
    assert fake.calls == [["k2"]]
    report = (options.runs_dir / "batch-001.problems.md").read_text()
    assert "## Ready cards (1)\n\n- `k2`" in report
    assert "## Pending parts (1)\n\n- `k1#p2`" in report


@pytest.mark.parametrize("lock_state", [False, True])
async def test_busy_lock_does_not_create_snapshot(run: Run, lock_state: bool) -> None:
    paths, options, _ = run
    with (
        cache_lock(options.runs_dir / "state.json" if lock_state else paths.cache),
        pytest.raises(ImportFailureError, match="holds the cache lock"),
    ):
        await batches.run_batches(paths, options)
    assert not (options.runs_dir / "state.json").exists()
    assert not list(options.runs_dir.glob("*.snapshot.json"))


async def test_fatal_preflight_leaves_same_window_and_no_failed_parts(
    run: Run, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, options, _ = run

    async def offline(_settings: Settings) -> None:
        raise ImportFailureError("TRAWL health check failed")

    monkeypatch.setattr(batches, "check_trawl", offline)
    with pytest.raises(ImportFailureError, match="TRAWL health check failed"):
        await batches.run_batches(paths, options)
    assert not (options.runs_dir / "state.json").exists()
    assert not paths.cache.exists()
    report = (options.runs_dir / "batch-001.problems.md").read_text()
    assert "- Phase: failed" in report
    assert "## Work not yet reached (2)" in report


async def test_nested_lookup_failure_reports_the_storage_error(
    run: Run, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, options, _ = run

    async def disk_full(_settings: Settings) -> None:
        raise ExceptionGroup("workers", [OSError(28, "No space left on device")])

    monkeypatch.setattr(batches, "check_trawl", disk_full)
    with pytest.raises(ExceptionGroup, match="workers"):
        await batches.run_batches(paths, options)

    assert not (options.runs_dir / "state.json").exists()
    report = (options.runs_dir / "batch-001.problems.md").read_text()
    assert "- Notice: OSError: [Errno 28] No space left on device" in report


@pytest.mark.parametrize(
    ("pending", "failed", "expected"), [(10, 10, False), (10, 11, True), (11, 0, True)]
)
def test_breaker_counts_unique_parts_and_queue_growth(
    pending: int, failed: int, expected: bool
) -> None:
    work = tuple(map(str, range(20)))
    snapshot = BatchSnapshot(
        window=20,
        batch=1,
        taken_at=datetime.now(UTC),
        new_card_keys=work,
        work=work,
    )
    progress = Progress(
        ready=(),
        pending=work[:pending],
        unprocessed=(),
        failures={key: {"odesli": "limited", "spotify": "limited"} for key in work[:failed]},
        deadlines={},
    )
    assert batches.breaker_tripped(progress, snapshot, BatchState()) is expected


async def test_chains_windows_and_exits_when_scan_is_complete(
    run: Run, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    paths, options, _ = run
    options = replace(options, window_size=1, chain=3)
    fake = FakeEnrich()
    monkeypatch.setattr(batches, "enrich", fake)

    assert await batches.run_batches(paths, options) == 0
    assert fake.calls == [["k1"], ["k2"]]
    assert "Batch 002: 2 ready" in capsys.readouterr().out
    assert await batches.run_batches(paths, options) == 0
    assert "All archive cards are ready" in capsys.readouterr().out


@pytest.mark.parametrize(
    ("reason", "notice"),
    [
        ("limited", "Source cooldown extends beyond the next batch; chain stopped"),
        (
            "rate_limited: TRAWL service returned HTTP 429",
            "TRAWL service cooldown extends beyond the next batch; chain stopped",
        ),
    ],
)
async def test_chain_stops_after_recording_the_window_with_a_long_cooldown(
    run: Run, monkeypatch: pytest.MonkeyPatch, reason: str, notice: str
) -> None:
    paths, options, cards = run
    ledger = json.loads(paths.ledger.read_text())
    set_ledger_parts(
        ledger, [{"artist": "Artist", "title": "First"}, {"artist": "Artist", "title": "Second"}]
    )
    paths.ledger.write_text(json.dumps(ledger))
    cards = validate_ledger(ledger, paths)
    cache = LookupCache(paths.cache)
    _put(
        cache,
        cards[0].lookup_parts[0],
        {
            "spotify": {
                "status": "failed",
                "reason": reason,
                "retry_at": (datetime.now(UTC) + timedelta(hours=5)).isoformat(),
            },
        },
    )
    fake = FakeEnrich()
    monkeypatch.setattr(batches, "enrich", fake)

    assert await batches.run_batches(paths, replace(options, window_size=1, chain=2)) == 2
    assert fake.calls == [["k1#p2"]]
    report = (options.runs_dir / "batch-001.problems.md").read_text()
    assert notice in report
    assert not (options.runs_dir / "batch-002.snapshot.json").exists()
    state = BatchState.model_validate_json((options.runs_dir / "state.json").read_bytes())
    assert state == BatchState(window=1, next_batch=2, unresolved=("k1#p1",))


@pytest.mark.parametrize("status", [200, 503])
async def test_trawl_checks_configured_health_endpoint(
    monkeypatch: pytest.MonkeyPatch, status: int
) -> None:
    requested: list[str] = []
    real_client = httpx.AsyncClient

    def respond(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        return httpx.Response(status)

    def client(*, timeout: float, trust_env: bool) -> httpx.AsyncClient:
        return real_client(
            timeout=timeout, trust_env=trust_env, transport=httpx.MockTransport(respond)
        )

    monkeypatch.setattr(httpx, "AsyncClient", client)
    settings = Settings(
        deadwax=DeadwaxSettings(trawl_url="http://trawl.internal:8123/service/scrape")
    )
    if status == 200:
        await batches.check_trawl(settings)
    else:
        with pytest.raises(ImportFailureError, match="TRAWL health check failed"):
            await batches.check_trawl(settings)
    assert requested == ["http://trawl.internal:8123/service/health"]


def test_cli_runs_windows_and_validates_limits(
    run: Run, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    paths, options, _ = run
    fake = FakeEnrich()
    monkeypatch.setattr(batches, "enrich", fake)
    args = _arguments(paths, options)
    assert batches.main([*args, "--window-size", "1", "--chain", "2", "--pause", "0"]) == 0
    assert fake.calls == [["k1"], ["k2"]]

    with pytest.raises(SystemExit) as exc:
        batches.main([*args, "--window-size", "0"])
    assert exc.value.code == 2
    assert "expected a value of at least 1" in capsys.readouterr().err


@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (ImportFailureError("unavailable"), (1, "unavailable")),
        (KeyboardInterrupt(), (130, "interrupted")),
        (asyncio.CancelledError(), (143, "terminated")),
    ],
)
def test_cli_returns_operational_statuses(
    run: Run,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    error: BaseException,
    expected: tuple[int, str],
) -> None:
    paths, options, _ = run
    status, message = expected

    async def stop(_paths: Paths, _options: BatchOptions) -> int:
        raise error

    monkeypatch.setattr(batches, "run_batches", stop)
    assert batches.main(_arguments(paths, options)) == status
    assert message in capsys.readouterr().err


@pytest.mark.parametrize(
    ("state", "snapshot", "message"),
    [
        ("bad", None, "Invalid batch artifact"),
        ('{"window": 3}', None, "Completed window exceeds"),
        ('{"window_processed": true}', None, "missing its batch snapshot"),
        ("{}", "bad", "Invalid batch artifact"),
        (
            "{}",
            '{"window": 2, "batch": 1, "taken_at": "2026-12-15T12:00:00Z",'
            '"new_card_keys": ["wrong"], "work": ["k1"]}',
            "snapshot does not match",
        ),
    ],
)
async def test_invalid_run_state_preserves_artifacts(
    run: Run, state: str, snapshot: str | None, message: str
) -> None:
    paths, options, _ = run
    options.runs_dir.mkdir()
    state_path = options.runs_dir / "state.json"
    state_path.write_text(state)
    snapshot_path = options.runs_dir / "batch-001.snapshot.json"
    if snapshot is not None:
        snapshot_path.write_text(snapshot)
    with pytest.raises(ImportFailureError, match=message):
        await batches.run_batches(paths, options)
    assert state_path.read_text() == state
    if snapshot is not None:
        assert snapshot_path.read_text() == snapshot
