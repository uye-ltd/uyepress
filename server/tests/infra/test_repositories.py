import asyncio
from dataclasses import replace
from datetime import timedelta

import pytest

from app.infra import models
from app.infra.db import Database
from app.infra.repositories import (
    SqlReviewUnitOfWork,
    suggestion_from_json,
    tech_from_json,
    tech_to_json,
)
from app.services.covers import Cover
from app.services.lookup import StoredDossier, TagSuggestion
from app.services.publications import Channel, Publication
from app.services.reviews import Review
from app.services.techpart import LINK_SERVICES, ExtraLink, LinkSlot, TechPart, initial_tech
from tests.fakes import START


def unit(database: Database) -> SqlReviewUnitOfWork:
    return SqlReviewUnitOfWork(database.sessions)


def make_review(review_id: str, artist: str = "Artist", **changes: object) -> Review:
    review = Review(
        id=review_id,
        slug=f"slug-{review_id}",
        artist_query=artist,
        album_query="Album",
        status="draft",
        post_mode="caption",
        body=None,
        tech=initial_tech(artist, "Album"),
        tech_auto=None,
        cover_id=None,
        lookup_status="pending",
        lookup_error=None,
        created_at=START,
        updated_at=START,
    )
    return replace(review, **changes)  # type: ignore[arg-type]


def make_cover(cover_id: str, review_id: str, position: int) -> Cover:
    return Cover(
        id=cover_id,
        review_id=review_id,
        origin="upload",
        source="a.png",
        public_url=None,
        path=f"{review_id}/{cover_id}.jpg",
        thumbnail_path=None,
        width=100,
        height=100,
        position=position,
        source_format="WEBP",
    )


async def test_review_round_trip_and_update(database: Database) -> None:
    tech = TechPart(
        artist="Artist",
        title="Album",
        year=1999,
        label="Label",
        tags=("ambient",),
        links=tuple(LinkSlot(s, f"https://{s}", enabled=s != "yandex") for s in LINK_SERVICES),
    )
    review = make_review(
        "r1",
        body={"type": "doc", "content": []},
        tech=tech,
        tech_auto=tech,
        year_query=1999,
        label_query="Label",
    )

    async with unit(database) as uow:
        await uow.reviews.add(review)
        await uow.commit()
    async with unit(database) as uow:
        loaded = await uow.reviews.get("r1")
        changed = replace(review, lookup_status="failed", lookup_error="x", tech_auto=None)
        await uow.reviews.save(changed)
        await uow.commit()
    async with unit(database) as uow:
        reloaded = await uow.reviews.get("r1")

    assert loaded == review
    assert (loaded.year_query, loaded.label_query) == (1999, "Label")
    assert reloaded == changed
    with pytest.raises(LookupError):
        async with unit(database) as uow:
            await uow.reviews.save(make_review("missing"))


async def test_uncommitted_work_is_discarded(database: Database) -> None:
    async with unit(database) as uow:
        await uow.reviews.add(make_review("r1"))
        await uow.rollback()
    async with unit(database) as uow:
        await uow.reviews.add(make_review("r2"))

    async with unit(database) as uow:
        assert await uow.reviews.get("r1") is None
        assert await uow.reviews.get("r2") is None


async def test_summaries_and_lookup_status_queries(database: Database) -> None:
    async with unit(database) as uow:
        await uow.reviews.add(make_review("old", "Old", status="published", lookup_status="done"))
        await uow.reviews.add(
            make_review(
                "new",
                "New",
                updated_at=START + timedelta(hours=1),
                tech=replace(
                    initial_tech("New", "Album"),
                    artist="",
                    title="Canonical",
                    year=1988,
                    label="New Weave",
                ),
            ),
        )
        await uow.commit()

    async with unit(database) as uow:
        everything = await uow.reviews.summaries()
        published = await uow.reviews.summaries("published")
        pending = await uow.reviews.ids_with_lookup_status("pending")

    assert [(s.id, s.artist, s.album) for s in everything] == [
        ("new", "New", "Canonical"),
        ("old", "Old", "Album"),
    ]
    assert [(s.year, s.label) for s in everything] == [(1988, "New Weave"), (None, None)]
    assert [s.id for s in published] == ["old"]
    assert everything[0].updated_at == START + timedelta(hours=1)
    assert pending == ["new"]


