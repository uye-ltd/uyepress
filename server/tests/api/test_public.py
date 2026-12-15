from typing import Final

import psycopg
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.dependencies.reader import get_reader_service
from app.container import AppContainer
from app.infra.reader import SqlPublishedReviews
from app.services.albums import AlbumService
from app.services.reader import ReaderService
from tests import postgres
from tests.api.archive import seed_archive
from tests.api.test_publishing import BODY, channel
from tests.api.test_reviews import (  # noqa: F401 - valid_dossier is an autouse fixture
    DOSSIER,
    assert_problem,
    create,
    png,
    settle,
    valid_dossier,
)
from tests.fakes import FakeBandcampAlbums, FakeClock, FakeSpotifyAlbums, MemoryAlbumCache

PUBLIC_CACHE: Final[str] = "public, max-age=60, stale-while-revalidate=300"
BANDCAMP: Final[str] = "https://c418.bandcamp.com/album/minecraft"
LONG_BODY: Final[dict[str, object]] = {
    "type": "doc",
    "content": [
        {"type": "paragraph", "content": [{"type": "text", "text": "Words <b>& more " * 30}]},
    ],
}


def tech(
    artist: str,
    title: str,
    *,
    year: int | None = None,
    label: str | None = None,
    tags: tuple[str, ...] = (),
) -> dict[str, object]:
    links = [
        {"service": "apple", "url": "https://music.apple.com/x", "enabled": True},
        {"service": "spotify", "url": None, "enabled": True},
        {"service": "yandex", "url": "https://music.yandex.ru/x", "enabled": False},
        {"service": "youtube", "url": None, "enabled": True},
        {"service": "bandcamp", "url": f"{BANDCAMP}?from=x", "enabled": False},
    ]
    return {
        "artist": artist,
        "title": title,
        "year": year,
        "label": label,
        "tags": list(tags),
        "links": links,
        "extra_links": [
            {"name": "wiki", "url": "https://en.wikipedia.org/x", "enabled": True},
            {"name": "hidden", "url": "https://example.com/x", "enabled": False},
        ],
    }


def write(client: TestClient, artist: str, title: str, **values: object) -> str:
    review_id = create(client, artist, title)
    settle(client)
    client.post(f"/api/v1/reviews/{review_id}/covers", files={"file": ("c.png", png())})
    body = values.pop("body", BODY)
    response = client.patch(
        f"/api/v1/reviews/{review_id}",
        json={"body": body, "tech": tech(artist, title, **values)},  # type: ignore[arg-type]
    )
    assert response.status_code == 200
    return review_id


def publish(client: TestClient, review_id: str, channel_id: str) -> dict[str, object]:
    response = client.post(f"/api/v1/reviews/{review_id}/publish", json={"channel_id": channel_id})
    assert response.status_code == 200
    review: dict[str, object] = response.json()
    return review


@pytest.fixture
def catalog(client: TestClient) -> dict[str, str]:
    channel_id = channel(client)
    reviews = {
        "herzsprung": write(
            client,
            "GB —",
            "Herzsprung",
            year=1994,
            label="Mego",
            tags=("ambient", "techno", "dub", "grime"),
        ),
        "other": write(client, "GB", "Other", year=1999, label="Mego", tags=("techno",)),
        "late": write(
            client,
            "Burial",
            "Untrue",
            year=2007,
            label="Hyperdub",
            tags=("ambient", "dub", "grime"),
        ),
        "lone": write(client, "Lone", "Album", body=LONG_BODY),
    }
    for review_id in reviews.values():
        publish(client, review_id, channel_id)
    reviews["draft"] = write(client, "Draft", "Record", tags=("ambient",))
    return reviews


def slugs(page: dict[str, object]) -> list[str]:
    items = page["items"]
    assert isinstance(items, list)
    return [item["slug"] for item in items]


