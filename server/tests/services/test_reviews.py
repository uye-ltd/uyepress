from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, override

import pytest

from app.services.covers import InvalidImageError, StoredImage
from app.services.errors import ConflictError, InvalidInputError, NotFoundError
from app.services.lookup import LookupResult, TagCandidate
from app.services.reviews import (
    INTERRUPTED,
    NOT_STORED,
    CoverNotFoundError,
    Review,
    ReviewChanges,
    ReviewNotFoundError,
    ReviewService,
)
from app.services.techpart import LinkSlot, derive_tech, initial_tech
from tests.fakes import (
    START,
    FakeClock,
    FakeCoverStore,
    FakeJobQueue,
    FakeLookup,
    MemoryDatabase,
    MemoryDossiers,
    lookup_result,
)


@dataclass
class World:
    database: MemoryDatabase
    lookup: FakeLookup
    jobs: FakeJobQueue
    covers: FakeCoverStore
    clock: FakeClock
    service: ReviewService

    def stored(self, review_id: str) -> Review:
        return self.database.tables.reviews[review_id]


@pytest.fixture
def world() -> World:
    database, lookup, jobs = MemoryDatabase(), FakeLookup(), FakeJobQueue()
    covers, clock = FakeCoverStore(), FakeClock()
    service = ReviewService(
        unit_of_work=database.unit_of_work,
        lookup=lookup,
        jobs=jobs,
        covers=covers,
        clock=clock,
    )
    return World(database, lookup, jobs, covers, clock, service)


async def test_create_stores_a_draft_and_queues_a_lookup(world: World) -> None:
    review = await world.service.create(" Daniel Crommie ", "Animosity ")

    assert world.stored(review.id) == review
    assert (review.artist_query, review.album_query) == ("Daniel Crommie", "Animosity")
    assert (review.status, review.post_mode, review.lookup_status) == (
        "draft",
        "caption",
        "pending",
    )
    assert review.tech == initial_tech("Daniel Crommie", "Animosity")
    assert review.tech_auto is None
    assert review.created_at == review.updated_at == START
    assert world.jobs.submitted == [review.id]


async def test_create_stores_hints_and_every_lookup_uses_them(world: World) -> None:
    review = await world.service.create("Artist", "Album", year=2019, label=" mental experience ")

    assert (review.year_query, review.label_query) == (2019, "mental experience")
    assert review.tech == initial_tech("Artist", "Album", 2019, "mental experience")

    await world.service.run_lookup(review.id)
    await world.service.refresh_lookup(review.id)
    await world.service.run_lookup(review.id)

    assert world.lookup.hints == [(2019, "mental experience")] * 2
    stored = world.stored(review.id)
    assert (stored.year_query, stored.label_query) == (2019, "mental experience")
    assert (stored.tech.year, stored.tech.label) == (2019, "Mental Experience")


async def test_create_treats_a_blank_label_as_absent(world: World) -> None:
    review = await world.service.create("Artist", "Album", label="  ")
    await world.service.run_lookup(review.id)

    assert review.label_query is None
    assert world.lookup.hints == [(None, None)]


async def test_hints_survive_edits_to_the_tech_part(world: World) -> None:
    review = await world.service.create("Artist", "Album", year=1999)
    await world.service.update(review.id, ReviewChanges(tech=replace(review.tech, year=2000)))
    await world.service.run_lookup(review.id)

    assert world.stored(review.id).tech.year == 2000
    assert world.lookup.hints == [(1999, None)]


@pytest.mark.parametrize(("artist", "album"), [(" ", "Album"), ("Artist", "")])
async def test_create_rejects_blank_names(world: World, artist: str, album: str) -> None:
    with pytest.raises(InvalidInputError):
        await world.service.create(artist, album)

    assert world.jobs.submitted == []


async def test_list_filters_by_status_and_search_newest_first(world: World) -> None:
    first = await world.service.create("Burial", "Untrue")
    world.clock.advance()
    second = await world.service.create("Bohren & der Club of Gore", "Sunset Mission")
    world.database.tables.reviews[first.id] = replace(first, status="published")

    everything = await world.service.list_reviews()
    drafts = await world.service.list_reviews("draft")
    found = await world.service.list_reviews(None, "  sunset BOHREN ")
    blank = await world.service.list_reviews(None, "   ")

    assert [s.id for s in everything] == [second.id, first.id]
    assert [s.id for s in drafts] == [second.id]
    assert [s.id for s in found] == [second.id]
    assert [s.id for s in blank] == [second.id, first.id]
    assert await world.service.list_reviews(None, "untrue sunset") == []


