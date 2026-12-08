# API

- `src/app/main.py` defines the `create_app()` factory (run with `uvicorn app.main:create_app --factory`) and owns lifespan startup and shutdown. Lifespan yields the `AppContainer` as request state; HTTP providers read it from the current `Request`.
- `src/app/api/health.py` provides `/live` and `/ready`. `/live` never touches external resources; `/ready` reports no dependencies until the database is added.
- Versioned routers and wire schemas live in `src/app/api/v1/` and are aggregated in `api/v1/__init__.py` (`/api/v1`). Keep routes thin: validate input, call a use case, map the result. Add a router module to an import-linter `layers` contract for `app.api.v1` once there are several.
- Raise service errors instead of catching them; `src/app/api/errors.py` renders them as RFC 9457 problem details through the `ERROR_STATUS` table (one line per error kind). Document extra statuses with `problem_responses(404)`.
- `src/app/api/dependencies/` wires adapters: `get_container` and `get_config`. A missing or unavailable backend yields a 503 problem response.
- Routers import services and wire schemas, never infrastructure modules directly (the dependency layer does).
- Test status codes, response schemas, problem details, and behavior when a backend is unavailable. See the [test guide](../../tests.md).