def test_list_shows_published_reviews_with_facets(
    client: TestClient,
    catalog: dict[str, str],
) -> None:
    response = client.get("/api/v1/public/reviews")
    page = response.json()

    assert response.headers["cache-control"] == PUBLIC_CACHE
    assert slugs(page) == ["lone-album", "burial-untrue", "gb-other", "gb-herzsprung"]
    assert page["total"] == 4
    assert page["next_cursor"] is None
    assert page["facets"] == {
        "tags": [
            {"tag": "ambient", "count": 2},
            {"tag": "dub", "count": 2},
            {"tag": "grime", "count": 2},
            {"tag": "techno", "count": 2},
        ],
        "decades": [{"value": 2000, "count": 1}, {"value": 1990, "count": 2}],
        "years": [
            {"value": 2007, "count": 1},
            {"value": 1999, "count": 1},
            {"value": 1994, "count": 1},
        ],
    }
    item = page["items"][3]
    assert item["artist"] == "GB —"
    assert item["status"] == "published"
    assert item["vk_url"] is None
    assert item["path"] == "/reviews/gb-herzsprung"
    assert item["telegram_url"].startswith("https://t.me/uyepress/")
    assert item["channel_title"] == "Uye"
    assert item["cover"]["image_url"] == f"/api/v1/public/covers/{item['cover']['id']}/image"
    assert item["cover"]["thumbnail_url"].endswith("/thumbnail")


def test_list_filters_sorts_and_pages(client: TestClient, catalog: dict[str, str]) -> None:
    def get(**params: object) -> dict[str, object]:
        response = client.get("/api/v1/public/reviews", params=params)  # type: ignore[arg-type]
        assert response.status_code == 200
        page: dict[str, object] = response.json()
        return page

    decade = get(decade=1990)
    year = get(decade=1990, year=1999)
    tagged = get(tags=["#Techno", "ambient"])
    searched = get(q="mego gb")
    by_year = get(sort="year")
    first = get(sort="az", limit=2)
    second = get(sort="az", limit=2, cursor=first["next_cursor"])

    assert slugs(decade) == ["gb-other", "gb-herzsprung"]
    assert decade["facets"]["decades"] == [  # type: ignore[index]
        {"value": 2000, "count": 1},
        {"value": 1990, "count": 2},
    ]
    assert slugs(year) == ["gb-other"]
    assert year["facets"]["years"] == [  # type: ignore[index]
        {"value": 1999, "count": 1},
        {"value": 1994, "count": 1},
    ]
    assert slugs(tagged) == ["gb-herzsprung"]
    assert slugs(searched) == ["gb-other", "gb-herzsprung"]
    assert slugs(by_year) == ["burial-untrue", "gb-other", "gb-herzsprung", "lone-album"]
    assert slugs(first) == ["burial-untrue", "gb-other"]
    assert first["total"] == 4
    assert slugs(second) == ["gb-herzsprung", "lone-album"]
    assert second["next_cursor"] is None
    assert_problem(client.get("/api/v1/public/reviews", params={"cursor": "%%%"}), 422)
    assert_problem(client.get("/api/v1/public/reviews", params={"cursor": "e30"}), 422)
    assert_problem(client.get("/api/v1/public/reviews", params={"cursor": "WyJhIl0"}), 422)
    assert_problem(client.get("/api/v1/public/reviews", params={"decade": 1995}), 422)


def test_detail_by_slug(client: TestClient, catalog: dict[str, str]) -> None:
    client.cookies.clear()

    response = client.get("/api/v1/public/reviews/gb-herzsprung")
    review = response.json()

    assert response.status_code == 200
    assert response.headers["cache-control"] == PUBLIC_CACHE
    assert review["id"] == catalog["herzsprung"]
    assert (review["year"], review["label"], review["tags"]) == (
        1994,
        "Mego",
        ["ambient", "techno", "dub", "grime"],
    )
    assert review["body"] == {
        "text": "Hi 🎸",
        "entities": [{"type": "bold", "offset": 0, "length": 5, "url": None}],
    }
    assert review["links"] == [
        {"name": "apple", "url": "https://music.apple.com/x"},
        {"name": "wiki", "url": "https://en.wikipedia.org/x"},
    ]
    assert review["albums"] == [{"service": "bandcamp", "url": BANDCAMP}]


