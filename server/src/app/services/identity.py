from collections.abc import Collection
from dataclasses import dataclass
from typing import ClassVar, Final, Literal, Protocol, final

from app.services.errors import ServiceError, UnavailableError

type Denial = Literal["role-required", "second-factor-required"]

ADMIN_ROLE: Final[str] = "admin"

# Keycloak's `acr` claim of a login with a passkey, or with a password and a second factor.
SECOND_FACTOR_LEVEL: Final[str] = "2"


@final
@dataclass(frozen=True, slots=True)
class Identity:
    """What a verified access token says about a person's rights."""

    roles: Collection[str] = ()

    # Level of the login; None when the token does not name one.
    level: str | None = None


@final
class AdminRequiredError(ServiceError):
    """The request does not come from a signed-in person."""

    problem_type: ClassVar[str | None] = "admin-required"

    def __init__(self) -> None:
        super().__init__("Sign in as the admin")


class AccessDeniedError(ServiceError):
    """The person is signed in but may not use the admin area."""

    problem_type: ClassVar[Denial]


@final
class RoleRequiredError(AccessDeniedError):
    """The account does not have the admin role."""

    problem_type: ClassVar[Denial] = "role-required"

    def __init__(self) -> None:
        super().__init__("This account has no access to the admin area")


@final
class SecondFactorRequiredError(AccessDeniedError):
    """The login was made without a second factor."""

    problem_type: ClassVar[Denial] = "second-factor-required"

    def __init__(self) -> None:
        super().__init__("The admin area needs a login with a second factor")


@final
class IdentityUnavailableError(UnavailableError):
    """The keys that verify access tokens cannot be fetched."""

    problem_type: ClassVar[str | None] = "identity-unavailable"

    def __init__(self) -> None:
        super().__init__("The login service is unavailable; try again later")


class IdentityVerifier(Protocol):
    """Verify access tokens issued by the identity provider."""

    async def verify(self, token: str) -> Identity | None:
        """Return the identity of a valid token, or None for any other token."""
        ...


async def authorize_admin(token: str, verifier: IdentityVerifier) -> None:
    """Allow only a valid token with the admin role from a login with a second factor."""
    identity = await verifier.verify(token)
    if identity is None:
        raise AdminRequiredError
    if ADMIN_ROLE not in identity.roles:
        raise RoleRequiredError
    if identity.level != SECOND_FACTOR_LEVEL:
        raise SecondFactorRequiredError