async def test_get_missing_review_raises_not_found(world: World) -> None:
    with pytest.raises(ReviewNotFoundError, match="missing"):
        await world.service.get("missing")


async def test_update_applies_only_sent_fields(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    world.clock.advance()
    tech = replace(review.tech, label=" Label ", tags=("Post Rock",))

    updated = await world.service.update(
        review.id,
        ReviewChanges(body={"type": "doc"}, tech=tech, post_mode="text"),
    )

    assert updated.body == {"type": "doc"}
    assert updated.post_mode == "text"
    assert (updated.tech.label, updated.tech.tags) == ("Label", ("post_rock",))
    assert updated.updated_at == world.clock.now()
    assert world.stored(review.id) == updated

    cleared = await world.service.update(review.id, ReviewChanges(body=None))

    assert cleared.body is None
    assert cleared.tech == updated.tech


async def test_update_selects_only_own_covers(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    other = await world.service.create("Other", "Album")
    own = await world.service.upload_cover(review.id, b"IMG1", "a.png")
    foreign = await world.service.upload_cover(other.id, b"IMG2", "b.png")
    second = await world.service.upload_cover(review.id, b"IMG3", None)

    selected = await world.service.update(review.id, ReviewChanges(cover_id=second.id))
    cleared = await world.service.update(review.id, ReviewChanges(cover_id=None))

    assert own.id != second.id
    assert selected.cover_id == second.id
    assert cleared.cover_id is None
    with pytest.raises(InvalidInputError):
        await world.service.update(review.id, ReviewChanges(cover_id=foreign.id))
    with pytest.raises(InvalidInputError):
        await world.service.update(review.id, ReviewChanges(cover_id="missing"))


async def test_delete_removes_review_and_cover_files(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    other = await world.service.create("Other", "Album")
    await world.service.upload_cover(review.id, b"IMG", "a.jpg")
    kept = await world.service.upload_cover(other.id, b"IMG", "b.jpg")

    await world.service.delete(review.id)

    assert review.id not in world.database.tables.reviews
    assert world.covers.files == {kept.path, f"{other.id}/{kept.id}_thumb.jpg"}
    with pytest.raises(ReviewNotFoundError):
        await world.service.delete(review.id)


async def test_run_lookup_stores_dossier_and_derives_tech(world: World) -> None:
    review = await world.service.create("daniel crommie", "animosity")
    world.clock.advance()

    await world.service.run_lookup(review.id)

    stored = world.stored(review.id)
    auto = derive_tech(lookup_result(), "daniel crommie", "animosity")
    assert world.lookup.calls == [("daniel crommie", "animosity")]
    assert (stored.lookup_status, stored.lookup_error) == ("done", None)
    assert stored.tech == stored.tech_auto == auto
    assert stored.updated_at == world.clock.now()
    dossier = await world.service.get_dossier(review.id)
    assert dossier.payload == {"identity": {"title": "Animosity"}}
    assert dossier.uyedig_version == "0.3.0"
    assert [s.hashtag for s in await world.service.tag_suggestions(review.id)] == [
        "dungeon_synth",
        "electronic",
        "ambient",
    ]


async def test_run_lookup_keeps_edits_made_before_it_finished(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    links = (LinkSlot("apple", "https://mine"), *review.tech.links[1:])
    await world.service.update(
        review.id,
        ReviewChanges(tech=replace(review.tech, title="My Title", links=links)),
    )

    await world.service.run_lookup(review.id)

    tech = world.stored(review.id).tech
    assert tech.title == "My Title"
    assert tech.artist == "Daniel Crommie"
    assert tech.links[0].url == "https://mine"
    assert tech.links[4].url == "https://crommie.bandcamp.com/album/animosity"


async def test_refresh_merges_only_unedited_fields(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    await world.service.run_lookup(review.id)
    edited = replace(world.stored(review.id).tech, label="Mine")
    await world.service.update(review.id, ReviewChanges(tech=edited))
    world.lookup.result = lookup_result(
        labels=("New Label",),
        date="2020",
        tags=(TagCandidate("Drone", "genre", 1.0, 1),),
    )

    refreshed = await world.service.refresh_lookup(review.id)
    await world.service.run_lookup(review.id)

    tech = world.stored(review.id).tech
    assert refreshed.lookup_status == "pending"
    assert world.jobs.submitted == [review.id, review.id]
    assert (tech.label, tech.year, tech.tags) == ("Mine", 2020, ("drone",))
    assert world.stored(review.id).tech_auto is not None


async def test_refresh_conflicts_while_a_lookup_is_queued(world: World) -> None:
    review = await world.service.create("Artist", "Album")

    with pytest.raises(ConflictError):
        await world.service.refresh_lookup(review.id)


async def test_run_lookup_records_failure_and_reraises(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    world.lookup.error = RuntimeError("sources down")

    with pytest.raises(RuntimeError):
        await world.service.run_lookup(review.id)

    stored = world.stored(review.id)
    assert (stored.lookup_status, stored.lookup_error) == ("failed", "sources down")
    assert stored.tech_auto is None


async def test_run_lookup_failure_without_message_uses_type_name(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    world.lookup.error = TimeoutError()

    with pytest.raises(TimeoutError):
        await world.service.run_lookup(review.id)

    assert world.stored(review.id).lookup_error == "TimeoutError"


async def test_run_lookup_records_a_result_that_cannot_be_stored(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    review = await world.service.create("Artist", "Album")

    async def put(*_: object) -> None:
        raise RuntimeError("database down")

    monkeypatch.setattr(MemoryDossiers, "put", put)

    with pytest.raises(RuntimeError, match="database down"):
        await world.service.run_lookup(review.id)

    stored = world.stored(review.id)
    assert (stored.lookup_status, stored.lookup_error) == ("failed", NOT_STORED)


async def test_run_lookup_of_deleted_review_does_nothing(world: World) -> None:
    await world.service.run_lookup("missing")

    assert world.lookup.calls == []


async def test_run_lookup_ignores_review_deleted_meanwhile(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    service = world.service

    class DeletingLookup(FakeLookup):
        @override
        async def lookup(self, artist: str, album: str, **hints: Any) -> LookupResult:
            await service.delete(review.id)
            return await super().lookup(artist, album, **hints)

    world.service = ReviewService(
        unit_of_work=world.database.unit_of_work,
        lookup=DeletingLookup(),
        jobs=world.jobs,
        covers=world.covers,
        clock=world.clock,
    )
    await world.service.run_lookup(review.id)

    assert world.database.tables.reviews == {}
    assert world.database.tables.dossiers == {}


async def test_failure_of_deleted_review_is_not_recorded(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    service = world.service

    class FailingLookup(FakeLookup):
        @override
        async def lookup(self, artist: str, album: str, **hints: Any) -> LookupResult:
            await service.delete(review.id)
            raise RuntimeError("gone")

    failing = ReviewService(
        unit_of_work=world.database.unit_of_work,
        lookup=FailingLookup(),
        jobs=world.jobs,
        covers=world.covers,
        clock=world.clock,
    )
    with pytest.raises(RuntimeError):
        await failing.run_lookup(review.id)

    assert world.database.tables.reviews == {}


async def test_recover_lookups_fails_running_and_requeues_pending(world: World) -> None:
    running = await world.service.create("Running", "Album")
    pending = await world.service.create("Pending", "Album")
    done = await world.service.create("Done", "Album")
    tables = world.database.tables
    tables.reviews[running.id] = replace(running, lookup_status="running")
    tables.reviews[done.id] = replace(done, lookup_status="done")
    world.jobs.submitted.clear()

    await world.service.recover_lookups()

    assert (world.stored(running.id).lookup_status, world.stored(running.id).lookup_error) == (
        "failed",
        INTERRUPTED,
    )
    assert world.jobs.submitted == [pending.id]


async def test_dossier_and_suggestions_before_lookup(world: World) -> None:
    review = await world.service.create("Artist", "Album")

    assert await world.service.tag_suggestions(review.id) == ()
    with pytest.raises(NotFoundError, match="no dossier"):
        await world.service.get_dossier(review.id)
    with pytest.raises(ReviewNotFoundError):
        await world.service.get_dossier("missing")


async def test_reset_tech_field(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    with pytest.raises(ConflictError):
        await world.service.reset_tech_field(review.id, "label")

    await world.service.run_lookup(review.id)
    await world.service.update(
        review.id,
        ReviewChanges(tech=replace(world.stored(review.id).tech, label="Mine", tags=())),
    )
    world.clock.advance()
    reset = await world.service.reset_tech_field(review.id, "label")

    assert reset.tech.label == "Mental Experience"
    assert reset.tech.tags == ()
    assert reset.updated_at == world.clock.now()


async def test_upload_cover_selects_the_first_one(world: World) -> None:
    review = await world.service.create("Artist", "Album")

    first = await world.service.upload_cover(review.id, b"IMG", "some/dir/" + "x" * 80 + ".png")
    second = await world.service.upload_cover(review.id, b"IMG", "")

    assert first.source == "x" * 64
    assert second.source is None
    assert first.source_format == "PNG"
    assert (first.origin, first.width, first.height, first.has_thumbnail) == (
        "upload",
        1200,
        1000,
        True,
    )
    assert [c.id for c in await world.service.list_covers(review.id)] == [first.id, second.id]
    assert (first.position, second.position) == (0, 1)
    assert world.stored(review.id).cover_id == first.id


async def test_upload_invalid_image_stores_nothing(world: World) -> None:
    review = await world.service.create("Artist", "Album")

    with pytest.raises(InvalidImageError):
        await world.service.upload_cover(review.id, b"text", "a.txt")

    assert world.database.tables.covers == {}


async def test_upload_to_missing_review(world: World) -> None:
    with pytest.raises(ReviewNotFoundError):
        await world.service.upload_cover("missing", b"IMG", "a.png")


async def test_upload_removes_files_when_review_vanishes(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    service = world.service
    covers = world.covers

    class DeletingStore(FakeCoverStore):
        @override
        async def save(self, review_id: str, cover_id: str, data: bytes) -> StoredImage:
            stored = await covers.save(review_id, cover_id, data)
            await service.delete(review_id)
            return stored

    racing = ReviewService(
        unit_of_work=world.database.unit_of_work,
        lookup=world.lookup,
        jobs=world.jobs,
        covers=DeletingStore(files=covers.files),
        clock=world.clock,
    )

    with pytest.raises(ReviewNotFoundError):
        await racing.upload_cover(review.id, b"IMG", "a.png")


async def test_cover_file(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    cover = await world.service.upload_cover(review.id, b"IMG", "a.png")
    world.database.tables.covers["bare"] = replace(cover, id="bare", thumbnail_path=None)

    assert await world.service.cover_file(cover.id) == Path("/covers") / cover.path
    assert await world.service.cover_file(cover.id, thumbnail=True) == Path("/covers") / str(
        cover.thumbnail_path,
    )
    with pytest.raises(NotFoundError, match="thumbnail"):
        await world.service.cover_file("bare", thumbnail=True)
    with pytest.raises(CoverNotFoundError):
        await world.service.cover_file("missing")


async def test_update_rejects_an_invalid_body(world: World) -> None:
    review = await world.service.create("A", "B")
    body: dict[str, object] = {"type": "doc", "content": [{"type": "heading"}]}

    with pytest.raises(InvalidInputError, match="Invalid body"):
        await world.service.update(review.id, ReviewChanges(body=body))

    assert world.stored(review.id).body is None


async def test_slug_follows_artist_and_title_until_publication(world: World) -> None:
    first = await world.service.create("GB", "Herzsprung")
    second = await world.service.create("Other", "Record")

    renamed = await world.service.update(
        second.id,
        ReviewChanges(tech=replace(second.tech, artist="GB", title="Herzsprung")),
    )
    kept = await world.service.update(second.id, ReviewChanges(post_mode="text"))
    world.database.tables.reviews[first.id] = replace(world.stored(first.id), status="published")
    published = await world.service.update(
        first.id,
        ReviewChanges(tech=replace(first.tech, title="Renamed")),
    )

    assert first.slug == "gb-herzsprung"
    assert second.slug == "other-record"
    assert renamed.slug == kept.slug == "gb-herzsprung-2"
    assert published.slug == "gb-herzsprung"


async def test_lookup_renames_the_slug_of_a_draft(world: World) -> None:
    review = await world.service.create("daniel crommie", "animosity")
    world.lookup.result = lookup_result(artist="Daniel Crommie", title="Animosity (Remaster)")

    await world.service.run_lookup(review.id)

    assert world.stored(review.id).slug == "daniel-crommie-animosity-remaster"


async def test_archive_slug_is_fixed_and_its_lookup_is_importer_only(world: World) -> None:
    review = await world.service.create("Artist", "Album")
    archived = replace(
        review,
        status="archive",
        slug="archive-kept",
        tech=replace(review.tech, title="Changed"),
    )
    world.database.tables.reviews[review.id] = archived

    updated = await world.service.update(
        review.id,
        ReviewChanges(tech=replace(review.tech, title="Renamed")),
    )

    assert updated.slug == "archive-kept"
    with pytest.raises(ConflictError, match="importer"):
        await world.service.refresh_lookup(review.id)
    await world.service.run_lookup(review.id)
    assert world.lookup.hints == []
