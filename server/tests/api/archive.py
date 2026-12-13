from datetime import datetime
from typing import Final

import psycopg
from psycopg.types.json import Jsonb

from tests import postgres

EMPTY_BODY: Final[dict[str, object]] = {"type": "doc", "content": []}


def tiptap(text: str) -> dict[str, object]:
    """A one-paragraph TipTap document."""
    return {
        "type": "doc",
        "content": [{"type": "paragraph", "content": [{"type": "text", "text": text}]}],
    }


def seed_archive(  # noqa: PLR0913 - one explicit VK source field per argument
    database_url: str,
    review_id: str,
    *,
    posts: list[tuple[str, str | None, str, str | None]],
    published_at: str | None,
    release_key: str | None = None,
    source_playlists: list[dict[str, object]] | None = None,
) -> None:
    """Turn a review into an archive card with source VK posts, bypassing the future importer."""
    date = datetime.fromisoformat(published_at) if published_at else None
    date_source = "post" if posts and published_at else "playlist" if published_at else "none"
    with psycopg.connect(postgres.libpq_url(database_url)) as connection:
        connection.execute(
            "UPDATE reviews SET status = 'archive', lookup_status = 'done' WHERE id = %s",
            (review_id,),
        )
        connection.execute(
            "INSERT INTO archive_cards (review_id, release_key, published_at, date_source,"
            " date_reason, source_playlists, primary_post_id, created_at, updated_at)"
            " VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s, now(), now())",
            (
                review_id,
                release_key or f"archive-{review_id}",
                date,
                date_source,
                None if date is not None else "No post and no playlist updated_at",
                Jsonb(source_playlists or []),
                posts[0][0] if posts else None,
            ),
        )
        for vk_id, at, text, signature in posts:
            created = datetime.fromisoformat(at) if at else None
            connection.execute(
                "INSERT INTO vk_posts (vk_id, post_url, published_at, signature, body, created_at)"
                " VALUES (%s, %s, %s, %s, %s::jsonb, now())",
                (
                    vk_id,
                    f"https://vk.com/wall{vk_id}",
                    created,
                    signature,
                    Jsonb(tiptap(text)),
                ),
            )
            connection.execute(
                "INSERT INTO archive_card_posts (review_id, vk_id) VALUES (%s, %s)",
                (review_id, vk_id),
            )
