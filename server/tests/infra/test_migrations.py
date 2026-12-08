import subprocess
import sys
from pathlib import Path
from typing import Final

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import DateTime, create_engine, inspect

from app.infra.db import alembic_config, database_url, render_item, upgrade_database
from app.infra.models import Base, UTCDateTime

SERVER: Final[Path] = Path(__file__).parents[2]


def table_names(path: Path) -> set[str]:
    engine = create_engine(database_url(path, driver="pysqlite"))
    try:
        with engine.connect() as connection:
            return set(inspect(connection).get_table_names())
    finally:
        engine.dispose()


def test_upgrade_matches_the_orm_metadata(tmp_path: Path) -> None:
    path = tmp_path / "nested" / "uyepress.db"

    upgrade_database(path)
    engine = create_engine(database_url(path, driver="pysqlite"))
    with engine.connect() as connection:
        diff = compare_metadata(MigrationContext.configure(connection), Base.metadata)
    engine.dispose()

    assert diff == []
    assert table_names(path) >= set(Base.metadata.tables)


def test_upgrade_is_idempotent_and_reversible(tmp_path: Path) -> None:
    path = tmp_path / "uyepress.db"

    upgrade_database(path)
    upgrade_database(path)
    command.downgrade(alembic_config(path), "base")

    assert table_names(path) == {"alembic_version"}


def test_offline_mode_renders_sql(capsys: pytest.CaptureFixture[str], tmp_path: Path) -> None:
    command.upgrade(alembic_config(tmp_path / "uyepress.db"), "head", sql=True)

    assert "CREATE TABLE reviews" in capsys.readouterr().out


def test_without_a_url_the_settings_database_is_used(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setenv("UYEPRESS_DATA_DIR", str(tmp_path / "from-settings"))
    config = alembic_config(tmp_path / "ignored.db")
    config.set_main_option("sqlalchemy.url", "")

    command.upgrade(config, "head")

    assert "reviews" in table_names(tmp_path / "from-settings" / "uyepress.db")
    assert not (tmp_path / "ignored.db").exists()


def test_cli_upgrades_the_configured_data_dir(tmp_path: Path) -> None:
    data_dir = tmp_path / "cli"

    subprocess.run(  # noqa: S603
        [sys.executable, "-m", "alembic", "-c", str(SERVER / "alembic.ini"), "upgrade", "head"],
        capture_output=True,
        check=True,
        cwd=tmp_path,
        env={"PATH": "", "HOME": str(tmp_path), "UYEPRESS_DATA_DIR": str(data_dir)},
    )

    assert "publications" in table_names(data_dir / "uyepress.db")


def test_custom_types_render_as_their_implementation() -> None:
    assert render_item("type", UTCDateTime(), None) == "sa.DateTime()"
    assert render_item("type", DateTime(), None) is False
    assert render_item("column", UTCDateTime(), None) is False
