import logging
import os
from collections.abc import Iterator
from pathlib import Path

import pytest
import structlog
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests.fakes import FakeLookup, FakeTelegramGateway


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
def settings(tmp_path: Path) -> Settings:
    """Provide settings for an isolated test application."""
    return Settings(environment="test", data_dir=tmp_path / "data")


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
    tmp_path: Path,
    lookup: FakeLookup,
    telegram: FakeTelegramGateway,
) -> FastAPI:
    """Create an application from the test settings, without a built client, deadwax, or bot."""
    return create_app(
        settings,
        frontend_dir=tmp_path / "no-frontend",
        reference_lookup=lookup,
        telegram_gateway=telegram,
    )


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    """Run an application lifespan for HTTP tests."""
    with TestClient(app, base_url="http://localhost") as test_client:
        yield test_client
