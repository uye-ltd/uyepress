from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app, render_runtime_config

INDEX = '<!doctype html><script src="/config.js"></script><div id="root"></div>'


@pytest.fixture
def frontend(tmp_path: Path) -> Path:
    directory = tmp_path / "frontend"
    (directory / "assets").mkdir(parents=True)
    (directory / "index.html").write_text(INDEX)
    (directory / "favicon.svg").write_text("<svg/>")
    (directory / "assets" / "index-abc123.js").write_text("console.log(1)")
    return directory


@pytest.fixture
def frontend_client(
    settings: Settings,
    frontend: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[TestClient]:
    monkeypatch.setenv("APP_LOG_LEVEL", "debug")
    monkeypatch.setenv("APP_UNPUBLISHED", "secret")
    with TestClient(
        create_app(settings, frontend_dir=frontend), base_url="http://localhost"
    ) as client:
        yield client


def test_index_and_files_are_revalidated(frontend_client: TestClient) -> None:
    index = frontend_client.get("/")
    favicon = frontend_client.get("/favicon.svg")

    assert index.status_code == 200
    assert index.text == INDEX
    assert index.headers["cache-control"] == "no-cache"
    assert favicon.headers["cache-control"] == "no-cache"


def test_hashed_assets_are_immutable(frontend_client: TestClient) -> None:
    response = frontend_client.get("/assets/index-abc123.js")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=31536000, immutable"


def test_client_routes_fall_back_to_index(frontend_client: TestClient) -> None:
    response = frontend_client.get("/reviews/123")

    assert response.status_code == 200
    assert response.text == INDEX
    assert response.headers["cache-control"] == "no-cache"


@pytest.mark.parametrize("path", ["/assets/missing.js", "/api/v1/missing", "/api/missing"])
def test_api_and_asset_paths_do_not_fall_back(frontend_client: TestClient, path: str) -> None:
    assert frontend_client.get(path).status_code == 404


def test_operational_routes_take_precedence(frontend_client: TestClient) -> None:
    assert frontend_client.get("/live").json() == {"status": "ok"}


def test_runtime_config_publishes_schema_keys(frontend_client: TestClient) -> None:
    response = frontend_client.get("/config.js")

    assert response.status_code == 200
    assert response.headers["content-type"] == "text/javascript; charset=utf-8"
    assert response.headers["cache-control"] == "no-store"
    assert response.text == 'window.__APP_CONFIG__ = {"LOG_LEVEL":"debug"};\n'


def test_without_a_build_there_is_no_frontend(client: TestClient) -> None:
    assert client.get("/").status_code == 404
    assert client.get("/config.js").status_code == 404


def test_runtime_config_escapes_values() -> None:
    rendered = render_runtime_config({"LOG_LEVEL": "</script>"})

    assert rendered == 'window.__APP_CONFIG__ = {"LOG_LEVEL":"\\u003c/script>"};\n'
    assert render_runtime_config({}) == "window.__APP_CONFIG__ = {};\n"
