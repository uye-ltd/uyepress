import re
import time
from typing import Final

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.main import create_app
from tests.api.test_reviews import assert_problem
from tests.fakes import FakeLookup, FakeTelegramGateway
from tests.realm import ISSUER, FakeRealm, bearer

PUBLIC_PREFIXES: Final[tuple[str, ...]] = ("/api/v1/public/", "/api/v1/auth/")
OPERATIONAL: Final[frozenset[str]] = frozenset({"/live", "/ready"})
ME: Final[str] = "/api/v1/auth/me"
REVIEWS: Final[str] = "/api/v1/reviews"
CHANNEL: Final[dict[str, str]] = {"title": "Uye", "chat_id": "@uyepress"}
SIGNED_OUT: Final[dict[str, object]] = {"admin": False, "denied": None, "keycloak": True}


def admin_routes(app: FastAPI) -> list[tuple[str, str]]:
    routes: list[tuple[str, str]] = []
    for path, operations in app.openapi()["paths"].items():
        if path in OPERATIONAL or path.startswith(PUBLIC_PREFIXES):
            continue
        concrete = re.sub(r"\{[^}]+\}", "x", path)
        routes.extend((method.upper(), concrete) for method in operations)
    return routes


@pytest.fixture
def api(client: TestClient) -> TestClient:
    """A visitor who is not signed in."""
    del client.headers["Authorization"]
    return client


def test_admin_token_opens_the_admin_area(api: TestClient, realm: FakeRealm) -> None:
    headers = bearer(realm.token())

    assert api.get(ME, headers=headers).json() == {**SIGNED_OUT, "admin": True}
    assert api.get(REVIEWS, headers=headers).status_code == 200
    created = api.post("/api/v1/channels", json=CHANNEL, headers=headers)
    assert created.status_code == 201


def test_every_admin_route_needs_a_login(app: FastAPI, api: TestClient, realm: FakeRealm) -> None:
    routes = admin_routes(app)
    assert len(routes) >= 20
    for headers in ({}, bearer(realm.token(aud="lexikon-api"))):
        for method, path in routes:
            assert api.request(method, path, headers=headers).status_code == 401, (method, path)

    response = api.get(REVIEWS)
    assert_problem(response, 401)
    assert response.json()["type"] == "urn:uyepress:problem:admin-required"
    assert response.headers["cache-control"] == "no-store"
    assert api.get(ME).json() == SIGNED_OUT


def test_admin_responses_are_not_stored(client: TestClient) -> None:
    response = client.get(REVIEWS)

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("roles", [None, [], ["access"], "admin"])
def test_login_without_the_role_is_refused(
    app: FastAPI,
    api: TestClient,
    realm: FakeRealm,
    roles: object,
) -> None:
    headers = bearer(realm.token(roles=roles))

    for method, path in admin_routes(app):
        response = api.request(method, path, headers=headers)
        assert_problem(response, 403)
        assert response.json()["type"] == "urn:uyepress:problem:role-required"
    assert api.get(ME, headers=headers).json() == {**SIGNED_OUT, "denied": "role-required"}


@pytest.mark.parametrize("level", [None, "0", "1", 2, "2 ", ["2"]])
def test_login_without_a_second_factor_is_refused(
    app: FastAPI,
    api: TestClient,
    realm: FakeRealm,
    level: object,
) -> None:
    headers = bearer(realm.token(acr=level))

    for method, path in admin_routes(app):
        response = api.request(method, path, headers=headers)
        assert_problem(response, 403)
        assert response.json()["type"] == "urn:uyepress:problem:second-factor-required"
    assert api.get(ME, headers=headers).json() == {
        **SIGNED_OUT,
        "denied": "second-factor-required",
    }


def test_other_tokens_are_refused(api: TestClient, realm: FakeRealm) -> None:
    expired = int(time.time()) - 60
    for headers, status in (
        (bearer(realm.token(exp=expired)), 401),
        (bearer(realm.token(azp="lexikon")), 401),
        (bearer("garbage"), 401),
        ({"Authorization": "Bearer"}, 401),
        ({"Authorization": "Basic YTpi"}, 401),
    ):
        assert api.get(REVIEWS, headers=headers).status_code == status
        assert api.get(ME, headers=headers).json() == SIGNED_OUT


@pytest.mark.parametrize(
    "headers",
    [
        {"Origin": "http://localhost:8011", "Sec-Fetch-Site": "same-origin"},
        {"Origin": "http://localhost"},
        {"Sec-Fetch-Site": "none"},
    ],
)
def test_same_origin_writes_pass(client: TestClient, headers: dict[str, str]) -> None:
    response = client.post("/api/v1/channels", json=CHANNEL, headers=headers)

    assert response.status_code == 201


