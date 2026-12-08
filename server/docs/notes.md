# Notes

## Build Backend

`uv_build` loads the `app` package from `src/`:

```toml
[tool.uv.build-backend]
module-name = "app"
module-root = "src"
```

The wheel includes `py.typed`, so type checkers use the package's inline annotations. It also includes everything else under `src/app/`, regardless of `.gitignore`: the Alembic environment in `app/infra/migrations/` and the client build in `app/frontend/` (untracked, produced by `scripts/sync-frontend.sh`).

## structlog Integration

`app.core.logging.configure_logging()` connects [structlog](https://www.structlog.org/) to stdlib logging through `ProcessorFormatter`:

- Application and library modules use stdlib loggers or structlog; their records share one stdout handler.
- Logs are JSON lines, or colourised `ConsoleRenderer` output with `UYEPRESS_LOG_FORMAT=console` (the default in development).
- Timestamps are ISO 8601 in UTC; the level and logger name are added to every event.
- `structlog.contextvars` fields are merged into every event; the request middleware binds the request ID this way.
- Uvicorn's loggers propagate to the root handler, and its access log is silenced because `RequestMiddleware` writes the access log.

Lifespan calls `configure_logging()`, which replaces the root handlers.
