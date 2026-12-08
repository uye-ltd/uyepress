# uyepress server

FastAPI backend of uyepress, a local editor for music reviews that publishes them to Telegram. The Python package is `app` (`src/app`); the distribution is `uyepress`.

Install development dependencies with `uv sync --all-groups`. Run `uv run poe serve` to serve the API on `127.0.0.1:8010` with reload; `GET /live` and `GET /ready` answer `{"status": "ok", ...}`, and the OpenAPI schema is at `/docs` outside production.

## Configuration

Optional `UYEPRESS_*` environment variables and an untracked `.env` configure the server; `.env.example` lists each one. Nested settings use `__`. `app.config.Settings` holds the defaults, and `create_app()` loads it once per application.

## Credentials

There are no secret settings yet. Every secret will be a `SecretStr`, set in the untracked `.env`, with the steps to obtain it listed here.

## Layout

Packages are layered; a layer imports only layers below it: `main` → `api` → `container` → `infra` → `services` | `core` | `config`. import-linter enforces the contracts in `pyproject.toml`.

| Package | Purpose |
| --- | --- |
| `api` | `/live`, `/ready`, the versioned `/api/v1` router, RFC 9457 error handlers, and dependency wiring. |
| `container` | `AppContainer`: resources owned by one application lifespan. |
| `infra` | Database and external clients and adapters for service ports (SQLite comes next). |
| `services` | Use cases, transport-independent types, errors, and ports. |
| `core` | structlog logging, request-ID middleware, and problem details. |
| `config` | Pydantic Settings. |

See [architecture](docs/architecture.md), [observability](docs/observability.md), and [notes](docs/notes.md). `migrations/` holds the Alembic environment; it has no revisions yet.

## Checks

```bash
uv run poe check        # format check, lint, import contracts, strict mypy, tests with 95% branch coverage
uv run poe quick        # lint, import contracts, mypy
uv run poe test-fast    # tests without coverage
uv run poe fmt          # rewrite formatting
uv run poe audit        # pip-audit over the lockfile
```

Tests run in parallel and random order with sockets blocked; reproduce an order-dependent failure with `uv run pytest -n 0 -p randomly --randomly-seed=<seed>`.
