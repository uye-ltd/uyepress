from datetime import UTC, datetime

from app.services.reader import (
    PublicStatus,
    PublishedCard,
    ReaderQuery,
    build_page,
    related_groups,
    sort_key,
)


def card(
    slug: str,
    at: datetime | None,
    *,
    artist: str = "Artist",
    tags: tuple[str, ...] = (),
    status: PublicStatus = "archive",
) -> PublishedCard:
    return PublishedCard(
        id=f"id-{slug}",
        slug=slug,
        artist=artist,
        title=slug.title(),
        year=2000,
        label=None,
        tags=tags,
        cover=None,
        published_at=at,
        status=status,
        vk_url=None,
        channel_title=None,
        message_url=None,
    )


def test_newest_puts_an_undated_card_last_and_pages_across_it() -> None:
    newer = card("newer", datetime(2020, 1, 2, tzinfo=UTC))
    older = card("older", datetime(2020, 1, 1, tzinfo=UTC))
    undated = card("undated", None)

    first = build_page([older, undated, newer], ReaderQuery(sort="newest", limit=2))
    second = build_page(
        [older, undated, newer],
        ReaderQuery(sort="newest", limit=2, cursor=first.next_cursor),
    )

    assert [item.slug for item in first.items] == ["newer", "older"]
    assert first.next_cursor is not None
    assert [item.slug for item in second.items] == ["undated"]
    assert second.next_cursor is None
    assert sort_key(undated, "newest") > sort_key(older, "newest")


def test_year_and_az_sort_with_an_undated_card() -> None:
    dated = card("dated", datetime(2020, 1, 1, tzinfo=UTC), artist="Zed")
    undated = card("undated", None, artist="Alpha")

    by_year = build_page([dated, undated], ReaderQuery(sort="year"))
    by_az = build_page([dated, undated], ReaderQuery(sort="az"))

    assert [item.slug for item in by_year.items] == ["dated", "undated"]
    assert [item.slug for item in by_az.items] == ["undated", "dated"]


def test_related_group_handles_an_undated_card() -> None:
    current = card("current", None, artist="Same", tags=("techno",))
    other = card("other", datetime(2020, 1, 1, tzinfo=UTC), artist="Same", tags=("techno",))

    groups = related_groups(current, [current, other], shared_tags_min=1)

    assert groups[0].kind == "artist"
    assert [item.slug for item in groups[0].reviews] == ["other"]


def test_related_groups_need_enough_shared_tags() -> None:
    current = card("current", None, artist="One", tags=("ambient", "techno", "drone"))
    pair = card("pair", datetime(2020, 1, 1, tzinfo=UTC), artist="Pair", tags=("ambient", "techno"))
    match = card(
        "match",
        datetime(2020, 1, 1, tzinfo=UTC),
        artist="Match",
        tags=("drone", "techno", "ambient"),
    )

    strict = related_groups(current, [current, pair, match], shared_tags_min=3)
    loose = related_groups(current, [current, pair, match], shared_tags_min=2)

    assert [(group.kind, [item.slug for item in group.reviews]) for group in strict] == [
        ("tags", ["match"]),
    ]
    assert [(group.kind, [item.slug for item in group.reviews]) for group in loose] == [
        ("tags", ["match", "pair"]),
    ]
