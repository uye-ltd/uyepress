# API

- `src/app/main.py` defines the `create_app(settings, frontend_dir)` factory (run with `uvicorn app.main:create_app --factory`) and owns lifespan startup and shutdown: it opens the `Database` (which migrates it) and yields the `AppContainer` as request state; HTTP providers read it from the current `Request`.
- When `frontend_dir` (default: the untracked `app/frontend` package directory, filled by `scripts/sync-frontend.sh`) has an `index.html`, `create_app()` serves `GET /config.js` (the `APP_*` runtime config, `Cache-Control: no-store`) and mounts the client at `/`: `assets/` are immutable, other files `no-cache`, and unknown paths fall back to `index.html` except under `api/` and `assets/`, which stay 404. Routers registered before the mount take precedence.
- `src/app/api/health.py` provides `/live` and `/ready`. `/live` never touches external resources; `/ready` checks the database and answers 503 with `"database": "unavailable"` when it fails.
- Versioned routers and wire schemas live in `src/app/api/v1/` and are aggregated in `api/v1/__init__.py` (`/api/v1`). Keep routes thin: validate input, call a use case, map the result. Add a router module to an import-linter `layers` contract for `app.api.v1` once there are several.
- Raise service errors instead of catching them; `src/app/api/errors.py` renders them as RFC 9457 problem details through the `ERROR_STATUS` table (one line per error kind). Document extra statuses with `problem_responses(404)`.
- `src/app/api/dependencies/` wires adapters: `get_container`, `get_config`, `get_database`, and `get_unit_of_work` (a fresh `UnitOfWork` per request; the use case enters and commits it). A missing or unavailable backend yields a 503 problem response.
- Routers import services and wire schemas, never infrastructure modules directly (the dependency layer does).
- Test status codes, response schemas, problem details, and behavior when a backend is unavailable. See the [test guide](../../tests.md).