async def test_summaries_tolerate_partial_tech_json(database: Database) -> None:
    async with database.sessions() as session:
        row = models.Review(id="r1", slug="r1", artist_query="Artist", album_query="Album")
        row.tech = {"year": "1999", "label": 5}
        row.updated_at = START
        row.created_at = START
        session.add(row)
        await session.commit()

    async with unit(database) as uow:
        (summary,) = await uow.reviews.summaries()

    assert (summary.artist, summary.year, summary.label) == ("Artist", None, None)


async def test_dossier_put_replaces(database: Database) -> None:
    suggestion = TagSuggestion("Dungeon Synth", "dungeon_synth", "genre", 0.5, 2)
    first = StoredDossier({"a": 1}, "0.3.0", START, (suggestion,))
    second = StoredDossier({"b": 2}, "0.3.1", START + timedelta(days=1))

    async with unit(database) as uow:
        await uow.reviews.add(make_review("r1"))
        assert await uow.dossiers.get("r1") is None
        await uow.dossiers.put("r1", first)
        await uow.commit()
    async with unit(database) as uow:
        loaded = await uow.dossiers.get("r1")
        await uow.dossiers.put("r1", second)
        await uow.commit()
    async with unit(database) as uow:
        replaced = await uow.dossiers.get("r1")

    assert loaded == first
    assert replaced == second


async def test_covers_and_cascading_delete(database: Database) -> None:
    async with unit(database) as uow:
        await uow.reviews.add(make_review("r1"))
        await uow.covers.add(make_cover("c2", "r1", 1))
        await uow.covers.add(make_cover("c1", "r1", 0))
        await uow.reviews.save(make_review("r1", cover_id="c1"))
        await uow.dossiers.put("r1", StoredDossier({}, "0.3.0", START))
        await uow.commit()

    async with unit(database) as uow:
        listed = await uow.covers.for_review("r1")
        cover = await uow.covers.get("c1")
        deleted = await uow.reviews.delete("r1")
        await uow.commit()
    async with unit(database) as uow:
        assert await uow.reviews.delete("r1") is False
        assert await uow.covers.get("c1") is None
        assert await uow.dossiers.get("r1") is None

    assert [c.id for c in listed] == ["c1", "c2"]
    assert cover == make_cover("c1", "r1", 0)
    assert deleted is True


def test_tech_json_tolerates_partial_data() -> None:
    tech = tech_from_json(
        {
            "artist": "A",
            "year": "1999",
            "tags": ["x", 3],
            "links": [{"service": "spotify", "url": "https://s", "enabled": True}, "junk", {}],
        },
    )

    assert tech == TechPart(
        artist="A",
        title="",
        year=None,
        tags=("x",),
        links=tuple(
            LinkSlot(s, "https://s", enabled=True) if s == "spotify" else LinkSlot(s)
            for s in LINK_SERVICES
        ),
    )
    assert tech_from_json({"tags": "x", "links": None}).tags == ()
    assert tech_from_json(tech_to_json(tech)) == tech


def test_suggestion_json_tolerates_partial_data() -> None:
    assert suggestion_from_json({"weight": 1, "source_count": "2"}) == TagSuggestion(
        "",
        "",
        "",
        1.0,
        0,
    )


def make_channel(channel_id: str, position: int = 0) -> Channel:
    return Channel(
        id=channel_id,
        title=channel_id.title(),
        chat_id="@uyepress",
        is_test=False,
        position=position,
        created_at=START,
    )


def make_publication(publication_id: str, **changes: object) -> Publication:
    publication = Publication(
        id=publication_id,
        review_id="r1",
        channel_id="ch",
        kind="channel",
        mode="caption",
        silent=True,
        created_at=START,
    )
    return replace(publication, **changes)  # type: ignore[arg-type]


async def test_channels_round_trip(database: Database) -> None:
    async with unit(database) as uow:
        await uow.channels.add(make_channel("b", 1))
        await uow.channels.add(make_channel("a", 0))
        await uow.channels.save(replace(make_channel("b", 1), title="Renamed", is_test=True))
        await uow.commit()

    async with unit(database) as uow:
        listed = await uow.channels.list_all()
        assert [item.id for item in listed] == ["a", "b"]
        assert await uow.channels.get("b") == replace(
            make_channel("b", 1), title="Renamed", is_test=True
        )
        assert await uow.channels.get("missing") is None
        assert await uow.channels.delete("a")
        assert not await uow.channels.delete("a")
        with pytest.raises(LookupError):
            await uow.channels.save(make_channel("missing"))