def test_drafts_and_unknown_slugs_are_not_found(
    client: TestClient,
    catalog: dict[str, str],
) -> None:
    draft = client.get(f"/api/v1/reviews/{catalog['draft']}").json()
    client.cookies.clear()

    for path in (
        f"/api/v1/public/reviews/{draft['slug']}",
        f"/api/v1/public/reviews/{catalog['draft']}",
        "/api/v1/public/reviews/missing",
        f"/api/v1/public/reviews/{draft['slug']}/related",
        f"/api/v1/public/reviews/{draft['slug']}/dossier",
        f"/api/v1/public/covers/{draft['cover_id']}/image",
    ):
        response = client.get(path)
        assert_problem(response, 404)
        assert response.headers["cache-control"] == "no-store"


def test_old_id_links_redirect_to_the_slug(client: TestClient, catalog: dict[str, str]) -> None:
    response = client.get(
        f"/api/v1/public/reviews/{catalog['late']}",
        follow_redirects=False,
    )
    followed = client.get(f"/api/v1/public/reviews/{catalog['late']}")

    assert response.status_code == 308
    assert response.headers["location"] == "/api/v1/public/reviews/burial-untrue"
    assert followed.json()["slug"] == "burial-untrue"


def test_slug_stays_after_publication(client: TestClient, catalog: dict[str, str]) -> None:
    client.patch(
        f"/api/v1/reviews/{catalog['late']}",
        json={"tech": tech("Burial", "Renamed")},
    )
    client.patch(
        f"/api/v1/reviews/{catalog['draft']}",
        json={"tech": tech("GB", "Herzsprung")},
    )

    assert client.get(f"/api/v1/reviews/{catalog['late']}").json()["slug"] == "burial-untrue"
    assert client.get(f"/api/v1/reviews/{catalog['draft']}").json()["slug"] == "gb-herzsprung-2"


def test_related_groups(client: TestClient, catalog: dict[str, str]) -> None:
    # Near shares only two hashtags with GB — Herzsprung: below the shared-tags minimum.
    near = write(client, "Near", "Miss", label="Kranky", tags=("ambient", "dub"))
    publish(client, near, channel(client))

    response = client.get("/api/v1/public/reviews/gb-herzsprung/related")
    lone = client.get("/api/v1/public/reviews/lone-album/related")

    groups = response.json()["groups"]
    assert [(group["kind"], [item["slug"] for item in group["reviews"]]) for group in groups] == [
        ("label", ["gb-other"]),
        ("tags", ["burial-untrue"]),
    ]
    assert lone.json() == {"groups": []}
    assert_problem(client.get("/api/v1/public/reviews/missing/related"), 404)


def test_dossier_hides_private_parts(client: TestClient, catalog: dict[str, str]) -> None:
    response = client.get("/api/v1/public/reviews/gb-herzsprung/dossier")

    dossier = response.json()
    assert response.status_code == 200
    assert set(dossier) == {
        "identity",
        "tags",
        "credits",
        "texts",
        "relations",
        "links",
        "review_links",
        "artwork",
        "generated_at",
    }
    assert "external_ids" not in dossier["identity"]
    assert "discrepancies" not in dossier["identity"]
    assert dossier["identity"]["title"]["value"] == DOSSIER.identity.title.value  # type: ignore[union-attr]


def test_cover_images_of_published_reviews(client: TestClient, catalog: dict[str, str]) -> None:
    cover = client.get("/api/v1/public/reviews/gb-herzsprung").json()["cover"]

    image = client.get(cover["image_url"])
    thumbnail = client.get(cover["thumbnail_url"])

    assert image.status_code == 200
    assert image.headers["content-type"] == "image/jpeg"
    assert image.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert thumbnail.status_code == 200


