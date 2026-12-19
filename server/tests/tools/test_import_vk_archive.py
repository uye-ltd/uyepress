import asyncio
import hashlib
import io
import json
from argparse import Namespace
from collections.abc import AsyncIterator, Awaitable, Callable, Collection
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from PIL import Image
from sqlalchemy import func, select, text
from uyedig import AdapterCheckpoint

from app.config import Settings
from app.infra.cover_downloader import HttpCoverDownloader
from app.infra.covers import FileCoverStore
from app.infra.models import (
    ArchiveCard,
    ArchiveCardPost,
    ArchiveReleasePart,
    Cover,
    Dossier,
    Review,
    VkPost,
)
from app.infra.uyedig import ALBUM_LOOKUP_SOURCES, AlbumLookupRequest
from app.services.covers import StoredImage
from app.services.lookup import CoverCandidate, LinkCandidate, LookupResult, TagCandidate
from app.tools import import_vk_archive
from app.tools.import_vk_archive import (
    IMPORT_LOCK,
    CacheEntry,
    CoverChoice,
    CoverOverride,
    ImportFailureError,
    LookupCache,
    Part,
    Paths,
    PlannedCard,
    ReleaseCheckpoints,
    apply,
    choose_cover,
    enrich_card,
    main_async,
    match_result,
    open_session,
    planned_cards,
    result_to_json,
    source_outcomes,
    validate_ledger,
)

BODY = {
    "type": "doc",
    "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Archive text"}]}],
}
EMPTY = {"type": "doc", "content": []}


def png(width: int, height: int) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (width, height), (20, 30, 40)).save(buffer, "PNG")
    return buffer.getvalue()


def result(title: str = "Album") -> LookupResult:
    return LookupResult(
        artist="Artist",
        title=title,
        date="2000",
        labels=("Label",),
        tags=(TagCandidate("techno", "genre", 5.0, 2), TagCandidate("ambient", "style", 1.0, 1)),
        links=(LinkCandidate("bandcamp", "https://uyedig.bandcamp.com/album/x", "album", 2),),
        dossier_json={"identity": {"kind": "record"}},
        uyedig_version="0.8.0",
        cover_candidates=(
            CoverCandidate("https://covers.example/a.jpg", 3000, 3000, "discogs"),
            CoverCandidate("https://covers.example/b.jpg", 2600, 2600, "musicbrainz"),
        ),
    )


def ledger_files(tmp_path: Path) -> tuple[Paths, dict[str, object]]:
    posts = {
        "posts": [
            {
                "id": "p1",
                "post_url": "https://vk.com/wallp1",
                "timestamp": 1577836800,
                "text_raw": "Archive text",
            },
            {"id": "p2"},
            {"id": "p3"},
        ]
    }
    playlists = {
        "playlists": [
            {
                "id": "pl1",
                "url": "https://vk.com/music/playlist/pl1",
                "title": "Artist - Album",
                "update_time": 1577923200,
            }
        ]
    }
    posts_path, playlists_path = tmp_path / "posts.json", tmp_path / "playlists.json"
    posts_path.write_text(json.dumps(posts))
    playlists_path.write_text(json.dumps(playlists))
    ledger: dict[str, object] = {
        "format_version": "uyebar-archive-ledger/1",
        "inputs": {
            "posts": {"sha256": hashlib.sha256(posts_path.read_bytes()).hexdigest()},
            "playlists": {"sha256": hashlib.sha256(playlists_path.read_bytes()).hexdigest()},
        },
        "posts": {
            "p1": {
                "vk_id": "p1",
                "post_url": "https://vk.com/wallp1",
                "posted_at": "2020-01-01T00:00:00Z",
                "signer": "Автор",
                "outcome": "included",
                "release_keys": ["k1"],
                "text_ids": ["post:p1"],
            },
            "p2": {
                "vk_id": "p2",
                "post_url": None,
                "posted_at": None,
                "signer": None,
                "outcome": "included",
                "release_keys": ["k2"],
                "text_ids": [],
            },
            "p3": {"outcome": "excluded", "reason_code": "empty", "release_keys": []},
        },
        "playlists": {
            "pl1": {
                "playlist_id": "pl1",
                "url": "https://vk.com/music/playlist/pl1",
                "title": "Artist - Album",
                "updated_at": "2020-01-02T00:00:00Z",
                "outcome": "included",
                "release_keys": ["k1"],
            }
        },
        "texts": {
            "post:p1": {
                "text_id": "post:p1",
                "post_id": "p1",
                "body": BODY,
                "plain": "Archive text",
            }
        },
        "releases": {
            "k1": {
                "release_key": "k1",
                "artists": ["Artist"],
                "title": "Album",
                "year": 2000,
                "label": "Label",
                "tags": ["techno"],
                "links": [{"type": "listen", "url": "https://artist.bandcamp.com/album/x"}],
                "sources": {"posts": ["p1"], "playlists": ["pl1"]},
                "published_at": "2020-01-01T00:00:00Z",
                "date_source": "post",
                "date_reason": None,
            },
            "k2": {
                "release_key": "k2",
                "artists": ["Textless"],
                "title": "Record",
                "year": None,
                "label": None,
                "tags": [],
                "links": [],
                "sources": {"posts": ["p2"], "playlists": []},
                "published_at": None,
                "date_source": "none",
                "date_reason": "No date",
            },
        },
    }
    paths = Paths(
        posts=posts_path,
        playlists=playlists_path,
        ledger=tmp_path / "ledger.json",
        cache=tmp_path / "cache.json",
        covers=tmp_path / "covers",
        report=tmp_path / "report.md",
    )
    paths.ledger.write_text(json.dumps(ledger))
    return paths, ledger


SOURCES = ALBUM_LOOKUP_SOURCES


class FakeLookup:
    def __init__(self, value: LookupResult | None) -> None:
        self.value = value
        self.calls: list[tuple[str, str]] = []

    async def lookup_archive(
        self,
        query: AlbumLookupRequest,
        *,
        resume: Collection[AdapterCheckpoint],
        on_checkpoint: Callable[[AdapterCheckpoint], None],
    ) -> tuple[LookupResult, frozenset[str]]:
        self.calls.append((query["artist"], query["album"]))
        assert self.value is not None
        return self.value, frozenset(SOURCES)


class FakeDownloader:
    def __init__(self, images: dict[str, bytes]) -> None:
        self.images = images
        self.calls: list[str] = []

    async def fetch(self, url: str) -> bytes:
        self.calls.append(url)
        return self.images[url]


class FailingLookup:
    async def lookup_archive(
        self,
        query: AlbumLookupRequest,
        *,
        resume: Collection[AdapterCheckpoint],
        on_checkpoint: Callable[[AdapterCheckpoint], None],
    ) -> tuple[LookupResult, frozenset[str]]:
        raise RuntimeError("temporary; Retry-After: 0")


def cache_with(paths: Paths, cards: list[PlannedCard]) -> LookupCache:
    cache = LookupCache(paths.cache)
    url = "https://covers.example/a.jpg"
    checksum = cache.store_cover(CoverChoice(url, "discogs", 3000, 3000, png(3000, 3000)))
    for part in (part for card in cards for part in card.lookup_parts):
        cache.entries[part.key] = CacheEntry(
            status="matched",
            request=import_vk_archive.release_request(part),
            result=result_to_json(result()),
            source_outcomes={name: {"status": "ok", "reason": None} for name in cache.sources},
            updated_at=datetime.now(UTC).isoformat(),
            cover={
                "url": url,
                "source": "discogs",
                "width": 3000,
                "height": 3000,
                "sha256": checksum,
            },
        )
    cache.save()
    return cache


@pytest.fixture
def planned(tmp_path: Path) -> tuple[Paths, list[PlannedCard]]:
    paths, ledger = ledger_files(tmp_path)
    validate_ledger(ledger, paths)
    return paths, planned_cards(ledger)


async def test_apply_creates_cards_texts_dossier_and_cover(
    planned: tuple[Paths, list[PlannedCard]],
    database_url: str,
) -> None:
    paths, cards = planned
    cache = cache_with(paths, cards)
    session = open_session(database_url)
    try:
        created, updated = await apply(
            session,
            cards,
            cache,
            paths,
            store=FileCoverStore(paths.covers),
        )
    finally:
        session.close()

    assert created == ["k1", "k2"]
    assert updated == []
    session = open_session(database_url)
    try:
        assert session.scalar(select(func.count()).select_from(Review)) == 2
        assert set(session.scalars(select(ArchiveCard.release_key))) == {"k1", "k2"}
        review = session.scalar(select(Review).where(Review.album_query == "Album"))
        assert review is not None
        assert review.status == "archive"
        assert review.body is None
        assert review.slug == "artist-album"
        assert review.tech["tags"] == ["techno"]
        links = review.tech["links"]
        assert isinstance(links, list)
        bandcamp = links[4]
        assert isinstance(bandcamp, dict)
        assert bandcamp["url"] == "https://artist.bandcamp.com/album/x"
        textless = session.scalar(select(Review).where(Review.album_query == "Record"))
        assert textless is not None
        assert textless.body is None
        assert session.get(VkPost, "p2") is not None
        assert session.get(VkPost, "p2").body == EMPTY  # type: ignore[union-attr]
        assert session.scalar(select(func.count()).select_from(ArchiveCardPost)) == 2
        assert session.scalar(select(func.count()).select_from(Dossier)) == 2
        assert session.scalar(select(func.count()).select_from(Cover)) == 2
        assert (paths.covers / str(review.id) / f"{review.cover_id}.jpg").is_file()
    finally:
        session.close()


async def test_second_apply_creates_nothing(
    planned: tuple[Paths, list[PlannedCard]], database_url: str
) -> None:
    paths, cards = planned
    cache = cache_with(paths, cards)
    session = open_session(database_url)
    try:
        await apply(
            session,
            cards,
            cache,
            paths,
            store=FileCoverStore(paths.covers),
        )
        again = await apply(
            session,
            cards,
            cache,
            paths,
            store=FileCoverStore(paths.covers),
        )
    finally:
        session.close()

    assert again == ([], [])


