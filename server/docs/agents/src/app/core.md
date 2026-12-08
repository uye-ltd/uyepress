# Core

- `src/app/core/` holds operational support and imports no business, HTTP-router, or infrastructure code.
- `logging.py`: `configure_logging()` routes stdlib and structlog records to stdout as JSON or console output. Lifespan calls it, so tests restore logging state.
- `middleware.py`: `RequestMiddleware` sets the request ID, adds security headers, writes the access log (route templates, not raw paths; `/live` and `/ready` are quiet), and logs unhandled errors once.
- `problems.py`: the `Problem` model and `problem_response()` for RFC 9457 bodies.
- Update `docs/observability.md` when changing log fields or headers.
- Ruff `banned-api` allows `logging.basicConfig`, `structlog.configure` and `logging.getLogger` only in `logging.py`; elsewhere use `structlog.get_logger()`.
- Start lifespan-scoped tasks with `context=contextvars.Context()` so the request-bound `request_id` does not leak into their logs (see the architecture guide).
