from collections.abc import AsyncIterator
from dataclasses import replace
from datetime import timedelta
from pathlib import Path

import pytest

from app.infra.db import Database
from app.infra.repositories import (
    SqlReviewUnitOfWork,
    suggestion_from_json,
    tech_from_json,
    tech_to_json,
)
from app.services.covers import Cover
from app.services.lookup import StoredDossier, TagSuggestion
from app.services.reviews import Review
from app.services.techpart import LINK_SERVICES, LinkSlot, TechPart, initial_tech
from tests.fakes import START


@pytest.fixture
async def database(tmp_path: Path) -> AsyncIterator[Database]:
    database = Database(tmp_path / "uyepress.db")
    await database.open()
    yield database
    await database.close()


def unit(database: Database) -> SqlReviewUnitOfWork:
    return SqlReviewUnitOfWork(database.sessions)


def make_review(review_id: str, artist: str = "Artist", **changes: object) -> Review:
    review = Review(
        id=review_id,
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
    review = make_review("r1", body={"type": "doc", "content": []}, tech=tech, tech_auto=tech)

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
                tech=replace(initial_tech("New", "Album"), artist="", title="Canonical"),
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
    assert [s.id for s in published] == ["old"]
    assert everything[0].updated_at == START + timedelta(hours=1)
    assert pending == ["new"]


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
