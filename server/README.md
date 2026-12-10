# uyepress server

FastAPI backend of uyepress, a local editor for music reviews that publishes them to Telegram. The Python package is `app` (`src/app`); the distribution is `uyepress`.

Install development dependencies with `uv sync --all-groups`. Run `uv run poe serve` to serve the API on `127.0.0.1:8010` with reload; `GET /live` and `GET /ready` (which checks the database) answer `{"status": "ok", ...}`, and the OpenAPI schema is at `/docs` outside production. When `scripts/sync-frontend.sh` has copied the client build into `src/app/frontend/`, the server also serves it at `/` with its runtime configuration at `/config.js` (from `APP_*` variables, as in `client/scripts/runtime-config.ts`); the wheel includes that directory.

## Data

Data lives in `UYEPRESS_DATA_DIR` (default `~/Library/Application Support/Uyepress/`): the SQLite database `uyepress.db`, `covers/`, and the deadwax cache `deadwax-cache.sqlite`. Startup creates the directory and applies pending Alembic migrations; `uv run poe migrate` applies them without starting the server.

## API

All routes are under `/api/v1`; errors are RFC 9457 `application/problem+json`.

| Route | Purpose |
| --- | --- |
| `POST /reviews` `{artist, album}` | Create a draft (201) and queue its deadwax lookup. |
| `GET /reviews?status=&q=` | List reviews, newest change first; `q` matches every word against artist and album. |
| `GET`, `PATCH`, `DELETE /reviews/{id}` | Read, partially update (`body`, `tech`, `post_mode`, `cover_id`), or delete a review with its covers. |
| `POST /reviews/{id}/lookup` | Queue the lookup again (202); 409 while one is queued or running. |
| `GET /reviews/{id}/dossier` | The deadwax `Dossier`; 404 until a lookup has completed. |
| `GET /reviews/{id}/tag-suggestions` | Ranked genre hashtags of the dossier. |
| `POST /reviews/{id}/tech/reset` `{field}` | Restore one tech field to its dossier value; 409 before a lookup. |
| `GET`, `POST /reviews/{id}/covers` | List covers, or upload one (multipart `file`, 201); invalid images answer 422. |
| `GET /covers/{id}/image`, `/thumbnail` | The normalized JPEG and its 320 px thumbnail, cached as immutable. |
| `POST /render` `{body, tech, post_mode, cover_id}` | Render an unsaved post: Telegram text, entities, UTF-16 length, limit, and problems. |
| `GET /reviews/{id}/render` | Render the stored review the same way. |
| `POST /reviews/{id}/publish` `{channel_id, silent}` | Publish now (also from `scheduled` or `missed`); 422 lists blocking problems, 409 if already published. |
| `POST /reviews/{id}/update-post` | Edit the published message to match the review; 409 if the post mode changed. |
| `POST /reviews/{id}/test-send` `{channel_id}` | Send a test copy in any status; the review stays unchanged. |
| `POST`, `DELETE /reviews/{id}/schedule` `{channel_id, at, silent}` | Schedule (or move, or reschedule a missed one) at a future aware time; cancel back to a draft. |
| `GET /albums/tracks?url=` | Tracks of a Spotify or Bandcamp album for the player; 422 for other URLs, 503 without Spotify credentials. |
| `GET /albums/tracks/{id}/stream?url=` | A fresh, short-lived audio URL of a Bandcamp track. |
| `GET /albums/spotify-client` | The public Spotify client ID for browser sign-in; `null` when unset. |
| `GET`, `POST /channels`; `PATCH`, `DELETE /channels/{id}` | Manage target channels (`title`, `chat_id`, `is_test`, `position`). |
| `POST /channels/{id}/check` | Ask Telegram whether the bot can post there: `{ok, title, username, chat_type, problems}`. |

Sending endpoints answer 503 without a bot token, 502 when Telegram rejects a request or is unreachable, 409 when the bot lost access to the chat, and 429 with `Retry-After` under flood control. Problem `type`s of these errors are `urn:uyepress:problem:<name>`.

`uv run poe openapi` writes the schema to `../client/openapi/openapi.json` (`python -m app.openapi <path>`); the client generates its typed API from it.

## Configuration

Optional `UYEPRESS_*` environment variables and an untracked `.env` configure the server; `.env.example` lists each one. Nested settings use `__`. `app.config.Settings` holds the defaults, and `create_app()` loads it once per application.

