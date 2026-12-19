"""Copy the rows of a legacy SQLite database into Postgres, once.

Usage: `uv run python -m app.tools.migrate_sqlite <uyepress.db> [--target DSN] [--force]`.
The SQLite file is opened read-only. The target defaults to the settings' owner DSN
(`UYEPRESS_DATABASE__MIGRATION_URL`, else `UYEPRESS_DATABASE__URL`) and must already be at the
latest revision; start the server once or run `uv run poe migrate` first.
"""

import argparse
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Final, final
from urllib.parse import quote

from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import (
    ColumnElement,
    Connection,
    Table,
    Update,
    column,
    create_engine,
    func,
    insert,
    inspect,
    select,
    text,
    update,
)

from app.config import load_settings
from app.infra.db import MIGRATION_DRIVER, alembic_config, describe_url, with_driver
from app.infra.models import Base
from app.services.slugs import slug_base, unique_slug

# The last SQLite revision. Its tables and columns equal the Postgres baseline (0001); only the
# storage differs, and the ORM column types convert it while rows are read:
# - DATETIME text holding naive UTC becomes aware `timestamptz` (`UTCDateTime`);
# - JSON text becomes `jsonb` (a JSON `null` body stays JSON `null`, as the app writes it);
# - BOOLEAN 0/1 becomes `boolean`.
SOURCE_REVISION: Final[str] = "0006"

# The last SQLite schema. Postgres-only tables added later (archive_cards, vk_posts,
# archive_card_posts) are neither read nor counted by this copy.
SQLITE_TABLES: Final[tuple[str, ...]] = (
    "album_cache",
    "channels",
    "covers",
    "dossiers",
    "publications",
    "reviews",
)

# Columns that Postgres revisions added after the SQLite schema; the copy computes them.
DERIVED: Final[Mapping[str, frozenset[str]]] = {"reviews": frozenset({"slug"})}

# Columns that Postgres revisions renamed after the SQLite schema: new name to old name.
RENAMED: Final[Mapping[str, Mapping[str, str]]] = {
    "dossiers": {"uyedig_version": "deadwax_version"}
}

# Postgres sets sequences only through their own functions; no table uses one today, so this
# keeps future serial or identity columns consistent after an explicit copy.
RESET_SEQUENCES: Final[str] = """
DO $$
DECLARE
    owned record;
    highest bigint;
BEGIN
    FOR owned IN
        SELECT dependency.objid::regclass AS sequence_name,
               dependency.refobjid::regclass AS table_name,
               attribute.attname AS column_name
          FROM pg_depend AS dependency
          JOIN pg_class AS sequence ON sequence.oid = dependency.objid AND sequence.relkind = 'S'
          JOIN pg_attribute AS attribute
            ON attribute.attrelid = dependency.refobjid
           AND attribute.attnum = dependency.refobjsubid
         WHERE dependency.deptype IN ('a', 'i')
           AND sequence.relnamespace = current_schema()::regnamespace
    LOOP
        EXECUTE format('SELECT max(%I) FROM %s', owned.column_name, owned.table_name)
           INTO highest;
        PERFORM setval(owned.sequence_name, coalesce(highest, 1), highest IS NOT NULL);
    END LOOP;
END
$$
"""


class MigrationError(Exception):
    """The copy cannot start or did not produce the same rows."""