def test_playback_uses_the_review_album(
    app: FastAPI,
    client: TestClient,
    catalog: dict[str, str],
) -> None:
    container = client.app_state["container"]
    assert isinstance(container, AppContainer)
    bandcamp = FakeBandcampAlbums()
    reader = ReaderService(
        reviews=SqlPublishedReviews(container.database.sessions),
        covers=container.reader._covers,
        albums=AlbumService(
            spotify=FakeSpotifyAlbums(),
            bandcamp=bandcamp,
            cache=MemoryAlbumCache(),
            clock=FakeClock(),
        ),
        shared_tags_min=3,
    )
    app.dependency_overrides[get_reader_service] = lambda: reader
    base = "/api/v1/public/reviews/gb-herzsprung/albums"

    tracks = client.get(f"{base}/bandcamp/tracks")
    stream = client.get(f"{base}/bandcamp/tracks/11/stream")
    spotify = client.get(f"{base}/spotify/tracks")

    assert tracks.status_code == 200
    assert tracks.json()["url"] == BANDCAMP
    assert bandcamp.calls[0] == BANDCAMP
    assert stream.json() == {"url": "https://t4.bcbits.com/stream/11"}
    assert stream.headers["cache-control"] == "no-store"
    assert_problem(spotify, 404)
    assert client.get("/api/v1/public/spotify-client").json() == {"client_id": None}


def test_meta_for_a_review(client: TestClient, catalog: dict[str, str]) -> None:
    response = client.get(
        "/api/v1/public/meta",
        params={"path": "/reviews/gb-herzsprung?utm=1", "utm_source": "x"},
    )
    by_id = client.get("/api/v1/public/meta", params={"path": f"/reviews/{catalog['late']}"})
    long = client.get("/api/v1/public/meta", params={"path": "/reviews/lone-album/"})

    html = response.text
    assert response.headers["content-type"].startswith("text/html")
    assert response.headers["cache-control"] == PUBLIC_CACHE
    assert "<title>GB — — Herzsprung · uyepress</title>" in html
    assert '<link rel="canonical" href="http://localhost:8011/reviews/gb-herzsprung">' in html
    assert '<meta property="og:type" content="article">' in html
    assert '<meta property="og:description" content="Hi 🎸">' in html
    assert 'content="http://localhost:8011/api/v1/public/covers/' in html
    assert '<meta property="og:image:width" content="600">' in html
    assert '<meta name="twitter:card" content="summary_large_image">' in html
    assert "http://localhost:8011/reviews/burial-untrue" in by_id.text
    assert "Words &lt;b&gt;&amp; more Words" in long.text
    assert "…" in long.text


@pytest.mark.parametrize(
    ("path", "title", "url"),
    [
        (None, "uyepress", "http://localhost:8011/"),
        ("/", "uyepress", "http://localhost:8011/"),
        ("/about?x=1#top", "About · uyepress", "http://localhost:8011/about"),
        ("/reviews/missing", "uyepress", "http://localhost:8011/"),
        ("/reviews/00000000-0000-4000-8000-000000000000", "uyepress", "http://localhost:8011/"),
        ("/admin/reviews/x", "uyepress", "http://localhost:8011/"),
        ('reviews/"><script>', "uyepress", "http://localhost:8011/"),
    ],
)
def test_meta_defaults(client: TestClient, path: str | None, title: str, url: str) -> None:
    response = client.get("/api/v1/public/meta", params={"path": path} if path else {})

    assert response.status_code == 200
    assert f"<title>{title}</title>" in response.text
    assert f'<link rel="canonical" href="{url}">' in response.text
    assert '<meta property="og:type" content="website">' in response.text
    assert '<meta name="twitter:card" content="summary">' in response.text
    assert "<script>" not in response.text


