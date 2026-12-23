# Architecture and layer boundaries

The service exposes `/live`, `/ready`, and the `/api/v1` routes; it does not serve the client. Persistence is Postgres (`app/infra/db.py`, models in `app/infra/models.py`, Alembic revisions in `app/infra/migrations/`). The `/api/v1` routes manage reviews, their uyedig dossiers, tech parts, and covers ([reviews feature guide](agents/features/reviews.md)), and render, schedule, and publish posts to Telegram channels ([publishing feature guide](agents/features/publishing.md)). `/api/v1/albums` lists album tracks for the player (complete lists are stored in `album_cache`) ([album player guide](agents/features/albums.md)). Every `/api/v1` route needs the admin (a Keycloak access token or the session cookie) except `/api/v1/auth/*` and the anonymous, cacheable `/api/v1/public/*` reads of published and archive reviews ([public reader guide](agents/features/reader.md)).

## Layers

| Layer | Location | Responsibility | Allowed inward imports |
| --- | --- | --- | --- |
| Services | `app/services/` | Use cases, their transport-independent types, errors, and ports (`Protocol` interfaces) | Services, Python standard library, Pydantic (input validation), and structlog (background work and swallowed failures) |
| HTTP interface | `app/api/v1/`, `app/api/errors.py` and other routers | Pydantic wire schemas, status codes, error mapping, auth and thin HTTP handlers | Services and result types |
| Infrastructure | `app/infra/` | Database and external clients, connection lifecycle, readiness, and concrete adapters for service ports | Service ports, types, and configuration |
| Composition | `app/main.py`, `app/container.py`, and `app/api/dependencies/` | Build the FastAPI app and connect HTTP dependencies to concrete adapters | All layers as needed |
| Configuration | `app/config/` | Typed Pydantic Settings, environment loading, and code defaults | No business-layer dependency |
| Shared operational support | `app/core/` | Logging, ASGI middleware, and problem details | No business-layer, HTTP-router, or infrastructure dependency |

Business dependencies follow **HTTP → services ← infrastructure**. Services define ports without importing FastAPI, settings, or database drivers. Infrastructure implements those ports without importing HTTP code. `app/main.py` and `app/api/dependencies/` connect the layers; routers call use cases through that wiring.

### Rules

- A module or package whose name starts with `_` is imported only by modules in the same package and its subpackages.
- Services import no FastAPI, Starlette, Pydantic Settings, SQLAlchemy, asyncpg, psycopg, aiogram, uyedig, or other application layers. Infrastructure imports no HTTP code. Configuration and `app/core/` import no business, HTTP, or infrastructure code (`core` and `config` are the lowest layers).
- A new third-party dependency belongs to the lowest layer that needs it.
- Every package with more than one module has an exhaustive `layers` contract: a new module must be added to it.
- Packages installed only as transitive dependencies are not imported directly.

Import-linter checks these boundaries with `uv run poe lint-imports`; contracts are in `pyproject.toml`. Each package with several modules has an exhaustive `layers` contract, so a new module must be added to it; packages installed only transitively cannot be imported directly.

`app.config.Settings` holds defaults in code and reads `UYEPRESS_*` values from `.env` and the process environment. `create_app()` loads a fresh settings instance unless one is supplied explicitly. During lifespan, `open_container()` (`app/container.py`) opens the `Database`, the uyedig client (unless `create_app(reference_lookup=...)` supplies a replacement, as tests do), the `JobRunner`, and the Telegram bot when a token is set (or `create_app(telegram_gateway=...)`), opens the `KeycloakVerifier` when the realm is configured (or `create_app(identity_verifier=...)`), builds the `ReviewService`, `ChannelService`, `PublishingService`, `ReaderService`, and `AdminAuth`, recovers interrupted lookups and scheduled sends, starts the `Scheduler`, and yields an `AppContainer` as lifespan state, which Starlette copies into each `request.state`. HTTP providers resolve that container from the current `Request`, so two application instances have separate resources. Lifespan closes resources on shutdown, including after a failed startup. FastAPI `dependency_overrides` remain available to tests and are never changed by startup code.

## A request through the layers

1. An `app/api/` router validates HTTP input and calls a use case in `app/services/`. It maps the returned value to a Pydantic response model. Expected failures are raised as service errors (`NotFoundError`, `ConflictError`) and rendered by `app/api/errors.py` as RFC 9457 `application/problem+json` responses with the request ID.
2. The use case applies business rules. If it needs persistence, it accepts a port defined in `app/services/`, not a driver client.
3. An adapter in `app/infra/` implements the port. A dependency in `app/api/dependencies/` constructs or retrieves that adapter from lifespan-managed clients in the `AppContainer`.
4. `app/main.py` owns process-level setup and shutdown. The operational `/live` and `/ready` routes may access infrastructure state directly because they are not business use cases.

## Errors

Use cases raise service errors; `app/api/errors.py` renders them as RFC 9457 `application/problem+json` responses.

