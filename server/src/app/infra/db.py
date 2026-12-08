import asyncio
from pathlib import Path
from types import TracebackType
from typing import Final, Literal, Self, final

import structlog
from alembic import command
from alembic.config import Config
from sqlalchemy import TypeDecorator, event, text
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import ConnectionPoolEntry

MIGRATIONS: Final[Path] = Path(__file__).parent / "migrations"
BUSY_TIMEOUT_MS: Final[int] = 5000

logger = structlog.get_logger()


def database_url(path: Path, *, driver: str = "aiosqlite") -> str:
    """Build an SQLAlchemy URL for an SQLite file."""
    return f"sqlite+{driver}:///{path}"


def alembic_config(path: Path) -> Config:
    """Build an Alembic configuration for the database file without reading alembic.ini."""
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS))

    # ConfigParser interpolates `%`, which may appear in a path.
    config.set_main_option(
        "sqlalchemy.url", database_url(path, driver="pysqlite").replace("%", "%%")
    )

    return config


def render_item(type_: str, obj: object, _: object) -> str | Literal[False]:
    """Render custom column types by their implementation so revisions never import app code."""
    if type_ == "type" and isinstance(obj, TypeDecorator):
        return f"sa.{type(obj.impl_instance).__name__}()"
    return False


def upgrade_database(path: Path) -> None:
    """Create the database directory and apply every pending migration."""
    path.parent.mkdir(parents=True, exist_ok=True)
    command.upgrade(alembic_config(path), "head")


def set_sqlite_pragmas(connection: DBAPIConnection, _: ConnectionPoolEntry) -> None:
    """Enable WAL, foreign keys, and a busy timeout on each new connection."""
    cursor = connection.cursor()
    try:
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute(f"PRAGMA busy_timeout={BUSY_TIMEOUT_MS}")
    finally:
        cursor.close()


@final
class Database:
    """Own the SQLite engine and session factory for one application lifespan."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._engine: AsyncEngine | None = None
        self._sessions: async_sessionmaker[AsyncSession] | None = None

    @property
    def engine(self) -> AsyncEngine:
        """Return the open engine."""
        if self._engine is None:
            raise RuntimeError("Database is not open")
        return self._engine

    @property
    def sessions(self) -> async_sessionmaker[AsyncSession]:
        """Return the session factory of the open engine."""
        if self._sessions is None:
            raise RuntimeError("Database is not open")
        return self._sessions

    async def open(self) -> None:
        """Migrate the database file to the latest revision and create the engine."""
        await asyncio.to_thread(upgrade_database, self.path)
        engine = create_async_engine(database_url(self.path))
        event.listen(engine.sync_engine, "connect", set_sqlite_pragmas)
        self._engine = engine
        self._sessions = async_sessionmaker(engine, expire_on_commit=False)
        logger.info("database_opened", path=str(self.path))

    async def close(self) -> None:
        """Dispose of the engine and its connections."""
        if self._engine is not None:
            await self._engine.dispose()
        self._engine = None
        self._sessions = None

    async def check(self) -> bool:
        """Report whether the database answers a trivial query."""
        if self._engine is None:
            return False
        try:
            async with self._engine.connect() as connection:
                await connection.execute(text("SELECT 1"))
        except Exception:
            logger.warning("database_check_failed", exc_info=True)
            return False
        return True

    def unit_of_work(self) -> SqlUnitOfWork:
        """Start a unit of work on a new session."""
        return SqlUnitOfWork(self.sessions)


@final
class SqlUnitOfWork:
    """Run one transaction on an SQLAlchemy session; implements `UnitOfWork`."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions
        self._session: AsyncSession | None = None

    @property
    def session(self) -> AsyncSession:
        """Return the session of the active unit of work."""
        if self._session is None:
            raise RuntimeError("Unit of work is not active")
        return self._session

    async def __aenter__(self) -> Self:
        self._session = self._sessions()
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        session = self.session
        self._session = None

        # Closing rolls back an uncommitted transaction and detaches loaded objects unexpired.
        await session.close()

    async def commit(self) -> None:
        """Commit the current transaction."""
        await self.session.commit()

    async def rollback(self) -> None:
        """Roll back the current transaction."""
        await self.session.rollback()