async def test_update_existing_rewrites_card_from_the_cache(
    planned: tuple[Paths, list[PlannedCard]], database_url: str
) -> None:
    paths, cards = planned
    card = cards[0]
    cache = cache_with(paths, [card])
    with open_session(database_url) as session:
        created, _ = await apply(session, [card], cache, paths)
        assert created == [card.release_key]

    checksum = cache.store_cover(
        CoverChoice("https://covers.example/fresh.jpg", "itunes", 2000, 2000, png(2000, 2000))
    )
    cache.entries[card.release_key] = replace(
        cache.entries[card.release_key],
        result=result_to_json(replace(result(), uyedig_version="0.9.0")),
        lookup_version="0.9.0",
        cover={
            "url": "https://covers.example/fresh.jpg",
            "source": "itunes",
            "width": 2000,
            "height": 2000,
            "sha256": checksum,
        },
    )
    cache.save()

    with open_session(database_url) as session:
        created, updated = await apply(session, [card], cache, paths, update_existing=True)
        assert created == []
        assert updated == [card.release_key]
        review = session.scalar(select(Review).where(Review.album_query == "Album"))
        assert review is not None
        assert review.slug == "artist-album"
        assert review.cover_id == import_vk_archive.stable_id("k1:cover")
        dossier = session.get(Dossier, review.id)
        assert dossier is not None
        assert dossier.uyedig_version == "0.9.0"
        cover = session.get(Cover, review.cover_id)
        assert cover is not None
        assert (cover.source, cover.width, cover.height) == ("itunes", 2000, 2000)
        assert (paths.covers / str(review.id) / f"{cover.id}.jpg").is_file()
        assert (
            session.scalar(
                select(func.count()).select_from(Cover).where(Cover.review_id == review.id)
            )
            == 1
        )
        assert session.scalar(select(func.count()).select_from(ArchiveCardPost)) == 1
    assert not cache.prepared
    assert cache.committed == {"k1"}


async def test_update_existing_confirmed_absence_drops_dossier_and_cover(
    planned: tuple[Paths, list[PlannedCard]], database_url: str
) -> None:
    paths, cards = planned
    card = cards[0]
    cache = cache_with(paths, [card])
    with open_session(database_url) as session:
        created, _ = await apply(session, [card], cache, paths)
        assert created == [card.release_key]

    cache.entries[card.release_key] = replace(
        cache.entries[card.release_key],
        status="no_match",
        cover=None,
        reason="uyedig found no record identity",
    )
    cache.save()

    with open_session(database_url) as session:
        _, updated = await apply(session, [card], cache, paths, update_existing=True)
        assert updated == [card.release_key]
        review = session.scalar(select(Review).where(Review.album_query == "Album"))
        assert review is not None
        assert review.cover_id is None
        assert review.lookup_status == "failed"
        assert review.lookup_error == "uyedig found no record identity"
        assert session.get(Dossier, review.id) is None
        assert (
            session.scalar(
                select(func.count()).select_from(Cover).where(Cover.review_id == review.id)
            )
            == 0
        )
        assert not list((paths.covers / str(review.id)).glob("*.jpg"))


async def test_update_existing_preserves_slug_and_requires_the_flag(
    planned: tuple[Paths, list[PlannedCard]], database_url: str
) -> None:
    paths, cards = planned
    card = cards[0]
    cache = cache_with(paths, [card])
    with open_session(database_url) as session:
        created, _ = await apply(session, [card], cache, paths)
        assert created == [card.release_key]
        review = session.scalar(select(Review).where(Review.album_query == "Album"))
        assert review is not None
        review.slug = "curated-slug"
        review.tech = {"tags": ["manual"]}
        session.commit()

        _, skipped = await apply(session, [card], cache, paths)
        assert skipped == []
        session.expire_all()
        review = session.scalar(select(Review).where(Review.album_query == "Album"))
        assert review is not None
        assert review.slug == "curated-slug"
        assert review.tech["tags"] == ["manual"]

        _, updated = await apply(session, [card], cache, paths, update_existing=True)
        assert updated == [card.release_key]
        session.expire_all()
        review = session.scalar(select(Review).where(Review.album_query == "Album"))
        assert review is not None
        assert review.slug == "curated-slug"
        assert review.tech["tags"] == ["techno"]


async def test_update_existing_refuses_a_changed_authorial_post_body(
    planned: tuple[Paths, list[PlannedCard]], database_url: str
) -> None:
    paths, cards = planned
    card = cards[0]
    cache = cache_with(paths, [card])
    with open_session(database_url) as session:
        created, _ = await apply(session, [card], cache, paths)
        assert created == [card.release_key]
        post = session.get(VkPost, "p1")
        assert post is not None
        post.body = {"type": "doc", "content": []}
        session.commit()

        with pytest.raises(ImportFailureError, match="already has different text"):
            await apply(session, [card], cache, paths, update_existing=True)

        session.expire_all()
        review = session.scalar(select(Review).where(Review.album_query == "Album"))
        assert review is not None
        assert review.cover_id == import_vk_archive.stable_id("k1:cover")
        assert (paths.covers / str(review.id) / f"{review.cover_id}.jpg").is_file()
        assert review.slug == "artist-album"
    assert "k1" in cache.prepared


async def test_update_existing_replaces_bundle_parts_and_stale_covers(
    planned: tuple[Paths, list[PlannedCard]], database_url: str
) -> None:
    paths, cards = planned
    bundle = replace(cards[0], parts=(*cards[0].parts, Part("Artist", "Second", None, None)))
    cache = cache_with(paths, [bundle])
    with open_session(database_url) as session:
        created, _ = await apply(session, [bundle], cache, paths)
        assert created == [bundle.release_key]

    checksum = cache.store_cover(
        CoverChoice(
            "https://covers.example/second-fresh.jpg", "bandcamp", 1200, 1200, png(1200, 1200)
        )
    )
    cache.entries["k1#p1"] = replace(
        cache.entries["k1#p1"],
        status="no_match",
        cover=None,
        reason="uyedig found no record identity",
    )
    cache.entries["k1#p2"] = replace(
        cache.entries["k1#p2"],
        cover={
            "url": "https://covers.example/second-fresh.jpg",
            "source": "bandcamp",
            "width": 1200,
            "height": 1200,
            "sha256": checksum,
        },
    )
    cache.save()

    with open_session(database_url) as session:
        created, updated = await apply(session, [bundle], cache, paths, update_existing=True)
        assert created == []
        assert updated == [bundle.release_key]
        review = session.scalar(select(Review).where(Review.album_query == "Album"))
        assert review is not None
        assert review.cover_id is None
        assert session.get(Dossier, review.id) is None
        parts = session.scalars(
            select(ArchiveReleasePart).order_by(ArchiveReleasePart.part_index)
        ).all()
        first, second = parts
        assert (first.title, first.dossier, first.cover_id) == ("Album", None, None)
        assert second.dossier is not None
        assert second.cover_id == import_vk_archive.stable_id("k1#p2:cover")
        cover_rows = session.scalars(select(Cover).where(Cover.review_id == review.id)).all()
        assert [row.id for row in cover_rows] == [second.cover_id]
        directory = paths.covers / str(review.id)
        assert sorted(path.name for path in directory.glob("*.jpg")) == [
            f"{second.cover_id}.jpg",
            f"{second.cover_id}_thumb.jpg",
        ]
    assert not cache.prepared
    assert cache.committed == {"k1"}


