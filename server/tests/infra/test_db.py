from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import StatementError
from sqlalchemy.ext.asyncio import create_async_engine

from app.infra.db import Database, SqlUnitOfWork, database_url
from app.infra.models import Channel, Cover, Dossier, Publication, Review
from app.services.unit_of_work import UnitOfWork


@pytest.fixture
async def database(tmp_path: Path) -> AsyncIterator[Database]:
    database = Database(tmp_path / "data" / "uyepress.db")
    await database.open()
    yield database
    await database.close()


async def add_review_with_children(database: Database) -> Review:
    async with database.unit_of_work() as uow:
        channel = Channel(title="Main", chat_id="@main")
        review = Review(artist_query="Daniel Crommie", album_query="Animosity")
        uow.session.add_all([channel, review])
        await uow.session.flush()
        cover = Cover(review_id=review.id, origin="upload", path="a.jpg", width=1200, height=1200)
        uow.session.add_all(
            [
                cover,
                Dossier(review_id=review.id, payload={"identity": {}}, deadwax_version="0.3.0"),
                Publication(
                    review_id=review.id, channel_id=channel.id, kind="test", mode="caption"
                ),
            ],
        )
        await uow.session.flush()
        review.cover_id = cover.id
        await uow.commit()
    return review


async def count(database: Database, table: str) -> int:
    async with database.engine.connect() as connection:
        return int((await connection.execute(text(f"SELECT count(*) FROM {table}"))).scalar_one())  # noqa: S608


async def test_open_creates_directory_and_applies_pragmas(database: Database) -> None:
    assert database.path.is_file()

    async with database.engine.connect() as connection:
        journal = (await connection.exec_driver_sql("PRAGMA journal_mode")).scalar_one()
        foreign_keys = (await connection.exec_driver_sql("PRAGMA foreign_keys")).scalar_one()
        busy = (await connection.exec_driver_sql("PRAGMA busy_timeout")).scalar_one()

    assert (journal, foreign_keys, busy) == ("wal", 1, 5000)
    assert await database.check() is True


async def test_closed_database_is_not_ready(tmp_path: Path) -> None:
    database = Database(tmp_path / "uyepress.db")

    assert await database.check() is False
    with pytest.raises(RuntimeError, match="not open"):
        _ = database.engine
    with pytest.raises(RuntimeError, match="not open"):
        _ = database.sessions

    await database.close()


async def test_check_reports_driver_failures(database: Database, tmp_path: Path) -> None:
    await database.engine.dispose()
    database._engine = create_async_engine(database_url(tmp_path / "missing" / "x.db"))

    assert await database.check() is False


async def test_unit_of_work_commits_and_rolls_back(database: Database) -> None:
    uow: UnitOfWork = database.unit_of_work()
    async with uow:
        assert isinstance(uow, SqlUnitOfWork)
        uow.session.add(Review(artist_query="Kept", album_query="A"))
        await uow.commit()

    async with database.unit_of_work() as discarded:
        discarded.session.add(Review(artist_query="Discarded", album_query="B"))
        await discarded.session.flush()

    async with database.unit_of_work() as rolled_back:
        rolled_back.session.add(Review(artist_query="Rolled back", album_query="C"))
        await rolled_back.session.flush()
        await rolled_back.rollback()

    async with database.unit_of_work() as reader:
        names = (await reader.session.scalars(select(Review.artist_query))).all()

    assert names == ["Kept"]
    with pytest.raises(RuntimeError, match="not active"):
        _ = reader.session


async def test_defaults_and_utc_timestamps(database: Database) -> None:
    review = await add_review_with_children(database)
    moscow = timezone(timedelta(hours=3))

    async with database.unit_of_work() as uow:
        stored = await uow.session.get_one(Review, review.id)
        publication = (await uow.session.scalars(select(Publication))).one()
        publication.scheduled_at = datetime(2026, 1, 1, 12, tzinfo=moscow)
        await uow.commit()

    async with database.unit_of_work() as uow:
        loaded = (await uow.session.scalars(select(Publication))).one()

    assert len(review.id) == 36
    assert (stored.status, stored.post_mode, stored.lookup_status) == (
        "draft",
        "caption",
        "pending",
    )
    assert stored.tech == {}
    assert stored.tech_auto == {}
    assert stored.created_at.tzinfo is UTC
    assert loaded.scheduled_at == datetime(2026, 1, 1, 9, tzinfo=UTC)
    assert loaded.scheduled_at.tzinfo is UTC
    assert loaded.published_at is None


async def test_naive_timestamps_are_rejected(database: Database) -> None:
    async with database.unit_of_work() as uow:
        uow.session.add(Channel(title="Main", chat_id="1", created_at=datetime(2026, 1, 1)))  # noqa: DTZ001

        with pytest.raises(StatementError, match="timezone-aware"):
            await uow.session.flush()


async def test_deleting_a_cover_clears_the_selection(database: Database) -> None:
    review = await add_review_with_children(database)

    async with database.engine.begin() as connection:
        await connection.execute(text("DELETE FROM covers"))

    async with database.unit_of_work() as uow:
        stored = await uow.session.get_one(Review, review.id)

    assert stored.cover_id is None


async def test_deleting_a_review_cascades(database: Database) -> None:
    await add_review_with_children(database)

    async with database.engine.begin() as connection:
        await connection.execute(text("DELETE FROM reviews"))

    assert [
        await count(database, table) for table in ("dossiers", "covers", "publications", "channels")
    ] == [0, 0, 0, 1]


async def test_deleting_a_channel_keeps_publications(database: Database) -> None:
    await add_review_with_children(database)

    async with database.engine.begin() as connection:
        await connection.execute(text("DELETE FROM channels"))

    async with database.unit_of_work() as uow:
        publication = (await uow.session.scalars(select(Publication))).one()

    assert publication.channel_id is None
