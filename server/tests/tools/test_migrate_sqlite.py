import hashlib
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Final

import psycopg
import pytest
from sqlalchemy import Connection, Table

from app.infra.db import upgrade_database
from app.tools import migrate_sqlite
from app.tools.migrate_sqlite import Copier, MigrationError, main, migrate
from tests import postgres
from tests.conftest import DatabaseFactory

SCHEMA: Final[Path] = Path(__file__).parents[1] / "fixtures" / "sqlite_0006.sql"
ROWS: Final[str] = """
INSERT INTO channels VALUES ('ch', 'Main', '@main', 1, 0, '2026-12-08 16:36:36.246655');
INSERT INTO reviews (id, artist_query, album_query, status, post_mode, body, tech, tech_auto,
    cover_id, lookup_status, lookup_error, created_at, updated_at, year_query, label_query)
VALUES
    ('r1', 'Artist', 'Album', 'published', 'caption', '{"type": "doc"}', '{"tags": ["a"]}',
     '{}', 'c1', 'done', NULL, '2026-12-08 16:45:37.927158', '2026-12-09 10:00:00.000000',
     2019, 'Label'),
    ('r2', 'Other', 'Record', 'draft', 'text', 'null', '{}', '{}', NULL, 'failed', 'boom',
     '2026-12-11 01:03:09.920143', '2026-12-11 01:03:09.920143', NULL, NULL);
INSERT INTO covers VALUES ('c1', 'r1', 'deadwax', 'discogs', 'https://x/c.jpg', 'r1/c1.jpg',
    'r1/c1-thumb.jpg', 1200, 1200, 0, '2026-12-08 16:46:00.000000', 'png');
INSERT INTO dossiers (review_id, payload, deadwax_version, generated_at)
VALUES ('r1', '{"identity": {"artist": "Artist"}}', '0.6.0', '2026-12-08 16:46:00.000000');
INSERT INTO publications (id, review_id, channel_id, kind, mode, message_id, silent,
    scheduled_at, published_at, edited_at, error, created_at, cover_id, claimed_at)
VALUES ('p1', 'r1', 'ch', 'channel', 'caption', 42, 0, NULL, '2026-12-08 17:05:57.766525',
    NULL, NULL, '2026-12-08 17:05:00.000000', 'c1', NULL);
INSERT INTO album_cache VALUES ('https://a.bandcamp.com/album/x', '[{"id": "t"}]',
    '2026-12-10 23:30:37.950154');
"""
COUNTS: Final[dict[str, tuple[int, int]]] = {
    "album_cache": (1, 1),
    "channels": (1, 1),
    "reviews": (2, 2),
    "covers": (1, 1),
    "dossiers": (1, 1),
    "publications": (1, 1),
}


@pytest.fixture
def source(tmp_path: Path) -> Path:
    path = tmp_path / "uyepress.db"
    with sqlite3.connect(path) as connection:
        connection.executescript(SCHEMA.read_text() + ROWS)
    connection.close()
    return path


@pytest.fixture
def target(create_database: DatabaseFactory) -> str:
    url = create_database()
    upgrade_database(url)
    return url


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fetch(url: str, query: str) -> list[tuple[object, ...]]:
    with psycopg.connect(postgres.libpq_url(url)) as connection:
        return connection.execute(query).fetchall()


def test_copies_every_table_and_converts_types(source: Path, target: str) -> None:
    before = digest(source)

    assert migrate(source, target) == COUNTS

    assert digest(source) == before
    assert fetch(
        target, "SELECT id, cover_id, body, tech, created_at FROM reviews ORDER BY id"
    ) == [
        (
            "r1",
            "c1",
            {"type": "doc"},
            {"tags": ["a"]},
            datetime(2026, 12, 8, 16, 45, 37, 927158, UTC),
        ),
        ("r2", None, None, {}, datetime(2026, 12, 11, 1, 3, 9, 920143, UTC)),
    ]
    assert fetch(target, "SELECT jsonb_typeof(body) FROM reviews WHERE id = 'r2'") == [("null",)]
    assert fetch(target, "SELECT id, slug FROM reviews ORDER BY id") == [
        ("r1", "artist-album"),
        ("r2", "other-record"),
    ]
    assert fetch(target, "SELECT is_test FROM channels") == [(True,)]
    assert fetch(target, "SELECT silent, published_at FROM publications") == [
        (False, datetime(2026, 12, 8, 17, 5, 57, 766525, UTC))
    ]
    assert fetch(target, "SELECT tag_suggestions FROM dossiers") == [([],)]
    assert fetch(target, "SELECT uyedig_version FROM dossiers") == [("0.6.0",)]
    assert fetch(target, "SELECT origin, source FROM covers") == [("uyedig", "discogs")]


