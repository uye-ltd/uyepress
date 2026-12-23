from dataclasses import dataclass, replace
from datetime import timedelta
from pathlib import Path

import pytest
from structlog.testing import capture_logs

from app.services.channels import ChannelNotFoundError
from app.services.covers import Cover
from app.services.errors import ConflictError, InvalidInputError
from app.services.publications import Channel, Publication
from app.services.publishing import INTERRUPTED_SEND, PublishBlockedError, PublishingService
from app.services.render import Entity
from app.services.reviews import CoverNotFoundError, Review, ReviewNotFoundError
from app.services.techpart import initial_tech
from app.services.telegram import TelegramNotConfiguredError, TelegramRequestError
from tests.fakes import (
    START,
    FakeClock,
    FakeCoverStore,
    FakeTelegramGateway,
    MemoryDatabase,
    MemoryUnitOfWork,
)

BODY: dict[str, object] = {
    "type": "doc",
    "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Hi"}]}],
}
GRACE = timedelta(minutes=15)


@dataclass
class World:
    database: MemoryDatabase
    gateway: FakeTelegramGateway
    clock: FakeClock
    service: PublishingService

    def review(self, review_id: str = "r1") -> Review:
        return self.database.tables.reviews[review_id]

    def publications(self) -> list[Publication]:
        return list(self.database.tables.publications.values())

    def add_cover(self, cover_id: str, public_url: str | None = None) -> None:
        self.database.tables.covers[cover_id] = Cover(
            id=cover_id,
            review_id="r1",
            origin="upload",
            source=None,
            public_url=public_url,
            path=f"r1/{cover_id}.jpg",
            thumbnail_path=None,
            width=1000,
            height=1000,
            position=0,
        )

    def edit(self, **changes: object) -> None:
        self.database.tables.reviews["r1"] = replace(self.review(), **changes)  # type: ignore[arg-type]


def make_world(gateway: FakeTelegramGateway | None) -> World:
    database, clock = MemoryDatabase(), FakeClock()
    real = gateway or FakeTelegramGateway()
    service = PublishingService(
        unit_of_work=database.unit_of_work,
        gateway=gateway,
        covers=FakeCoverStore(),
        clock=clock,
        missed_grace=GRACE,
    )
    world = World(database, real, clock, service)
    world.add_cover("c1")
    database.tables.reviews["r1"] = Review(
        id="r1",
        slug="a-b",
        artist_query="A",
        album_query="B",
        status="draft",
        post_mode="caption",
        body=BODY,
        tech=initial_tech("A", "B"),
        tech_auto=None,
        cover_id="c1",
        lookup_status="done",
        lookup_error=None,
        created_at=START,
        updated_at=START,
    )
    for channel_id, chat_id in (("ch", "@uyepress"), ("test", "-1001234")):
        database.tables.channels[channel_id] = Channel(
            id=channel_id,
            title=channel_id.upper(),
            chat_id=chat_id,
            is_test=channel_id == "test",
            position=0,
            created_at=START,
        )
    return world


@pytest.fixture
def world() -> World:
    return make_world(FakeTelegramGateway())


async def test_preview_renders_unsaved_values(world: World) -> None:
    post = await world.service.preview(BODY, initial_tech(" A ", "B"), "text", "c1")

    assert post.text == "Hi\n\nA\nB"
    assert [problem.code for problem in post.problems] == ["no_public_cover_url"]
    assert (await world.service.preview(None, initial_tech("A", "B"), "caption", None)).problems


async def test_preview_rejects_unknown_cover_and_invalid_body(world: World) -> None:
    with pytest.raises(CoverNotFoundError):
        await world.service.preview(BODY, initial_tech("A", "B"), "caption", "missing")
    with pytest.raises(InvalidInputError):
        await world.service.preview({"type": "x"}, initial_tech("A", "B"), "caption", None)


async def test_render_stored_review(world: World) -> None:
    assert (await world.service.render("r1")).text == "Hi\n\nA\nB"
    with pytest.raises(ReviewNotFoundError):
        await world.service.render("missing")


