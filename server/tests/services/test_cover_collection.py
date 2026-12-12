from dataclasses import dataclass, replace

import pytest

from app.services.cover_collection import (
    CoverCollector,
    CoverPolicy,
    best_cover,
    pick_candidates,
)
from app.services.covers import Cover, CoverDownloadError
from app.services.lookup import CoverCandidate
from app.services.reviews import ReviewService
from tests.fakes import (
    FakeClock,
    FakeCoverDownloader,
    FakeCoverStore,
    FakeJobQueue,
    FakeLookup,
    MemoryDatabase,
    MemoryUnitOfWork,
    lookup_result,
)

SQUARE = b"IMG:1200x1200"


def candidate(url: str, source: str = "itunes") -> CoverCandidate:
    return CoverCandidate(url=url, width=None, height=None, source=source)


@dataclass
class World:
    database: MemoryDatabase
    downloader: FakeCoverDownloader
    covers: FakeCoverStore
    lookup: FakeLookup
    service: ReviewService

    async def run(self, *candidates: CoverCandidate) -> str:
        self.lookup.result = lookup_result(cover_candidates=candidates)
        review = await self.service.create("Artist", "Album")
        await self.service.run_lookup(review.id)
        return review.id

    def stored(self, review_id: str) -> list[Cover]:
        return sorted(
            (c for c in self.database.tables.covers.values() if c.review_id == review_id),
            key=lambda cover: cover.position,
        )


def make_world(max_candidates: int = 6) -> World:
    database, lookup = MemoryDatabase(), FakeLookup()
    downloader, covers = FakeCoverDownloader(), FakeCoverStore()
    clock = FakeClock()
    collector = CoverCollector(
        unit_of_work=database.unit_of_work,
        covers=covers,
        downloader=downloader,
        clock=clock,
        policy=CoverPolicy(max_candidates=max_candidates, min_size=1000),
    )
    service = ReviewService(
        unit_of_work=database.unit_of_work,
        lookup=lookup,
        jobs=FakeJobQueue(),
        covers=covers,
        clock=clock,
        collector=collector,
    )
    return World(database, downloader, covers, lookup, service)


@pytest.fixture
def world() -> World:
    return make_world()


async def test_downloads_candidates_and_selects_the_first(world: World) -> None:
    world.downloader.responses = {"a": SQUARE, "b": SQUARE}

    review_id = await world.run(candidate("a", "caa"), candidate("b", "itunes"))

    stored = world.stored(review_id)
    assert [(c.origin, c.source, c.public_url, c.position) for c in stored] == [
        ("deadwax", "caa", "a", 0),
        ("deadwax", "itunes", "b", 1),
    ]
    assert (stored[0].width, stored[0].height) == (1200, 1200)
    assert [c.source_format for c in stored] == ["PNG", "PNG"]
    assert world.database.tables.reviews[review_id].cover_id == stored[0].id


async def test_auto_select_prefers_square_and_large_after_download(world: World) -> None:
    world.downloader.responses = {
        "wide": b"IMG:2000x1000",
        "small": b"IMG:500x500",
        "good": b"IMG:1500x1450",
    }

    review_id = await world.run(
        candidate("wide", "a"), candidate("small", "b"), candidate("good", "c")
    )

    selected = world.database.tables.reviews[review_id].cover_id
    assert selected == next(c.id for c in world.stored(review_id) if c.public_url == "good")


async def test_failures_are_skipped(world: World) -> None:
    world.downloader.responses = {
        "ok": SQUARE,
        "bad-image": b"nope",
        "http": CoverDownloadError("404"),
        "boom": RuntimeError("boom"),
    }

    review_id = await world.run(
        candidate("http", "a"),
        candidate("bad-image", "b"),
        candidate("boom", "c"),
        candidate("ok", "d"),
    )

    assert [c.public_url for c in world.stored(review_id)] == ["ok"]
    assert world.covers.files == {
        c for cover in world.stored(review_id) for c in (cover.path, cover.thumbnail_path)
    }


async def test_all_failures_leave_review_without_cover(world: World) -> None:
    review_id = await world.run(candidate("missing"))

    assert world.stored(review_id) == []
    assert world.database.tables.reviews[review_id].lookup_status == "done"
    assert world.database.tables.reviews[review_id].cover_id is None


async def test_refresh_skips_stored_urls_and_keeps_selection(world: World) -> None:
    world.downloader.responses = {"a": SQUARE, "b": SQUARE}
    review_id = await world.run(candidate("a"))
    first = world.database.tables.reviews[review_id].cover_id
    world.downloader.calls.clear()
    world.lookup.result = lookup_result(cover_candidates=(candidate("a"), candidate("b", "caa")))

    await world.service.run_lookup(review_id)

    assert world.downloader.calls == ["b"]
    assert [c.public_url for c in world.stored(review_id)] == ["a", "b"]
    assert world.database.tables.reviews[review_id].cover_id == first