| Error | Base class | HTTP status |
| --- | --- | --- |
| `ServiceError` | `Exception` | Base for expected use-case failures; has no handler of its own |
| `NotFoundError` | `ServiceError` | 404 |
| `UnauthorizedError` (`AdminRequiredError`, `InvalidCredentialsError`) | `ServiceError` | 401 |
| `AccessDeniedError` (`RoleRequiredError`, `SecondFactorRequiredError`) | `ServiceError` | 403 |
| `LoginThrottledError` | `ServiceError` | 429, with `Retry-After` |
| `InvalidCursorError` | `InvalidInputError` | 422 |
| `ConflictError` | `ServiceError` | 409 |
| `InvalidInputError` | `ServiceError` | 422 |
| `InvalidImageError` | `InvalidInputError` | 422 |
| `PublishBlockedError` | `InvalidInputError` | 422, with the render problems in `errors` |
| `ChannelAccessError` | `ConflictError` | 409 |
| `UnavailableError` | `ServiceError` | 503 |
| `TelegramNotConfiguredError`, `IdentityUnavailableError` | `UnavailableError` | 503 |
| `UnsupportedAlbumUrlError` | `InvalidInputError` | 422 |
| `SpotifyNotConfiguredError` | `UnavailableError` | 503 |
| `AlbumNotFoundError`, `TrackNotPlayableError` | `NotFoundError` | 404 |
| `AlbumServiceError` | `ServiceError` | 502 |
| `TelegramError` | `ServiceError` | 502 (`TelegramRequestError`, `TelegramUnavailableError`) |
| `TelegramRateLimitError` | `TelegramError` | 429, with `Retry-After` |

A service error with a `problem_type` renders the problem `type` `urn:uyepress:problem:<problem_type>`; others render `about:blank`. Request validation failures return 422, other HTTP exceptions keep their status, and unhandled exceptions return 500; a missing or unavailable backend returns 503. Add a `ServiceError` subclass and one `ERROR_STATUS` entry in `app/api/errors.py` for each new kind of expected failure; subclasses inherit the status of the nearest mapped base class.

## Adding a feature

- Put use cases and their transport-independent rules and types in `app/services/`.
- Define a `Protocol` beside the use case when it needs persistence or an external service. Express it in service terms, without driver types.
- Implement that port in `app/infra/`. Register its client lifecycle in the app lifespan and expose the adapter through `app/api/dependencies/`.
- Add request/response schemas and a thin router in `app/api/v1/`, and include it in `app/api/v1/__init__.py`. Document extra error statuses with `problem_responses(404)`. Test use-case behavior without FastAPI or a database; test the HTTP mapping separately.

## Background tasks

Tasks created during a request inherit its context, including the structlog `request_id`. Start lifespan-scoped tasks with `context=contextvars.Context()` so request IDs do not leak into their logs:

```python
task = asyncio.create_task(worker(), context=contextvars.Context())
```

`app/infra/scheduler.py` runs the scheduled-publication loop this way, and `app/infra/jobs.py` runs reference lookups: `JobRunner` implements the `JobQueue` port, runs at most `lookup.max_concurrent_jobs` jobs at a time, logs a failed job without stopping the others, and cancels and awaits its tasks on shutdown.

## Resource and transaction ownership

- The app lifespan creates long-lived clients, places them in the `AppContainer`, and closes them on shutdown or failed startup. `Database.open()` first applies pending migrations (`upgrade head`, as the owner role, under a Postgres advisory lock) in a worker thread, then opens an asyncpg pool of at most `pool_size + max_overflow` connections.

## Storage

| Table | Columns |
| --- | --- |
| `reviews` | `id`, `slug` (unique), `artist_query`, `album_query`, `status` (`draft`, `scheduled`, `published`, `missed`, `archive`), `post_mode` (`caption`, `text`), `body` (ProseMirror JSON), `tech` and `tech_auto` (edited and dossier-derived tech part, JSON), `cover_id` → `covers` (`SET NULL`), `year_query`, `label_query` (optional lookup hints), `lookup_status` (`pending`, `running`, `done`, `failed`), `lookup_error`, `created_at`, `updated_at` |
| `dossiers` | `review_id` (primary key) → `reviews` (`CASCADE`), `payload` (uyedig dossier JSON), `uyedig_version`, `tag_suggestions` (ranked hashtags, JSON), `generated_at` |
| `covers` | `id`, `review_id` → `reviews` (`CASCADE`), `origin` (`upload`, `uyedig`), `source`, `public_url`, `path`, `thumbnail_path`, `width`, `height`, `source_format`, `position`, `created_at` |
| `channels` | `id`, `title`, `chat_id` (numeric or `@username`), `is_test`, `position`, `created_at` |
| `album_cache` | `url` (canonical album URL, primary key), `tracks` (JSON), `fetched_at` |
| `archive_cards` | `review_id` → `reviews` (`CASCADE`, primary key), `release_key` (unique), `published_at` (historical, nullable), `date_source` (`post`, `playlist`, `none`), `date_reason`, `source_playlists` (JSON), `primary_post_id`, `created_at`, `updated_at` |
| `archive_release_parts` | `id`, `review_id` → `archive_cards` (`CASCADE`), `part_index` (1–8, unique per review), `artist`, `title`, `year`, `label`, `dossier` (uyedig dossier JSON, nullable), `uyedig_version`, `cover_id` → `covers` (`SET NULL`) |
| `vk_posts` | `vk_id` (primary key), `post_url` (canonical from the VK id), `published_at`, `signature`, `body` (TipTap JSON), `created_at` |
| `archive_card_posts` | `review_id` → `archive_cards`, `vk_id` → `vk_posts`, primary key on both; many posts per card and cards per post |
| `publications` | `id`, `review_id` → `reviews` (`CASCADE`), `channel_id` → `channels` (`SET NULL`), `kind` (`channel`, `test`), `mode`, `message_id`, `silent`, `cover_id` (cover sent), `scheduled_at`, `claimed_at` (scheduler send started), `published_at`, `edited_at`, `error`, `created_at` |

IDs are UUID4 strings; timestamps are `timestamptz`, read back in UTC; JSON columns are `jsonb`. Cover file paths are relative to `covers/` in `data_dir`.
- A use case decides which operations form one transaction; the concrete unit of work performs the commit or rollback and rolls back any still-active transaction on exit. Do not commit inside each CRUD method.
- The application must start without credentials or external services other than its Postgres database; a missing Telegram token makes publishing endpoints answer 503 instead of blocking startup.