async def test_publish_sends_a_photo_and_records_it(world: World) -> None:
    review = await world.service.publish("r1", "ch", silent=True)

    name, call = world.gateway.calls[0]
    assert name == "send_photo"
    assert call == {
        "chat_id": "@uyepress",
        "photo": Path("/covers/r1/c1.jpg"),
        "text": "Hi\n\nA\nB",
        "entities": (Entity("code", 4, 3),),
        "silent": True,
    }
    assert review.status == "published"
    publication = review.publication
    assert publication is not None
    assert (publication.message_id, publication.silent, publication.cover_id) == (101, True, "c1")
    assert (publication.channel_title, publication.published_at) == ("CH", START)
    assert publication.message_url == "https://t.me/uyepress/101"


async def test_publish_text_mode_uses_the_public_cover_url(world: World) -> None:
    world.add_cover("c1", "https://img.test/c1.jpg")
    world.edit(post_mode="text")

    review = await world.service.publish("r1", "test", silent=False)

    name, call = world.gateway.calls[0]
    assert name == "send_text"
    assert call["preview_url"] == "https://img.test/c1.jpg"
    assert review.publication is not None
    assert review.publication.message_url == "https://t.me/c/1234/101"


async def test_publish_refuses_problems_published_reviews_and_unknown_channels(
    world: World,
) -> None:
    world.edit(cover_id=None, body=None)
    with pytest.raises(PublishBlockedError) as blocked:
        await world.service.publish("r1", "ch", silent=False)
    assert [problem.code for problem in blocked.value.problems] == ["no_cover"]

    world.edit(cover_id="c1", body=BODY)
    with pytest.raises(ChannelNotFoundError):
        await world.service.publish("r1", "missing", silent=False)

    await world.service.publish("r1", "ch", silent=False)
    with pytest.raises(ConflictError, match="update the post"):
        await world.service.publish("r1", "ch", silent=False)
    assert world.gateway.names == ["send_photo"]


async def test_publish_failure_changes_nothing(world: World) -> None:
    world.gateway.error = TelegramRequestError("chat not found")

    with pytest.raises(TelegramRequestError):
        await world.service.publish("r1", "ch", silent=False)

    assert world.review().status == "draft"
    assert world.publications() == []


async def test_without_a_gateway_sending_is_unavailable() -> None:
    world = make_world(None)

    for call in (
        world.service.publish("r1", "ch", silent=False),
        world.service.test_send("r1", "ch"),
        world.service.update_post("r1"),
        world.service.schedule("r1", "ch", START + GRACE, silent=False),
    ):
        with pytest.raises(TelegramNotConfiguredError):
            await call
    assert (await world.service.render("r1")).text


async def test_test_send_records_a_test_without_changing_status(world: World) -> None:
    world.edit(status="published")

    publication = await world.service.test_send("r1", "test")

    assert (publication.kind, publication.message_id, publication.chat_id) == (
        "test",
        101,
        "-1001234",
    )
    assert publication.message_url == "https://t.me/c/1234/101"
    assert world.review().status == "published"
    assert world.publications() == [publication]


async def test_update_post_edits_the_caption_or_replaces_the_photo(world: World) -> None:
    await world.service.publish("r1", "ch", silent=False)
    world.clock.advance()

    review = await world.service.update_post("r1")
    world.add_cover("c2")
    world.edit(cover_id="c2")
    await world.service.update_post("r1")

    assert world.gateway.names == ["send_photo", "edit_caption", "edit_photo"]
    assert world.gateway.calls[2][1]["photo"] == Path("/covers/r1/c2.jpg")
    assert review.publication is not None
    assert review.publication.edited_at == START + timedelta(minutes=1)
    assert world.publications()[0].cover_id == "c2"


async def test_update_post_edits_text(world: World) -> None:
    world.add_cover("c1", "https://img.test/c1.jpg")
    world.edit(post_mode="text")
    await world.service.publish("r1", "ch", silent=False)

    await world.service.update_post("r1")

    assert world.gateway.calls[1] == (
        "edit_text",
        {
            "chat_id": "@uyepress",
            "message_id": 101,
            "text": "Hi\n\nA\nB",
            "preview_url": "https://img.test/c1.jpg",
        },
    )


