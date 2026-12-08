import os
import re
from pathlib import Path
from typing import Annotated, Final

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field

from app.api.dependencies.config import get_config
from app.api.dependencies.container import get_container
from app.config import Settings, load_settings
from app.config.settings import env_fields
from app.container import AppContainer
from app.main import create_app

ENV_EXAMPLE: Final[Path] = Path(__file__).parents[2] / ".env.example"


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


def test_settings_and_container_are_bound_per_application() -> None:
    first = create_app(Settings(environment="test", name="First"))
    second = create_app(Settings(environment="test", name="Second"))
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


def test_lifespan_preserves_test_dependency_overrides() -> None:
    application = create_app(Settings(environment="test"))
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