async def test_refresh_respects_the_candidate_cap() -> None:
    world = make_world(max_candidates=2)
    world.downloader.responses = dict.fromkeys("abc", SQUARE)
    review_id = await world.run(candidate("a", "x"), candidate("b", "y"))
    world.lookup.result = lookup_result(cover_candidates=(candidate("c", "z"),))

    await world.service.run_lookup(review_id)

    assert [c.public_url for c in world.stored(review_id)] == ["a", "b"]


async def test_never_overrides_selected_or_uploaded_cover(world: World) -> None:
    world.downloader.responses = {"a": SQUARE}
    review = await world.service.create("Artist", "Album")
    upload = await world.service.upload_cover(review.id, b"IMG", "mine.png")
    world.lookup.result = lookup_result(cover_candidates=(candidate("a"),))

    await world.service.run_lookup(review.id)

    assert world.database.tables.reviews[review.id].cover_id == upload.id
    assert len(world.stored(review.id)) == 2

    # An author who cleared the selection but has an upload is left alone too.
    reviews = world.database.tables.reviews
    reviews[review.id] = replace(reviews[review.id], cover_id=None)
    world.downloader.responses["b"] = SQUARE
    world.lookup.result = lookup_result(cover_candidates=(candidate("b"),))
    await world.service.run_lookup(review.id)
    assert reviews[review.id].cover_id is None


async def test_lookup_stays_running_until_covers_are_ready(world: World) -> None:
    service = world.service
    review = await service.create("Artist", "Album")
    world.lookup.result = lookup_result(cover_candidates=(candidate("a"),))
    world.downloader.responses = {"a": SQUARE}
    fetch = world.downloader.fetch
    selected: Cover | None = None
    status_during_download = None

    async def upload_during_download(url: str) -> bytes:
        nonlocal selected, status_during_download
        status_during_download = (await service.get(review.id)).lookup_status
        selected = await service.upload_cover(review.id, SQUARE, "mine.png")
        return await fetch(url)

    world.downloader.fetch = upload_during_download  # type: ignore[method-assign]
    await service.run_lookup(review.id)

    finished = await service.get(review.id)
    assert status_during_download == "running"
    assert finished.lookup_status == "done"
    assert selected is not None
    assert finished.cover_id == selected.id
    assert [cover.origin for cover in world.stored(review.id)] == ["upload", "deadwax"]


async def test_review_deleted_during_download_discards_files(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    world.downloader.responses = {"a": SQUARE}
    world.lookup.result = lookup_result(cover_candidates=(candidate("a"),))
    service = world.service
    original = world.downloader.fetch

    async def deleting_fetch(url: str) -> bytes:
        await service.delete(review.id)
        return await original(url)

    world.downloader.fetch = deleting_fetch  # type: ignore[method-assign]
    await world.service.run_lookup(review.id)

    assert world.covers.files == set()
    assert world.database.tables.covers == {}


async def test_no_downloader_or_candidates_is_a_no_op() -> None:
    world = make_world()
    await world.run()
    assert world.downloader.calls == []


def test_pick_candidates_prefers_source_diversity_in_original_order() -> None:
    items = [
        candidate("a1", "a"),
        candidate("a2", "a"),
        candidate("a3", "a"),
        candidate("b1", "b"),
        candidate("c1", "c"),
        candidate("a1", "a"),
    ]

    assert [c.url for c in pick_candidates(items, 4)] == ["a1", "a2", "b1", "c1"]
    assert [c.url for c in pick_candidates(items, 10)] == ["a1", "a2", "a3", "b1", "c1"]
    assert pick_candidates(items, 0) == []


def test_best_cover_rule() -> None:
    def cover(width: int, height: int) -> Cover:
        return Cover("i", "r", "deadwax", None, None, "p", None, width, height, 0)

    assert best_cover([], 1000) is None
    wide, small, ok = cover(2000, 1000), cover(600, 600), cover(1100, 1060)
    assert best_cover([wide, small, ok], 1000) is ok
    assert best_cover([wide, small], 1000) is small
    assert best_cover([wide], 1000) is wide


async def test_failed_commit_removes_the_downloaded_files(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    world.downloader.responses = {"a": SQUARE}
    opened = 0

    def factory() -> MemoryUnitOfWork:
        nonlocal opened
        opened += 1
        uow = world.database.unit_of_work()
        if opened == 2:  # the first transaction reads covers, the second attaches them

            async def broken() -> None:
                raise RuntimeError("disk full")

            uow.commit = broken  # type: ignore[method-assign]
        return uow

    collector = CoverCollector(
        unit_of_work=factory,
        covers=world.covers,
        downloader=world.downloader,
        clock=FakeClock(),
    )
    with pytest.raises(RuntimeError, match="disk full"):
        await collector.collect(review.id, [candidate("a")])

    assert world.covers.files == set()
