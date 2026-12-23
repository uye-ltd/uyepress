import re
from typing import Final

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.config import Settings
from app.config.settings import AuthSettings
from app.main import create_app
from tests.api.test_reviews import assert_problem
from tests.conftest import ADMIN_HASH, ADMIN_PASSWORD, admin_token
from tests.fakes import FakeLookup, FakeTelegramGateway

PUBLIC_PREFIXES: Final[tuple[str, ...]] = ("/api/v1/public/", "/api/v1/auth/")
OPERATIONAL: Final[frozenset[str]] = frozenset({"/live", "/ready"})
SIGNED_OUT: Final[dict[str, object]] = {"admin": False, "denied": None, "keycloak": False}
SIGNED_IN: Final[dict[str, object]] = {**SIGNED_OUT, "admin": True}


def anonymous(client: TestClient) -> TestClient:
    client.cookies.clear()
    return client


def admin_routes(app: FastAPI) -> list[tuple[str, str]]:
    routes: list[tuple[str, str]] = []
    for path, operations in app.openapi()["paths"].items():
        if path in OPERATIONAL or path.startswith(PUBLIC_PREFIXES):
            continue
        concrete = re.sub(r"\{[^}]+\}", "x", path)
        routes.extend((method.upper(), concrete) for method in operations)
    return routes


def test_every_admin_route_needs_the_session(app: FastAPI, client: TestClient) -> None:
    routes = admin_routes(app)
    anonymous(client)

    statuses = {(method, path): client.request(method, path).status_code for method, path in routes}

    assert len(routes) >= 20
    assert set(statuses.values()) == {401}, statuses


def test_admin_problem_and_no_store(client: TestClient) -> None:
    response = anonymous(client).get("/api/v1/reviews")

    assert_problem(response, 401)
    assert response.json()["type"] == "urn:uyepress:problem:admin-required"
    assert response.headers["cache-control"] == "no-store"


def test_admin_responses_are_not_stored(client: TestClient) -> None:
    response = client.get("/api/v1/reviews")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"


def test_login_sets_a_strict_http_only_cookie(client: TestClient, settings: Settings) -> None:
    anonymous(client)
    assert client.get("/api/v1/auth/me").json() == SIGNED_OUT

    response = client.post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD})

    assert response.status_code == 200
    assert response.json() == SIGNED_IN
    cookie = response.headers["set-cookie"]
    assert cookie.startswith(f"{settings.auth.cookie_name}=v1.")
    for attribute in ("HttpOnly", "Max-Age=2592000", "Path=/", "SameSite=strict"):
        assert attribute in cookie
    assert "Secure" not in cookie
    assert client.get("/api/v1/auth/me").json() == SIGNED_IN
    assert client.get("/api/v1/reviews").status_code == 200


def test_logout_removes_the_cookie(client: TestClient) -> None:
    anonymous(client).post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD})
    assert client.get("/api/v1/auth/me").json() == SIGNED_IN

    response = client.post("/api/v1/auth/logout")

    assert response.json() == SIGNED_OUT
    assert 'uyepress_session=""' in response.headers["set-cookie"]
    assert client.get("/api/v1/auth/me").json() == SIGNED_OUT


def test_wrong_password_is_refused_and_throttled(client: TestClient) -> None:
    anonymous(client)
    for _ in range(5):
        response = client.post("/api/v1/auth/login", json={"password": "wrong"})
        assert_problem(response, 401)
        assert response.json()["type"] == "urn:uyepress:problem:invalid-credentials"

    blocked = client.post("/api/v1/auth/login", json={"password": "wrong"})
    correct = client.post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD})

    assert_problem(blocked, 429)
    assert blocked.headers["retry-after"] == "2"
    assert_problem(correct, 429)


@pytest.mark.parametrize(
    "headers",
    [{"Origin": "https://evil.example"}, {"Sec-Fetch-Site": "cross-site"}, {"Origin": "null"}],
)
def test_cross_site_writes_are_refused(client: TestClient, headers: dict[str, str]) -> None:
    assert_problem(client.post("/api/v1/channels", json={"title": "X"}, headers=headers), 403)
    assert_problem(
        client.post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD}, headers=headers),
        403,
    )
    assert client.get("/api/v1/reviews", headers=headers).status_code == 200


@pytest.mark.parametrize(
    "headers",
    [
        {"Origin": "http://localhost:8011", "Sec-Fetch-Site": "same-origin"},
        {"Origin": "http://localhost"},
        {"Sec-Fetch-Site": "none"},
    ],
)
def test_same_origin_writes_pass(client: TestClient, headers: dict[str, str]) -> None:
    response = client.post(
        "/api/v1/channels",
        json={"title": "Uye", "chat_id": "@uyepress"},
        headers=headers,
    )

    assert response.status_code == 201


def test_expired_or_foreign_tokens_are_refused(client: TestClient, settings: Settings) -> None:
    name = settings.auth.cookie_name
    for token in (admin_token(secret="other"), "v1.1.abc", "v2.1.x", "garbage"):
        client.cookies.set(name, token)
        assert_problem(client.get("/api/v1/reviews"), 401)


def secure_settings(settings: Settings, **auth: object) -> Settings:
    values: dict[str, object] = {
        "session_secret": SecretStr("s"),
        "admin_password_hash": SecretStr(ADMIN_HASH),
    }
    values.update(auth)
    return settings.model_copy(update={"auth": AuthSettings.model_validate(values)})


@pytest.mark.parametrize("password_hash", [None, "$2b$12$notargon", ""])
def test_without_a_valid_hash_sign_in_is_disabled(
    settings: Settings,
    password_hash: str | None,
) -> None:
    configured = secure_settings(
        settings,
        admin_password_hash=SecretStr(password_hash) if password_hash is not None else None,
        session_secret=None,
    )
    app = create_app(
        configured, reference_lookup=FakeLookup(), telegram_gateway=FakeTelegramGateway()
    )

    with TestClient(app, base_url="http://localhost") as client:
        client.cookies.set(configured.auth.cookie_name, admin_token())
        login = client.post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD})

        assert client.get("/live").status_code == 200
        assert_problem(login, 401)
        assert_problem(client.get("/api/v1/reviews"), 401)
        assert client.get("/api/v1/auth/me").json() == SIGNED_OUT


def test_without_a_secret_sessions_use_a_process_key(settings: Settings) -> None:
    configured = secure_settings(settings, session_secret=None, cookie_secure=True)
    app = create_app(
        configured, reference_lookup=FakeLookup(), telegram_gateway=FakeTelegramGateway()
    )

    with TestClient(app, base_url="https://localhost") as client:
        response = client.post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD})

        assert "Secure" in response.headers["set-cookie"]
        assert client.get("/api/v1/auth/me").json() == SIGNED_IN
        client.cookies.set(configured.auth.cookie_name, admin_token())
        assert client.get("/api/v1/auth/me").json() == SIGNED_OUT
