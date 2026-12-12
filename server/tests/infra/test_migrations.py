import subprocess
import sys
from pathlib import Path
from typing import Final

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import DateTime, create_engine, inspect

from app.infra.db import (
    MIGRATION_DRIVER,
    alembic_config,
    render_item,
    upgrade_database,
    with_driver,
)
from app.infra.models import Base, UTCDateTime
from tests.conftest import DatabaseFactory

SERVER: Final[Path] = Path(__file__).parents[2]


def table_names(url: str) -> set[str]:
    engine = create_engine(with_driver(url, MIGRATION_DRIVER))
    try:
        with engine.connect() as connection:
            return set(inspect(connection).get_table_names())
    finally:
        engine.dispose()


def test_upgrade_matches_the_orm_metadata(create_database: DatabaseFactory) -> None:
    url = create_database()

    upgrade_database(url)
    engine = create_engine(with_driver(url, MIGRATION_DRIVER))
    with engine.connect() as connection:
        diff = compare_metadata(MigrationContext.configure(connection), Base.metadata)
    engine.dispose()

    assert diff == []
    assert table_names(url) >= set(Base.metadata.tables)


def test_upgrade_is_idempotent_and_reversible(create_database: DatabaseFactory) -> None:
    url = create_database()

    upgrade_database(url)
    upgrade_database(url)
    command.downgrade(alembic_config(url), "base")

    assert table_names(url) == {"alembic_version"}


def test_offline_mode_renders_sql(capsys: pytest.CaptureFixture[str]) -> None:
    command.upgrade(alembic_config("postgresql://offline/uyepress"), "head", sql=True)

    output = capsys.readouterr().out
    assert "CREATE TABLE reviews" in output
    assert "TIMESTAMP WITH TIME ZONE" in output
    assert "pg_advisory_xact_lock" not in output


def test_without_a_url_the_settings_database_is_used(
    monkeypatch: pytest.MonkeyPatch,
    create_database: DatabaseFactory,
) -> None:
    runtime, owner = create_database(), create_database()
    monkeypatch.setenv("UYEPRESS_DATABASE__URL", runtime)
    monkeypatch.setenv("UYEPRESS_DATABASE__MIGRATION_URL", owner)
    config = alembic_config(runtime)
    config.set_main_option("sqlalchemy.url", "")

    command.upgrade(config, "head")

    assert "reviews" in table_names(owner)
    assert table_names(runtime) == set()


def test_without_any_url_the_cli_explains_what_to_set() -> None:
    config = alembic_config("postgresql://unused/uyepress")
    config.set_main_option("sqlalchemy.url", "")

    with pytest.raises(RuntimeError, match="UYEPRESS_DATABASE__MIGRATION_URL"):
        command.upgrade(config, "head")


def test_cli_upgrades_the_configured_database(
    tmp_path: Path,
    create_database: DatabaseFactory,
) -> None:
    url = create_database()

    subprocess.run(  # noqa: S603
        [sys.executable, "-m", "alembic", "-c", str(SERVER / "alembic.ini"), "upgrade", "head"],
        capture_output=True,
        check=True,
        cwd=tmp_path,
        env={"PATH": "", "HOME": str(tmp_path), "UYEPRESS_DATABASE__URL": url},
    )

    assert "publications" in table_names(url)


def test_custom_types_render_as_their_implementation() -> None:
    assert render_item("type", UTCDateTime(), None) == "sa.DateTime(timezone=True)"
    assert render_item("type", DateTime(), None) is False
    assert render_item("column", UTCDateTime(), None) is False