@pytest.mark.parametrize(
    "headers",
    [
        {"Origin": "https://evil.example"},
        {"Origin": "null"},
        {"Sec-Fetch-Site": "cross-site"},
        {"Sec-Fetch-Site": "same-site"},
    ],
)
def test_cross_site_writes_with_a_token_are_refused(
    api: TestClient,
    realm: FakeRealm,
    headers: dict[str, str],
) -> None:
    signed_in = {**bearer(realm.token()), **headers}

    assert_problem(api.post("/api/v1/channels", json=CHANNEL, headers=signed_in), 403)


def test_links_from_other_sites_do_not_use_the_login(api: TestClient, realm: FakeRealm) -> None:
    headers = bearer(realm.token())

    for site, status in (("cross-site", 403), ("same-origin", 200), ("none", 200)):
        response = api.get(REVIEWS, headers={**headers, "Sec-Fetch-Site": site})
        assert response.status_code == status


def test_keycloak_outage_leaves_the_rest_alone(api: TestClient, realm: FakeRealm) -> None:
    realm.down = True

    for path in (REVIEWS, ME):
        response = api.get(path, headers=bearer(realm.token()))
        assert_problem(response, 503)
        assert response.json()["type"] == "urn:uyepress:problem:identity-unavailable"

    asked = len(realm.requests)
    assert api.get(REVIEWS).status_code == 401
    assert api.get("/live").status_code == 200
    assert api.get("/ready").status_code == 200
    for headers in ({}, bearer(realm.token())):
        assert api.get("/api/v1/public/reviews", headers=headers).status_code == 200
    assert len(realm.requests) == asked


@pytest.fixture
def environment(monkeypatch: pytest.MonkeyPatch, settings: Settings) -> pytest.MonkeyPatch:
    """The environment of a server without a login."""
    assert settings.database.url is not None
    monkeypatch.setenv("UYEPRESS_ENVIRONMENT", "test")
    monkeypatch.setenv("UYEPRESS_DATABASE__URL", settings.database.url.get_secret_value())
    return monkeypatch


def ask() -> tuple[object, int]:
    """Start a server from the environment and return its session state and an admin answer."""
    app = create_app(reference_lookup=FakeLookup(), telegram_gateway=FakeTelegramGateway())
    with TestClient(app, base_url="http://localhost") as client:
        state = client.get(ME).json()
        return state, client.get(REVIEWS).status_code


def test_without_a_login_the_admin_area_is_closed(environment: pytest.MonkeyPatch) -> None:
    environment.setenv("UYEPRESS_AUTH__SESSION_SECRET", "left over from the password login")

    assert ask() == ({**SIGNED_OUT, "keycloak": False}, 401)


def test_environment_turns_the_login_on(environment: pytest.MonkeyPatch) -> None:
    # The names that infra-ansible writes.
    environment.setenv("UYEPRESS_KEYCLOAK__ISSUER", ISSUER)
    environment.setenv("UYEPRESS_KEYCLOAK__INTERNAL_URL", "http://keycloak:8080/realms/uye")

    assert ask() == (SIGNED_OUT, 401)


def test_local_admin_needs_no_login(environment: pytest.MonkeyPatch) -> None:
    environment.setenv("UYEPRESS_LOCAL_ADMIN", "true")

    assert ask() == ({**SIGNED_OUT, "keycloak": False, "admin": True}, 200)


def test_local_admin_is_closed_to_other_sites(settings: Settings) -> None:
    local = settings.model_copy(update={"keycloak": None, "local_admin": True})
    app = create_app(local, reference_lookup=FakeLookup(), telegram_gateway=FakeTelegramGateway())

    with TestClient(app, base_url="http://localhost") as client:
        for headers in ({"Sec-Fetch-Site": "cross-site"}, {"Origin": "https://evil.example"}):
            response = client.post("/api/v1/channels", json=CHANNEL, headers=headers)
            assert_problem(response, 403)
        response = client.get(REVIEWS, headers={"Sec-Fetch-Site": "cross-site"})
        assert_problem(response, 403)


@pytest.mark.parametrize(
    ("name", "missing"),
    [
        ("UYEPRESS_KEYCLOAK__ISSUER", "keycloak.internal_url"),
        ("UYEPRESS_KEYCLOAK__INTERNAL_URL", "keycloak.issuer"),
    ],
)
def test_half_of_the_settings_stops_the_start(
    environment: pytest.MonkeyPatch,
    name: str,
    missing: str,
) -> None:
    environment.setenv(name, ISSUER)

    with pytest.raises(ValidationError, match=f"{missing}\n +Field required"):
        create_app()
