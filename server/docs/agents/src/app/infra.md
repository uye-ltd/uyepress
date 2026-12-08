# Infrastructure

- `src/app/infra/` holds database and external clients, readiness checks, and adapters for service ports. It never imports FastAPI, Starlette, or `app.api`.
- It is empty for now; the next stage adds the SQLite engine, session factory, and unit of work in `app.infra.db`, and `/ready` then checks the database. See the [migrations guide](../../migrations.md).
- Adapters implement ports defined in `app/services/`. The app lifespan owns client lifecycles and places them in `AppContainer` (`src/app/container.py`); HTTP code reaches them through `app/api/dependencies/`.
- Client creation must not require a reachable external service at startup; an outage affects `/ready` only.
- Every package with more than one module gets an exhaustive import-linter `layers` contract in `pyproject.toml`.
