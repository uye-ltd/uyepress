from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.api.dependencies.auth import authenticate_admin
from app.api.dependencies.container import get_container
from app.api.v1.schemas import AuthState
from app.container import AppContainer
from app.services.identity import AccessDeniedError, AdminRequiredError, Denial

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/me", name="me")
async def me(
    request: Request,
    container: Annotated[AppContainer, Depends(get_container)],
) -> AuthState:
    """Report whether the request comes from the admin; never 401 or 403."""
    admin = False
    denied: Denial | None = None
    try:
        await authenticate_admin(request, container)
        admin = True
    except AdminRequiredError:
        pass
    except AccessDeniedError as exc:
        denied = exc.problem_type
    return AuthState(admin=admin, denied=denied, keycloak=container.identities is not None)