async def test_update_existing_requires_the_apply_mode(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    paths, _ = planned
    with pytest.raises(ImportFailureError, match="--update-existing requires --apply"):
        await main_async(
            [
                "--posts",
                str(paths.posts),
                "--playlists",
                str(paths.playlists),
                "--ledger",
                str(paths.ledger),
                "--cache",
                str(paths.cache),
                "--update-existing",
            ]
        )


async def test_apply_update_existing_through_the_cli(
    planned: tuple[Paths, list[PlannedCard]], database_url: str, capsys: pytest.CaptureFixture[str]
) -> None:
    paths, cards = planned
    cache_with(paths, cards)
    common = [
        "--posts",
        str(paths.posts),
        "--playlists",
        str(paths.playlists),
        "--ledger",
        str(paths.ledger),
        "--cache",
        str(paths.cache),
        "--covers-dir",
        str(paths.covers),
        "--report",
        str(paths.report),
        "--database-url",
        database_url,
    ]

    code = await main_async([*common, "--apply"])
    assert code == 0
    output = capsys.readouterr().out
    assert "Created 2 archive cards" in output
    assert "Updated 0 archive cards" in output
    assert "Cards updated: 0" in paths.report.read_text()

    code = await main_async([*common, "--apply", "--update-existing"])
    assert code == 0
    output = capsys.readouterr().out
    assert "Created 0 archive cards" in output
    assert "Updated 2 archive cards" in output
    report_text = paths.report.read_text()
    assert "Cards updated: 2" in report_text
    assert "- `k1`" in report_text
    assert "- `k2`" in report_text


async def test_apply_without_a_lookup_entry_is_refused(
    planned: tuple[Paths, list[PlannedCard]], database_url: str
) -> None:
    paths, cards = planned
    cache = LookupCache(paths.cache)
    session = open_session(database_url)
    try:
        with pytest.raises(ImportFailureError, match="Missing lookup entries"):
            await apply(session, cards, cache, paths)
    finally:
        session.close()


async def test_apply_checks_later_covers_before_creating_cards(
    planned: tuple[Paths, list[PlannedCard]], database_url: str
) -> None:
    paths, cards = planned
    cache = cache_with(paths, cards)
    session = open_session(database_url)
    try:
        cover = cache.entries["k2"].cover
        assert cover is not None
        cover["sha256"] = "0" * 64
        with pytest.raises(ImportFailureError, match="Cached cover is missing"):
            await apply(session, cards, cache, paths)
        cover["sha256"] = cache.store_cover(
            CoverChoice("https://a", "source", 1, 1, b"not an image")
        )
        with pytest.raises(ImportFailureError, match="Invalid cached cover for k2"):
            await apply(session, cards, cache, paths)
    finally:
        session.close()
    assert not list(paths.covers.rglob("*.jpg"))
    session = open_session(database_url)
    try:
        assert session.scalar(select(func.count()).select_from(Review)) == 0
    finally:
        session.close()


async def test_cover_choice_uses_real_area_and_keeps_uyedig_order() -> None:
    candidates = (
        CoverCandidate("https://a", 3000, 3000, "first"),
        CoverCandidate("https://b", 2600, 2600, "second"),
    )
    downloader = FakeDownloader(
        {
            "https://a": png(3000, 3000),
            "https://b": png(2600, 2600),
        }
    )
    winner = await choose_cover(candidates, downloader)
    assert winner is not None
    assert winner.url == "https://a"

    tie = await choose_cover(
        (
            CoverCandidate("https://a", 3000, 3000, "first"),
            CoverCandidate("https://b", 3000, 3000, "second"),
        ),
        FakeDownloader({"https://a": png(3000, 3000), "https://b": png(3000, 3000)}),
    )
    assert tie is not None
    assert tie.url == "https://a"


@pytest.mark.parametrize("media_type", ["application/octet-stream", "binary/octet-stream"])
async def test_archive_cover_download_accepts_generic_binary_only_when_decodable(
    media_type: str,
) -> None:
    candidates = (
        CoverCandidate("https://covers.example/invalid.jpg", None, None, "allmusic"),
        CoverCandidate("https://covers.example/valid.jpg", None, None, "allmusic"),
    )

    def handle(request: httpx.Request) -> httpx.Response:
        content = png(32, 32) if request.url.path == "/valid.jpg" else b"<html>not an image</html>"
        return httpx.Response(200, content=content, headers={"content-type": media_type})

    failures: list[import_vk_archive.CoverFailure] = []
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        winner = await choose_cover(
            candidates, import_vk_archive._downloader(client), failures=failures
        )

    assert winner is not None
    assert winner.url == candidates[1].url
    assert len(failures) == 1
    assert failures[0]["url"] == candidates[0].url


def cover_retry_args(paths: Paths) -> list[str]:
    return [
        "--posts",
        str(paths.posts),
        "--playlists",
        str(paths.playlists),
        "--ledger",
        str(paths.ledger),
        "--cache",
        str(paths.cache),
        "--report",
        str(paths.report),
        "--enrich",
        "--retry-missing-covers",
    ]


async def test_cover_only_retry_reports_a_failed_curated_cover_and_takes_a_regular_one(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, ledger = ledger_files(tmp_path)
    override = CoverOverride(
        "https://img.example/vk.jpg?size=270", "https://vk.com/music/playlist/x"
    )
    set_ledger_parts(
        ledger,
        [
            {
                "artist": "Artist",
                "title": "Album",
                "year": 2000,
                "label": "Label",
                "cover_override": {"url": override.url, "source_url": override.source_url},
            }
        ],
    )
    paths.ledger.write_text(json.dumps(ledger))
    cards = validate_ledger(ledger, paths)
    cache = cache_with(paths, cards)
    cache.entries["k1"].reason = "found 2026-01-01; ledger year 2000"
    cache.entries["k1"].cover = None
    cache.entries["k2"].status = "no_match"
    cache.entries["k2"].cover = None
    safe_url = "https://covers.example/a.jpg"
    candidate = CoverCandidate(f"{safe_url}?secret=material", None, None, "discogs")
    cache.entries["k1"].result = result_to_json(replace(result(), cover_candidates=(candidate,)))
    cache.save()

    calls: list[str] = []

    def handle(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if request.url.host == "covers.example":
            return httpx.Response(200, content=png(32, 32), headers={"content-type": "image/png"})
        return httpx.Response(404)

    def unexpected_settings() -> Settings:
        pytest.fail("cover-only retry must bypass lookup configuration")

    monkeypatch.setattr(import_vk_archive, "load_settings", unexpected_settings)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        monkeypatch.setattr(import_vk_archive, "_downloader", lambda _: HttpCoverDownloader(client))
        args = cover_retry_args(paths)
        assert await main_async(args) == 0
        assert await main_async(args) == 0

    assert calls == [override.url, candidate.url]
    saved = LookupCache(paths.cache)
    selected = saved.entries["k1"]
    assert selected.cover_override == override
    assert selected.cover is not None
    assert "source_url" not in selected.cover
    assert import_vk_archive.cached_cover(saved, selected) == png(32, 32)
    assert selected.cover_failures == [
        {"source": "curated", "url": "https://img.example/vk.jpg", "reason": "answered 404"}
    ]
    assert saved.entries["k2"].status == "no_match"
    report = paths.report.read_text()
    assert "ledger year 2000" in report
    assert "`k1` — curated `https://img.example/vk.jpg` — answered 404" in report
    assert "size=270" not in report


async def test_a_curated_cover_replaces_a_valid_regular_one_without_a_lookup(
    planned: tuple[Paths, list[PlannedCard]], monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, cards = planned
    cache = cache_with(paths, cards)
    override = CoverOverride(
        "https://covers.example/curated.jpg", "https://vk.com/music/playlist/x"
    )
    card = replace(cards[0], parts=(replace(cards[0].parts[0], cover_override=override),))
    (part,) = card.lookup_parts
    previous = cache.entries[part.key]
    assert import_vk_archive.current_entry(part, cache)
    with pytest.raises(ImportFailureError, match="Stale cover selection for k1"):
        import_vk_archive.cache_ready([card], cache)

    # Entries saved while the curated cover was only a fallback are selected again.
    cache.entries[part.key] = replace(previous, cover_override=override)
    with pytest.raises(ImportFailureError, match="Stale cover selection for k1"):
        import_vk_archive.cache_ready([card], cache)

    downloader = FakeDownloader({override.url: png(16, 16)})
    monkeypatch.setattr(import_vk_archive, "_downloader", lambda _: downloader)
    await import_vk_archive.retry_missing_covers([card], cache)
    await import_vk_archive.retry_missing_covers([card], cache)

    import_vk_archive.cache_ready([card], cache)
    selected = cache.entries[part.key]
    assert selected.result == previous.result
    assert selected.cover is not None
    assert selected.cover["source_url"] == override.source_url
    assert import_vk_archive.cached_cover(cache, selected) == png(16, 16)
    assert downloader.calls == [override.url]


async def test_cover_retry_requires_enrichment_mode(tmp_path: Path) -> None:
    paths, _ = ledger_files(tmp_path)
    args = cover_retry_args(paths)
    args.remove("--enrich")
    with pytest.raises(ImportFailureError, match="--retry-missing-covers requires --enrich"):
        await main_async(args)


async def test_enrich_retries_and_records_a_failed_lookup(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    paths, cards = planned
    entry = await enrich_card(
        FailingLookup(),
        FakeDownloader({}),
        cards[0].lookup_parts[0],
        None,
        LookupCache(paths.cache),
    )
    assert entry.status == "failed"
    assert entry.attempts == 3
    assert entry.cover is None


async def test_partial_uyedig_match_is_incomplete(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    paths, cards = planned
    broken = replace(
        result(),
        dossier_json={
            "identity": {"kind": "record"},
            "errors": [{"source": "discogs", "kind": "timeout", "reason": "Retry-After: 0"}],
        },
    )
    lookup = FakeLookup(broken)
    entry = await enrich_card(
        lookup, FakeDownloader({}), cards[0].lookup_parts[0], None, LookupCache(paths.cache)
    )
    assert entry.status == "failed"
    assert entry.reason is not None
    assert "discogs" in entry.reason
    assert len(lookup.calls) == 3
    assert entry.cover is None


def test_missing_record_is_a_normal_source_response() -> None:
    found = replace(
        result(),
        dossier_json={"errors": [{"source": "discogs", "kind": "not_found"}]},
    )

    outcomes = source_outcomes(("discogs", "soundcloud"), found, frozenset({"discogs"}))

    assert outcomes == {
        "discogs": {"status": "absent", "reason": "not_found"},
        "soundcloud": {"status": "failed", "reason": "no adapter checkpoint"},
    }


def test_source_failure_keeps_diagnostic_without_url_credentials() -> None:
    found = replace(
        result(),
        dossier_json={
            "errors": [
                {
                    "source": "allmusic",
                    "kind": "failed",
                    "reason": "invalid page",
                    "url": "https://user:secret@www.allmusic.com/album/example?token=x#details",
                }
            ],
        },
    )

    outcomes = source_outcomes(("allmusic",), found, frozenset({"allmusic"}))

    assert outcomes["allmusic"]["failures"] == [
        {"kind": "failed", "url": "https://www.allmusic.com/album/example"}
    ]


def test_title_confirmation_preserves_numbered_editions() -> None:
    assert import_vk_archive.title_matches("Disco Mantras Vol.1", "Disco Mantras, Vol. I")
    assert not import_vk_archive.title_matches("Disco Mantras Vol. 1", "Disco Mantras Vol. II")


async def test_apply_refuses_incomplete_sources(
    planned: tuple[Paths, list[PlannedCard]], database_url: str
) -> None:
    paths, cards = planned
    cache = cache_with(paths, cards)
    cache.entries["k2"].status = "failed"
    with open_session(database_url) as session:
        with pytest.raises(ImportFailureError, match="Incomplete uyedig source coverage"):
            await apply(session, cards, cache, paths)
        assert session.scalar(select(func.count()).select_from(Review)) == 0
        assert session.scalar(select(func.count()).select_from(VkPost)) == 0
    assert cache.prepared == {}
    assert not paths.covers.exists()


type FakeAnswer = tuple[LookupResult, frozenset[str]]


class RoutingLookup:
    def __init__(self, answer: Callable[[str], Awaitable[FakeAnswer]]) -> None:
        self.answer = answer
        self.calls: list[str] = []
        self.requests: list[tuple[str, str, int | None, str | None]] = []
        self.started: dict[str, tuple[AdapterCheckpoint, ...]] = {}
        self.checkpoint: dict[str, AdapterCheckpoint] = {}

    async def lookup_archive(
        self,
        query: AlbumLookupRequest,
        *,
        resume: Collection[AdapterCheckpoint],
        on_checkpoint: Callable[[AdapterCheckpoint], None],
    ) -> FakeAnswer:
        album = query["album"]
        self.calls.append(album)
        self.requests.append((query["artist"], album, query["year"], query["label"]))
        self.started[album] = tuple(resume)
        if album in self.checkpoint:
            on_checkpoint(self.checkpoint[album])
        return await self.answer(album)


def install_lookup(monkeypatch: pytest.MonkeyPatch, lookup: RoutingLookup) -> None:
    @asynccontextmanager
    async def open_lookup(
        _settings: Settings, *, include: tuple[str, ...]
    ) -> AsyncIterator[RoutingLookup]:
        assert include == SOURCES
        yield lookup

    states = dict.fromkeys(SOURCES, "ready")
    monkeypatch.setattr(import_vk_archive, "album_source_states", lambda _settings: states)
    monkeypatch.setattr(import_vk_archive, "open_uyedig_lookup", open_lookup)


def set_ledger_parts(ledger: dict[str, object], parts: object) -> None:
    releases = ledger["releases"]
    assert isinstance(releases, dict)
    releases["k1"]["parts"] = parts


@pytest.mark.parametrize(
    ("parts", "error"),
    [
        ([], "array of 1-8"),
        ([{"artist": "Artist", "title": "Album"}] * 9, "array of 1-8"),
        (None, "array of 1-8"),
        ([None], "must be an object"),
        ([{"title": "Album"}], "non-empty artist"),
        ([{"artist": "Artist", "title": " "}], "non-empty title"),
        ([{"artist": "Artist", "title": "Album", "year": True}], "integer or null"),
        ([{"artist": "Artist", "title": "Album", "label": 17}], "string or null"),
        ([{"artist": "Artist", "title": "Album", "artist_query": " "}], "artist_query"),
        ([{"artist": "Artist", "title": "Album", "title_query": 12}], "title_query"),
        ([{"artist": "Artist", "title": "Album", "year_query": True}], "year_query"),
        ([{"artist": "Artist", "title": "Album", "label_query": []}], "label_query"),
        (
            [{"artist": "Artist", "title": "Album", "catalog_number_query": " "}],
            "catalog_number_query",
        ),
        (
            [{"artist": "Artist", "title": "Album", "url_query": "https://a.bandcamp.com/track/b"}],
            "url_query",
        ),
        (
            [
                {
                    "artist": "Artist",
                    "title": "Album",
                    "url_query": "https://music.apple.com/us/album/b/123?i=456",
                }
            ],
            "url_query",
        ),
        (
            [{"artist": "Artist", "title": "Album", "cover_override": "https://covers.example/x"}],
            "cover_override must be an object",
        ),
        (
            [
                {
                    "artist": "Artist",
                    "title": "Album",
                    "cover_override": {
                        "url": "http://covers.example/x",
                        "source_url": "https://vk.com/music/playlist/x",
                    },
                }
            ],
            r"cover_override\.url",
        ),
        (
            [
                {
                    "artist": "Artist",
                    "title": "Album",
                    "cover_override": {
                        "url": "https://covers.example/x",
                        "source_url": "https://user:password@vk.com/music/playlist/x",
                    },
                }
            ],
            r"cover_override\.source_url",
        ),
        ([{"artist": "Artist", "title": "Album", "no_identity": " "}], "no_identity"),
        ([{"artist": "Artist", "title": "Album", "no_identity": True}], "no_identity"),
        (
            [
                {
                    "artist": "Artist",
                    "title": "Album",
                    "no_identity": "Only on SoundCloud",
                    "url_query": "https://a.bandcamp.com/album/b",
                }
            ],
            "cannot combine no_identity with url_query",
        ),
    ],
)
def test_invalid_ledger_parts(tmp_path: Path, parts: object, error: str) -> None:
    paths, ledger = ledger_files(tmp_path)
    set_ledger_parts(ledger, parts)
    with pytest.raises(ImportFailureError, match=error):
        validate_ledger(ledger, paths)


def test_single_part_keeps_key_and_caches_catalog_request(tmp_path: Path) -> None:
    paths, ledger = ledger_files(tmp_path)
    legacy = validate_ledger(ledger, paths)
    cache_with(paths, legacy)
    cache = LookupCache(paths.cache)
    assert import_vk_archive.current_entry(legacy[0].lookup_parts[0], cache)
    assert json.dumps(import_vk_archive.release_request(legacy[0].lookup_parts[0])) == (
        '{"artist": "Artist", "album": "Album", "year": 2000, "label": "Label"}'
    )

    set_ledger_parts(ledger, [{"artist": "Catalog artist", "title": "Catalog title"}])
    card = validate_ledger(ledger, paths)[0]
    assert (card.artist, card.title) == (legacy[0].artist, legacy[0].title)
    (part,) = card.lookup_parts
    assert part.key == "k1"
    assert import_vk_archive.release_request(part) == {
        "artist": "Catalog artist",
        "album": "Catalog title",
        "year": None,
        "label": None,
    }
    assert not import_vk_archive.current_entry(part, cache)


def test_release_hints_invalidate_the_old_request(tmp_path: Path) -> None:
    paths, ledger = ledger_files(tmp_path)
    cards = validate_ledger(ledger, paths)
    cache = cache_with(paths, cards)
    set_ledger_parts(
        ledger,
        [
            {
                "artist": "Artist",
                "title": "Album",
                "year": 2000,
                "label": "Label",
                "url_query": "https://a.bandcamp.com/album/b?from=discover#more",
                "catalog_number_query": " TEST001 ",
            }
        ],
    )
    (part,) = validate_ledger(ledger, paths)[0].lookup_parts
    assert import_vk_archive.release_request(part) == {
        "artist": "Artist",
        "album": "Album",
        "year": 2000,
        "label": "Label",
        "url": "https://a.bandcamp.com/album/b",
        "catalog_number": "TEST001",
    }
    assert not import_vk_archive.current_entry(part, cache)


def test_query_override_at_card_level_is_refused(tmp_path: Path) -> None:
    paths, ledger = ledger_files(tmp_path)
    releases = ledger["releases"]
    assert isinstance(releases, dict)
    releases["k1"]["title_query"] = "Catalog title"
    with pytest.raises(ImportFailureError, match="Query overrides must be defined inside parts"):
        validate_ledger(ledger, paths)


async def test_query_override_rechecks_cache_and_preserves_curated_tech(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, ledger = ledger_files(tmp_path)
    cache = cache_with(paths, validate_ledger(ledger, paths))
    set_ledger_parts(
        ledger,
        [
            {
                "artist": "Artist",
                "title": "Album",
                "year": 2000,
                "label": "Label",
                "artist_query": "Catalog artist",
                "title_query": "Catalog title",
                "year_query": 2017,
                "label_query": "Catalog imprint",
            },
        ],
    )
    card = validate_ledger(ledger, paths)[0]
    (part,) = card.lookup_parts
    expected = ("Catalog artist", "Catalog title", 2017, "Catalog imprint")
    found = replace(
        result(),
        artist=expected[0],
        title=expected[1],
        date="2016-01-01",
        labels=(expected[3],),
        cover_candidates=(),
    )
    assert not import_vk_archive.current_entry(part, cache)
    assert match_result(part, result())[0] == "no_match"
    assert match_result(part, replace(found, labels=("Label",)))[0] == "no_match"

    async def answer(_album: str) -> FakeAnswer:
        return found, frozenset(SOURCES)

    lookup = RoutingLookup(answer)
    install_lookup(monkeypatch, lookup)
    assert await import_vk_archive.enrich([card], cache, Settings(), retry_no_match=False) == []
    assert lookup.requests == [expected]
    reloaded = LookupCache(paths.cache)
    entry = reloaded.entries[part.key]
    assert entry.status == "matched"
    assert entry.reason == "found 2016-01-01; ledger year 2017"
    assert entry.request == dict(zip(("artist", "album", "year", "label"), expected, strict=True))
    assert import_vk_archive.current_entry(part, reloaded)

    card = replace(card, year=None, label=None)
    tech, auto = import_vk_archive.build_tech(card, found)
    for fields in (tech, auto):
        assert (fields.artist, fields.title, fields.year, fields.label) == (
            "Artist",
            "Album",
            None,
            None,
        )
        assert fields.tags
    assert any(slot.url == card.links[0]["url"] for slot in tech.links)


def test_null_query_fields_fall_back_to_curated_part(tmp_path: Path) -> None:
    paths, ledger = ledger_files(tmp_path)
    legacy = validate_ledger(ledger, paths)[0]
    set_ledger_parts(
        ledger,
        [
            {
                "artist": legacy.artist,
                "title": legacy.title,
                "year": legacy.year,
                "label": legacy.label,
                "artist_query": None,
                "title_query": None,
                "year_query": None,
                "label_query": None,
            },
        ],
    )
    card = validate_ledger(ledger, paths)[0]
    assert card == legacy
    assert import_vk_archive.build_tech(card, result()) == import_vk_archive.build_tech(
        legacy, result()
    )


async def test_multi_release_enrichment_resumes_only_pending_parts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    paths, ledger = ledger_files(tmp_path)
    cache = cache_with(paths, validate_ledger(ledger, paths))
    legacy = cache.entries["k1"]
    titles = ("Album", "Second", "Third", "Fourth")
    set_ledger_parts(
        ledger, [{"artist": "Artist", "title": title, "year": 2000} for title in titles]
    )
    card = validate_ledger(ledger, paths)[0]
    album_link = result().links[0].url
    card = replace(card, links=({"type": "listen", "url": album_link},))
    assert card.parts == tuple(Part("Artist", title, 2000, None) for title in titles)
    healthy = replace(result(), cover_candidates=())

    async def answer(album: str) -> FakeAnswer:
        if album == "Third":
            raise RuntimeError("temporary; Retry-After: 0")
        if album == "Fourth":
            raise RuntimeError("rate-limited; asked to wait 120 s; Retry-After: 120")
        return (result() if album == "Album" else healthy), frozenset(SOURCES)

    lookup = RoutingLookup(answer)
    install_lookup(monkeypatch, lookup)
    first_cover, fourth_cover = png(300, 300), png(250, 250)
    first_candidate, fourth_candidate = result().cover_candidates
    downloader = FakeDownloader(
        {first_candidate.url: first_cover, fourth_candidate.url: fourth_cover}
    )
    monkeypatch.setattr(import_vk_archive, "_downloader", lambda _client: downloader)
    args = Namespace(enrich=True, retry_no_match=False, retry_missing_covers=False, refresh=False)
    assert await import_vk_archive.run_mode(args, paths, [card], cache) == 2
    output = capsys.readouterr().out
    assert "Completed releases: 0/1" in output
    assert "k1#p3 — discogs: temporary" in output
    assert "k1#p4 — discogs: rate-limited" in output
    assert sorted(lookup.calls) == ["Album", "Fourth", "Second", "Third", "Third", "Third"]
    assert cache.entries["k1"] == legacy
    assert [cache.entries[part.key].status for part in card.lookup_parts] == [
        "matched",
        "no_match",
        "failed",
        "failed",
    ]
    assert all(
        cache.entries[part.key].source_outcomes.keys() == set(SOURCES) for part in card.lookup_parts
    )
    assert import_vk_archive.cached_cover(cache, cache.entries["k1#p1"]) == first_cover
    assert "k1#p2,no_match,missing" in paths.report.with_suffix(".covers.csv").read_text()

    async def recover(album: str) -> FakeAnswer:
        covers = (fourth_candidate,) if album == "Fourth" else ()
        return replace(healthy, title=album, cover_candidates=covers), frozenset(SOURCES)

    retry = RoutingLookup(recover)
    install_lookup(monkeypatch, retry)
    resumed = LookupCache(paths.cache)
    assert await import_vk_archive.run_mode(args, paths, [card], resumed) == 0
    assert sorted(retry.calls) == ["Fourth", "Third"]
    assert "Completed releases: 1/1" in capsys.readouterr().out
    assert import_vk_archive.cached_cover(resumed, resumed.entries["k1#p4"]) == fourth_cover


async def test_apply_bundle_keeps_part_order_and_primary_cover_contract(
    planned: tuple[Paths, list[PlannedCard]], database_url: str, capsys: pytest.CaptureFixture[str]
) -> None:
    paths, cards = planned
    bundle = replace(cards[0], parts=(*cards[0].parts, Part("Artist", "Second", None, None)))
    cache = cache_with(paths, [bundle])
    first = cache.entries["k1#p1"]
    cache.entries["k1#p1"] = replace(first, status="failed", cover=None)
    with open_session(database_url) as session:
        checks = import_vk_archive.check_database(session, [bundle], cache)
        import_vk_archive.print_dry_run([bundle], checks)
        assert "Incomplete uyedig source coverage — k1#p1" in capsys.readouterr().out
        with pytest.raises(ImportFailureError, match=r"Incomplete uyedig source coverage: k1#p1"):
            await apply(session, [bundle], cache, paths)
        assert not paths.covers.exists()
        cache.entries["k1#p1"] = replace(first, status="no_match", cover=None)
        assert await apply(session, [bundle], cache, paths) == (["k1"], [])
        assert await apply(session, [bundle], cache, paths) == ([], [])
        review = session.scalar(select(Review))
        assert review is not None
        assert review.cover_id is None
        assert session.get(Dossier, review.id) is None
        parts = session.scalars(select(ArchiveReleasePart).order_by(ArchiveReleasePart.part_index))
        one, two = parts.all()
        assert (one.title, one.part_index, one.dossier, one.cover_id) == ("Album", 1, None, None)
        assert (two.title, two.part_index) == ("Second", 2)
        assert two.dossier is not None
        assert two.cover_id is not None
        assert two.uyedig_version == first.lookup_version
        assert (paths.covers / str(review.id) / f"{two.cover_id}_thumb.jpg").is_file()
    assert not cache.prepared
    assert cache.committed == {"k1"}


async def test_apply_bundle_recovers_after_a_failure_on_the_second_cover(
    planned: tuple[Paths, list[PlannedCard]], database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, cards = planned
    bundle = replace(cards[0], parts=(*cards[0].parts, Part("Artist", "Second", None, None)))
    cache = cache_with(paths, [bundle])
    second_id = import_vk_archive.stable_id("k1#p2:cover")

    save = FileCoverStore.save

    async def fail_second(
        store: FileCoverStore, review_id: str, cover_id: str, data: bytes
    ) -> StoredImage:
        stored = await save(store, review_id, cover_id, data)
        if cover_id == second_id:
            raise RuntimeError("interrupted during second cover")
        return stored

    with open_session(database_url) as session:
        with monkeypatch.context() as patch:
            patch.setattr(FileCoverStore, "save", fail_second)
            with pytest.raises(RuntimeError, match="interrupted during second cover"):
                await apply(session, [bundle], cache, paths)
        assert not list(paths.covers.rglob("*.jpg"))
        assert session.scalar(select(func.count()).select_from(Review)) == 0
        assert session.scalar(select(func.count()).select_from(ArchiveReleasePart)) == 0
        assert await apply(session, [bundle], LookupCache(paths.cache), paths) == (["k1"], [])
        review = session.scalar(select(Review))
        first = session.scalar(select(ArchiveReleasePart).where(ArchiveReleasePart.part_index == 1))
        assert review is not None
        assert first is not None
        assert review.cover_id == first.cover_id == import_vk_archive.stable_id("k1#p1:cover")


async def test_enrichment_queue_does_not_stop_later_releases(
    planned: tuple[Paths, list[PlannedCard]],
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    paths, cards = planned
    cards.append(
        replace(cards[0], release_key="k3", parts=(replace(cards[0].parts[0], title="Later"),))
    )
    healthy = replace(result(), cover_candidates=())
    timeout = {
        "source": "discogs",
        "kind": "timeout",
        "reason": "Retry-After: 0",
    }

    async def answer(album: str) -> FakeAnswer:
        value = (
            replace(healthy, dossier_json={**healthy.dossier_json, "errors": [timeout]})
            if album == "Album"
            else healthy
        )
        return value, frozenset(SOURCES)

    lookup = RoutingLookup(answer)
    install_lookup(monkeypatch, lookup)
    args = Namespace(enrich=True, retry_no_match=False, retry_missing_covers=False, refresh=False)
    assert await import_vk_archive.run_mode(args, paths, cards, LookupCache(paths.cache)) == 2
    assert lookup.calls.count("Album") == 3
    assert lookup.calls.count("Later") == 1
    output = capsys.readouterr().out
    assert "Completed releases: 2/3" in output
    assert "Pending release-source pairs: 1" in output
    assert "k1 — discogs: timeout: Retry-After: 0" in output
    cache = LookupCache(paths.cache)
    assert cache.entries["k1"].source_outcomes["soundcloud"]["status"] == "ok"

    async def recovered(_album: str) -> FakeAnswer:
        return healthy, frozenset(SOURCES)

    retry = RoutingLookup(recovered)
    install_lookup(monkeypatch, retry)
    assert await import_vk_archive.run_mode(args, paths, cards, cache) == 0
    assert retry.calls == ["Album"]


@pytest.mark.parametrize("structured", [False, True])
async def test_rate_limited_release_fails_fast_without_futile_retries(
    planned: tuple[Paths, list[PlannedCard]],
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    structured: bool,
) -> None:
    paths, cards = planned
    healthy = replace(result(), cover_candidates=())
    limited = {
        "source": "spotify",
        "kind": "rate_limited",
        "reason": "asked to wait 16833 s",
    }
    if structured:
        deadline = (datetime.now(UTC) + timedelta(hours=4)).isoformat()
        limited.update(reason="too many requests", retry_at=deadline)

    async def answer(album: str) -> FakeAnswer:
        value = (
            replace(healthy, dossier_json={**healthy.dossier_json, "errors": [limited]})
            if album == "Album"
            else healthy
        )
        return value, frozenset(SOURCES)

    lookup = RoutingLookup(answer)
    install_lookup(monkeypatch, lookup)
    args = Namespace(enrich=True, retry_no_match=False, retry_missing_covers=False, refresh=False)
    assert await import_vk_archive.run_mode(args, paths, cards, LookupCache(paths.cache)) == 2
    assert lookup.calls.count("Album") == 1
    assert lookup.calls.count("Record") == 1
    output = capsys.readouterr().out
    assert "Completed releases: 1/2" in output
    assert f"k1 — spotify: rate_limited: {limited['reason']}" in output
    cache = LookupCache(paths.cache)
    assert cache.entries["k1"].attempts == 1
    assert cache.entries["k1"].source_outcomes["spotify"].get("retry_at") == limited.get("retry_at")


async def test_interrupted_enrichment_keeps_completed_release(
    planned: tuple[Paths, list[PlannedCard]],
    monkeypatch: pytest.MonkeyPatch,
    itunes_checkpoint: AdapterCheckpoint,
) -> None:
    paths, cards = planned
    cards.append(
        replace(cards[0], release_key="k3", parts=(replace(cards[0].parts[0], title="Later"),))
    )
    ready = asyncio.Event()
    waiting = asyncio.Event()
    healthy = replace(result(), cover_candidates=())

    async def answer(album: str) -> FakeAnswer:
        if album == "Later":
            ready.set()
        if album != "Album":
            await waiting.wait()
        return healthy, frozenset(SOURCES)

    lookup = RoutingLookup(answer)
    lookup.checkpoint["Later"] = itunes_checkpoint
    install_lookup(monkeypatch, lookup)
    run = asyncio.create_task(
        import_vk_archive.enrich(cards, LookupCache(paths.cache), Settings(), retry_no_match=False)
    )
    await ready.wait()
    run.cancel()
    with pytest.raises(asyncio.CancelledError):
        await run

    cache = LookupCache(paths.cache)
    assert set(cache.entries) == {"k1"}
    assert cache.entries["k1"].status == "matched"
    waiting.set()
    retry = RoutingLookup(answer)
    install_lookup(monkeypatch, retry)
    assert await import_vk_archive.enrich(cards, cache, Settings(), retry_no_match=False) == []
    assert set(retry.calls) == {"Record", "Later"}
    assert retry.started == {"Record": (), "Later": (itunes_checkpoint,)}
    assert not list(paths.cache.with_name(f"{paths.cache.name}.checkpoints").glob("*.json"))


def test_cache_pins_query_version_and_source_set(planned: tuple[Paths, list[PlannedCard]]) -> None:
    paths, cards = planned
    cache_with(paths, cards)
    cache = LookupCache(paths.cache)
    card = cards[0].lookup_parts[0]
    assert cache.sources == SOURCES
    assert import_vk_archive.current_entry(card, cache)
    assert not import_vk_archive.current_entry(replace(card, label="Other"), cache)
    entry = cache.entries[card.key]
    saved_version = entry.lookup_version
    entry.lookup_version = "0.0.0"
    assert not import_vk_archive.current_entry(card, cache)
    entry.lookup_version = saved_version
    del entry.source_outcomes["soundcloud"]
    assert not import_vk_archive.current_entry(card, cache)
    entry.source_outcomes["soundcloud"] = {"status": "ok", "reason": None}
    assert import_vk_archive.current_entry(card, cache)
    for name in ("musicbrainz", "youtube", "listenbrainz"):
        entry.source_outcomes[name] = {"status": "ok", "reason": None}
    assert not import_vk_archive.current_entry(card, cache)


@pytest.fixture
def itunes_checkpoint() -> AdapterCheckpoint:
    return AdapterCheckpoint.model_validate(
        {
            "schema_version": 1,
            "uyedig_version": "0.9.0",
            "request_key": "request",
            "sources": sorted(SOURCES),
            "pass_": "enrich",
            "source": "itunes",
            "context_key": "context",
            "outcome": "ok",
            "partial": {"source": "itunes"},
        }
    )


def test_checkpoint_file_survives_reload_and_ignores_corruption(
    planned: tuple[Paths, list[PlannedCard]], itunes_checkpoint: AdapterCheckpoint
) -> None:
    paths, cards = planned
    part = cards[0].lookup_parts[0]
    request = import_vk_archive.release_request(part)
    cache = LookupCache(paths.cache)
    checkpoints = ReleaseCheckpoints(cache, part, request)
    checkpoints.save(itunes_checkpoint)
    assert ReleaseCheckpoints(LookupCache(paths.cache), part, request).entries() == (
        itunes_checkpoint,
    )
    assert ReleaseCheckpoints(cache, part, {**request, "label": "Other"}).entries() == ()
    checkpoints.path.write_text("{")
    assert ReleaseCheckpoints(cache, part, request).entries() == ()


@pytest.mark.parametrize("legacy_version", ["0.8.0", "0.9.0", "0.9.1", "0.9.2", "0.10.0"])
async def test_apply_accepts_completed_legacy_dossiers_alongside_current_parts(
    planned: tuple[Paths, list[PlannedCard]],
    database_url: str,
    legacy_version: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    paths, cards = planned
    card = replace(cards[0], parts=(*cards[0].parts, Part("Artist", "Second", None, None)))
    cache = cache_with(paths, [card])
    first, second = card.lookup_parts
    entry = cache.entries[first.key]
    current_version = "0.9.3"
    monkeypatch.setattr(import_vk_archive, "version", lambda _distribution: current_version)
    entry.lookup_version = legacy_version
    assert import_vk_archive.current_entry(first, cache)
    entry.status = "failed"
    assert not import_vk_archive.current_entry(first, cache)
    entry.status = "matched"
    cache.entries[second.key].lookup_version = current_version
    cache.entries[second.key].result = result_to_json(
        replace(result(), uyedig_version=current_version)
    )
    cache.save()

    with open_session(database_url) as session:
        assert await apply(session, [card], LookupCache(paths.cache), paths) == (
            [card.release_key],
            [],
        )
        parts = session.scalars(select(ArchiveReleasePart).order_by(ArchiveReleasePart.part_index))
        assert [(part.uyedig_version, part.cover_id is not None) for part in parts] == [
            (legacy_version, True),
            (current_version, True),
        ]


async def test_archive_preflight_ignores_adapters_outside_the_shared_set(
    planned: tuple[Paths, list[PlannedCard]], monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, cards = planned
    states = {
        **dict.fromkeys(SOURCES, "ready"),
        "musicbrainz": "disabled",
        "youtube": "missing_credential",
        "listenbrainz": "disabled",
        "lastfm": "missing_credential",
        "phonica": "disabled",
        "rateyourmusic": "disabled",
    }
    monkeypatch.setattr(import_vk_archive, "album_source_states", lambda _settings: states)

    @asynccontextmanager
    async def open_lookup(
        _settings: Settings, *, include: tuple[str, ...]
    ) -> AsyncIterator[FakeLookup]:
        assert include == SOURCES
        yield FakeLookup(replace(result(), cover_candidates=()))

    monkeypatch.setattr(import_vk_archive, "open_uyedig_lookup", open_lookup)
    cache = LookupCache(paths.cache)
    assert await import_vk_archive.enrich(cards[:1], cache, Settings(), retry_no_match=False) == []
    assert cache.entries["k1"].status == "matched"
    assert set(cache.entries["k1"].source_outcomes) == set(SOURCES)


async def test_enrichment_preflight_requires_every_shared_source(
    planned: tuple[Paths, list[PlannedCard]], monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, cards = planned
    states = {**dict.fromkeys(SOURCES, "ready"), "discogs": "missing_credential"}
    opened = False

    @asynccontextmanager
    async def open_lookup(
        _settings: Settings, *, include: tuple[str, ...]
    ) -> AsyncIterator[FakeLookup]:
        nonlocal opened
        opened = True
        yield FakeLookup(replace(result(), cover_candidates=()))

    monkeypatch.setattr(import_vk_archive, "album_source_states", lambda _settings: states)
    monkeypatch.setattr(import_vk_archive, "open_uyedig_lookup", open_lookup)
    cache = LookupCache(paths.cache)
    queue = await import_vk_archive.enrich(cards[:1], cache, Settings(), retry_no_match=False)
    assert ("k1", "discogs", "missing_credential") in queue
    assert not opened
    assert not cache.entries
    with pytest.raises(ImportFailureError, match=r"discogs \(missing_credential\)"):
        await import_vk_archive.enrich(
            cards[:1],
            cache,
            Settings(),
            retry_no_match=False,
            batch=import_vk_archive.EnrichBatch({"k1"}, lambda _part, _entry: None),
        )


def test_match_result_rejects_another_record(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    _, cards = planned
    assert match_result(cards[0].lookup_parts[0], result("Another"))[0] == "no_match"
    assert match_result(cards[0].lookup_parts[0], result())[0] == "matched"
    assert match_result(cards[0].lookup_parts[0], result("Album - EP"))[0] == "matched"
    assert match_result(cards[0].lookup_parts[0], result("Album Mixtape"))[0] == "matched"


def test_match_result_accepts_label_name_variants(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    _, cards = planned
    card = replace(cards[0].lookup_parts[0], label="Kebko")
    for labels in (("Kebko Music",), ("Kebko Records",), ("Werkdiscs / Kebko",)):
        assert match_result(card, replace(result(), labels=labels))[0] == "matched"
    assert match_result(card, replace(result(), labels=("Dais Records",)))[0] == "no_match"


def test_match_result_rejects_a_conflicting_label(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    _, cards = planned
    card = replace(cards[0].lookup_parts[0], label="Hanson")
    found = replace(result(), labels=("Dais Records",))
    assert match_result(card, found)[0] == "no_match"


@pytest.mark.parametrize(
    ("found", "curated", "artist"),
    [
        ("Mister Lies", "self-released", "Mister Lies"),
        ("Not On Label", "Gus Dapperton", "Gus Dapperton"),
        ("PowerUser", "no label", "Power User"),
        ("Mamba Rec", "Mambarec", "Artist"),
        ("Night Slugs Records", "Nightslugs", "Artist"),
        ("Trip Recordings", "трип", "Artist"),
        ("трип", "Trip", "Artist"),
    ],
)
def test_label_matches_own_name_spacing_and_cyrillic(found: str, curated: str, artist: str) -> None:
    assert import_vk_archive.label_matches(found, curated, artist)


@pytest.mark.parametrize(
    ("found", "curated", "artist"),
    [
        ("Mister Lies", "self-released", "Another Artist"),
        ("Orchid Tapes", "Mister Lies", "Mister Lies"),
        ("Mister Lies", "Orchid Tapes", "Mister Lies"),
        ("Orchid Tapes", "self-released", "Mister Lies"),
        ("Mamba Rec", "Mambo", "Artist"),
        ("Trap Recordings", "трип", "Artist"),
        ("Label", "self-released", ""),
    ],
)
def test_label_matches_keeps_other_labels_apart(found: str, curated: str, artist: str) -> None:
    assert not import_vk_archive.label_matches(found, curated, artist)


@pytest.mark.parametrize(
    ("artist", "title", "found_title", "status"),
    [
        ("Brugmansia in Excelsis", "S/T", "Brugmansia in Excelsis - S/T", "matched"),
        ("Brugmansia in Excelsis", "S/T", "Brugmansia in Excelsis (S/T)", "matched"),
        (
            "Scott Walker",
            "The Childhood of a Leader",
            "Scott Walker - The Childhood of a Leader",
            "matched",
        ),
        ("Scott Walker", "Scott Walker: Tilt", "Tilt", "matched"),
        ("Scott Walker", "Tilt", "Scott Walker - S/T", "no_match"),
        ("Scott Walker", "Tilt", "Scott Walker - Climate of Hunter", "no_match"),
        ("Scott Walker", "Tilt", "Scott Engel - Tilt", "no_match"),
        ("Scott Walker", "Tilt", "Scott Walker Tilt", "no_match"),
        ("Scott Walker", "S/T", "Scott Walker - Tilt", "no_match"),
    ],
)
def test_match_result_drops_artist_prefix_and_self_titled_marker(
    planned: tuple[Paths, list[PlannedCard]],
    artist: str,
    title: str,
    found_title: str,
    status: str,
) -> None:
    _, cards = planned
    part = replace(cards[0].lookup_parts[0], artist=artist, title=title)
    assert match_result(part, replace(result(found_title), artist=artist))[0] == status


def test_match_result_accepts_the_own_name_as_a_self_release(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    _, cards = planned
    part = replace(cards[0].lookup_parts[0], label="self-released")
    assert match_result(part, replace(result(), labels=("Artist",)))[0] == "matched"
    assert match_result(part, replace(result(), labels=("Someone",)))[0] == "no_match"


def test_match_result_accepts_artist_aliases_and_collaborators(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    _, cards = planned
    card = replace(cards[0].lookup_parts[0], artist="A.A.L (Artist)")
    assert match_result(card, result())[0] == "matched"
    card = replace(cards[0].lookup_parts[0], artist="The Artist")
    assert match_result(card, result())[0] == "matched"
    card = replace(cards[0].lookup_parts[0], artist="Anat Ben-David")
    found = replace(result(), artist="Anat Ben David, Anna Dennis, Richard Scott")
    assert match_result(card, found)[0] == "matched"


def test_match_result_accepts_title_edition_variants(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    _, cards = planned
    for variant in ("Album EP", "Album (Deluxe Edition)", "The Album"):
        assert match_result(cards[0].lookup_parts[0], result(variant))[0] == "matched"
    card = replace(cards[0].lookup_parts[0], title="Cassette Memories Vol. 3: South of the Border")
    edition = replace(result(), title="South of the Border (Cassette Memories Volume Three)")
    assert match_result(card, edition)[0] == "matched"
    card = replace(cards[0].lookup_parts[0], title="Angels Rig Hook")
    assert match_result(card, result("AS Angels Rig Hook"))[0] == "matched"


def test_match_result_records_a_date_note_for_a_reissue(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    _, cards = planned
    status, reason = match_result(cards[0].lookup_parts[0], replace(result(), date="2026-11-06"))
    assert status == "matched"
    assert reason == "found 2026-11-06; ledger year 2000"


def test_match_result_keeps_edition_traps_unmatched(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    _, cards = planned
    card = replace(cards[0].lookup_parts[0], title="Mecanica I-IV")
    assert match_result(card, result("Mecanica IV"))[0] == "no_match"
    card = replace(cards[0].lookup_parts[0], title="BLD (& Remixes)")
    assert match_result(card, result("BLD Remixes A"))[0] == "no_match"
    card = replace(card, title="Inner City Life (Burial Remix)")
    status, reason = match_result(card, result("Inner City Life (Break Remix)"))
    assert status == "no_match"
    assert reason is not None
    assert reason.endswith("[title]")
    assert match_result(card, result("Inner City Life"))[0] == "no_match"
    card = replace(card, title="Metro Area 5")
    assert match_result(card, result("Metro Area 7"))[0] == "no_match"
    card = replace(card, title="Nómada & Remixes")
    assert match_result(card, result("Nomada (Remixes)"))[0] == "no_match"
    card = replace(card, title="Gqom Oh! The Sound of Durban")
    assert match_result(card, result("Gqom Oh! The Sound of Durban Sampler"))[0] == "no_match"
    card = replace(card, title="Whities002")
    assert match_result(card, result("Whities 003"))[0] == "no_match"


@pytest.mark.parametrize("title", ["s/t", "S/T EP"])
def test_self_titled_lookup_uses_effective_artist_and_keeps_card_title(
    planned: tuple[Paths, list[PlannedCard]], title: str
) -> None:
    _, cards = planned
    part = replace(cards[0].lookup_parts[0], title=title, artist_query="Catalog Artist")
    request = import_vk_archive.release_request(part)
    assert request["artist"] == request["album"] == "Catalog Artist"
    assert part.title == title
    found = replace(result("Catalog Artist EP"), artist="Catalog Artist")
    assert match_result(part, found)[0] == "matched"
    assert match_result(part, replace(found, title="Another Album"))[0] == "no_match"
    override = replace(part, title_query="Curated Title")
    assert import_vk_archive.release_request(override)["album"] == "Curated Title"
    assert import_vk_archive.release_request(replace(part, title="The s/t body"))["album"] == (
        "The s/t body"
    )


def test_missing_identity_suggests_self_titled_lookup(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    _, cards = planned
    part = replace(cards[0].lookup_parts[0], title="S/T EP")
    status, reason = match_result(part, replace(result(), artist=None, title=None))
    assert status == "no_match"
    assert reason is not None
    assert 'verify the self-titled release "Artist"' in reason


@pytest.mark.parametrize(
    ("artist", "found_artist", "title", "found_title"),
    [
        ("Félicia Atkinson", "Felicia Atkinson", "Hand in Hand", "Hand In Hand"),
        ("Konduku", "Konduku", "K\u0131ran", "Kiran"),
        ("Gramm", "Gramm", "(Personal_Rock)", "Personal Rock"),
        ("Gorgon Sound", "Gorgon Sound", "Gorgon Sound", "Gorgon Sound E.P."),
        (
            "First Aid Kit",
            "First Aid Kit",
            "The Big Black & The Blue",
            "The Big Black and the Blue",
        ),
        ("Kowton", "Kowton", "Whities002", "Whities 002"),
    ],
)
def test_match_result_accepts_typography(
    planned: tuple[Paths, list[PlannedCard]],
    artist: str,
    found_artist: str,
    title: str,
    found_title: str,
) -> None:
    _, cards = planned
    part = replace(cards[0].lookup_parts[0], artist=artist, title=title, label="self-released")
    found = replace(result(found_title), artist=found_artist, labels=("NO LABEL",))
    assert match_result(part, found) == ("matched", None)


@pytest.mark.parametrize(
    ("curated", "found"),
    [
        ("Album", "Album 2"),
        ("Album", "Album 2017"),
        ("Concert Album 2017", "Concert Album"),
        ("Concert Album", "Concert Album 2100"),
        ("Concert Album", "Concert Album 2017 2018"),
        ("Concert Album", "Alias Concert Album 2017"),
        ("Concert Album", "Series: Concert Album 2017"),
    ],
)
def test_trailing_year_does_not_relax_other_titles(curated: str, found: str) -> None:
    assert not import_vk_archive.title_matches(curated, found)


def test_self_release_aliases_are_canonical_in_tech(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    _, cards = planned
    assert import_vk_archive.label_matches("Not On Label", "self-released")
    assert import_vk_archive.label_matches("Self Released", "not on label")
    assert not import_vk_archive.label_matches("not on label", "Real Records")
    found = replace(result(), labels=("not on label",))
    for label in (None, "Not On Label", "self-released"):
        tech, auto = import_vk_archive.build_tech(replace(cards[0], label=label), found)
        assert tech.label == auto.label == "self-released"
    assert found.labels == ("not on label",)


def test_reconfirm_cached_self_release_with_trailing_year(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    paths, cards = planned
    part = replace(
        cards[0].lookup_parts[0],
        artist="Animal Collective",
        title="Live at College Street Music Hall May 26",
        year=2017,
        label="self-released",
    )
    found = replace(
        result("Live At College Street Music Hall May 26, 2017"),
        artist=part.artist,
        date="2017-12-21",
        labels=("not on label",),
    )
    assert match_result(part, found) == ("matched", None)
    cache = LookupCache(paths.cache)
    request = import_vk_archive.release_request(part)
    cache.entries[part.key] = CacheEntry(
        status="no_match",
        request=request,
        result=result_to_json(found),
        source_outcomes={name: {"status": "ok", "reason": None} for name in cache.sources},
    )
    assert import_vk_archive.reconfirm_no_match([part], cache) == 1
    entry = LookupCache(paths.cache).entries[part.key]
    assert entry.status == "cover_pending"
    assert entry.request == request


def test_reconfirm_no_match_flips_only_confirmable_entries(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    paths, cards = planned
    cache = LookupCache(paths.cache)
    cache.entries[cards[0].release_key] = CacheEntry(
        status="no_match",
        request=import_vk_archive.release_request(cards[0].lookup_parts[0]),
        reason="Unconfirmed edition: Artist — Album (2000)",
        result=result_to_json(replace(result(), labels=("Label Records",), cover_candidates=())),
        source_outcomes={name: {"status": "ok", "reason": None} for name in cache.sources},
        updated_at=datetime.now(UTC).isoformat(),
    )
    cache.entries[cards[1].release_key] = CacheEntry(
        status="no_match",
        request=import_vk_archive.release_request(cards[1].lookup_parts[0]),
        reason="uyedig found no record identity",
        result=result_to_json(replace(result(), artist="", title="", cover_candidates=())),
        source_outcomes={name: {"status": "ok", "reason": None} for name in cache.sources},
        updated_at=datetime.now(UTC).isoformat(),
    )
    assert (
        import_vk_archive.reconfirm_no_match([card.lookup_parts[0] for card in cards], cache) == 1
    )
    assert cache.entries[cards[0].release_key].status == "cover_pending"
    assert cache.entries[cards[1].release_key].status == "no_match"
    reloaded = LookupCache(paths.cache)
    assert reloaded.entries[cards[0].release_key].status == "cover_pending"


async def test_enrich_reconfirms_a_cached_no_match_release(
    planned: tuple[Paths, list[PlannedCard]], monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, cards = planned
    cache = LookupCache(paths.cache)
    cache.entries[cards[0].release_key] = CacheEntry(
        status="no_match",
        request=import_vk_archive.release_request(cards[0].lookup_parts[0]),
        reason="Unconfirmed edition: Artist — Album (2000)",
        result=result_to_json(replace(result(), labels=("Label Records",), cover_candidates=())),
        source_outcomes={name: {"status": "ok", "reason": None} for name in cache.sources},
        updated_at=datetime.now(UTC).isoformat(),
    )
    cache.save()
    lookup = FakeLookup(replace(result(), cover_candidates=()))

    @asynccontextmanager
    async def open_lookup(
        _settings: Settings, *, include: tuple[str, ...]
    ) -> AsyncIterator[FakeLookup]:
        yield lookup

    states = dict.fromkeys(SOURCES, "ready")
    monkeypatch.setattr(import_vk_archive, "album_source_states", lambda _settings: states)
    monkeypatch.setattr(import_vk_archive, "open_uyedig_lookup", open_lookup)

    queue = await import_vk_archive.enrich([cards[0]], cache, Settings(), retry_no_match=False)

    assert queue == []
    assert lookup.calls == []
    entry = cache.entries[cards[0].release_key]
    assert entry.status == "matched"
    assert entry.reason is None
    assert entry.cover is None

    queue = await import_vk_archive.enrich(
        [cards[0]],
        cache,
        Settings(),
        retry_no_match=False,
        batch=import_vk_archive.EnrichBatch(
            {cards[0].release_key}, lambda _p, _e: None, refresh=True
        ),
    )

    assert queue == []
    assert len(lookup.calls) == 1


async def test_dry_run_does_not_write(
    planned: tuple[Paths, list[PlannedCard]], database_url: str, capsys: pytest.CaptureFixture[str]
) -> None:
    paths, _ = planned
    code = await main_async(
        [
            "--posts",
            str(paths.posts),
            "--playlists",
            str(paths.playlists),
            "--ledger",
            str(paths.ledger),
            "--cache",
            str(paths.cache),
            "--database-url",
            database_url,
            "--dry-run",
        ]
    )
    assert code == 0
    output = capsys.readouterr().out
    assert "Selected releases: 2" in output
    assert "Missing cache entries: 2" in output
    session = open_session(database_url)
    try:
        assert session.scalar(select(func.count()).select_from(Review)) == 0
    finally:
        session.close()


def test_ledger_hash_mismatch_is_refused(tmp_path: Path) -> None:
    paths, ledger = ledger_files(tmp_path)
    paths.posts.write_text("{}")
    with pytest.raises(ImportFailureError, match="sha256"):
        validate_ledger(ledger, paths)


def test_missing_source_decision_is_refused(tmp_path: Path) -> None:
    paths, ledger = ledger_files(tmp_path)
    posts = ledger["posts"]
    assert isinstance(posts, dict)
    del posts["p3"]
    with pytest.raises(ImportFailureError, match="source IDs"):
        validate_ledger(ledger, paths)


def test_various_artists_requires_a_compilation(planned: tuple[Paths, list[PlannedCard]]) -> None:
    _, cards = planned
    assert match_result(replace(cards[0].lookup_parts[0], artist="VA"), result())[0] == "no_match"


async def test_lock_survives_import_transactions(
    planned: tuple[Paths, list[PlannedCard]],
    database_url: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    paths, cards = planned
    cache = cache_with(paths, cards)
    with open_session(database_url) as other, open_session(database_url) as session:
        save = FileCoverStore.save

        async def checked_save(
            store: FileCoverStore, review_id: str, cover_id: str, data: bytes
        ) -> StoredImage:
            locked = other.scalar(text("SELECT pg_try_advisory_lock(:key)"), {"key": IMPORT_LOCK})
            assert locked is False
            return await save(store, review_id, cover_id, data)

        monkeypatch.setattr(FileCoverStore, "save", checked_save)
        created, _ = await apply(session, cards, cache, paths)
        assert len(created) == 2
        assert other.scalar(text("SELECT pg_try_advisory_lock(:key)"), {"key": IMPORT_LOCK}) is True


OVERRIDE = CoverOverride("https://img.example/curated.jpg", "https://vk.com/music/playlist/x")
NO_IDENTITY = "Only on SoundCloud"


def curated_card(card: PlannedCard, *, reason: str | None = NO_IDENTITY) -> PlannedCard:
    part = replace(card.parts[0], cover_override=OVERRIDE, no_identity=reason)
    return replace(card, parts=(part, *card.parts[1:]))


def block_lookups(monkeypatch: pytest.MonkeyPatch) -> None:
    def unexpected(*_args: object, **_kwargs: object) -> None:
        pytest.fail("a curated absence must not need a lookup")

    monkeypatch.setattr(import_vk_archive, "album_source_states", unexpected)
    monkeypatch.setattr(import_vk_archive, "open_uyedig_lookup", unexpected)


def test_no_identity_is_read_from_parts_only(tmp_path: Path) -> None:
    paths, ledger = ledger_files(tmp_path)
    set_ledger_parts(ledger, [{"artist": "Artist", "title": "Album", "no_identity": NO_IDENTITY}])
    (part,) = validate_ledger(ledger, paths)[0].lookup_parts
    assert part.no_identity == NO_IDENTITY
    assert match_result(part, result()) == ("no_match", NO_IDENTITY)

    releases = ledger["releases"]
    assert isinstance(releases, dict)
    releases["k1"]["no_identity"] = NO_IDENTITY
    with pytest.raises(ImportFailureError, match="no_identity must be defined inside parts"):
        validate_ledger(ledger, paths)


async def test_no_identity_settles_without_a_lookup_and_stores_its_cover(
    planned: tuple[Paths, list[PlannedCard]], database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, cards = planned
    block_lookups(monkeypatch)
    downloader = FakeDownloader({OVERRIDE.url: png(32, 32)})
    monkeypatch.setattr(import_vk_archive, "_downloader", lambda _client: downloader)
    second = replace(curated_card(cards[0]).parts[0], title="Second")
    single = curated_card(cards[1])
    bundle = replace(curated_card(cards[0]), parts=(curated_card(cards[0]).parts[0], second))
    selected = [bundle, single]
    cache = LookupCache(paths.cache)

    for _ in range(2):
        assert (
            await import_vk_archive.enrich(selected, cache, Settings(), retry_no_match=True) == []
        )
    assert downloader.calls == [OVERRIDE.url] * 3

    cache = LookupCache(paths.cache)
    import_vk_archive.report(paths, cache, selected, [])
    report = paths.report.read_text()
    assert "Curated absences: 3" in report
    assert "Lookups without a match: 0" in report
    assert f"- `k2`: {NO_IDENTITY}" in report.partition("## Curated absences")[2]
    assert "`k2`" not in report.partition("## Lookup conflicts")[2]
    assert OVERRIDE.source_url in paths.report.with_suffix(".covers.csv").read_text()

    with open_session(database_url) as session:
        checks = import_vk_archive.check_database(session, selected, cache)
        assert not checks.missing_cache + checks.stale_cache + checks.incomplete_sources
        assert await apply(session, selected, cache, paths) == (["k1", "k2"], [])
        assert await apply(session, selected, cache, paths, update_existing=True) == (
            [],
            ["k1", "k2"],
        )
        review = session.scalar(select(Review).where(Review.album_query == "Record"))
        assert review is not None
        assert review.lookup_error == NO_IDENTITY
        assert review.cover_id == import_vk_archive.stable_id("k2:cover")
        assert (paths.covers / review.id / f"{review.cover_id}.jpg").is_file()
        parts = session.scalars(select(ArchiveReleasePart)).all()
        assert [part.dossier for part in parts] == [None, None]
        assert {part.cover_id for part in parts} == {
            import_vk_archive.stable_id(f"k1#p{index}:cover") for index in (1, 2)
        }
        assert session.scalar(select(func.count()).select_from(Dossier)) == 0


async def test_no_identity_keeps_the_cached_lookup_for_a_later_withdrawal(
    planned: tuple[Paths, list[PlannedCard]], monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, cards = planned
    block_lookups(monkeypatch)
    downloader = FakeDownloader({OVERRIDE.url: png(32, 32)})
    monkeypatch.setattr(import_vk_archive, "_downloader", lambda _client: downloader)
    cache = cache_with(paths, cards[:1])
    matched = cache.entries["k1"]
    assert "no_identity" not in json.loads(paths.cache.read_text())["entries"]["k1"]
    card = curated_card(cards[0])
    with pytest.raises(ImportFailureError, match="Stale lookup entries: k1"):
        import_vk_archive.cache_ready([card], cache)

    await import_vk_archive.enrich([card], cache, Settings(), retry_no_match=False)
    entry = LookupCache(paths.cache).entries["k1"]
    assert (entry.status, entry.reason, entry.result) == ("no_match", NO_IDENTITY, matched.result)
    assert entry.cover is not None
    assert entry.cover["url"] == OVERRIDE.url
    import_vk_archive.cache_ready([card], cache)

    # An edited reason keeps the downloaded cover.
    edited = curated_card(cards[0], reason="Withdrawn from sale")
    await import_vk_archive.enrich([edited], cache, Settings(), retry_no_match=False)
    assert cache.entries["k1"].reason == "Withdrawn from sale"
    assert downloader.calls == [OVERRIDE.url]

    # Without the field the cached lookup is confirmed again.
    (part,) = cards[0].lookup_parts
    other = replace(part, label=None, no_identity=None)
    assert not import_vk_archive.current_entry(part, cache)
    assert import_vk_archive.reconfirm_no_match([other], cache) == 0
    assert import_vk_archive.reconfirm_no_match([part], cache) == 1
    assert cache.entries["k1"].status == "cover_pending"
    assert cache.entries["k1"].cover is None


def test_withdrawn_no_identity_restores_an_unconfirmed_lookup(
    planned: tuple[Paths, list[PlannedCard]],
) -> None:
    paths, cards = planned
    cache = cache_with(paths, cards[:1])
    cache.entries["k1"] = replace(
        cache.entries["k1"],
        status="no_match",
        reason=NO_IDENTITY,
        no_identity=NO_IDENTITY,
        result=result_to_json(result("Another")),
    )
    (part,) = cards[0].lookup_parts
    assert import_vk_archive.reconfirm_no_match([part], cache) == 0
    entry = LookupCache(paths.cache).entries["k1"]
    assert (entry.status, entry.cover, entry.no_identity) == ("no_match", None, None)
    assert entry.reason is not None
    assert entry.reason.endswith("[title]")


async def test_no_identity_cover_failure_is_reported_and_retried(
    planned: tuple[Paths, list[PlannedCard]], monkeypatch: pytest.MonkeyPatch
) -> None:
    paths, cards = planned
    block_lookups(monkeypatch)
    images = {OVERRIDE.url: b"broken"}
    downloader = FakeDownloader(images)
    monkeypatch.setattr(import_vk_archive, "_downloader", lambda _client: downloader)
    card = curated_card(cards[0])
    cache = LookupCache(paths.cache)
    assert await import_vk_archive.enrich([card], cache, Settings(), retry_no_match=False) == []
    import_vk_archive.report(paths, cache, [card], [])
    assert f"`k1` — curated `{OVERRIDE.url}`" in paths.report.read_text()
    import_vk_archive.cache_ready([card], cache)

    images[OVERRIDE.url] = png(32, 32)
    for _ in range(2):
        await import_vk_archive.retry_missing_covers([card], cache)
    assert downloader.calls == [OVERRIDE.url] * 2
    assert import_vk_archive.cached_cover(cache, cache.entries["k1"]) == png(32, 32)

    # A changed override makes only the cover selection stale.
    moved = replace(card.parts[0], cover_override=replace(OVERRIDE, url="https://img.example/2"))
    with pytest.raises(ImportFailureError, match="Stale cover selection for k1"):
        import_vk_archive.cache_ready([replace(card, parts=(moved,))], cache)


def removal_args(paths: Paths, database_url: str, *keys: str) -> list[str]:
    args = cover_retry_args(paths)[:-2]
    args += ["--covers-dir", str(paths.covers), "--database-url", database_url]
    for key in keys:
        args += ["--remove-release-key", key]
    return args


def drop_release(paths: Paths, ledger: dict[str, object], key: str) -> None:
    releases, posts, playlists = ledger["releases"], ledger["posts"], ledger["playlists"]
    assert isinstance(releases, dict)
    assert isinstance(posts, dict)
    assert isinstance(playlists, dict)
    del releases[key]
    for decision in (*posts.values(), *playlists.values()):
        if decision["release_keys"] == [key]:
            decision["release_keys"] = ["k2"]
            releases["k2"]["sources"]["posts" if "vk_id" in decision else "playlists"].append(
                decision.get("vk_id") or decision["playlist_id"]
            )
    releases["k2"] |= {"published_at": "2020-01-01T00:00:00Z", "date_source": "post"}
    paths.ledger.write_text(json.dumps(ledger))


async def test_remove_release_key_deletes_only_the_card_that_left_the_ledger(
    tmp_path: Path, database_url: str, capsys: pytest.CaptureFixture[str]
) -> None:
    paths, ledger = ledger_files(tmp_path)
    cards = validate_ledger(ledger, paths)
    bundle = replace(cards[0], parts=(*cards[0].parts, Part("Artist", "Second", None, None)))
    shared = replace(cards[1], texts=(*cards[1].texts, *cards[0].texts))
    extra = replace(bundle, release_key="k3")
    everything = [bundle, shared, extra]
    with open_session(database_url) as session:
        await apply(session, everything, cache_with(paths, everything), paths)
    drop_release(paths, ledger, "k1")
    review_id = import_vk_archive.stable_id("k1:review")
    args = removal_args(paths, database_url, "k1", "gone")

    assert await main_async(args) == 0
    output = capsys.readouterr().out
    assert f"To remove (review {review_id}): k1" in output
    assert "Already absent: gone" in output
    with open_session(database_url) as session:
        assert session.get(Review, review_id) is not None

    with pytest.raises(ImportFailureError, match="still in the ledger: k2"):
        await main_async([*removal_args(paths, database_url, "k1", "k2"), "--apply"])
    with open_session(database_url) as session:
        assert session.get(Review, review_id) is not None
        assert (paths.covers / review_id).is_dir()

    assert await main_async([*args, "--apply"]) == 0
    assert f"Removed (review {review_id}): k1" in capsys.readouterr().out
    assert not (paths.covers / review_id).exists()
    assert (paths.covers / import_vk_archive.stable_id("k3:review")).is_dir()
    with open_session(database_url) as session:
        assert set(session.scalars(select(ArchiveCard.release_key))) == {"k2", "k3"}
        for owned in (Cover, ArchiveReleasePart, ArchiveCardPost, Dossier):
            rows = select(func.count()).select_from(owned).where(owned.review_id == review_id)
            assert session.scalar(rows) == 0
        assert set(session.scalars(select(VkPost.vk_id))) == {"p1", "p2"}

    assert await main_async([*args, "--apply"]) == 0
    assert "Already absent: k1" in capsys.readouterr().out


async def test_remove_release_key_refuses_other_reviews_and_a_held_lock(
    planned: tuple[Paths, list[PlannedCard]], database_url: str
) -> None:
    paths, cards = planned
    store = FileCoverStore(paths.covers)
    with open_session(database_url) as session, open_session(database_url) as other:
        await apply(session, cards, cache_with(paths, cards), paths)
        review = session.get(Review, import_vk_archive.stable_id("k2:review"))
        assert review is not None
        review.status = "draft"
        session.commit()
        with pytest.raises(ImportFailureError, match="Not archive cards: k2"):
            await import_vk_archive.remove_cards(session, ["k1", "k2"], [], store)
        assert session.scalar(select(func.count()).select_from(Review)) == 2
        session.commit()

        assert other.scalar(text("SELECT pg_try_advisory_lock(:key)"), {"key": IMPORT_LOCK}) is True
        with pytest.raises(ImportFailureError, match="holds the import lock"):
            await import_vk_archive.remove_cards(session, ["k1"], [], store)
        assert session.scalar(select(func.count()).select_from(Review)) == 2


@pytest.mark.parametrize(
    "extra",
    [["--enrich"], ["--apply", "--update-existing"], ["--release-key", "k2"], ["--limit", "1"]],
)
async def test_remove_release_key_refuses_other_modes(tmp_path: Path, extra: list[str]) -> None:
    paths, _ = ledger_files(tmp_path)
    args = removal_args(paths, "postgresql://unused/uyepress", "k1")
    with pytest.raises(ImportFailureError, match="accepts only --dry-run or --apply"):
        await main_async([*args, *extra])


async def test_choose_cover_skips_a_known_placeholder(monkeypatch: pytest.MonkeyPatch) -> None:
    candidates = [
        CoverCandidate("https://covers.example/none.png", None, None, "albumoftheyear"),
        CoverCandidate("https://covers.example/front.png", None, None, "discogs"),
    ]
    placeholders = frozenset({candidates[0].url})
    monkeypatch.setattr(import_vk_archive, "PLACEHOLDER_COVERS", placeholders)
    downloader = FakeDownloader({c.url: png(32, 32) for c in candidates})
    failures: list[import_vk_archive.CoverFailure] = []

    choice = await import_vk_archive.choose_cover(candidates, downloader, failures=failures)

    assert choice is not None
    assert choice.url == candidates[1].url
    assert [failure["reason"] for failure in failures] == ["is a placeholder for a missing cover"]
