import subprocess
import sys
from pathlib import Path
from typing import Final

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import DateTime, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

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


def test_uyedig_revision_renames_stored_values(create_database: DatabaseFactory) -> None:
    url = create_database()
    config = alembic_config(url)
    command.upgrade(config, "0004")
    engine = create_engine(with_driver(url, MIGRATION_DRIVER))
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO reviews (id, slug, artist_query, album_query, status, post_mode,"
                " tech, tech_auto, lookup_status, created_at, updated_at)"
                " VALUES ('r1', 'a-b', 'A', 'B', 'draft', 'text', '{}', '{}', 'done', now(), now())"
            )
        )
        for cover, origin, source in (
            ("c1", "deadwax", "discogs"),
            ("c2", "deadwax", "deadwax"),
            ("c3", "upload", "mine.png"),
        ):
            connection.execute(
                text(
                    "INSERT INTO covers (id, review_id, origin, source, path, width, height,"
                    " position, created_at)"
                    " VALUES (:id, 'r1', :origin, :source, 'x.jpg', 1, 1, 0, now())"
                ),
                {"id": cover, "origin": origin, "source": source},
            )
        connection.execute(
            text(
                "INSERT INTO dossiers (review_id, payload, deadwax_version, generated_at)"
                " VALUES ('r1', '{}', '0.9.3', now())"
            )
        )
    covers = text("SELECT origin, source FROM covers ORDER BY id")

    command.upgrade(config, "0005")
    with engine.connect() as connection:
        assert connection.execute(covers).all() == [
            ("uyedig", "discogs"),
            ("uyedig", "uyedig"),
            ("upload", "mine.png"),
        ]
        version = connection.execute(text("SELECT uyedig_version FROM dossiers")).scalar_one()
        assert version == "0.9.3"

    command.downgrade(config, "0004")
    with engine.connect() as connection:
        assert connection.execute(covers).all() == [
            ("deadwax", "discogs"),
            ("deadwax", "deadwax"),
            ("upload", "mine.png"),
        ]
    engine.dispose()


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


def test_slug_revision_backfills_unique_slugs(create_database: DatabaseFactory) -> None:
    url = create_database()
    config = alembic_config(url)
    command.upgrade(config, "0001")
    engine = create_engine(with_driver(url, MIGRATION_DRIVER))
    insert = text(
        "INSERT INTO reviews (id, artist_query, album_query, status, post_mode, tech, tech_auto,"
        " lookup_status, created_at, updated_at) VALUES (:id, :artist, 'Herzsprung', 'draft',"
        " 'caption', CAST(:tech AS jsonb), '{}', 'done', :created, :created)"
    )
    with engine.begin() as connection:
        for index, (artist, tech) in enumerate(
            [("gb", '{"artist": "GB —"}'), ("GB", "{}"), ("Гр", '{"title": ""}')]
        ):
            connection.execute(
                insert,
                {
                    "id": f"r{index}",
                    "artist": artist,
                    "tech": tech,
                    "created": f"2026-01-0{index + 1}",
                },
            )

    command.upgrade(config, "head")

    with engine.connect() as connection:
        slugs = connection.execute(text("SELECT id, slug FROM reviews ORDER BY id")).all()
    engine.dispose()
    assert [tuple(row) for row in slugs] == [
        ("r0", "gb-herzsprung"),
        ("r1", "gb-herzsprung-2"),
        ("r2", "gr-herzsprung"),
    ]


def test_archive_revision_upgrades_from_0002_and_accepts_the_status(
    create_database: DatabaseFactory,
) -> None:
    url = create_database()
    config = alembic_config(url)
    command.upgrade(config, "0002")
    engine = create_engine(with_driver(url, MIGRATION_DRIVER))
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO reviews (id, slug, artist_query, album_query, status, post_mode,"
                " tech, tech_auto, lookup_status, created_at, updated_at) VALUES"
                " ('r1', 'artist-album', 'Artist', 'Album', 'draft', 'caption', '{}', '{}',"
                " 'done', now(), now())"
            )
        )
    engine.dispose()

    command.upgrade(config, "head")

    engine = create_engine(with_driver(url, MIGRATION_DRIVER))
    with engine.begin() as connection:
        connection.execute(text("UPDATE reviews SET status = 'archive' WHERE id = 'r1'"))
        status = connection.execute(text("SELECT status FROM reviews WHERE id = 'r1'")).scalar()
        constraints = {
            row["name"]: row["sqltext"]
            for row in inspect(connection).get_check_constraints("reviews")
        }
    engine.dispose()

    assert status == "archive"
    assert "archive" in constraints["ck_reviews_review_status"]
    assert {"archive_cards", "vk_posts", "archive_card_posts"} <= table_names(url)


def test_release_parts_revision_upgrades_and_downgrades_from_0003(
    create_database: DatabaseFactory,
) -> None:
    url = create_database()
    config = alembic_config(url)
    command.upgrade(config, "0003")
    old_tables = table_names(url)
    command.upgrade(config, "head")
    assert table_names(url) == old_tables | {"archive_release_parts"}
    command.downgrade(config, "0003")
    assert table_names(url) == old_tables


def test_part_limit_revision_allows_eight_parts_and_downgrades_to_four(
    create_database: DatabaseFactory,
) -> None:
    url = create_database()
    config = alembic_config(url)
    command.upgrade(config, "0006")
    engine = create_engine(with_driver(url, MIGRATION_DRIVER))
    insert = text(
        "INSERT INTO archive_release_parts (id, review_id, part_index, artist, title,"
        " uyedig_version) VALUES (:id, 'r1', :index, 'A', 'B', '0.10.0')"
    )
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO reviews (id, slug, artist_query, album_query, status, post_mode,"
                " tech, tech_auto, lookup_status, created_at, updated_at) VALUES"
                " ('r1', 'a-b', 'A', 'B', 'archive', 'text', '{}', '{}', 'done', now(), now())"
            )
        )
        connection.execute(
            text(
                "INSERT INTO archive_cards (review_id, release_key, date_source, created_at,"
                " updated_at) VALUES ('r1', 'k1', 'none', now(), now())"
            )
        )
        connection.execute(insert, [{"id": f"p{i}", "index": i} for i in range(1, 9)])
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(insert, {"id": "p9", "index": 9})

    command.downgrade(config, "0005")

    with engine.connect() as connection:
        indexes = connection.scalars(
            text("SELECT part_index FROM archive_release_parts ORDER BY part_index")
        ).all()
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(insert, {"id": "p5", "index": 5})
    engine.dispose()
    assert indexes == [1, 2, 3, 4]