async def test_publications_round_trip_with_review(database: Database) -> None:
    sent = make_publication(
        "p1",
        message_id=7,
        cover_id="c1",
        scheduled_at=START,
        claimed_at=START,
        published_at=START,
        edited_at=START + timedelta(minutes=1),
        error=None,
    )
    async with unit(database) as uow:
        await uow.reviews.add(make_review("r1", status="published"))
        await uow.channels.add(make_channel("ch"))
        await uow.publications.add(sent)
        await uow.publications.add(
            make_publication("t1", kind="test", created_at=START + timedelta(hours=1))
        )
        await uow.commit()

    async with unit(database) as uow:
        review = await uow.reviews.get("r1")
        assert review is not None
        assert review.publication == replace(sent, channel_title="Ch", chat_id="@uyepress")
        assert review.publication.message_url == "https://t.me/uyepress/7"
        await uow.channels.delete("ch")
        await uow.commit()

    async with unit(database) as uow:
        current = await uow.publications.current("r1")
        assert current is not None
        assert (current.channel_id, current.channel_title, current.message_url) == (
            None,
            None,
            None,
        )
        await uow.publications.delete("p1")
        await uow.publications.delete("p1")
        assert await uow.publications.current("r1") is None
        with pytest.raises(LookupError):
            await uow.publications.save(sent)


async def test_due_claim_and_interrupted(database: Database) -> None:
    async with unit(database) as uow:
        await uow.channels.add(make_channel("ch"))
        await uow.reviews.add(make_review("r1", status="scheduled"))
        await uow.reviews.add(make_review("r2", status="scheduled"))
        await uow.reviews.add(make_review("r3", status="draft"))
        await uow.publications.add(
            make_publication("p1", scheduled_at=START + timedelta(minutes=1))
        )
        await uow.publications.add(make_publication("p2", review_id="r2", scheduled_at=START))
        await uow.publications.add(make_publication("p3", review_id="r3", scheduled_at=START))
        await uow.commit()

    async with unit(database) as uow:
        due = await uow.publications.due(START + timedelta(minutes=1))
        assert [item.id for item in due] == ["p2", "p1"]
        assert [item.id for item in await uow.publications.due(START)] == ["p2"]
        assert await uow.publications.claim("p2", START)
        assert not await uow.publications.claim("p2", START)
        await uow.commit()

    async with unit(database) as uow:
        assert [item.id for item in await uow.publications.due(START)] == []
        [interrupted] = await uow.publications.interrupted()
        assert (interrupted.id, interrupted.claimed_at) == ("p2", START)
        await uow.publications.save(replace(interrupted, error="Missed"))
        await uow.commit()

    async with unit(database) as uow:
        assert await uow.publications.interrupted() == []


def test_extra_links_json_round_trip_and_tolerance() -> None:
    tech = TechPart(
        artist="A", title="B", extra_links=(ExtraLink("X", "https://x", enabled=False),)
    )

    assert tech_from_json(tech_to_json(tech)) == tech
    assert tech_from_json({"artist": "A"}).extra_links == ()
    assert tech_from_json({"extra_links": "junk"}).extra_links == ()
    assert tech_from_json(
        {
            "extra_links": [
                {"name": "ok", "url": "https://ok"},
                {"name": "no url"},
                {"url": "https://nameless"},
                {"name": 3, "url": "https://x"},
                "junk",
            ],
        },
    ).extra_links == (ExtraLink("ok", "https://ok"),)


async def test_choosing_a_slug_waits_for_the_other_transaction(database: Database) -> None:
    async with unit(database) as first, unit(database) as second:
        assert await first.reviews.taken_slugs("x") == set()
        waiting = asyncio.create_task(second.reviews.taken_slugs("x"))
        done, _ = await asyncio.wait({waiting}, timeout=0.2)
        assert not done

        await first.reviews.add(make_review("r1", slug="x"))
        await first.commit()

        assert await waiting == {"x"}
