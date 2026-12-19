import asyncio
import io
from datetime import UTC, datetime
from typing import Final

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from uyedig import AlbumQuery, Dossier, RecordIdentity, Sourced

from app.container import AppContainer
from app.services.techpart import LINK_SERVICES
from tests.fakes import FakeLookup, lookup_result

DOSSIER: Final[Dossier] = Dossier(
    query=AlbumQuery(artist="Daniel Crommie", title="Animosity"),
    identity=RecordIdentity(title=Sourced[str](value="Animosity", sources=[])),
    generated_at=datetime(2026, 12, 1, tzinfo=UTC),
)


@pytest.fixture(autouse=True)
def valid_dossier(lookup: FakeLookup) -> None:
    lookup.result = lookup_result(dossier_json=DOSSIER.model_dump(mode="json"))


def settle(client: TestClient) -> None:
    """Wait until every background lookup has finished."""
    container = client.app_state["container"]
    assert isinstance(container, AppContainer)
    assert client.portal is not None
    client.portal.call(container.jobs.join)


def create(client: TestClient, artist: str = "Daniel Crommie", album: str = "Animosity") -> str:
    response = client.post("/api/v1/reviews", json={"artist": artist, "album": album})
    assert response.status_code == 201
    review_id: str = response.json()["id"]
    return review_id


def png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGBA", (600, 400), (0, 0, 255, 128)).save(buffer, "PNG")
    return buffer.getvalue()


def assert_problem(response: object, status: int) -> None:
    assert getattr(response, "status_code", None) == status
    assert getattr(response, "headers", {})["content-type"] == "application/problem+json"


def test_create_returns_draft_and_runs_lookup(client: TestClient) -> None:
    response = client.post("/api/v1/reviews", json={"artist": "daniel crommie", "album": "x"})
    body = response.json()

    assert response.status_code == 201
    assert body["status"] == "draft"
    assert body["post_mode"] == "caption"
    assert body["tech"]["artist"] == "daniel crommie"
    assert [slot["service"] for slot in body["tech"]["links"]] == list(LINK_SERVICES)
    assert body["tech_auto"] is None

    settle(client)
    review = client.get(f"/api/v1/reviews/{body['id']}").json()

    assert review["lookup_status"] == "done"
    assert review["tech"]["artist"] == "Daniel Crommie"
    assert review["tech"]["year"] == 2019
    assert review["tech"]["tags"] == ["dungeon_synth", "electronic", "ambient"]
    assert review["tech_auto"] == review["tech"]


@pytest.mark.parametrize(
    "payload",
    [{"artist": "", "album": "x"}, {"artist": " ", "album": "x"}, {"artist": "x"}],
)
def test_create_validates_input(client: TestClient, payload: dict[str, str]) -> None:
    assert_problem(client.post("/api/v1/reviews", json=payload), 422)


def test_create_passes_year_and_label_to_every_lookup(
    client: TestClient, lookup: FakeLookup
) -> None:
    response = client.post(
        "/api/v1/reviews",
        json={"artist": "A", "album": "B", "year": 2020, "label": " Mental Experience "},
    )
    review_id = response.json()["id"]
    settle(client)
    client.post(f"/api/v1/reviews/{review_id}/lookup")
    settle(client)
    review = client.get(f"/api/v1/reviews/{review_id}").json()

    assert response.status_code == 201
    assert lookup.hints == [(2020, "Mental Experience")] * 2
    assert (review["tech"]["year"], review["tech"]["label"]) == (2020, "Mental Experience")
    assert "year_query" not in review
    assert "label_query" not in review


def test_create_without_hints_looks_up_without_them(client: TestClient, lookup: FakeLookup) -> None:
    response = client.post("/api/v1/reviews", json={"artist": "A", "album": "B", "label": "  "})
    settle(client)

    assert response.status_code == 201
    assert lookup.hints == [(None, None)]


