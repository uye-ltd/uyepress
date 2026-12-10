import os
import re
from pathlib import Path
from typing import Annotated, Final

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field, SecretStr

from app.api.dependencies.config import get_config
from app.api.dependencies.container import get_container
from app.config import Settings, load_settings
from app.config.settings import (
    FRONTEND_CONFIG_KEYS,
    DeadwaxSettings,
    env_fields,
    load_frontend_config,
)
from app.container import AppContainer
from app.main import create_app

SERVER: Final[Path] = Path(__file__).parents[2]
ENV_EXAMPLE: Final[Path] = SERVER / ".env.example"
CLIENT_CONFIG_SCHEMA: Final[Path] = SERVER.parent / "client/src/shared/config/schema.ts"


class Section(BaseModel):
    token: str = Field(description="Token")


class Nested(BaseModel):
    section: Section | None = Field(default=None, description="Section")
    plain: int = Field(default=0, description="Plain value")


def add_probe(application: FastAPI) -> None:
    """Add a route that exposes the application's bound settings and container identity."""

    @application.get("/_probe")
    def probe(
        config: Annotated[Settings, Depends(get_config)],
        container: Annotated[AppContainer, Depends(get_container)],
    ) -> dict[str, str]:
        return {"name": config.name, "container": str(id(container))}


def test_settings_use_code_defaults_and_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    defaults = load_settings()
    assert defaults.name == "uyepress"
    assert defaults.log_level == "INFO"
    assert defaults.allowed_hosts == ["localhost", "127.0.0.1"]

    monkeypatch.setenv("UYEPRESS_NAME", "From environment")
    monkeypatch.setenv("UYEPRESS_ALLOWED_HOSTS", '["example.test"]')
    configured = load_settings()

    assert configured.name == "From environment"
    assert configured.allowed_hosts == ["example.test"]


def test_process_environment_overrides_dotenv(monkeypatch: pytest.MonkeyPatch) -> None:
    Path(".env").write_text("UYEPRESS_NAME=From file\nUYEPRESS_LOG_LEVEL=WARNING\n")
    monkeypatch.setenv("UYEPRESS_NAME", "From process")

    settings = Settings()

    assert settings.name == "From process"
    assert settings.log_level == "WARNING"


def test_environment_derived_defaults() -> None:
    development = Settings()
    production = Settings(environment="production")

    assert development.resolved_log_format == "console"
    assert development.resolved_docs_enabled is True
    assert production.resolved_log_format == "json"
    assert production.resolved_docs_enabled is False
    assert Settings(environment="production", docs_enabled=True).resolved_docs_enabled is True
    assert Settings(log_format="json").resolved_log_format == "json"


def test_env_fields_flatten_nested_sections() -> None:
    names = [name for name, _ in env_fields(Nested, "X_")]

    assert names == ["X_SECTION__TOKEN", "X_PLAIN"]


def test_settings_and_container_are_bound_per_application(tmp_path: Path) -> None:
    first = create_app(
        Settings(environment="test", name="First"), frontend_dir=tmp_path / "no-frontend"
    )
    second = create_app(
        Settings(environment="test", name="Second"), frontend_dir=tmp_path / "no-frontend"
    )
    add_probe(first)
    add_probe(second)

    with (
        TestClient(first, base_url="http://localhost") as first_client,
        TestClient(second, base_url="http://localhost") as second_client,
    ):
        first_probe = first_client.get("/_probe").json()
        second_probe = second_client.get("/_probe").json()

    assert first_probe["name"] == "First"
    assert second_probe["name"] == "Second"
    assert first_probe["container"] != second_probe["container"]
    assert not first.dependency_overrides
    assert not second.dependency_overrides