async def test_update_post_refusals(world: World) -> None:
    with pytest.raises(ConflictError, match="not published"):
        await world.service.update_post("r1")

    await world.service.publish("r1", "ch", silent=False)
    world.edit(post_mode="text")
    with pytest.raises(ConflictError, match="published as caption"):
        await world.service.update_post("r1")

    world.edit(post_mode="caption", body=None, tech=initial_tech("", ""))
    with pytest.raises(PublishBlockedError):
        await world.service.update_post("r1")

    del world.database.tables.channels["ch"]
    with pytest.raises(ConflictError, match="deleted"):
        await world.service.update_post("r1")


async def test_schedule_and_unschedule(world: World) -> None:
    at = START + timedelta(hours=1)

    review = await world.service.schedule("r1", "ch", at, silent=True)
    moved = await world.service.schedule("r1", "test", at + timedelta(hours=1), silent=False)

    assert review.status == moved.status == "scheduled"
    assert review.publication is not None
    assert review.publication.scheduled_at == at
    assert len(world.publications()) == 1
    assert world.publications()[0].channel_id == "test"
    assert world.gateway.calls == []

    draft = await world.service.unschedule("r1")
    assert (draft.status, draft.publication, world.publications()) == ("draft", None, [])
    with pytest.raises(ConflictError, match="not scheduled"):
        await world.service.unschedule("r1")


async def test_schedule_validation(world: World) -> None:
    with pytest.raises(InvalidInputError, match="time zone"):
        await world.service.schedule("r1", "ch", START.replace(tzinfo=None), silent=False)
    with pytest.raises(InvalidInputError, match="future"):
        await world.service.schedule("r1", "ch", START, silent=False)

    world.edit(body=None, tech=initial_tech("", ""))
    with pytest.raises(PublishBlockedError):
        await world.service.schedule("r1", "ch", START + GRACE, silent=False)

    world.edit(status="published")
    with pytest.raises(ConflictError):
        await world.service.schedule("r1", "ch", START + GRACE, silent=False)


async def test_run_due_publishes_due_reviews_once(world: World) -> None:
    await world.service.schedule("r1", "ch", START + timedelta(minutes=5), silent=True)

    assert await world.service.run_due() == []
    world.clock.advance(5 * 60)
    outcomes = await world.service.run_due()
    again = await world.service.run_due()

    assert [(item.review_id, item.status) for item in outcomes] == [("r1", "published")]
    assert again == []
    assert world.gateway.names == ["send_photo"]
    assert world.gateway.calls[0][1]["silent"] is True
    publication = world.publications()[0]
    assert publication.claimed_at == START + timedelta(minutes=5)
    assert publication.published_at == START + timedelta(minutes=5)
    assert world.review().status == "published"


@pytest.mark.parametrize(
    ("late", "status"), [(GRACE, "published"), (GRACE + timedelta(seconds=1), "missed")]
)
async def test_grace_boundary(world: World, late: timedelta, status: str) -> None:
    await world.service.schedule("r1", "ch", START + timedelta(minutes=1), silent=False)
    world.clock.current = START + timedelta(minutes=1) + late

    [outcome] = await world.service.run_due()

    assert outcome.status == status == world.review().status
    if status == "missed":
        assert outcome.error is not None
        assert "not running" in outcome.error
        assert world.publications()[0].error == outcome.error
        assert world.gateway.calls == []


async def test_failed_scheduled_send_is_missed_and_can_be_published_now(world: World) -> None:
    await world.service.schedule("r1", "ch", START + timedelta(minutes=1), silent=False)
    world.clock.advance()
    world.gateway.error = TelegramRequestError("Telegram rejected the request: chat not found")

    [outcome] = await world.service.run_due()

    assert (outcome.status, outcome.error) == (
        "missed",
        "Telegram rejected the request: chat not found",
    )
    assert world.review().status == "missed"
    assert world.publications()[0].claimed_at is not None

    review = await world.service.publish("r1", "ch", silent=False)
    assert review.status == "published"
    assert review.publication is not None
    assert review.publication.error is None
    assert len(world.publications()) == 1


