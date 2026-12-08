# uyepress server

FastAPI backend of uyepress, a local editor for music reviews that publishes them to Telegram. The Python package is `app` (`src/app`); the distribution is `uyepress`.

Install development dependencies with `uv sync --all-groups`. Run `uv run poe serve` to serve the API on `127.0.0.1:8010` with reload; `GET /live` and `GET /ready` (which checks the database) answer `{"status": "ok", ...}`, and the OpenAPI schema is at `/docs` outside production. When `scripts/sync-frontend.sh` has copied the client build into `src/app/frontend/`, the server also serves it at `/` with its runtime configuration at `/config.js` (from `APP_*` variables, as in `client/scripts/runtime-config.ts`); the wheel includes that directory.

## Data

Data lives in `UYEPRESS_DATA_DIR` (default `~/Library/Application Support/Uyepress/`): the SQLite database `uyepress.db`, `covers/`, and the deadwax cache `deadwax-cache.sqlite`. Startup creates the directory and applies pending Alembic migrations; `uv run poe migrate` applies them without starting the server.

## Configuration

Optional `UYEPRESS_*` environment variables and an untracked `.env` configure the server; `.env.example` lists each one. Nested settings use `__`. `app.config.Settings` holds the defaults, and `create_app()` loads it once per application.

## Credentials

Every credential is optional: the server starts without any. Set them in the untracked `server/.env` (see `.env.example`) and restart the server.

### Telegram bot token (`UYEPRESS_TELEGRAM__BOT_TOKEN`)

Without it, publishing endpoints answer 503.

1. In Telegram, open [@BotFather](https://t.me/BotFather) and send `/newbot`; choose a name and a username ending in `bot`.
2. Copy the token BotFather replies with (`123456789:AA...`) into `UYEPRESS_TELEGRAM__BOT_TOKEN`.
3. Add the bot to each target channel as an administrator allowed to post and edit messages.

### deadwax sources

Reference lookups work without keys; each key enables one more source.

- `UYEPRESS_DEADWAX__LASTFM_API_KEY`: create an API account at <https://www.last.fm/api/account/create> and copy the API key.
- `UYEPRESS_DEADWAX__DISCOGS_TOKEN`: in Discogs, open Settings → Developers (<https://www.discogs.com/settings/developers>) and generate a personal access token.
- `UYEPRESS_DEADWAX__SPOTIFY_CLIENT_ID` and `UYEPRESS_DEADWAX__SPOTIFY_CLIENT_SECRET`: create an app at <https://developer.spotify.com/dashboard>, then copy its client ID and client secret from the app settings.
- `UYEPRESS_DEADWAX__YOUTUBE_API_KEY`: in Google Cloud Console, create a project, enable "YouTube Data API v3", and create an API key under APIs & Services → Credentials.

## Layout

Packages are layered; a layer imports only layers below it: `main` → `api` → `container` → `infra` → `services` | `core` | `config`. import-linter enforces the contracts in `pyproject.toml`.

| Package | Purpose |
| --- | --- |
| `api` | `/live`, `/ready`, the versioned `/api/v1` router, RFC 9457 error handlers, and dependency wiring. |
| `container` | `AppContainer`: resources owned by one application lifespan. |
| `infra` | SQLite engine, unit of work, ORM models, Alembic migrations, and adapters for service ports. |
| `services` | Use cases, transport-independent types, errors, and ports. |
| `core` | structlog logging, request-ID middleware, and problem details. |
| `config` | Pydantic Settings. |

See [architecture](docs/architecture.md), [observability](docs/observability.md), and [notes](docs/notes.md). `src/app/infra/migrations/` holds the Alembic environment and revisions.

## Checks

```bash
uv run poe check        # format check, lint, import contracts, strict mypy, tests with 95% branch coverage
uv run poe quick        # lint, import contracts, mypy
uv run poe test-fast    # tests without coverage
uv run poe fmt          # rewrite formatting
uv run poe audit        # pip-audit over the lockfile
uv run poe migrate      # alembic upgrade head on the data_dir database
```

Tests run in parallel and random order with sockets blocked; reproduce an order-dependent failure with `uv run pytest -n 0 -p randomly --randomly-seed=<seed>`.