def test_lifespan_preserves_test_dependency_overrides(tmp_path: Path) -> None:
    application = create_app(Settings(environment="test"), frontend_dir=tmp_path / "no-frontend")
    replacement = Settings(environment="test", name="Overridden")
    application.dependency_overrides[get_config] = lambda: replacement
    add_probe(application)

    with TestClient(application, base_url="http://localhost") as client:
        assert client.get("/_probe").json()["name"] == "Overridden"

    assert application.dependency_overrides[get_config]() is replacement


def test_env_example_documents_every_setting() -> None:
    documented = set(re.findall(r"^#? ?(UYEPRESS_[A-Z_]+)=", ENV_EXAMPLE.read_text(), re.MULTILINE))
    settings = {name for name, _ in env_fields()}

    assert settings - documented == set(), "add new settings to .env.example"
    assert documented - settings == set(), "remove stale settings from .env.example"


def test_no_uyepress_variables_leak_into_tests() -> None:
    assert not [name for name in os.environ if name.startswith("UYEPRESS_")]


def test_every_setting_has_a_description() -> None:
    assert [name for name, field in env_fields() if not field.description] == []


def test_data_dir_defaults_under_home_and_derives_paths(tmp_path: Path) -> None:
    settings = Settings()
    data_dir = tmp_path / "home" / "Library" / "Application Support" / "Uyepress"

    assert settings.data_dir == data_dir
    assert settings.database_path == data_dir / "uyepress.db"
    assert settings.covers_dir == data_dir / "covers"
    assert settings.deadwax_cache_path == data_dir / "deadwax-cache.sqlite"
    assert Settings(data_dir=Path("~/elsewhere")).data_dir == tmp_path / "home" / "elsewhere"


def test_nested_sections_and_secrets_load_from_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("UYEPRESS_TELEGRAM__BOT_TOKEN", "123:secret")
    monkeypatch.setenv("UYEPRESS_DEADWAX__SPOTIFY_CLIENT_SECRET", "spotify-secret")
    monkeypatch.setenv("UYEPRESS_SCHEDULER__INTERVAL_SECONDS", "5")
    monkeypatch.setenv("UYEPRESS_COVERS__MIN_SIZE", "600")

    settings = load_settings()

    assert settings.telegram.bot_token is not None
    assert settings.telegram.bot_token.get_secret_value() == "123:secret"
    assert settings.deadwax.spotify_client_secret is not None
    assert settings.scheduler.interval_seconds == 5
    assert settings.covers.min_size == 600
    assert settings.covers.max_candidates == 6
    assert settings.lookup.max_concurrent_jobs == 2
    assert "123:secret" not in repr(settings)
    assert "spotify-secret" not in repr(settings)


def test_settings_start_without_credentials() -> None:
    settings = Settings()

    assert settings.telegram.bot_token is None
    assert settings.deadwax.lastfm_api_key is None


def test_frontend_config_keys_match_the_client_schema() -> None:
    schema = CLIENT_CONFIG_SCHEMA.read_text(encoding="utf-8")
    body = schema.split("export const appConfigSchema = z.object({", 1)[1].split("\n});", 1)[0]

    keys = re.findall(r"^  ([A-Z][A-Z0-9_]*): z\b", body, flags=re.MULTILINE)

    assert sorted(keys) == sorted(FRONTEND_CONFIG_KEYS)


def test_frontend_config_publishes_only_schema_keys(monkeypatch: pytest.MonkeyPatch) -> None:
    values = {"APP_LOG_LEVEL": "debug", "APP_SECRET": "x", "LOG_FORMAT": "json"}

    assert load_frontend_config(values) == {"LOG_LEVEL": "debug"}

    monkeypatch.setenv("APP_ENABLE_MOCKS", "true")

    assert load_frontend_config() == {"ENABLE_MOCKS": "true"}


@pytest.mark.parametrize(
    ("value", "expected"), [(None, None), (" ", None), ("abc ", "abc")], ids=str
)
def test_public_spotify_client_id(value: str | None, expected: str | None) -> None:
    client_id = None if value is None else SecretStr(value)

    assert DeadwaxSettings(spotify_client_id=client_id).public_spotify_client_id == expected
