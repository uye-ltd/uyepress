# Migrations

- The Alembic environment lives in `src/app/infra/migrations/` so the wheel ships it; `alembic.ini` points to it, and mypy checks it. It is not a Python package, so import-linter and `pkgutil` skip it.
- `src/app/infra/migrations/env.py` targets `app.infra.models.Base.metadata` with `render_as_batch=True` (SQLite cannot alter most constraints in place). It uses the URL passed by `app.infra.db.upgrade_database`, or, from the CLI, the `uyepress.db` file in the settings' `data_dir`.
- Lifespan runs `upgrade head` on startup in a worker thread (`Database.open()`), creating `data_dir` if missing. `uv run poe migrate` (`alembic upgrade head`) does the same from the CLI; set `UYEPRESS_DATA_DIR` to target another directory.
- Add a revision for every ORM schema change: `uv run alembic revision --autogenerate -m '<message>'` with `UYEPRESS_DATA_DIR` pointing at a scratch directory upgraded to head. Review the output: Enum columns already carry their CHECK constraints, so delete duplicated `sa.CheckConstraint` lines, and keep revisions free of `app` imports (`render_item` renders custom types such as `UTCDateTime` as `sa.DateTime()`).
- Number revisions sequentially (`--rev-id 0002`). Each `upgrade` and `downgrade` has a one-line docstring (the template adds them).
- `tests/infra/test_migrations.py` upgrades a temporary database and asserts that autogenerate finds no difference from the metadata; it must stay green after each schema change.
- Migrations run without `PRAGMA foreign_keys=ON`, because batch mode recreates tables and would otherwise cascade deletes.