def test_refuses_a_filled_target_unless_forced(
    source: Path, target: str, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main([str(source), "--target", target]) == 0
    assert main([str(source), "--target", target]) == 1
    assert "not empty: album_cache, channels, reviews" in capsys.readouterr().err

    assert main([str(source), "--target", target, "--force"]) == 0

    output = capsys.readouterr().out
    assert "reviews                2" in output
    assert output.startswith(f"Copied {source} into postgresql")
    assert fetch(target, "SELECT count(*) FROM covers") == [(1,)]


def test_target_defaults_to_the_owner_dsn_from_settings(
    source: Path, target: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("UYEPRESS_DATABASE__URL", "postgresql://unused@127.0.0.1:1/x")
    monkeypatch.setenv("UYEPRESS_DATABASE__MIGRATION_URL", target)

    assert main([str(source)]) == 0
    assert fetch(target, "SELECT count(*) FROM reviews") == [(2,)]


def test_requires_a_target(source: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert main([str(source)]) == 2
    assert "--target" in capsys.readouterr().err


def test_refuses_a_target_behind_head(source: Path, create_database: DatabaseFactory) -> None:
    with pytest.raises(MigrationError, match="uv run poe migrate"):
        migrate(source, create_database())


def test_refuses_another_source_revision(source: Path, target: str) -> None:
    with sqlite3.connect(source) as connection:
        connection.execute("UPDATE alembic_version SET version_num = '0005'")
    connection.close()

    with pytest.raises(MigrationError, match="revision 0005"):
        migrate(source, target)


def test_refuses_columns_the_baseline_does_not_know(source: Path, target: str) -> None:
    with sqlite3.connect(source) as connection:
        connection.execute("ALTER TABLE channels ADD COLUMN extra TEXT")
    connection.close()

    with pytest.raises(MigrationError, match="Columns of channels"):
        migrate(source, target)


def test_refuses_a_missing_file(tmp_path: Path, target: str) -> None:
    with pytest.raises(MigrationError, match="does not exist"):
        migrate(tmp_path / "missing.db", target)


def test_a_count_mismatch_rolls_back(
    source: Path, target: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    count = Copier._count

    def inflated(connection: Connection, table: Table) -> int:
        extra = 1 if connection.dialect.name == "sqlite" else 0
        return count(connection, table) + extra

    monkeypatch.setattr(Copier, "_count", staticmethod(inflated))

    with pytest.raises(MigrationError, match="Row counts differ"):
        migrate(source, target)
    assert fetch(target, "SELECT count(*) FROM reviews") == [(0,)]


def test_sqlite_url_is_read_only(tmp_path: Path) -> None:
    url = migrate_sqlite.sqlite_url(tmp_path / "a b.db")

    assert url.endswith("/a%20b.db?mode=ro&uri=true")


def test_fill_slugs_uses_tech_names_and_suffixes() -> None:
    rows: list[dict[str, object]] = [
        {
            "id": "b",
            "created_at": "2",
            "tech": {"artist": "GB", "title": "X"},
            "artist_query": "q",
            "album_query": "q",
        },
        {
            "id": "a",
            "created_at": "1",
            "tech": {"artist": " "},
            "artist_query": "GB",
            "album_query": "X",
        },
        {"id": "c", "created_at": "3", "tech": None, "artist_query": "Y", "album_query": "Z"},
    ]

    migrate_sqlite.fill_slugs(rows)

    assert [row["slug"] for row in rows] == ["gb-x-2", "gb-x", "y-z"]