@pytest.mark.parametrize(
    "extra",
    [{"year": 999}, {"year": 10000}, {"year": "x"}, {"label": "x" * 301}],
)
def test_create_rejects_invalid_hints(client: TestClient, extra: dict[str, object]) -> None:
    payload = {"artist": "A", "album": "B", **extra}

    assert_problem(client.post("/api/v1/reviews", json=payload), 422)


def test_create_accepts_hint_limits(client: TestClient) -> None:
    payload = {"artist": "A", "album": "B", "year": 1000, "label": "x" * 300}

    assert client.post("/api/v1/reviews", json=payload).status_code == 201


def test_failed_lookup_is_recorded(client: TestClient, lookup: FakeLookup) -> None:
    lookup.error = RuntimeError("sources down")
    review_id = create(client)

    settle(client)
    review = client.get(f"/api/v1/reviews/{review_id}").json()

    assert (review["lookup_status"], review["lookup_error"]) == ("failed", "sources down")


def test_list_filters_and_searches(client: TestClient) -> None:
    first = create(client, "Burial", "Untrue")
    # Both lookups return the same record; finishing together, they would race for its slug.
    settle(client)
    second = create(client, "Bohren & der Club of Gore", "Sunset Mission")
    settle(client)
    client.patch(f"/api/v1/reviews/{first}", json={"post_mode": "text"})

    everything = client.get("/api/v1/reviews").json()
    found = client.get("/api/v1/reviews", params={"q": "sunset"}).json()
    published = client.get("/api/v1/reviews", params={"status": "published"}).json()

    assert [item["id"] for item in everything] == [first, second]
    assert set(everything[0]) == {
        "id",
        "artist",
        "album",
        "status",
        "lookup_status",
        "updated_at",
        "cover_id",
        "year",
        "label",
    }
    assert found == []
    assert published == []
    assert_problem(client.get("/api/v1/reviews", params={"status": "nope"}), 422)


def test_two_lookups_of_one_record_both_finish(client: TestClient, lookup: FakeLookup) -> None:
    lookup.gate = gate = asyncio.Event()
    ids = [create(client, "Burial", "Untrue"), create(client, "Bohren", "Sunset Mission")]

    assert client.portal is not None
    client.portal.call(gate.set)
    settle(client)
    reviews = [client.get(f"/api/v1/reviews/{review_id}").json() for review_id in ids]

    assert [review["lookup_status"] for review in reviews] == ["done", "done"]
    assert len({review["slug"] for review in reviews}) == 2


def test_search_matches_the_query_before_lookup(client: TestClient, lookup: FakeLookup) -> None:
    lookup.gate = asyncio.Event()
    review_id = create(client, "Burial", "Untrue")

    found = client.get("/api/v1/reviews", params={"q": "untrue"}).json()

    assert [item["id"] for item in found] == [review_id]


def test_missing_review_is_a_problem(client: TestClient) -> None:
    for method, path in [
        ("GET", ""),
        ("PATCH", ""),
        ("DELETE", ""),
        ("POST", "/lookup"),
        ("GET", "/dossier"),
        ("GET", "/tag-suggestions"),
        ("GET", "/covers"),
    ]:
        response = client.request(method, f"/api/v1/reviews/missing{path}", json={})
        assert_problem(response, 404)


def test_patch_updates_sent_fields(client: TestClient) -> None:
    review_id = create(client)
    settle(client)
    tech = client.get(f"/api/v1/reviews/{review_id}").json()["tech"]
    tech["label"] = "My Label"
    tech["tags"] = ["#Post Rock"]
    tech["links"][2] = {"service": "yandex", "url": "https://music.yandex.ru/album/1"}

    response = client.patch(
        f"/api/v1/reviews/{review_id}",
        json={"body": {"type": "doc", "content": []}, "tech": tech, "post_mode": "text"},
    )
    review = response.json()

    assert response.status_code == 200
    assert review["body"] == {"type": "doc", "content": []}
    assert review["post_mode"] == "text"
    assert review["tech"]["label"] == "My Label"
    assert review["tech"]["tags"] == ["post_rock"]
    assert review["tech"]["links"][2] == {
        "service": "yandex",
        "url": "https://music.yandex.ru/album/1",
        "enabled": True,
    }

    cleared = client.patch(f"/api/v1/reviews/{review_id}", json={"body": None}).json()

    assert cleared["body"] is None
    assert cleared["tech"] == review["tech"]


