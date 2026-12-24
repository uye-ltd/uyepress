import json
import time
from dataclasses import dataclass, field
from functools import cache
from typing import Any, Final

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey, generate_private_key

from app.config.settings import KeycloakSettings
from app.infra.keycloak import KeycloakVerifier

ISSUER: Final[str] = "https://auth.example.test/realms/uye"
SETTINGS: Final[KeycloakSettings] = KeycloakSettings(
    issuer=ISSUER,
    internal_url="http://keycloak:8080/realms/uye",
)


@cache
def signing_key(name: str) -> RSAPrivateKey:
    """Create each named key once: RSA keys are slow to generate."""
    return generate_private_key(public_exponent=65537, key_size=2048)


def bearer(token: str) -> dict[str, str]:
    """Header that uye-gate adds to the requests of a signed-in person."""
    return {"Authorization": f"Bearer {token}"}


@dataclass
class FakeRealm:
    """A Keycloak realm that signs access tokens and serves its keys."""

    key_ids: list[str] = field(default_factory=lambda: ["key-1"])
    down: bool = False
    status: int = 200
    body: object = None
    requests: list[str] = field(default_factory=list)

    def token(self, *, key: str | None = None, algorithm: str = "RS256", **changes: object) -> str:
        """Issue an admin's access token; None removes a claim, `key` signs with a foreign key."""
        now = int(time.time())
        claims: dict[str, object] = {
            "iss": ISSUER,
            "aud": "uyepress-api",
            "azp": "uyepress",
            "typ": "Bearer",
            "sub": "subject-1",
            "iat": now,
            "exp": now + 300,
            "acr": "2",
            "roles": ["admin"],
            **changes,
        }
        return jwt.encode(
            {name: value for name, value in claims.items() if value is not None},
            signing_key(key or self.key_ids[-1]),
            algorithm=algorithm,
            headers={"kid": self.key_ids[-1]},
        )

    def verifier(self) -> KeycloakVerifier:
        """Create a verifier that reads this realm's keys."""
        transport = httpx.MockTransport(self._respond)
        return KeycloakVerifier(SETTINGS, httpx.AsyncClient(transport=transport))

    def _respond(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(str(request.url))
        if self.down:
            raise httpx.ConnectError("down", request=request)
        return httpx.Response(self.status, json=self.body or {"keys": self._keys()})

    def _keys(self) -> list[dict[str, Any]]:
        def public(name: str, use: str, alg: str) -> dict[str, Any]:
            jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(signing_key(name).public_key()))
            return {**jwk, "kid": name, "use": use, "alg": alg}

        # Keycloak also publishes an encryption key, which PyJWT cannot use.
        encryption = public("encryption", "enc", "RSA-OAEP")
        return [encryption, *(public(name, "sig", "RS256") for name in self.key_ids)]
