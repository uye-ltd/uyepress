from collections.abc import Mapping
from http import HTTPStatus
from typing import Any, Final

import structlog
from pydantic import BaseModel
from starlette.responses import JSONResponse

PROBLEM_MEDIA_TYPE: Final[str] = "application/problem+json"


class Problem(BaseModel):
    """RFC 9457 problem details returned for every error response."""

    type: str = "about:blank"
    title: str
    status: int
    detail: Any = None
    instance: str | None = None
    request_id: str | None = None
    errors: list[dict[str, Any]] | None = None


def problem_response(
    status: int,
    *,
    detail: object = None,
    instance: str | None = None,
    errors: list[dict[str, Any]] | None = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    """Build a problem response that carries the current request ID."""
    problem = Problem(
        title=HTTPStatus(status).phrase,
        status=status,
        detail=detail,
        instance=instance,
        request_id=current_request_id(),
        errors=errors,
    )
    return render_problem(problem, headers)


def current_request_id() -> str | None:
    """Return the request ID bound to the current context."""
    request_id = structlog.contextvars.get_contextvars().get("request_id")
    return request_id if isinstance(request_id, str) else None


def render_problem(problem: Problem, headers: Mapping[str, str] | None = None) -> JSONResponse:
    """Render problem details as an `application/problem+json` response."""
    return JSONResponse(
        problem.model_dump(mode="json", exclude_none=True),
        status_code=problem.status,
        headers=headers,
        media_type=PROBLEM_MEDIA_TYPE,
    )