def test_extra_links_round_trip_and_default_to_empty(client: TestClient) -> None:
    review_id = create(client)
    settle(client)
    tech = client.get(f"/api/v1/reviews/{review_id}").json()["tech"]
    assert tech["extra_links"] == []

    tech["extra_links"] = [{"name": " Discogs ", "url": "https://discogs.test/1"}]
    saved = client.patch(f"/api/v1/reviews/{review_id}", json={"tech": tech}).json()["tech"]

    assert saved["extra_links"] == [
        {"name": "Discogs", "url": "https://discogs.test/1", "enabled": True},
    ]

    del tech["extra_links"]  # omitted behaves like omitted tags: the list is cleared
    cleared = client.patch(f"/api/v1/reviews/{review_id}", json={"tech": tech}).json()["tech"]

    assert cleared["extra_links"] == []


@pytest.mark.parametrize(
    "extra",
    [{"name": "a//b", "url": "https://a.test"}, {"name": "a", "url": "javascript:x"}],
)
def test_patch_rejects_invalid_extra_links(client: TestClient, extra: dict[str, str]) -> None:
    review_id = create(client)
    tech = client.get(f"/api/v1/reviews/{review_id}").json()["tech"]
    tech["extra_links"] = [extra]

    assert_problem(client.patch(f"/api/v1/reviews/{review_id}", json={"tech": tech}), 422)


@pytest.mark.parametrize(
    "payload",
    [
        {"tech": None},
        {"post_mode": None},
        {"post_mode": "video"},
        {"cover_id": "missing"},
        {"tech": {"artist": "a", "title": "b", "links": [{"service": "apple"}]}},
    ],
)
def test_patch_rejects_invalid_values(client: TestClient, payload: dict[str, object]) -> None:
    review_id = create(client)

    assert_problem(client.patch(f"/api/v1/reviews/{review_id}", json=payload), 422)


def test_delete(client: TestClient) -> None:
    review_id = create(client)

    assert client.delete(f"/api/v1/reviews/{review_id}").status_code == 204
    assert_problem(client.get(f"/api/v1/reviews/{review_id}"), 404)


def test_refresh_lookup(client: TestClient, lookup: FakeLookup) -> None:
    review_id = create(client)
    settle(client)

    response = client.post(f"/api/v1/reviews/{review_id}/lookup")
    settle(client)

    assert response.status_code == 202
    assert response.json()["lookup_status"] == "pending"
    assert len(lookup.calls) == 2


def test_refresh_conflicts_while_running(client: TestClient, lookup: FakeLookup) -> None:
    lookup.gate = asyncio.Event()
    review_id = create(client)

    assert_problem(client.post(f"/api/v1/reviews/{review_id}/lookup"), 409)


def test_dossier_saved_before_artwork_is_still_readable(
    client: TestClient, lookup: FakeLookup
) -> None:
    legacy = DOSSIER.model_dump(mode="json", exclude={"artwork"})
    lookup.result = lookup_result(dossier_json=legacy)
    review_id = create(client)
    settle(client)

    response = client.get(f"/api/v1/reviews/{review_id}/dossier")

    assert response.status_code == 200
    assert response.json()["artwork"] == []


