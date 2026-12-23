# uyepress server

FastAPI backend of uyepress, a local editor for music reviews that publishes them to Telegram. The Python package is `app` (`src/app`); the distribution is `uyepress`.

Install development dependencies with `uv sync --all-groups`. Run `uv run poe serve` to serve the API on `127.0.0.1:8010` with reload; `GET /live` and `GET /ready` (which checks the database) answer `{"status": "ok", ...}`, and the OpenAPI schema is at `/docs` outside production.

## Data

Rows live in Postgres (`UYEPRESS_DATABASE__URL`, required). For local development, `docker compose up -d postgres` in the repository root starts Postgres 18 on `127.0.0.1:5433` with the `uyepress` database, the `uyepress_owner` role (migrations), and the `uyepress_app` role (row access only), as in production; `.env.example` holds the matching DSNs. Startup applies pending Alembic migrations as the owner (`UYEPRESS_DATABASE__MIGRATION_URL`, else the runtime DSN) under an advisory lock, so concurrent starts migrate once; `uv run poe migrate` applies them without starting the server.

Files live in `UYEPRESS_DATA_DIR` (default `~/Library/Application Support/Uyepress/`): `covers/` and the uyedig cache `uyedig-cache.sqlite`.

### Moving a SQLite database to Postgres

Earlier releases kept rows in `uyepress.db` in the data directory. Copy them once into an empty Postgres database at the latest revision (start the server once or run `uv run poe migrate` first):

```bash
uv run python -m app.tools.migrate_sqlite "$HOME/Library/Application Support/Uyepress/uyepress.db"
```

The tool opens the file read-only, requires the last SQLite revision (`0006`), copies every table in foreign-key order in one transaction, resets sequences, and prints per-table counts. It writes to `--target DSN` or the settings' owner DSN, and refuses tables that already hold rows unless `--force` replaces them. Copy `covers/` separately.

## API

