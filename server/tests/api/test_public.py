from typing import Final

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.dependencies.reader import get_reader_service
from app.container import AppContainer
from app.infra.reader import SqlPublishedReviews
from app.services.albums import AlbumService
from app.services.reader import ReaderService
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
            client, "GB —", "Herzsprung", year=1994, label="Mego", tags=("ambient", "techno")
        ),
        "other": write(client, "GB", "Other", year=1999, label="Mego", tags=("techno",)),
        "late": write(client, "Burial", "Untrue", year=2007, label="Hyperdub", tags=("ambient",)),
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
        "tags": [{"tag": "ambient", "count": 2}, {"tag": "techno", "count": 2}],
        "decades": [{"value": 2000, "count": 1}, {"value": 1990, "count": 2}],
        "years": [
            {"value": 2007, "count": 1},
            {"value": 1999, "count": 1},
            {"value": 1994, "count": 1},
        ],
    }
    item = page["items"][3]
    assert item["artist"] == "GB —"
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
        ["ambient", "techno"],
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
    response = client.get("/api/v1/public/reviews/gb-herzsprung/related")
    lone = client.get("/api/v1/public/reviews/lone-album/related")

    groups = response.json()["groups"]
    assert [(group["kind"], [item["slug"] for item in group["reviews"]]) for group in groups] == [
        ("tags", ["burial-untrue"]),
        ("label", ["gb-other"]),
    ][::-1]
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
