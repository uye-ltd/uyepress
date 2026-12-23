from typing import Annotated, Final
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request
from fastapi.security.utils import get_authorization_scheme_param

from app.api.dependencies.container import get_container
from app.container import AppContainer
from app.services.auth import AdminAuth, AdminRequiredError
from app.services.identity import authorize_admin

SAFE_METHODS: Final[frozenset[str]] = frozenset({"GET", "HEAD", "OPTIONS"})

# `Sec-Fetch-Site` values of requests started by another site.
CROSS_SITE: Final[frozenset[str]] = frozenset({"cross-site", "same-site"})


def get_admin_auth(container: Annotated[AppContainer, Depends(get_container)]) -> AdminAuth:
    """Return the admin sign-in of the current application."""
    return container.auth


def client_address(request: Request) -> str:
    """Address of the client, as the trusted proxy headers resolved it."""
    return request.client.host if request.client is not None else "unknown"


def allowed_hosts(request: Request, container: AppContainer) -> set[str]:
    """Hosts a browser origin may have: this request's host, the public site, CORS origins."""
    settings = container.settings
    origins = [settings.public_base_url, *settings.cors_origins]
    hosts = {urlsplit(origin).netloc.lower() for origin in origins}
    hosts.add(request.headers.get("host", "").lower())
    hosts.discard("")
    return hosts


def refuse_cross_site(request: Request) -> None:
    """Refuse a request that a browser sent on behalf of another site."""
    if request.headers.get("sec-fetch-site", "").lower() in CROSS_SITE:
        raise HTTPException(403, "Cross-site requests are not allowed")


def require_same_origin(
    request: Request,
    container: Annotated[AppContainer, Depends(get_container)],
) -> None:
    """Refuse a state-changing request that a browser sent from another site (CSRF)."""
    if request.method in SAFE_METHODS:
        return
    refuse_cross_site(request)
    origin = request.headers.get("origin")
    if origin is not None and urlsplit(origin).netloc.lower() not in allowed_hosts(
        request, container
    ):
        raise HTTPException(403, "Cross-site requests are not allowed")


def bearer_token(request: Request) -> str | None:
    """Access token that uye-gate adds for a person who is signed in through Keycloak."""
    scheme, token = get_authorization_scheme_param(request.headers.get("authorization"))
    return token if scheme.lower() == "bearer" else None


async def authenticate_admin(request: Request, container: AppContainer) -> None:
    """Refuse everybody but the admin; a token decides alone, whatever cookie comes with it."""
    token = bearer_token(request)
    if token is not None and container.identities is not None:
        await authorize_admin(token, container.identities)
    elif not container.auth.check(request.cookies.get(container.settings.auth.cookie_name)):
        raise AdminRequiredError


async def require_admin(
    request: Request,
    container: Annotated[AppContainer, Depends(get_container)],
    _: Annotated[None, Depends(require_same_origin)],
) -> None:
    """Guard the admin routes."""
    if container.identities is not None and bearer_token(request) is not None:
        # Browsers send the gate's `SameSite=Lax` cookie, unlike ours, when another site links here.
        refuse_cross_site(request)
    await authenticate_admin(request, container)
