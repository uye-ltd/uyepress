from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Final

import pytest
from sqlalchemy import event

from app.infra import models
from app.infra.db import Database
from app.infra.reader import SqlPublishedReviews
from app.services.reader import card_of, card_source
from tests.fakes import START

JANUARY: Final[datetime] = datetime(2017, 1, 1, tzinfo=UTC)
MARCH: Final[datetime] = datetime(2017, 3, 1, tzinfo=UTC)
JUNE: Final[datetime] = datetime(2017, 6, 1, tzinfo=UTC)


def review(name: str, status: str, **values: object) -> models.Review:
    return models.Review(
        id=name,
        slug=name,
        artist_query=f"{name} artist",
        album_query=f"{name} album",
        status=status,
        updated_at=START,
        **{
            "body": {"type": "doc"},
            "tech": {
                "artist": " Tech Artist ",
                "title": "Tech Title",
                "year": 1994,
                "label": " Mego ",
                "tags": ["ambient", 7, "dub"],
            },
        }
        | values,
    )


def cover(name: str, thumbnail_path: str | None) -> models.Cover:
    return models.Cover(
        id=f"{name}-cover",
        review_id=name,
        origin="upload",
        path=f"{name}.jpg",
        thumbnail_path=thumbnail_path,
        width=600,
        height=500,
    )


def publication(name: str, kind: str, sent: datetime, message_id: int) -> models.Publication:
    return models.Publication(
        review_id=name,
        channel_id="channel",
        kind=kind,
        mode="text",
        message_id=message_id,
        published_at=sent,
        created_at=sent,
    )


def post(vk_id: str, at: datetime | None, url: str = "") -> models.VkPost:
    return models.VkPost(vk_id=vk_id, post_url=url, published_at=at, body={"type": "doc"})


def playlist(number: int, updated_at: str | None) -> dict[str, object]:
    url = f"https://vk.com/music/playlist/{number}"
    return {"id": str(number), "url": url, "updated_at": updated_at}


@pytest.fixture
async def reviews(database: Database) -> SqlPublishedReviews:
    async with database.sessions() as session:
        session.add_all(
            [
                models.Channel(id="channel", title="Channel", chat_id="@channel"),
                review("published", "published"),
                review("unsent", "published", tech={"artist": " ", "year": "1994", "tags": "dub"}),
                review("draft", "draft"),
                review("posts", "archive"),
                review("playlist", "archive"),
                review("bare", "archive"),
            ]
        )
        await session.flush()

        session.add_all([cover("published", "small.jpg"), cover("posts", None)])
        await session.flush()
        for name in ("published", "posts"):
            row = await session.get_one(models.Review, name)
            row.cover_id = f"{name}-cover"

        session.add_all(
            [
                publication("published", "channel", JANUARY, 1),
                publication("published", "channel", MARCH, 2),
                publication("published", "test", JUNE, 3),
                publication("posts", "channel", JUNE, 4),
                models.ArchiveCard(
                    review_id="posts",
                    release_key="posts",
                    published_at=MARCH,
                    source_playlists=[playlist(1, "2018-01-01")],
                    posts=[post("-1_1", None), post("-1_3", MARCH), post("-1_2", MARCH, "x")],
                ),
                models.ArchiveCard(
                    review_id="playlist",
                    release_key="playlist",
                    published_at=JANUARY,
                    source_playlists=[playlist(2, "2017-02-01"), playlist(1, "2016-01-01")],
                ),
                models.ArchiveCard(review_id="bare", release_key="bare"),
            ]
        )
        await session.commit()
    return SqlPublishedReviews(database.sessions)


@pytest.fixture
def statements(database: Database) -> Iterator[list[str]]:
    seen: list[str] = []

    def record(*args: object) -> None:
        seen.append(str(args[2]))

    engine = database.engine.sync_engine
    event.listen(engine, "before_cursor_execute", record)
    yield seen
    event.remove(engine, "before_cursor_execute", record)


async def test_listed_cards_equal_the_cards_of_single_reviews(
    reviews: SqlPublishedReviews,
) -> None:
    cards = {source.slug: card_of(source) for source in await reviews.card_sources()}

    assert cards.keys() == {"published", "unsent", "posts", "playlist", "bare"}
    for slug, card in cards.items():
        entry = await reviews.find(slug)
        assert entry is not None
        assert card == card_of(card_source(entry))


async def test_cards_show_the_current_post_and_the_latest_source(
    reviews: SqlPublishedReviews,
) -> None:
    cards = {source.slug: card_of(source) for source in await reviews.card_sources()}

    published = cards["published"]
    assert (published.artist, published.title, published.label) == (
        "Tech Artist",
        "Tech Title",
        "Mego",
    )
    assert published.tags == ("ambient", "dub")
    assert published.message_url == "https://t.me/channel/2"
    assert published.published_at == MARCH
    assert published.cover is not None
    assert published.cover.has_thumbnail

    unsent = cards["unsent"]
    assert (unsent.artist, unsent.title) == ("unsent artist", "unsent album")
    assert (unsent.year, unsent.label, unsent.tags) == (None, None, ())
    assert unsent.published_at == START

    assert cards["posts"].vk_url == "https://vk.com/wall-1_3"
    assert cards["posts"].message_url is None
    assert cards["posts"].cover is not None
    assert not cards["posts"].cover.has_thumbnail
    assert cards["playlist"].vk_url == "https://vk.com/music/playlist/2"
    assert cards["bare"].vk_url is None
    assert cards["bare"].published_at is None


async def test_list_reads_no_bodies(
    reviews: SqlPublishedReviews,
    statements: list[str],
) -> None:
    await reviews.card_sources()

    assert len(statements) >= 3
    assert not [sql for sql in statements if "body" in sql or "tech_auto" in sql]
