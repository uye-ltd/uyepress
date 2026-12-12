from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.api.dependencies.auth import client_address, get_admin_auth, require_same_origin
from app.api.dependencies.config import get_config
from app.api.errors import problem_responses
from app.api.v1.schemas import AuthState, LoginRequest
from app.config import Settings
from app.services.auth import AdminAuth

router = APIRouter(prefix="/auth", tags=["auth"])

Auth = Annotated[AdminAuth, Depends(get_admin_auth)]
Config = Annotated[Settings, Depends(get_config)]
SameOrigin = Depends(require_same_origin)


@router.post(
    "/login", name="login", dependencies=[SameOrigin], responses=problem_responses(401, 403, 429)
)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    auth: Auth,
    config: Config,
) -> AuthState:
    """Sign in with the admin password; sets the httpOnly session cookie."""
    token = await auth.login(payload.password, client_address(request))
    response.set_cookie(
        config.auth.cookie_name,
        token,
        max_age=int(auth.ttl.total_seconds()),
        path="/",
        secure=config.resolved_cookie_secure,
        httponly=True,
        samesite="strict",
    )
    return AuthState(admin=True)


@router.post("/logout", name="logout", dependencies=[SameOrigin], responses=problem_responses(403))
async def logout(response: Response, config: Config) -> AuthState:
    """Sign out: the session cookie is removed."""
    response.delete_cookie(
        config.auth.cookie_name,
        path="/",
        secure=config.resolved_cookie_secure,
        httponly=True,
        samesite="strict",
    )
    return AuthState(admin=False)


@router.get("/me", name="me")
async def me(request: Request, auth: Auth, config: Config) -> AuthState:
    """Report whether the request carries a valid admin session; never 401."""
    return AuthState(admin=auth.check(request.cookies.get(config.auth.cookie_name)))
