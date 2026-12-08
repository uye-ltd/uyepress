# Infrastructure

- `src/app/infra/` holds database and external clients, readiness checks, and adapters for service ports. It never imports FastAPI, Starlette, or `app.api`.
- `src/app/infra/db.py`: `Database` owns the async SQLAlchemy engine for the SQLite file (`sqlite+aiosqlite`) and its `async_sessionmaker`. `open()` applies migrations and creates the engine; `close()` disposes it; `check()` backs `/ready`. Every connection sets `journal_mode=WAL`, `foreign_keys=ON`, and `busy_timeout`.
- `SqlUnitOfWork` implements the `UnitOfWork` port from `app.services.unit_of_work`: one session per unit, `commit()` and `rollback()` explicit, and exit closes the session, discarding uncommitted work. Repositories (from stage 2) use its `session` and never commit.
- `src/app/infra/models.py` holds the SQLAlchemy 2.0 ORM models. IDs are UUID4 strings; timestamps use `UTCDateTime` (aware UTC in Python, naive UTC in SQLite; naive input raises); closed value sets are non-native `Enum` columns with CHECK constraints. Schema changes need a revision; see the [migrations guide](../../migrations.md).
- Adapters implement ports defined in `app/services/`. The app lifespan owns client lifecycles and places them in `AppContainer` (`src/app/container.py`); HTTP code reaches them through `app/api/dependencies/`.
- Client creation must not require a reachable external service at startup; an outage affects `/ready` only.
- Test infrastructure on a real temporary SQLite file (`tests/infra/`).
- Every package with more than one module gets an exhaustive import-linter `layers` contract in `pyproject.toml`.
