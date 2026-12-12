import logging
import os
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import ExitStack
from datetime import timedelta
from pathlib import Path
from typing import Final

import pytest
import structlog
from argon2 import PasswordHasher
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.config import Settings
from app.config.settings import AuthSettings, DatabaseSettings
from app.infra.clock import SystemClock
from app.infra.db import Database, upgrade_database
from app.main import create_app
from app.services.auth import AdminAuth, signing_key
from tests import postgres
from tests.fakes import FakeLookup, FakeTelegramGateway

SERVER_URL: Final = pytest.StashKey[str]()
ADMIN_PASSWORD: Final[str] = "correct horse battery"
SESSION_SECRET: Final[str] = "test-session-secret"

# Cheap argon2id parameters keep sign-in tests fast; verification reads them from the hash.
ADMIN_HASH: Final[str] = PasswordHasher(time_cost=1, memory_cost=1024, parallelism=1).hash(
    ADMIN_PASSWORD
)

type DatabaseFactory = Callable[[], str]


def pytest_configure(config: pytest.Config) -> None:
    """Find the Postgres server once: xdist workers get the controller's."""
    workerinput: dict[str, str] | None = getattr(config, "workerinput", None)
    if workerinput is not None:
        config.stash[SERVER_URL] = workerinput["postgres_url"]
        return

    url = os.environ.get(postgres.URL_VARIABLE)
    if not url:
        stack = ExitStack()
        try:
            url = stack.enter_context(postgres.container())
        except Exception as error:
            stack.close()
            message = f"Set {postgres.URL_VARIABLE} to a Postgres superuser DSN or start Docker"
            raise pytest.UsageError(message) from error
        config.add_cleanup(stack.close)
    config.stash[SERVER_URL] = url


@pytest.hookimpl(optionalhook=True)
def pytest_configure_node(node: object) -> None:
    """Pass the Postgres server to an xdist worker."""
    workerinput: dict[str, str] = getattr(node, "workerinput")  # noqa: B009
    workerinput["postgres_url"] = getattr(node, "config").stash[SERVER_URL]  # noqa: B009


@pytest.fixture(scope="session")
def postgres_server(pytestconfig: pytest.Config) -> str:
    """Superuser URL of the test Postgres server."""
    return pytestconfig.stash[SERVER_URL]


@pytest.fixture(scope="session")
def worker_database(postgres_server: str) -> Iterator[str]:
    """Create one database at the latest revision for this test process."""
    url = postgres.create_database(postgres_server, "uyepress_test")
    upgrade_database(url)
    yield url
    postgres.drop_database(postgres_server, url)


@pytest.fixture
def database_url(worker_database: str) -> str:
    """Runtime URL of the migrated test database, emptied before each test."""
    postgres.truncate(worker_database)
    return worker_database


@pytest.fixture
def create_database(postgres_server: str) -> Iterator[DatabaseFactory]:
    """Create empty databases (no revision applied), dropped after the test."""
    created: list[str] = []

    def create() -> str:
        created.append(postgres.create_database(postgres_server, "uyepress_empty"))
        return created[-1]

    yield create
    for url in created:
        postgres.drop_database(postgres_server, url)


@pytest.fixture
def database_settings(database_url: str) -> DatabaseSettings:
    """Database settings pointing at the test database."""
    return DatabaseSettings(url=SecretStr(database_url))


@pytest.fixture
async def database(database_settings: DatabaseSettings) -> AsyncIterator[Database]:
    """Open the test database for one test."""
    database = Database(database_settings)
    await database.open()
    yield database
    await database.close()


@pytest.fixture(autouse=True)
def isolated_environment(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Keep the developer's UYEPRESS_*/APP_* variables, .env file, and home directory out."""
    for name in list(os.environ):
        if name.startswith(("UYEPRESS_", "APP_")):
            monkeypatch.delenv(name)
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    monkeypatch.chdir(tmp_path)


@pytest.fixture(autouse=True)
def restore_logging() -> Iterator[None]:
    """Undo the global logging setup that every application lifespan performs."""
    root = logging.getLogger()
    handlers, level = root.handlers[:], root.level
    config = structlog.get_config()

    yield

    for handler in root.handlers:
        if handler not in handlers:
            handler.close()
    root.handlers = handlers
    root.setLevel(level)  # Unlike assigning .level, this clears cached isEnabledFor results.
    structlog.configure(**config)


@pytest.fixture
def settings(tmp_path: Path, database_settings: DatabaseSettings) -> Settings:
    """Provide settings for an isolated test application."""
    return Settings(
        environment="test",
        data_dir=tmp_path / "data",
        database=database_settings,
        auth=AuthSettings(
            session_secret=SecretStr(SESSION_SECRET),
            admin_password_hash=SecretStr(ADMIN_HASH),
        ),
    )


def admin_token(password_hash: str = ADMIN_HASH, secret: str = SESSION_SECRET) -> str:
    """Sign an admin session token issued now, as a sign-in would."""
    auth = AdminAuth(
        verifier=None,
        signing_key=signing_key(secret.encode(), password_hash),
        ttl=timedelta(days=1),
        clock=SystemClock(),
    )
    return auth.issue()


@pytest.fixture
def lookup() -> FakeLookup:
    """Provide the reference lookup of the test application in place of deadwax."""
    return FakeLookup()


@pytest.fixture
def telegram() -> FakeTelegramGateway:
    """Provide the Telegram gateway of the test application in place of the bot."""
    return FakeTelegramGateway()


@pytest.fixture
def app(
    settings: Settings,
    lookup: FakeLookup,
    telegram: FakeTelegramGateway,
) -> FastAPI:
    """Create an application from the test settings, without deadwax or bot."""
    return create_app(
        settings,
        reference_lookup=lookup,
        telegram_gateway=telegram,
    )


@pytest.fixture
def client(app: FastAPI, settings: Settings) -> Iterator[TestClient]:
    """Run an application lifespan for HTTP tests, signed in as the admin."""
    with TestClient(app, base_url="http://localhost") as test_client:
        test_client.cookies.set(settings.auth.cookie_name, admin_token())
        yield test_client
