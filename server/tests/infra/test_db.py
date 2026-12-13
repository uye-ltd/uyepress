import subprocess
import sys
from datetime import UTC, datetime, timedelta, timezone

import psycopg
import pytest
from pydantic import SecretStr
from sqlalchemy import select, text
from sqlalchemy.exc import StatementError
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import AsyncAdaptedQueuePool

from app.config.settings import DatabaseSettings
from app.infra.db import Database, SqlUnitOfWork, describe_url, with_driver
from app.infra.models import Channel, Cover, Dossier, Publication, Review
from app.services.unit_of_work import UnitOfWork
from tests import postgres
from tests.conftest import DatabaseFactory


async def add_review_with_children(database: Database) -> Review:
    async with database.unit_of_work() as uow:
        channel = Channel(title="Main", chat_id="@main")
        review = Review(
            slug="Daniel Crommie-Animosity", artist_query="Daniel Crommie", album_query="Animosity"
        )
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


async def test_open_uses_asyncpg_with_a_bounded_pool(database: Database) -> None:
    engine = database.engine
    pool = engine.pool

    assert engine.dialect.driver == "asyncpg"
    assert isinstance(pool, AsyncAdaptedQueuePool)
    assert pool.size() + pool._max_overflow <= 10
    assert await database.check() is True


async def test_open_requires_a_url() -> None:
    with pytest.raises(RuntimeError, match="UYEPRESS_DATABASE__URL"):
        await Database(DatabaseSettings()).open()


async def test_migrations_run_with_the_migration_url(database_url: str) -> None:
    broken = with_driver(database_url, "postgresql+asyncpg").replace("/uyepress_", "/missing_")
    database = Database(
        DatabaseSettings(url=SecretStr(broken), migration_url=SecretStr(database_url))
    )

    await database.open()
    try:
        assert await database.check() is False
    finally:
        await database.close()


def test_concurrent_startups_migrate_once(create_database: DatabaseFactory) -> None:
    url = create_database()
    command = [
        sys.executable,
        "-c",
        "import sys; from app.infra.db import upgrade_database as u; u(sys.argv[1])",
        url,
    ]

    processes = [subprocess.Popen(command, stderr=subprocess.PIPE, text=True) for _ in range(3)]  # noqa: S603
    errors = [process.communicate(timeout=20)[1] for process in processes]

    assert [process.returncode for process in processes] == [0, 0, 0], errors
    with psycopg.connect(postgres.libpq_url(url)) as connection:
        versions = connection.execute("SELECT version_num FROM alembic_version").fetchall()
    assert versions == [("0003",)]


def test_urls_get_the_driver_and_hide_the_password() -> None:
    url = "postgresql://app:p%40ss@db:5432/uyepress"

    assert (
        with_driver(url, "postgresql+asyncpg") == "postgresql+asyncpg://app:p%40ss@db:5432/uyepress"
    )
    assert describe_url(url) == "postgresql://app:***@db:5432/uyepress"


async def test_closed_database_is_not_ready(database_settings: DatabaseSettings) -> None:
    database = Database(database_settings)

    assert await database.check() is False
    with pytest.raises(RuntimeError, match="not open"):
        _ = database.engine
    with pytest.raises(RuntimeError, match="not open"):
        _ = database.sessions

    await database.close()


async def test_check_reports_driver_failures(database: Database) -> None:
    await database.engine.dispose()
    database._engine = create_async_engine("postgresql+asyncpg://nobody:x@127.0.0.1:1/missing")

    assert await database.check() is False


async def test_unit_of_work_commits_and_rolls_back(database: Database) -> None:
    uow: UnitOfWork = database.unit_of_work()
    async with uow:
        assert isinstance(uow, SqlUnitOfWork)
        uow.session.add(Review(slug="Kept-A", artist_query="Kept", album_query="A"))
        await uow.commit()

    async with database.unit_of_work() as discarded:
        discarded.session.add(Review(slug="Discarded-B", artist_query="Discarded", album_query="B"))
        await discarded.session.flush()

    async with database.unit_of_work() as rolled_back:
        rolled_back.session.add(
            Review(slug="Rolled back-C", artist_query="Rolled back", album_query="C")
        )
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