async def test_scheduled_send_without_channel_or_gateway_is_missed() -> None:
    world = make_world(None)
    world.database.tables.reviews["r1"] = replace(world.review(), status="scheduled")
    world.database.tables.publications["p1"] = Publication(
        id="p1",
        review_id="r1",
        channel_id=None,
        kind="channel",
        mode="caption",
        silent=False,
        created_at=START,
        scheduled_at=START,
    )

    [outcome] = await world.service.run_due()

    assert outcome.error == TelegramNotConfiguredError().args[0]


async def test_claimed_publication_is_not_sent_again(world: World) -> None:
    await world.service.schedule("r1", "ch", START + timedelta(minutes=1), silent=False)
    [publication] = world.publications()
    world.database.tables.publications[publication.id] = replace(publication, claimed_at=START)
    world.clock.advance()

    assert await world.service.run_due() == []

    await world.service.recover_publications()
    assert world.review().status == "missed"
    assert world.publications()[0].error == INTERRUPTED_SEND
    assert world.gateway.calls == []


async def test_claim_lost_to_another_sender_skips(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    await world.service.schedule("r1", "ch", START + timedelta(minutes=1), silent=False)
    world.clock.advance()

    async def lost(self: object, publication_id: str, now: object) -> bool:
        return False

    monkeypatch.setattr("tests.fakes.MemoryPublications.claim", lost)

    assert await world.service.run_due() == []
    assert world.gateway.calls == []


class FlakyDatabase:
    """Fails chosen commits: `failures` holds one entry per commit, True to fail it."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch, *, stored: bool = False) -> None:
        self.failures: list[bool] = []
        commit = MemoryUnitOfWork.commit

        async def flaky(uow: MemoryUnitOfWork) -> None:
            failed = bool(self.failures) and self.failures.pop(0)
            if stored or not failed:
                await commit(uow)
            if failed:
                raise ConnectionError("database is down")

        monkeypatch.setattr(MemoryUnitOfWork, "commit", flaky)


async def schedule_two(world: World) -> None:
    world.database.tables.reviews["r2"] = replace(world.review(), id="r2", slug="a-c")
    await world.service.schedule("r1", "ch", START + timedelta(minutes=1), silent=False)
    await world.service.schedule("r2", "ch", START + timedelta(minutes=2), silent=False)
    world.clock.advance(2 * 60)


async def test_unrecorded_scheduled_send_is_missed_and_the_next_post_is_sent(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    await schedule_two(world)
    FlakyDatabase(monkeypatch).failures = [False, True]

    with capture_logs() as logs:
        outcomes = await world.service.run_due()

    assert [(item.review_id, item.status, item.error) for item in outcomes] == [
        ("r1", "missed", INTERRUPTED_SEND),
        ("r2", "published", None),
    ]
    assert (world.review("r1").status, world.review("r2").status) == ("missed", "published")
    [log] = logs
    assert (log["event"], log["review_id"], log["message_id"]) == (
        "sent_post_not_recorded",
        "r1",
        101,
    )
    assert await world.service.run_due() == []
    assert world.gateway.names == ["send_photo", "send_photo"]


async def test_unsettled_publication_is_retried_until_it_is_missed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    await schedule_two(world)
    world.database.tables.publications = {
        key: replace(item, scheduled_at=world.clock.now() + timedelta(minutes=1))
        if item.review_id == "r2"
        else item
        for key, item in world.database.tables.publications.items()
    }
    flaky = FlakyDatabase(monkeypatch)

    flaky.failures = [False, True, True]
    assert await world.service.run_due() == []
    assert world.review("r1").status == "scheduled"

    world.clock.advance()
    flaky.failures = [True]
    assert [item.review_id for item in await world.service.run_due()] == ["r2"]
    assert world.review("r1").status == "scheduled"

    [outcome] = await world.service.run_due()
    assert (outcome.review_id, outcome.status, outcome.error) == ("r1", "missed", INTERRUPTED_SEND)
    assert world.review("r1").status == "missed"
    assert await world.service.run_due() == []
    assert len(world.gateway.calls) == 2


async def test_failed_send_that_cannot_be_marked_keeps_its_message(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    await schedule_two(world)
    world.gateway.error = TelegramRequestError("chat not found")
    FlakyDatabase(monkeypatch).failures = [False, True]

    assert [item.review_id for item in await world.service.run_due()] == ["r2"]
    [outcome] = await world.service.run_due()

    assert (outcome.review_id, outcome.error) == ("r1", "chat not found")


async def test_unsettled_publication_leaves_a_rescheduled_post_alone(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    await world.service.schedule("r1", "ch", START + timedelta(minutes=1), silent=False)
    world.clock.advance()
    world.gateway.error = TelegramRequestError("chat not found")
    FlakyDatabase(monkeypatch).failures = [False, True]
    assert await world.service.run_due() == []

    await world.service.schedule("r1", "ch", START + GRACE, silent=False)

    assert await world.service.run_due() == []
    assert world.review().status == "scheduled"
    assert world.publications()[0].error is None


@pytest.mark.parametrize("stored", [False, True])
async def test_failed_claim_is_sent_later_or_missed_when_stored(
    world: World, monkeypatch: pytest.MonkeyPatch, *, stored: bool
) -> None:
    await schedule_two(world)
    FlakyDatabase(monkeypatch, stored=stored).failures = [True]

    first = await world.service.run_due()
    second = await world.service.run_due()

    statuses = [(item.review_id, item.status) for item in first + second]
    if stored:
        assert statuses == [("r1", "missed"), ("r2", "published")]
    else:
        assert statuses == [("r2", "published"), ("r1", "published")]


async def test_record_that_was_stored_but_raised_stays_published(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    await world.service.schedule("r1", "ch", START + timedelta(minutes=1), silent=False)
    world.clock.advance()
    FlakyDatabase(monkeypatch, stored=True).failures = [False, True]

    assert await world.service.run_due() == []

    assert world.review().status == "published"
    assert world.publications()[0].error is None


async def test_unrecorded_manual_publish_is_a_conflict(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    FlakyDatabase(monkeypatch).failures = [True]

    with capture_logs() as logs, pytest.raises(ConflictError, match="Interrupted") as raised:
        await world.service.publish("r1", "ch", silent=False)

    assert isinstance(raised.value.__cause__, ConnectionError)
    assert (logs[0]["review_id"], logs[0]["message_id"]) == ("r1", 101)
    assert world.review().status == "draft"


async def test_unrecorded_manual_publish_of_a_scheduled_review_is_not_sent_again(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    await world.service.schedule("r1", "ch", START + timedelta(minutes=1), silent=False)
    flaky = FlakyDatabase(monkeypatch)
    flaky.failures = [True, True]
    with pytest.raises(ConflictError, match="Interrupted"):
        await world.service.publish("r1", "ch", silent=False)
    world.clock.advance()

    flaky.failures = [True]
    assert await world.service.run_due() == []
    [outcome] = await world.service.run_due()

    assert (outcome.status, outcome.error) == ("missed", INTERRUPTED_SEND)
    assert world.gateway.names == ["send_photo"]


async def test_unschedule_of_unknown_review(world: World) -> None:
    with pytest.raises(ReviewNotFoundError):
        await world.service.unschedule("missing")


async def test_posts_link_to_the_public_page(world: World) -> None:
    service = PublishingService(
        unit_of_work=world.database.unit_of_work,
        gateway=world.gateway,
        covers=FakeCoverStore(),
        clock=world.clock,
        missed_grace=GRACE,
        site_url="https://press.uye.rocks",
    )
    review = world.database.tables.reviews["r1"]

    rendered = await service.render("r1")
    preview = await service.preview(review.body, review.tech, "caption", "c1", "r1")
    plain = await service.preview(review.body, review.tech, "caption", None)
    await service.publish("r1", "ch", silent=False)

    assert rendered.text.endswith("uyepress")
    assert rendered.entities[-1].url == "https://press.uye.rocks/reviews/a-b"
    assert preview == rendered
    assert not plain.text.endswith("uyepress")
    assert world.gateway.calls[-1][1]["text"] == rendered.text
    with pytest.raises(ReviewNotFoundError):
        await service.preview(review.body, review.tech, "caption", None, "missing")