@final
class Copier:
    """Copy every application table from an SQLite connection to a Postgres connection."""

    def __init__(self, source: Connection, target: Connection) -> None:
        self._source = source
        self._target = target
        self._tables: Sequence[Table] = [
            table for table in Base.metadata.sorted_tables if table.name in SQLITE_TABLES
        ]

    def check(self, *, force: bool) -> None:
        """Refuse a source of another revision, a target behind head, or a non-empty target."""
        revision = self._source.execute(text("SELECT version_num FROM alembic_version")).scalar()
        if revision != SOURCE_REVISION:
            raise MigrationError(
                f"SQLite database is at revision {revision}, expected {SOURCE_REVISION}; "
                "upgrade it with the last SQLite release first"
            )

        heads = ScriptDirectory.from_config(alembic_config("postgresql://")).get_heads()
        current = MigrationContext.configure(self._target).get_current_heads()
        if set(current) != set(heads):
            raise MigrationError(
                f"Postgres is at revision {list(current)}, expected {heads}; "
                "start the server once or run `uv run poe migrate`"
            )

        for table in self._tables:
            columns = {column["name"] for column in inspect(self._source).get_columns(table.name)}
            renamed = RENAMED.get(table.name, {})
            if columns != {renamed.get(name, name) for name in self._source_columns(table)}:
                raise MigrationError(f"Columns of {table.name} differ from the Postgres schema")

        filled = [table.name for table in self._tables if self._count(self._target, table)]
        if filled and not force:
            raise MigrationError(
                f"Postgres tables are not empty: {', '.join(filled)}; pass --force to replace them"
            )

    def copy(self) -> dict[str, tuple[int, int]]:
        """Replace the target rows with the source rows; return source and target counts."""
        for table in reversed(self._tables):
            self._target.execute(table.delete())

        # Keys created after both tables (reviews.cover_id) are filled in once every row exists.
        late = [update for table in self._tables for update in self._insert(table)]
        for statement in late:
            self._target.execute(statement)

        self._target.execute(text(RESET_SEQUENCES))
        counts = {
            table.name: (self._count(self._source, table), self._count(self._target, table))
            for table in self._tables
        }
        if any(source != target for source, target in counts.values()):
            raise MigrationError(f"Row counts differ after the copy: {counts}")
        return counts

    def _insert(self, table: Table) -> list[Update]:
        """Insert the rows of a table with late keys empty; return the updates that set them."""
        columns = [source_column(table, name) for name in self._source_columns(table)]
        statement = select(*columns).select_from(table).order_by(*table.primary_key.columns)
        rows = [dict(row) for row in self._source.execute(statement).mappings()]
        if table.name == "reviews":
            fill_slugs(rows)
        late = [key.parent for key in table.foreign_keys if key.use_alter]
        (primary,) = table.primary_key.columns
        updates = [
            update(table).where(primary == row[primary.name]).values({column: row[column.name]})
            for column in late
            for row in rows
            if row[column.name] is not None
        ]
        for row in rows:
            row.update(dict.fromkeys((column.name for column in late), None))
        if rows:
            self._target.execute(insert(table), rows)
        return updates

    @staticmethod
    def _source_columns(table: Table) -> list[str]:
        derived = DERIVED.get(table.name, frozenset())
        return [name for name in table.columns.keys() if name not in derived]  # noqa: SIM118 - ColumnCollection is not a dict

    @staticmethod
    def _count(connection: Connection, table: Table) -> int:
        return int(connection.execute(select(func.count()).select_from(table)).scalar_one())


def source_column(table: Table, name: str) -> ColumnElement[object]:
    """Select a column of the SQLite schema under its current name and value."""
    if table.name == "covers" and name == "origin":
        return func.replace(table.c[name], "deadwax", "uyedig").label(name)
    old = RENAMED.get(table.name, {}).get(name)
    return table.c[name] if old is None else column(old, table.c[name].type).label(name)


def fill_slugs(rows: list[dict[str, object]]) -> None:
    """Give each review row a unique slug from its tech artist and title, oldest first."""
    taken: set[str] = set()
    for row in sorted(rows, key=lambda item: (str(item["created_at"]), str(item["id"]))):
        tech = row["tech"] if isinstance(row["tech"], dict) else {}
        artist, title = tech.get("artist"), tech.get("title")
        base = slug_base(
            artist.strip()
            if isinstance(artist, str) and artist.strip()
            else str(row["artist_query"]),
            title.strip() if isinstance(title, str) and title.strip() else str(row["album_query"]),
        )
        row["slug"] = unique_slug(base, taken)
        taken.add(str(row["slug"]))


def sqlite_url(path: Path) -> str:
    """Build a read-only SQLite URL; the file is never written."""
    return f"sqlite+pysqlite:///file:{quote(str(path.resolve()))}?mode=ro&uri=true"


def migrate(path: Path, target: str, *, force: bool = False) -> dict[str, tuple[int, int]]:
    """Copy every row of an SQLite database into an empty Postgres database at head."""
    if not path.is_file():
        raise MigrationError(f"SQLite database {path} does not exist")

    source_engine = create_engine(sqlite_url(path))
    target_engine = create_engine(with_driver(target, MIGRATION_DRIVER))
    try:
        with source_engine.connect() as source, target_engine.begin() as connection:
            copier = Copier(source, connection)
            copier.check(force=force)
            return copier.copy()
    finally:
        source_engine.dispose()
        target_engine.dispose()


def main(argv: Sequence[str] | None = None) -> int:
    """Run the copy from the command line and print per-table counts."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("sqlite", type=Path, help="path to uyepress.db")
    parser.add_argument("--target", help="Postgres DSN; the settings' owner DSN by default")
    parser.add_argument("--force", action="store_true", help="replace rows already in Postgres")
    arguments = parser.parse_args(argv)

    target: str | None = arguments.target
    if target is None:
        settings = load_settings().database
        secret = settings.migration_url or settings.url
        target = secret.get_secret_value() if secret is not None else None
    if target is None:
        sys.stderr.write("Pass --target or set UYEPRESS_DATABASE__MIGRATION_URL\n")
        return 2

    try:
        counts = migrate(arguments.sqlite, target, force=arguments.force)
    except MigrationError as error:
        sys.stderr.write(f"{error}\n")
        return 1

    sys.stdout.write(f"Copied {arguments.sqlite} into {describe_url(target)}\n")
    for name, (_, copied) in counts.items():
        sys.stdout.write(f"{name:<16}{copied:>8}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