def test_dossier_and_tag_suggestions(client: TestClient, lookup: FakeLookup) -> None:
    lookup.gate = gate = asyncio.Event()
    review_id = create(client)
    assert_problem(client.get(f"/api/v1/reviews/{review_id}/dossier"), 404)
    assert client.get(f"/api/v1/reviews/{review_id}/tag-suggestions").json() == []

    assert client.portal is not None
    client.portal.call(gate.set)
    settle(client)
    dossier = client.get(f"/api/v1/reviews/{review_id}/dossier")
    suggestions = client.get(f"/api/v1/reviews/{review_id}/tag-suggestions").json()

    assert dossier.status_code == 200
    assert Dossier.model_validate(dossier.json()) == DOSSIER
    assert suggestions[0] == {
        "name": "Dungeon Synth",
        "hashtag": "dungeon_synth",
        "kind": "genre",
        "weight": 0.9,
        "source_count": 2,
    }


def test_reset_tech_field(client: TestClient, lookup: FakeLookup) -> None:
    lookup.gate = gate = asyncio.Event()
    review_id = create(client)
    path = f"/api/v1/reviews/{review_id}/tech/reset"
    assert_problem(client.post(path, json={"field": "label"}), 409)

    assert client.portal is not None
    client.portal.call(gate.set)
    settle(client)
    tech = client.get(f"/api/v1/reviews/{review_id}").json()["tech"]
    client.patch(f"/api/v1/reviews/{review_id}", json={"tech": {**tech, "label": "Mine"}})
    response = client.post(path, json={"field": "label"})

    assert response.status_code == 200
    assert response.json()["tech"]["label"] == "Mental Experience"
    assert_problem(client.post(path, json={"field": "body"}), 422)
    assert_problem(client.post("/api/v1/reviews/missing/tech/reset", json={"field": "year"}), 404)


def test_upload_select_and_serve_covers(client: TestClient) -> None:
    review_id = create(client)

    response = client.post(
        f"/api/v1/reviews/{review_id}/covers",
        files={"file": ("cover.png", png(), "image/png")},
    )
    cover = response.json()
    second = client.post(
        f"/api/v1/reviews/{review_id}/covers",
        files={"file": ("other.png", png(), "image/png")},
    ).json()

    assert response.status_code == 201
    assert cover == {
        "id": cover["id"],
        "origin": "upload",
        "source": "cover.png",
        "public_url": None,
        "width": 600,
        "height": 400,
        "source_format": "PNG",
        "position": 0,
        "has_thumbnail": True,
        "image_url": f"/api/v1/covers/{cover['id']}/image",
        "thumbnail_url": f"/api/v1/covers/{cover['id']}/thumbnail",
    }
    assert client.get(f"/api/v1/reviews/{review_id}").json()["cover_id"] == cover["id"]
    listed = client.get(f"/api/v1/reviews/{review_id}/covers").json()
    assert [item["id"] for item in listed] == [cover["id"], second["id"]]

    selected = client.patch(f"/api/v1/reviews/{review_id}", json={"cover_id": second["id"]})
    assert selected.json()["cover_id"] == second["id"]

    image = client.get(cover["image_url"])
    thumbnail = client.get(cover["thumbnail_url"])
    assert image.status_code == 200
    assert image.headers["content-type"] == "image/jpeg"
    assert image.headers["cache-control"] == "private, max-age=31536000, immutable"
    assert Image.open(io.BytesIO(image.content)).size == (600, 400)
    assert Image.open(io.BytesIO(thumbnail.content)).size == (320, 213)


def test_cover_problems(client: TestClient) -> None:
    review_id = create(client)

    invalid = client.post(
        f"/api/v1/reviews/{review_id}/covers",
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    missing_review = client.post(
        "/api/v1/reviews/missing/covers",
        files={"file": ("cover.png", png(), "image/png")},
    )

    assert_problem(invalid, 422)
    assert invalid.json()["detail"] == "The file is not a readable image"
    assert_problem(missing_review, 404)
    assert_problem(client.get("/api/v1/covers/missing/image"), 404)
    assert_problem(client.get("/api/v1/covers/missing/thumbnail"), 404)
