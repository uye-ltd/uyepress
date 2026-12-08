# Migrations

- `migrations/` is the Alembic environment; `alembic.ini` points to it, and mypy checks it. There are no revisions yet.
- `migrations/env.py` is a placeholder without metadata or a database URL. The next stage adds SQLite through `app.infra.db`: `env.py` then targets its metadata and URL with `render_as_batch=True`, and lifespan runs `upgrade head` at startup.
- Add an Alembic revision for every ORM schema change: `uv run alembic revision --autogenerate -m '<message>'`, then review it.