All routes are under `/api/v1`; errors are RFC 9457 `application/problem+json`. Every route below needs the admin: the session cookie, or an access token from [Keycloak](#login-through-keycloak) (401 without either, 403 for a cross-site write, a missing role, or a login without a second factor); sign-in and the anonymous public reads follow the table. Responses without their own cache policy send `Cache-Control: no-store`.

| Route | Purpose |
| --- | --- |
| `POST /reviews` `{artist, album, year?, label?}` | Create a draft (201) and queue its uyedig lookup; `year` and `label` narrow the lookup. |
| `GET /reviews?status=&q=` | List reviews, newest change first; `status` includes `archive`; `q` matches every word against artist and album. |
| `GET`, `PATCH`, `DELETE /reviews/{id}` | Read, partially update (`body`, `tech`, `post_mode`, `cover_id`), or delete a review with its covers. |
| `POST /reviews/{id}/lookup` | Queue the lookup again (202); 409 while one is queued or running. |
| `GET /reviews/{id}/dossier` | The uyedig `Dossier`; 404 until a lookup has completed. |
| `GET /reviews/{id}/tag-suggestions` | Ranked genre hashtags of the dossier. |
| `POST /reviews/{id}/tech/reset` `{field}` | Restore one tech field to its dossier value; 409 before a lookup. |
| `GET`, `POST /reviews/{id}/covers` | List covers, or upload one (multipart `file`, 201); invalid images answer 422. |
| `GET /covers/{id}/image`, `/thumbnail` | The normalized JPEG and its 320 px thumbnail, cached as immutable. |
| `POST /render` `{body, tech, post_mode, cover_id, review_id?}` | Render an unsaved post: Telegram text, entities, UTF-16 length, limit, and problems; with `review_id`, the site link is added as in the sent post. |
| `GET /reviews/{id}/render` | Render the stored review the same way. |
| `POST /reviews/{id}/publish` `{channel_id, silent}` | Publish now (also from `scheduled` or `missed`); 422 lists blocking problems, 409 if already published or archived. |
| `POST /reviews/{id}/update-post` | Edit the published message to match the review; 409 if the post mode changed. |
| `POST /reviews/{id}/test-send` `{channel_id}` | Send a test copy; the review stays unchanged. Archive cards answer 409. |
| `POST`, `DELETE /reviews/{id}/schedule` `{channel_id, at, silent}` | Schedule (or move, or reschedule a missed one) at a future aware time; cancel back to a draft. Archive cards answer 409. |
| `GET /albums/tracks?url=` | Tracks of a Spotify or Bandcamp album for the player; 422 for other URLs, 503 without Spotify credentials. |
| `GET /albums/tracks/{id}/stream?url=` | A fresh, short-lived audio URL of a Bandcamp track. |
| `GET /albums/spotify-client` | The public Spotify client ID for browser sign-in; `null` when unset. |
| `GET`, `POST /channels`; `PATCH`, `DELETE /channels/{id}` | Manage target channels (`title`, `chat_id`, `is_test`, `position`). |
| `POST /channels/{id}/check` | Ask Telegram whether the bot can post there: `{ok, title, username, chat_type, problems}`. |

Sign-in and public reads ([public reader guide](docs/agents/features/reader.md)):

| Route | Purpose |
| --- | --- |
| `POST /auth/login` `{password}` | Check the admin password and set the `HttpOnly`, `SameSite=Strict` session cookie; 401 for a wrong password or disabled sign-in, 429 with `Retry-After` after repeated failures. |
| `POST /auth/logout`, `GET /auth/me` | Remove the cookie; report `{admin, denied, keycloak}` (never 401 or 403). |
| `GET /public/reviews?q=&tags=&decade=&year=&sort=&cursor=&limit=` | Published reviews with tag, decade, and year facets and a cursor. |
| `GET /public/reviews/{slug}` | A published or archive review with its rendered text, source posts, links, and albums; an old ID answers 308 to the slug path. |
| `GET /public/reviews/{slug}/related`, `/dossier` | Same artist, label, and hashtags; the dossier without errors, metrics, discrepancies, and external IDs. |
| `GET /public/reviews/{slug}/part-references` | Ordered public dossiers for a multi-release archive card, with a null dossier for each part without a confirmed match. |
| `GET /public/reviews/{slug}/albums/{service}/tracks`, `.../tracks/{id}/stream`, `GET /public/spotify-client` | The album player for the review's own album. |
| `GET /public/covers/{id}/image`, `/thumbnail` | Selected covers of visible reviews and covers of their archive release parts. |
| `GET /public/meta?path=` | `<head>` tags (title, description, canonical, Open Graph) for nginx SSI; never an error. |

Public reads show `published` and `archive` reviews, answer 404 for drafts, scheduled, and missed ones, and send `Cache-Control: public, max-age=60, stale-while-revalidate=300`.

Sending endpoints answer 503 without a bot token, 502 when Telegram rejects a request or is unreachable, 409 when the bot lost access to the chat, and 429 with `Retry-After` under flood control. Problem `type`s of these errors are `urn:uyepress:problem:<name>`.

`uv run poe openapi` writes the schema to `../client/openapi/openapi.json` (`python -m app.openapi <path>`); the client generates its typed API from it.

## Configuration

Optional `UYEPRESS_*` environment variables and an untracked `.env` configure the server; `.env.example` lists each one. Nested settings use `__`. `app.config.Settings` holds the defaults, and `create_app()` loads it once per application.

`UYEPRESS_PUBLIC_BASE_URL` (default `http://localhost:8011`, production `https://press.uye.rocks`) is the public site origin: link previews use it for absolute URLs, and every Telegram post ends with a `uyepress` link to `<origin>/reviews/<slug>` unless the host is loopback. `UYEPRESS_SITE_DESCRIPTION` is the default preview description.

After a reference lookup, the cover viewer offers up to `UYEPRESS_COVERS__MAX_CANDIDATES` covers (default 6). Downloads favor different sources. The server uses `UYEPRESS_COVERS__MIN_SIZE` (default 1000 px) when requesting and ranking covers, and preserves the author’s selection.

Under every published review, the reader groups related reviews. `UYEPRESS_READER__SHARED_TAGS_MIN` (default 3) is how many hashtags two reviews must share for the shared-tags group.

### Login through Keycloak

Set `UYEPRESS_KEYCLOAK__ISSUER` (the public URL of the realm) and `UYEPRESS_KEYCLOAK__INTERNAL_URL` (its URL on the container network, for the signing keys) to accept logins through Keycloak and [uye-gate](https://github.com/uye-ltd/uye-gate) beside the password. Neither is a secret, and neither is needed for local development. A login needs a second factor and the role `admin` of the client `uyepress`; the [public reader guide](docs/agents/features/reader.md#login-through-keycloak) lists the checks and answers.

## Credentials

Only the database DSN is required; every other credential is optional. Set them in the untracked `server/.env` (see `.env.example`) and restart the server.

### Postgres (`UYEPRESS_DATABASE__URL`, `UYEPRESS_DATABASE__MIGRATION_URL`)

1. Locally, run `docker compose up -d postgres` in the repository root and copy both DSN lines from `.env.example`; their passwords are local development values.
2. In production, the infra-postgres tenant `uyepress` provides the passwords of `uyepress_app` and `uyepress_owner`.
3. Set `UYEPRESS_DATABASE__URL=postgresql+asyncpg://uyepress_app:<password>@<host>:5432/uyepress` (runtime) and `UYEPRESS_DATABASE__MIGRATION_URL=postgresql+psycopg://uyepress_owner:<password>@<host>:5432/uyepress` (migrations at startup). URL-encode special characters in passwords. The driver part may be omitted; the server picks asyncpg and psycopg itself.

### Admin password (`UYEPRESS_AUTH__ADMIN_PASSWORD_HASH`, `UYEPRESS_AUTH__SESSION_SECRET`)

Without a hash the server starts, but admin sign-in is disabled and every admin route answers 401.

1. Run `uv run python -m app.tools.hash_password` in `server/` and type the password twice (no echo); it prints an argon2id hash. In scripts, pipe the password: `printf '%s\n' "$PASSWORD" | uv run python -m app.tools.hash_password`.
2. Set `UYEPRESS_AUTH__ADMIN_PASSWORD_HASH='<hash>'` in `server/.env`. Keep the single quotes: the hash contains `$`, which Docker Compose and shells would otherwise expand.
3. Generate the cookie key with `openssl rand -hex 32` and set `UYEPRESS_AUTH__SESSION_SECRET`. Without it, a random key is used per process and sessions end on restart.
4. Restart the server and sign in. Changing the hash or the secret signs every session out. Cookies are `Secure` in production; set `UYEPRESS_AUTH__COOKIE_SECURE=true` for HTTPS elsewhere.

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

### uyedig sources

Reference lookups can use sources that require no keys. Set up TRAWL for HTML lookups and
add credentials for the sources you use.

1. From the repository root, run `docker compose up -d trawl` and check
   `curl -fsS http://127.0.0.1:8192/health`.
2. Keep `UYEPRESS_UYEDIG__BROWSER_BACKEND=trawl` in `server/.env`. The host default for
   `UYEPRESS_UYEDIG__TRAWL_URL` is `http://127.0.0.1:8192/scrape`. Set it explicitly if
   you run TRAWL elsewhere. The Compose server uses `http://trawl:8191/scrape`.
3. For Genius, sign in at <https://genius.com/api-clients>, create an API client, and
   generate a client access token. Put it in `UYEPRESS_UYEDIG__GENIUS_TOKEN`.
4. For SoundCloud, register an app at <https://soundcloud.com/you/apps>, open its
   credentials, and copy the client ID into `UYEPRESS_UYEDIG__SOUNDCLOUD_CLIENT_ID`.
5. Add any other keys below to `server/.env` and restart FastAPI.

- `UYEPRESS_UYEDIG__LASTFM_API_KEY`: create an API account at <https://www.last.fm/api/account/create> and copy the API key.
- `UYEPRESS_UYEDIG__DISCOGS_TOKEN`: in Discogs, open Settings → Developers (<https://www.discogs.com/settings/developers>) and generate a personal access token.
- `UYEPRESS_SPOTIFY__CLIENT_ID` and `UYEPRESS_SPOTIFY__CLIENT_SECRET`: create an app at <https://developer.spotify.com/dashboard>, then copy its client ID and client secret from the app settings. They also let the album player list Spotify tracks; the client ID, but never the secret, reaches the browser. See [Listening to albums](#listening-to-albums).
- `UYEPRESS_UYEDIG__YOUTUBE_API_KEY`: in Google Cloud Console, create a project, enable "YouTube Data API v3", and create an API key under APIs & Services → Credentials.

### Listening to albums

The album player beside the post preview plays Spotify albums in the browser, and Bandcamp albums without an account.

1. Set the Spotify client ID and secret above, and restart the server.
2. In the Spotify app settings, add the redirect URIs `http://127.0.0.1:8011/` (and `http://127.0.0.1:8012/` for the containers), exactly as written (with the trailing slash). Spotify refuses `localhost`.
3. Open uyepress at `http://127.0.0.1:8011/` (or `http://127.0.0.1:8012/` for the containers), not `localhost`, and press **Connect Spotify** in the player.
4. The owner of the Spotify app and the listener need Spotify Premium. While the Spotify app is in development mode, add every other listener under User Management in its settings (name and Spotify email).

## Layout

Packages are layered; a layer imports only layers below it: `openapi` | `tools` → `main` → `api` → `container` → `infra` → `services` | `core` | `config`. import-linter enforces the contracts in `pyproject.toml`.

| Package | Purpose |
| --- | --- |
| `tools` | One-off command-line tools; `migrate_sqlite` copies a legacy SQLite database into Postgres, `import_vk_archive` imports the verified UYEBAR ledger, and `enrich_vk_archive_batches` runs its reference lookups in resumable windows. |
| `api` | `/live`, `/ready`, the versioned `/api/v1` router, RFC 9457 error handlers, and dependency wiring. |
| `container` | `AppContainer`: resources owned by one application lifespan. |
| `infra` | Postgres engine, unit of work, ORM models, Alembic migrations, repositories, the uyedig lookup, the Spotify and Bandcamp clients, cover files, and the background job runner. |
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
uv run poe migrate      # alembic upgrade head on the configured Postgres database
uv run poe openapi      # write the OpenAPI schema for the client
```

Tests run in parallel and random order with sockets blocked except loopback, against Postgres: `UYEPRESS_TEST_DATABASE_URL` (a superuser DSN, as in CI) or else a throwaway `postgres:18` container started through Docker; reproduce an order-dependent failure with `uv run pytest -n 0 -p randomly --randomly-seed=<seed>`.
