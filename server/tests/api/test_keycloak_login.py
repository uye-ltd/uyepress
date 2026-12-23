import time
from typing import Final

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.main import create_app
from tests.api.test_auth import admin_routes, anonymous
from tests.api.test_reviews import assert_problem
from tests.conftest import ADMIN_PASSWORD, SESSION_SECRET, admin_token
from tests.fakes import FakeLookup, FakeTelegramGateway
from tests.realm import ISSUER, SETTINGS, FakeRealm

ME: Final[str] = "/api/v1/auth/me"
REVIEWS: Final[str] = "/api/v1/reviews"
CHANNEL: Final[dict[str, str]] = {"title": "Uye", "chat_id": "@uyepress"}
SIGNED_OUT: Final[dict[str, object]] = {"admin": False, "denied": None, "keycloak": True}


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def realm() -> FakeRealm:
    return FakeRealm()


@pytest.fixture
def app(settings: Settings, realm: FakeRealm) -> FastAPI:
    """Replace the default application by one with the login through Keycloak."""
    return create_app(
        settings.model_copy(update={"keycloak": SETTINGS}),
        reference_lookup=FakeLookup(),
        telegram_gateway=FakeTelegramGateway(),
        identity_verifier=realm.verifier(),
    )


@pytest.fixture
def api(client: TestClient) -> TestClient:
    """A visitor without the cookie of the password login."""
    return anonymous(client)


def test_admin_token_opens_the_admin_area(api: TestClient, realm: FakeRealm) -> None:
    headers = bearer(realm.token())

    assert api.get(ME, headers=headers).json() == {**SIGNED_OUT, "admin": True}
    assert api.get(REVIEWS, headers=headers).status_code == 200
    created = api.post("/api/v1/channels", json=CHANNEL, headers=headers)
    assert created.status_code == 201


def test_every_admin_route_needs_a_login(app: FastAPI, api: TestClient, realm: FakeRealm) -> None:
    for headers in ({}, bearer(realm.token(aud="lexikon-api"))):
        for method, path in admin_routes(app):
            assert api.request(method, path, headers=headers).status_code == 401, (method, path)

    response = api.get(REVIEWS)
    assert_problem(response, 401)
    assert response.json()["type"] == "urn:uyepress:problem:admin-required"
    assert api.get(ME).json() == SIGNED_OUT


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


def test_password_login_still_works_beside_keycloak(api: TestClient) -> None:
    login = api.post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD})

    assert login.json() == {**SIGNED_OUT, "admin": True}
    assert api.get(ME).json() == {**SIGNED_OUT, "admin": True}
    assert api.get(REVIEWS).status_code == 200
    assert api.post("/api/v1/auth/logout").json() == SIGNED_OUT
    assert api.get(REVIEWS).status_code == 401


def test_a_token_is_not_rescued_by_the_old_cookie(client: TestClient, realm: FakeRealm) -> None:
    assert client.get(REVIEWS).status_code == 200

    expired = int(time.time()) - 60
    for headers, status in (
        (bearer(realm.token(exp=expired)), 401),
        (bearer(realm.token(azp="lexikon")), 401),
        (bearer(realm.token(roles=None)), 403),
        (bearer(realm.token(acr="1")), 403),
        (bearer("garbage"), 401),
        ({"Authorization": "Bearer"}, 401),
        ({"Authorization": "bearer x"}, 401),
    ):
        assert client.get(REVIEWS, headers=headers).status_code == status
        assert client.get(ME, headers=headers).json()["admin"] is False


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


def test_keycloak_outage_leaves_the_rest_alone(client: TestClient, realm: FakeRealm) -> None:
    realm.down = True

    for path in (REVIEWS, ME):
        response = client.get(path, headers=bearer(realm.token()))
        assert_problem(response, 503)
        assert response.json()["type"] == "urn:uyepress:problem:identity-unavailable"

    asked = len(realm.requests)
    assert client.get(REVIEWS).status_code == 200
    assert client.get("/live").status_code == 200
    assert client.get("/ready").status_code == 200
    for headers in ({}, bearer(realm.token())):
        assert client.get("/api/v1/public/reviews", headers=headers).status_code == 200
    assert len(realm.requests) == asked


@pytest.fixture
def environment(monkeypatch: pytest.MonkeyPatch, settings: Settings) -> pytest.MonkeyPatch:
    """The environment of a server with the password login."""
    assert settings.database.url is not None
    assert settings.auth.admin_password_hash is not None
    monkeypatch.setenv("UYEPRESS_ENVIRONMENT", "test")
    monkeypatch.setenv("UYEPRESS_DATABASE__URL", settings.database.url.get_secret_value())
    monkeypatch.setenv(
        "UYEPRESS_AUTH__ADMIN_PASSWORD_HASH", settings.auth.admin_password_hash.get_secret_value()
    )
    monkeypatch.setenv("UYEPRESS_AUTH__SESSION_SECRET", SESSION_SECRET)
    return monkeypatch


def ask_with_cookie_and_refused_token() -> tuple[int, object]:
    """Start a server from the environment and return its answer, and whether the login is on."""
    app = create_app(reference_lookup=FakeLookup(), telegram_gateway=FakeTelegramGateway())
    with TestClient(app, base_url="http://localhost") as client:
        client.cookies.set("uyepress_session", admin_token())
        # The algorithm is checked before the key, so nothing asks Keycloak.
        response = client.get(REVIEWS, headers=bearer(FakeRealm().token(algorithm="RS512")))
        return response.status_code, client.get(ME).json()["keycloak"]


def test_environment_turns_the_login_on(environment: pytest.MonkeyPatch) -> None:
    assert ask_with_cookie_and_refused_token() == (200, False)

    # The names that infra-ansible writes.
    environment.setenv("UYEPRESS_KEYCLOAK__ISSUER", ISSUER)
    environment.setenv("UYEPRESS_KEYCLOAK__INTERNAL_URL", "http://keycloak:8080/realms/uye")
    assert ask_with_cookie_and_refused_token() == (401, True)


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