After a reference lookup, the cover viewer offers up to `UYEPRESS_COVERS__MAX_CANDIDATES` covers (default 6). Downloads favor different sources. The server uses `UYEPRESS_COVERS__MIN_SIZE` (default 1000 px) when requesting and ranking covers, and preserves the author’s selection.

## Credentials

Every credential is optional: the server starts without any. Set them in the untracked `server/.env` (see `.env.example`) and restart the server.

### Telegram bot token (`UYEPRESS_TELEGRAM__BOT_TOKEN`)

Without it, publishing and channel checks answer 503; everything else works.

1. In Telegram, open [@BotFather](https://t.me/BotFather) and send `/newbot`; choose a name and a username ending in `bot`.
2. Copy the token BotFather replies with (`123456789:AA...`) into `UYEPRESS_TELEGRAM__BOT_TOKEN`. To rotate a leaked token, send `/revoke` to BotFather and update the variable.
3. Add the bot to each target channel as an administrator with the "Post messages" right ("Edit messages of others" is not needed: a bot edits its own posts). In a group, a plain member that may send messages is enough.
4. Register the channel in **Settings** with its `chat_id`:
   - a public channel: its `@username`, for example `@uyepress`;
   - a private channel or supergroup: the numeric ID `-100…`. To find it, forward a post from the channel to [@userinfobot](https://t.me/userinfobot) (or open the channel in Telegram Web, where the URL ends with `#-100…`);
   - a private chat with you (for test sends): your numeric user ID from @userinfobot, after you send `/start` to the bot.
5. Press "Check" for the channel (`POST /api/v1/channels/{id}/check`); it reports whether the bot can post.

`UYEPRESS_TELEGRAM__API_BASE_URL` points the bot at another Bot API server (a local `telegram-bot-api`); leave it unset for the official one.

### deadwax sources

Reference lookups work without keys; each key enables one more source.

- `UYEPRESS_DEADWAX__LASTFM_API_KEY`: create an API account at <https://www.last.fm/api/account/create> and copy the API key.
- `UYEPRESS_DEADWAX__DISCOGS_TOKEN`: in Discogs, open Settings → Developers (<https://www.discogs.com/settings/developers>) and generate a personal access token.
- `UYEPRESS_DEADWAX__SPOTIFY_CLIENT_ID` and `UYEPRESS_DEADWAX__SPOTIFY_CLIENT_SECRET`: create an app at <https://developer.spotify.com/dashboard>, then copy its client ID and client secret from the app settings. They also let the album player list Spotify tracks; the client ID, but never the secret, reaches the browser. See [Listening to albums](#listening-to-albums).
- `UYEPRESS_DEADWAX__YOUTUBE_API_KEY`: in Google Cloud Console, create a project, enable "YouTube Data API v3", and create an API key under APIs & Services → Credentials.

### Listening to albums

The album player beside the post preview plays Spotify albums in the browser, and Bandcamp albums without an account.

1. Set the Spotify client ID and secret above, and restart the server.
2. In the Spotify app settings, add the redirect URIs `http://127.0.0.1:8010/` and `http://127.0.0.1:8011/`, exactly as written (with the trailing slash). Spotify refuses `localhost`.
3. Open uyepress at `http://127.0.0.1:8010/` or `http://127.0.0.1:8011/`, not `localhost`, and press **Connect Spotify** in the player.
4. The owner of the Spotify app and the listener need Spotify Premium. While the Spotify app is in development mode, add every other listener under User Management in its settings (name and Spotify email).

## Layout

Packages are layered; a layer imports only layers below it: `main` → `api` → `container` → `infra` → `services` | `core` | `config`. import-linter enforces the contracts in `pyproject.toml`.

| Package | Purpose |
| --- | --- |
| `api` | `/live`, `/ready`, the versioned `/api/v1` router, RFC 9457 error handlers, and dependency wiring. |
| `container` | `AppContainer`: resources owned by one application lifespan. |
| `infra` | SQLite engine, unit of work, ORM models, Alembic migrations, repositories, the deadwax lookup, the Spotify and Bandcamp clients, cover files, and the background job runner. |
| `services` | Review use cases, the tech part rules, transport-independent types, errors, and ports. |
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
uv run poe openapi      # write the OpenAPI schema for the client
```

Tests run in parallel and random order with sockets blocked; reproduce an order-dependent failure with `uv run pytest -n 0 -p randomly --randomly-seed=<seed>`.
