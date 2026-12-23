# Services

- `src/app/services/` holds use cases, transport-independent types, errors, and ports (`Protocol` interfaces). It never imports FastAPI, settings, database drivers, `aiogram`, or `uyedig`; import-linter enforces it.
- Express a port in service terms, beside the use case that needs it, without driver types.
- Expected failures raise a `ServiceError` subclass (`NotFoundError`, `ConflictError`, `InvalidInputError`, `UnavailableError` in `services/errors.py`); define feature-specific subclasses next to the feature (`ReviewNotFoundError`, `InvalidImageError`). Set `problem_type` on errors a client should tell apart (rendered as `urn:uyepress:problem:<name>`). Add a new error kind to the [error handlers](api.md) and to the architecture docs.
- Pydantic (not Pydantic Settings) may validate input in services, as `services/body.py` does for post bodies.
- A use case decides which operations form one transaction: it enters the `UnitOfWork` port (`services/unit_of_work.py`) and calls `commit()`; leaving without a commit discards the work. Do not commit inside individual repository methods.
- Use cases that need several transactions or outlive a request (`ReviewService`) take a unit-of-work factory and their ports in the constructor; `open_container()` builds them once per lifespan.
- Services import only the standard library, other service modules, Pydantic for input validation, and structlog. Use structlog only to log background work and swallowed failures; other logging belongs to infrastructure.
- Test use cases with in-memory fakes (`tests/fakes.py`), without FastAPI or a database.
