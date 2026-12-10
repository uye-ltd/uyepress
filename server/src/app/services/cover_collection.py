import asyncio
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from typing import Final, final

import structlog

from app.services.clock import Clock
from app.services.covers import (
    Cover,
    CoverDownloader,
    CoverDownloadError,
    CoverStore,
    InvalidImageError,
)
from app.services.lookup import CoverCandidate
from app.services.reviews import MAX_SOURCE_LENGTH, ReviewUnitOfWork

# Covers downloaded at once.
DOWNLOAD_CONCURRENCY: Final[int] = 3

# Largest relative difference between width and height of a square-ish cover.
SQUARE_TOLERANCE: Final[float] = 0.05


@final
@dataclass(frozen=True, slots=True)
class CoverPolicy:
    """How many candidates to keep and how large the selected cover should be."""

    max_candidates: int = 6
    min_size: int = 1000


def pick_candidates(candidates: Sequence[CoverCandidate], limit: int) -> list[CoverCandidate]:
    """Take up to `limit` distinct candidates, one per source per round, in the original order."""
    first_by_url: dict[str, CoverCandidate] = {}
    for candidate in candidates:
        first_by_url.setdefault(candidate.url, candidate)
    unique = list(first_by_url.values())
    rounds: dict[str, int] = {}
    ranked: list[tuple[int, int]] = []
    for index, candidate in enumerate(unique):
        rounds[candidate.source] = rounds.get(candidate.source, -1) + 1
        ranked.append((rounds[candidate.source], index))
    chosen = sorted(ranked)[: max(limit, 0)]
    return [unique[index] for index in sorted(index for _, index in chosen)]


def best_cover(covers: Sequence[Cover], min_size: int) -> Cover | None:
    """Pick the cover to select: square-ish (sides within 5%), at least `min_size`, then first."""

    def key(item: tuple[int, Cover]) -> tuple[bool, bool, int]:
        index, cover = item
        long_side, short_side = max(cover.width, cover.height), min(cover.width, cover.height)
        square = (long_side - short_side) / long_side <= SQUARE_TOLERANCE
        return not square, short_side < min_size, index

    return min(enumerate(covers), key=key)[1] if covers else None


@final
class CoverCollector:
    """Downloads cover candidates of a lookup; implements `CoverCollection`.

    Candidates already stored for the review (by `public_url`) are skipped, and the review keeps
    at most `max_candidates` deadwax covers, picked round-robin across sources so that one source
    cannot fill every slot. Failures are logged and skipped. Positions follow the candidate
    order. The cover selected automatically is the best one by `best_cover`, and only when the
    review has no selection and no uploaded cover.
    """

    def __init__(
        self,
        *,
        unit_of_work: Callable[[], ReviewUnitOfWork],
        covers: CoverStore,
        downloader: CoverDownloader,
        clock: Clock,
        policy: CoverPolicy = CoverPolicy(),  # noqa: B008 - frozen value object
    ) -> None:
        self._unit_of_work = unit_of_work
        self._covers = covers
        self._downloader = downloader
        self._clock = clock
        self._policy = policy

    async def collect(self, review_id: str, candidates: Sequence[CoverCandidate]) -> None:
        """Download and store the candidates, then select a cover if the review has none."""
        async with self._unit_of_work() as uow:
            existing = await uow.covers.for_review(review_id)
        known = {cover.public_url for cover in existing}
        room = self._policy.max_candidates - sum(cover.origin == "deadwax" for cover in existing)
        chosen = pick_candidates([c for c in candidates if c.url not in known], room)

        gate = asyncio.Semaphore(DOWNLOAD_CONCURRENCY)
        results = await asyncio.gather(*(self._download(review_id, c, gate) for c in chosen))
        downloaded = [cover for cover in results if cover is not None]
        if downloaded:
            await self._attach(review_id, downloaded)

    async def _download(
        self, review_id: str, candidate: CoverCandidate, gate: asyncio.Semaphore
    ) -> Cover | None:
        cover_id = str(uuid.uuid4())
        try:
            async with gate:
                data = await self._downloader.fetch(candidate.url)
            image = await self._covers.save(review_id, cover_id, data)
        except (CoverDownloadError, InvalidImageError) as exc:
            structlog.get_logger().warning("cover_skipped", url=candidate.url, reason=str(exc))
            return None
        except Exception:  # noqa: BLE001 - one broken candidate must not fail the lookup
            structlog.get_logger().exception("cover_failed", url=candidate.url)
            return None
        # The original URL is kept as the public one: it is the address Telegram previews and
        # stays stable, while a redirect target (Cover Art Archive answers with a mirror on
        # archive.org) may be short-lived.
        return Cover(
            id=cover_id,
            review_id=review_id,
            origin="deadwax",
            source=candidate.source[:MAX_SOURCE_LENGTH],
            public_url=candidate.url,
            path=image.path,
            thumbnail_path=image.thumbnail_path,
            width=image.width,
            height=image.height,
            position=0,
            source_format=image.source_format,
        )

    async def _attach(self, review_id: str, downloaded: Sequence[Cover]) -> None:
        kept: list[Cover] = []
        try:
            async with self._unit_of_work() as uow:
                review = await uow.reviews.get(review_id)
                if review is not None:
                    current = await uow.covers.for_review(review_id)
                    taken = {cover.public_url for cover in current}
                    first = max((cover.position for cover in current), default=-1) + 1
                    fresh = [cover for cover in downloaded if cover.public_url not in taken]
                    kept = [replace(cover, position=first + i) for i, cover in enumerate(fresh)]
                    for cover in kept:
                        await uow.covers.add(cover)
                    best = best_cover(kept, self._policy.min_size)
                    uploaded = any(cover.origin == "upload" for cover in current)
                    if best is not None and review.cover_id is None and not uploaded:
                        await uow.reviews.save(
                            replace(review, cover_id=best.id, updated_at=self._clock.now()),
                        )
                    await uow.commit()
        except BaseException:
            kept = []
            raise
        finally:
            # Files of covers that got no row: a deleted review, a duplicate, or a failed commit.
            stored = {cover.id for cover in kept}
            for cover in downloaded:
                if cover.id not in stored:
                    await self._covers.delete(review_id, cover.id)