def test_meta_survives_a_failing_database(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fail(self: SqlPublishedReviews, slug: str) -> None:
        raise RuntimeError("down")

    monkeypatch.setattr(SqlPublishedReviews, "find", fail)

    response = client.get("/api/v1/public/meta", params={"path": "/reviews/x"})

    assert response.status_code == 200
    assert "<title>uyepress</title>" in response.text


def archive(  # noqa: PLR0913 - one explicit source field per argument
    client: TestClient,
    database_url: str,
    *,
    artist: str = "Archive Artist",
    title: str = "Archive Record",
    posts: list[tuple[str, str | None, str, str | None]] | None = None,
    published_at: str | None = "2017-01-01T21:00:00Z",
    body: dict[str, object] | None = BODY,
    release_key: str | None = None,
) -> str:
    review_id = write(client, artist, title, year=2016, label="Archive Label", tags=("archive",))
    if body is None:
        assert client.patch(f"/api/v1/reviews/{review_id}", json={"body": None}).is_success
    seed_archive(
        database_url,
        review_id,
        posts=posts or [],
        published_at=published_at,
        release_key=release_key or f"key-{review_id}",
        source_playlists=[
            {
                "id": "-109302706_1",
                "url": "https://vk.com/music/playlist/-109302706_1",
                "title": "Archive Artist - Archive Record",
                "updated_at": published_at,
            }
        ],
    )
    return review_id


def test_archive_card_is_public_with_every_source_text(
    client: TestClient,
    database_url: str,
) -> None:
    review_id = archive(
        client,
        database_url,
        posts=[
            ("-109302706_1", "2016-11-25T21:00:00Z", "First archive text", "Игорь"),
            ("-109302706_2", "2017-01-01T21:00:00Z", "Second archive text", None),
        ],
        published_at="2017-01-01T21:00:00Z",
    )
    client.cookies.clear()

    page = client.get("/api/v1/public/reviews").json()
    item = next(item for item in page["items"] if item["id"] == review_id)
    detail = client.get(f"/api/v1/public/reviews/{item['slug']}").json()

    assert item["status"] == "archive"
    assert item["published_at"] == "2017-01-01T21:00:00Z"
    assert item["vk_url"] == "https://vk.com/wall-109302706_2"
    assert item["channel_title"] is None
    assert item["telegram_url"] is None
    assert detail["body"]["text"] == "First archive text"
    assert [post["vk_id"] for post in detail["posts"]] == [
        "-109302706_1",
        "-109302706_2",
    ]
    assert detail["posts"][0]["signature"] == "Игорь"
    assert detail["posts"][1]["signature"] is None
    assert detail["posts"][0]["url"] == "https://vk.com/wall-109302706_1"
    assert detail["posts"][1]["body"]["text"] == "Second archive text"


def test_archive_card_without_text_keeps_tech_part_and_references(
    client: TestClient,
    database_url: str,
) -> None:
    review_id = archive(
        client,
        database_url,
        artist="Textless Archive",
        title="Playlist Only",
        posts=[],
        published_at="2018-05-01T09:00:00Z",
        body=None,
    )
    client.cookies.clear()
    slug = next(
        item["slug"]
        for item in client.get("/api/v1/public/reviews").json()["items"]
        if item["id"] == review_id
    )
    detail = client.get(f"/api/v1/public/reviews/{slug}")
    review = detail.json()

    assert detail.status_code == 200
    assert review["status"] == "archive"
    assert review["body"] == {"text": "", "entities": []}
    assert review["posts"] == []
    assert review["vk_url"] == "https://vk.com/music/playlist/-109302706_1"
    assert review["cover"] is not None
    assert review["links"][0] == {"name": "apple", "url": "https://music.apple.com/x"}
    assert client.get(f"/api/v1/public/reviews/{slug}/dossier").status_code == 200
    assert client.get(review["cover"]["image_url"]).status_code == 200
    assert client.get(review["cover"]["thumbnail_url"]).status_code == 200


def test_undated_archive_card_sorts_last_and_pagination_crosses_it(
    client: TestClient,
    catalog: dict[str, str],
    database_url: str,
) -> None:
    dated = archive(
        client,
        database_url,
        artist="Dated Archive",
        title="Known",
        published_at="2020-01-01T12:00:00Z",
    )
    undated = archive(
        client,
        database_url,
        artist="Undated Archive",
        title="Unknown",
        published_at=None,
    )
    client.cookies.clear()

    first = client.get("/api/v1/public/reviews", params={"limit": 5}).json()
    second = client.get(
        "/api/v1/public/reviews",
        params={"limit": 5, "cursor": first["next_cursor"]},
    ).json()
    listed = [item["id"] for item in first["items"] + second["items"]]
    by_id = {item["id"]: item for item in first["items"] + second["items"]}

    assert first["total"] == 6
    assert len(first["items"]) == 5
    assert first["next_cursor"] is not None
    assert second["next_cursor"] is None
    assert len(set(listed)) == 6
    assert listed[-1] == undated
    assert listed[-2] == dated
    assert by_id[undated]["published_at"] is None
    assert by_id[undated]["status"] == "archive"
    assert all(
        by_id[review_id]["status"] == "published"
        for review_id in catalog.values()
        if review_id != catalog["draft"]
    )


def test_meta_for_an_archive_card(client: TestClient, database_url: str) -> None:
    review_id = archive(
        client,
        database_url,
        artist="Meta Archive",
        title="Long Text",
        posts=[("-109302706_9", "2016-11-25T21:00:00Z", "An archived review of a record.", None)],
    )
    client.cookies.clear()
    path = next(
        item["path"]
        for item in client.get("/api/v1/public/reviews").json()["items"]
        if item["id"] == review_id
    )

    html = client.get("/api/v1/public/meta", params={"path": path}).text

    assert "<title>Meta Archive — Long Text · uyepress</title>" in html
    assert '<meta property="og:description" content="An archived review of a record.">' in html


def test_admin_archive_review_returns_source_texts_and_keeps_the_slug(
    client: TestClient,
    database_url: str,
) -> None:
    review_id = archive(
        client,
        database_url,
        artist="Admin Archive",
        title="Source Texts",
        posts=[
            ("-109302706_11", "2016-11-25T21:00:00Z", "Admin text one", "Игорь"),
            ("-109302706_12", "2017-01-01T21:00:00Z", "Admin text two", None),
        ],
    )
    before = client.get(f"/api/v1/reviews/{review_id}").json()
    client.patch(
        f"/api/v1/reviews/{review_id}",
        json={"tech": tech("Renamed", "Elsewhere", year=2020)},
    )
    after = client.get(f"/api/v1/reviews/{review_id}").json()

    assert before["status"] == "archive"
    assert before["archive"]["release_key"] == f"key-{review_id}"
    assert before["archive"]["published_at"] == "2017-01-01T21:00:00Z"
    assert before["archive"]["date_source"] == "post"
    assert before["archive"]["vk_url"] == "https://vk.com/wall-109302706_12"
    assert [post["vk_id"] for post in before["archive"]["posts"]] == [
        "-109302706_11",
        "-109302706_12",
    ]
    assert before["archive"]["posts"][0]["text"] == "Admin text one"
    assert before["archive"]["posts"][0]["entities"] == []
    assert before["archive"]["posts"][1]["signature"] is None
    assert after["slug"] == before["slug"]
    assert_problem(client.post(f"/api/v1/reviews/{review_id}/lookup"), 409)


def test_scheduled_and_missed_reviews_are_not_public(
    client: TestClient,
    database_url: str,
) -> None:
    scheduled = write(client, "Scheduled", "Record")
    missed = write(client, "Missed", "Record")
    slugs_to_hide = [
        client.get(f"/api/v1/reviews/{review_id}").json()["slug"]
        for review_id in (scheduled, missed)
    ]
    with psycopg.connect(postgres.libpq_url(database_url)) as connection:
        connection.execute("UPDATE reviews SET status = 'scheduled' WHERE id = %s", (scheduled,))
        connection.execute("UPDATE reviews SET status = 'missed' WHERE id = %s", (missed,))
    client.cookies.clear()

    for slug in slugs_to_hide:
        assert_problem(client.get(f"/api/v1/public/reviews/{slug}"), 404)
        assert_problem(client.get(f"/api/v1/public/reviews/{slug}/related"), 404)
        assert_problem(client.get(f"/api/v1/public/reviews/{slug}/dossier"), 404)


def test_multi_release_archive_has_part_covers_and_sanitized_references(
    client: TestClient, database_url: str
) -> None:
    review_id = archive(client, database_url)
    admin_path = f"/api/v1/reviews/{review_id}"
    before = client.get(admin_path).json()
    path = f"/api/v1/public/reviews/{before['slug']}"
    assert "parts" not in before["archive"]
    assert "parts" not in client.get(path).json()
    assert client.get(f"{path}/part-references").status_code == 404
    assert client.get(path).json()["albums"][0]["service"] == "bandcamp"
    second_cover = client.post(
        f"{admin_path}/covers", files={"file": ("second.png", png())}
    ).json()["id"]

    with psycopg.connect(postgres.libpq_url(database_url)) as conn:
        conn.execute(
            "INSERT INTO archive_release_parts"
            " (id, review_id, part_index, artist, title, year, label, dossier,"
            " deadwax_version, cover_id)"
            " SELECT 'part-one', id, 1, 'First artist', 'First record', 2016, 'Label',"
            " dossiers.payload, '0.8.0', cover_id"
            " FROM reviews JOIN dossiers ON dossiers.review_id = reviews.id WHERE id = %s",
            (review_id,),
        )
        conn.execute(
            "INSERT INTO archive_release_parts"
            " (id, review_id, part_index, artist, title, deadwax_version, cover_id)"
            " VALUES ('part-two', %s, 2, 'Second artist', 'Second record', '0.8.0', %s),"
            " ('part-three', %s, 3, 'Third artist', 'Third record', '0.8.0', NULL)",
            (review_id, second_cover, review_id),
        )
        conn.execute(
            "UPDATE archive_release_parts SET dossier ="
            " (SELECT payload FROM dossiers WHERE review_id = %s) WHERE id = 'part-two'",
            (review_id,),
        )

    admin = client.get(admin_path).json()
    assert [part["status"] for part in admin["archive"]["parts"]] == [
        "matched",
        "matched",
        "no_match",
    ]
    assert client.patch(admin_path, json={"cover_id": second_cover}).status_code == 409
    assert (
        client.post(f"{admin_path}/covers", files={"file": ("third.png", png())}).status_code == 409
    )
    assert client.patch(admin_path, json={"tech": tech("Edited", "Bundle")}).is_success
    client.cookies.clear()

    response = client.get(path)
    assert response.status_code == 200
    detail = response.json()
    assert detail["artist"] == "Edited"
    assert detail["albums"] == []
    assert [part["title"] for part in detail["parts"]] == [
        "First record",
        "Second record",
        "Third record",
    ]
    assert all("status" not in part for part in detail["parts"])
    assert detail["parts"][0]["cover"] == detail["cover"]
    assert detail["parts"][2]["cover"] is None
    cover = detail["parts"][1]["cover"]
    assert client.get(cover["image_url"]).status_code == 200
    assert client.get(cover["thumbnail_url"]).status_code == 200

    item = client.get("/api/v1/public/reviews").json()["items"][0]
    assert "parts" not in item
    assert item["cover"] == detail["cover"]
    meta = client.get("/api/v1/public/meta", params={"path": item["path"]}).text
    assert detail["cover"]["image_url"] in meta
    assert second_cover not in meta
    references = client.get(f"{path}/part-references").json()
    assert [part["part_index"] for part in references] == [1, 2, 3]
    assert references[1]["dossier"] is not None
    assert references[2]["dossier"] is None
    dossier = references[0]["dossier"]
    assert "external_ids" not in dossier["identity"]
    assert "discrepancies" not in dossier["identity"]
    assert "errors" not in dossier
    assert client.get(f"{path}/albums/bandcamp/tracks").status_code == 404
    assert client.get(f"{path}/albums/bandcamp/tracks/1/stream").status_code == 404
