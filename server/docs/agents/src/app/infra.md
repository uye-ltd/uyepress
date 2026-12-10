# Infrastructure

- `src/app/infra/` holds database and external clients, readiness checks, and adapters for service ports. It never imports FastAPI, Starlette, or `app.api`.
- `src/app/infra/db.py`: `Database` owns the async SQLAlchemy engine for the SQLite file (`sqlite+aiosqlite`) and its `async_sessionmaker`. `open()` applies migrations and creates the engine; `close()` disposes it; `check()` backs `/ready`. Every connection sets `journal_mode=WAL`, `foreign_keys=ON`, and `busy_timeout`.
- `SqlUnitOfWork` implements the `UnitOfWork` port from `app.services.unit_of_work`: one session per unit, `commit()` and `rollback()` explicit, and exit closes the session, discarding uncommitted work.
- `src/app/infra/repositories.py`: `SqlReviewUnitOfWork` wraps a `SqlUnitOfWork` and exposes the review, dossier, and cover repositories, which map ORM rows to service dataclasses, flush, and never commit. Tech parts are stored as JSON and read back tolerantly (missing fields and link slots get defaults).
- `src/app/infra/deadwax.py`, `jobs.py`, `covers.py`, `cover_downloader.py`, and `clock.py` implement the `ReferenceLookup`, `JobQueue`, `CoverStore`, `CoverDownloader`, and `Clock` (`services/clock.py`) ports (`open_cover_downloader()` holds one `httpx.AsyncClient` per lifespan); see the [reviews feature guide](../../features/reviews.md).
- `src/app/infra/telegram.py` implements `TelegramGateway` with aiogram and maps its errors; `src/app/infra/scheduler.py` runs scheduled publications. See the [publishing feature guide](../../features/publishing.md).
- `src/app/infra/albums.py` implements `SpotifyAlbums` and `BandcampAlbums` over one `httpx.AsyncClient` per lifespan; see the [album player guide](../../features/albums.md). `src/app/infra/http.py` reads response bodies up to a size limit.
- `src/app/infra/album_cache.py` implements `AlbumCache` (stored album track lists, one transaction per call, unreadable rows read as missing); see the [album player guide](../../features/albums.md).
- `src/app/infra/models.py` holds the SQLAlchemy 2.0 ORM models. IDs are UUID4 strings; timestamps use `UTCDateTime` (aware UTC in Python, naive UTC in SQLite; naive input raises); closed value sets are non-native `Enum` columns with CHECK constraints. Schema changes need a revision; see the [migrations guide](../../migrations.md).
- Adapters implement ports defined in `app/services/`. `open_container()` in `src/app/container.py` owns client lifecycles (database, deadwax client, job runner, bot, scheduler) and places them in `AppContainer`; HTTP code reaches them through `app/api/dependencies/`.
- Client creation must not require a reachable external service at startup; an outage affects `/ready` only.
- Test infrastructure on a real temporary SQLite file (`tests/infra/`).
- Every package with more than one module gets an exhaustive import-linter `layers` contract in `pyproject.toml`.
