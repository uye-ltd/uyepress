import json
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager
from http import HTTPStatus
from importlib.metadata import version
from pathlib import Path
from typing import Final, TypedDict, override

import structlog
from fastapi import FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.routing import APIRoute
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.types import Scope

from app.api.errors import register_error_handlers
from app.api.health import router as health_router
from app.api.v1 import router as v1_router
from app.config import Settings, load_frontend_config, load_settings
from app.container import AppContainer, open_container
from app.core.logging import configure_logging
from app.core.middleware import RequestMiddleware
from app.services.lookup import ReferenceLookup
from app.services.telegram import TelegramGateway

DISTRIBUTION: Final[str] = "uyepress"

# Built client, copied here by scripts/sync-frontend.sh and packaged into the wheel.
FRONTEND: Final[Path] = Path(__file__).parent / "frontend"

# Paths that never fall back to the client's index.html.
NO_FALLBACK_PREFIXES: Final[tuple[str, ...]] = ("api/", "assets/")


class State(TypedDict):
    """Lifespan state shared with requests."""

    container: AppContainer


def operation_id(route: APIRoute) -> str:
    """Generate stable OpenAPI operation IDs such as `health-live`."""
    return f"{route.tags[0]}-{route.name}" if route.tags else route.name


def render_runtime_config(values: Mapping[str, str]) -> str:
    """Render `/config.js` like client/scripts/runtime-config.ts."""
    # Escape `<` so a value cannot close the surrounding script element.
    body = json.dumps(values, separators=(",", ":"), sort_keys=True).replace("<", "\\u003c")
    return f"window.__APP_CONFIG__ = {body};\n"


class FrontendFiles(StaticFiles):
    """Serve the built client with cache headers and an index.html fallback for client routes."""

    @override
    async def get_response(self, path: str, scope: Scope) -> Response:
        try:
            response = await super().get_response(path, scope)
        except HTTPException as exc:
            if exc.status_code != HTTPStatus.NOT_FOUND or path.startswith(NO_FALLBACK_PREFIXES):
                raise
            response = await super().get_response("index.html", scope)
        if response.status_code == HTTPStatus.OK:
            immutable = path.startswith("assets/")
            response.headers["Cache-Control"] = (
                "public, max-age=31536000, immutable" if immutable else "no-cache"
            )
        return response


def mount_frontend(application: FastAPI, directory: Path) -> None:
    """Serve the built client and its runtime configuration."""
    runtime_config = render_runtime_config(load_frontend_config())

    @application.get("/config.js", include_in_schema=False)
    def config_js() -> Response:
        return Response(
            runtime_config,
            media_type="text/javascript; charset=utf-8",
            headers={"Cache-Control": "no-store"},
        )

    application.mount("/", FrontendFiles(directory=directory, html=True), name="frontend")


def create_app(
    settings: Settings | None = None,
    frontend_dir: Path = FRONTEND,
    *,
    reference_lookup: ReferenceLookup | None = None,
    telegram_gateway: TelegramGateway | None = None,
) -> FastAPI:
    """Build an application with isolated settings and lifecycle; tests may replace adapters."""
    config = settings if settings is not None else load_settings()
    docs = config.resolved_docs_enabled

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[State]:
        configure_logging(config.log_level, config.resolved_log_format)
        try:
            async with open_container(
                config,
                reference_lookup=reference_lookup,
                telegram_gateway=telegram_gateway,
            ) as container:
                structlog.get_logger().info("application_started", environment=config.environment)
                yield {"container": container}
        finally:
            structlog.get_logger().info("application_stopped")

    application = FastAPI(
        title=config.name,
        version=version(DISTRIBUTION),
        lifespan=lifespan,
        generate_unique_id_function=operation_id,
        docs_url="/docs" if docs else None,
        redoc_url="/redoc" if docs else None,
        openapi_url="/openapi.json" if docs else None,
    )

    allowed_hosts = sorted(set(config.allowed_hosts) | {"localhost", "127.0.0.1"})
    application.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=config.cors_origins,
        allow_credentials=config.cors_allow_credentials,
        allow_methods=["*"],
        allow_headers=config.cors_allow_headers,
        expose_headers=["X-Request-ID"],
    )
    application.add_middleware(GZipMiddleware, minimum_size=1000)
    application.add_middleware(RequestMiddleware)

    register_error_handlers(application)
    application.include_router(health_router)
    application.include_router(v1_router)
    if (frontend_dir / "index.html").is_file():
        mount_frontend(application, frontend_dir)

    return application
