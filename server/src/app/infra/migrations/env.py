from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from app.config import load_settings
from app.infra.db import database_url, render_item
from app.infra.models import Base

config = context.config
target_metadata = Base.metadata


def resolve_url() -> str:
    """Use the URL passed by `upgrade_database`, or the settings' database for the CLI."""
    url = config.get_main_option("sqlalchemy.url")
    if url:
        return url
    path = load_settings().database_path
    path.parent.mkdir(parents=True, exist_ok=True)
    return database_url(path, driver="pysqlite")


def run_migrations_offline() -> None:
    """Generate SQL without connecting to the database."""
    context.configure(
        url=resolve_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        render_as_batch=True,
        render_item=render_item,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations on a connection to the SQLite file."""
    engine = create_engine(resolve_url(), poolclass=pool.NullPool)
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            render_as_batch=True,
            render_item=render_item,
        )
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if config.config_file_name is not None:
    fileConfig(config.config_file_name)

if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
