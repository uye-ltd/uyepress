from datetime import UTC, datetime, timedelta
from typing import Final

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.services.telegram import TelegramRateLimitError
from tests.api.archive import seed_archive
from tests.api.test_reviews import assert_problem, create, png, settle
from tests.fakes import FakeLookup, FakeTelegramGateway
from tests.realm import FakeRealm, bearer

BODY: Final[dict[str, object]] = {
    "type": "doc",
    "content": [
        {
            "type": "paragraph",
            "content": [{"type": "text", "text": "Hi 🎸", "marks": [{"type": "bold"}]}],
        },
    ],
}
TECH: Final[dict[str, object]] = {
    "artist": "A",
    "title": "B",
    "links": [
        {"service": service, "url": None}
        for service in ("apple", "spotify", "yandex", "youtube", "bandcamp")
    ],
}


def ready_review(client: TestClient) -> str:
    review_id = create(client)
    settle(client)
    client.post(f"/api/v1/reviews/{review_id}/covers", files={"file": ("c.png", png())})
    response = client.patch(f"/api/v1/reviews/{review_id}", json={"body": BODY, "tech": TECH})
    assert response.status_code == 200
    return review_id


def channel(client: TestClient, chat_id: str = "@uyepress", *, is_test: bool = False) -> str:
    response = client.post(
        "/api/v1/channels",
        json={"title": "Uye", "chat_id": chat_id, "is_test": is_test},
    )
    assert response.status_code == 201
    channel_id: str = response.json()["id"]
    return channel_id


def test_render_preview(client: TestClient) -> None:
    response = client.post(
        "/api/v1/render",
        json={"body": BODY, "tech": TECH, "post_mode": "text", "cover_id": None},
    )

    assert response.status_code == 200
    assert response.json() == {
        "text": "Hi 🎸\n\nA\nB",
        "entities": [
            {"type": "bold", "offset": 0, "length": 5, "url": None},
            {"type": "code", "offset": 7, "length": 3, "url": None},
        ],
        "length": 10,
        "limit": 4096,
        "mode": "text",
        "problems": [{"code": "no_cover", "message": "Select a cover"}],
    }


def test_render_rejects_unknown_nodes_and_covers(client: TestClient) -> None:
    bad = {"type": "doc", "content": [{"type": "heading"}]}
    response = client.post(
        "/api/v1/render",
        json={"body": bad, "tech": TECH, "post_mode": "caption"},
    )
    missing = client.post(
        "/api/v1/render",
        json={"body": None, "tech": TECH, "post_mode": "caption", "cover_id": "x"},
    )

    assert_problem(response, 422)
    assert "Invalid body" in response.json()["detail"]
    assert_problem(missing, 404)


def test_patch_rejects_an_invalid_body(client: TestClient) -> None:
    review_id = create(client)
    bad = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "image"}]}]}

    assert_problem(client.patch(f"/api/v1/reviews/{review_id}", json={"body": bad}), 422)


def test_render_stored_review(client: TestClient) -> None:
    review_id = ready_review(client)

    post = client.get(f"/api/v1/reviews/{review_id}/render").json()

    assert post["text"] == "Hi 🎸\n\nA\nB"
    assert post["problems"] == []
    assert_problem(client.get("/api/v1/reviews/missing/render"), 404)


def test_publish_and_update(client: TestClient, telegram: FakeTelegramGateway) -> None:
    review_id = ready_review(client)
    channel_id = channel(client)

    response = client.post(
        f"/api/v1/reviews/{review_id}/publish",
        json={"channel_id": channel_id, "silent": True},
    )
    again = client.post(f"/api/v1/reviews/{review_id}/publish", json={"channel_id": channel_id})
    updated = client.post(f"/api/v1/reviews/{review_id}/update-post")

    review = response.json()
    assert response.status_code == 200
    assert review["status"] == "published"
    assert review["publication"] == {
        "id": review["publication"]["id"],
        "kind": "channel",
        "channel_id": channel_id,
        "channel_title": "Uye",
        "message_id": 101,
        "message_url": "https://t.me/uyepress/101",
        "mode": "caption",
        "silent": True,
        "scheduled_at": None,
        "published_at": review["publication"]["published_at"],
        "edited_at": None,
        "error": None,
    }
    assert_problem(again, 409)
    assert updated.status_code == 200
    assert updated.json()["publication"]["edited_at"] is not None
    assert telegram.names == ["send_photo", "edit_caption"]
    assert client.get(f"/api/v1/reviews/{review_id}").json()["publication"]["message_id"] == 101


def test_publish_with_tech_part_only(client: TestClient, telegram: FakeTelegramGateway) -> None:
    review_id = ready_review(client)
    tech = {**TECH, "tags": ["experimental"]}
    assert client.patch(
        f"/api/v1/reviews/{review_id}", json={"body": None, "tech": tech}
    ).is_success
    channel_id = channel(client)

    response = client.post(f"/api/v1/reviews/{review_id}/publish", json={"channel_id": channel_id})

    assert response.status_code == 200
    assert telegram.names == ["send_photo"]
    assert telegram.calls[0][1]["text"] == "A\nB\n\n#experimental"


def test_publish_lists_blocking_problems(client: TestClient) -> None:
    review_id = create(client)
    channel_id = channel(client)

    response = client.post(f"/api/v1/reviews/{review_id}/publish", json={"channel_id": channel_id})

    assert_problem(response, 422)
    problem = response.json()
    assert problem["type"] == "urn:uyepress:problem:post-not-publishable"
    assert [item["code"] for item in problem["errors"]] == ["no_cover"]


def test_telegram_errors_are_problems(client: TestClient, telegram: FakeTelegramGateway) -> None:
    review_id = ready_review(client)
    channel_id = channel(client)
    telegram.error = TelegramRateLimitError(7)

    response = client.post(
        f"/api/v1/reviews/{review_id}/test-send", json={"channel_id": channel_id}
    )

    assert_problem(response, 429)
    assert response.headers["Retry-After"] == "7"
    assert response.json()["type"] == "urn:uyepress:problem:telegram-rate-limited"


def test_test_send(client: TestClient, telegram: FakeTelegramGateway) -> None:
    review_id = ready_review(client)
    channel_id = channel(client, "-1001234", is_test=True)

    response = client.post(
        f"/api/v1/reviews/{review_id}/test-send", json={"channel_id": channel_id}
    )

    assert response.status_code == 200
    assert response.json()["kind"] == "test"
    assert response.json()["message_url"] == "https://t.me/c/1234/101"
    assert client.get(f"/api/v1/reviews/{review_id}").json()["status"] == "draft"


def test_schedule_and_unschedule(client: TestClient) -> None:
    review_id = ready_review(client)
    channel_id = channel(client)
    at = datetime.now(UTC) + timedelta(hours=1)

    scheduled = client.post(
        f"/api/v1/reviews/{review_id}/schedule",
        json={"channel_id": channel_id, "at": at.isoformat()},
    )
    naive = client.post(
        f"/api/v1/reviews/{review_id}/schedule",
        json={"channel_id": channel_id, "at": at.replace(tzinfo=None).isoformat()},
    )
    unscheduled = client.delete(f"/api/v1/reviews/{review_id}/schedule")

    assert scheduled.status_code == 200
    assert scheduled.json()["status"] == "scheduled"
    assert datetime.fromisoformat(scheduled.json()["publication"]["scheduled_at"]) == at
    assert_problem(naive, 422)
    assert unscheduled.json()["status"] == "draft"
    assert unscheduled.json()["publication"] is None
    assert_problem(client.delete(f"/api/v1/reviews/{review_id}/schedule"), 409)


def test_channels_crud_and_check(client: TestClient, telegram: FakeTelegramGateway) -> None:
    channel_id = channel(client)

    updated = client.patch(f"/api/v1/channels/{channel_id}", json={"title": "Main"})
    check = client.post(f"/api/v1/channels/{channel_id}/check")
    listed = client.get("/api/v1/channels").json()
    deleted = client.delete(f"/api/v1/channels/{channel_id}")

    assert updated.json()["title"] == "Main"
    assert check.json() == {
        "ok": True,
        "title": "Uye",
        "username": "uye",
        "chat_type": "channel",
        "problems": [],
    }
    assert [item["id"] for item in listed] == [channel_id]
    assert deleted.status_code == 204
    assert_problem(client.delete(f"/api/v1/channels/{channel_id}"), 404)
    assert_problem(client.post(f"/api/v1/channels/{channel_id}/check"), 404)
    assert_problem(client.post("/api/v1/channels", json={"title": "x", "chat_id": "nope"}), 422)


@pytest.fixture
def unconfigured(settings: Settings, lookup: FakeLookup, realm: FakeRealm) -> TestClient:
    return TestClient(
        create_app(settings, reference_lookup=lookup, identity_verifier=realm.verifier()),
        base_url="http://localhost",
        headers=bearer(realm.token()),
    )


def test_without_a_token_publishing_is_unavailable(unconfigured: TestClient) -> None:
    with unconfigured as client:
        review_id = ready_review(client)
        channel_id = channel(client)

        response = client.post(
            f"/api/v1/reviews/{review_id}/publish", json={"channel_id": channel_id}
        )
        check = client.post(f"/api/v1/channels/{channel_id}/check")

        assert_problem(response, 503)
        assert response.json()["type"] == "urn:uyepress:problem:telegram-not-configured"
        assert_problem(check, 503)
        assert client.get("/ready").status_code == 200
        assert client.get(f"/api/v1/reviews/{review_id}/render").status_code == 200


def test_archive_send_schedule_and_test_send_are_rejected_before_telegram(
    client: TestClient,
    telegram: FakeTelegramGateway,
    database_url: str,
) -> None:
    review_id = ready_review(client)
    seed_archive(
        database_url,
        review_id,
        posts=[("-109302706_21", "2016-11-25T21:00:00Z", "Archive text", None)],
        published_at="2016-11-25T21:00:00Z",
    )
    channel_id = channel(client)

    responses = [
        client.post(f"/api/v1/reviews/{review_id}/publish", json={"channel_id": channel_id}),
        client.post(f"/api/v1/reviews/{review_id}/test-send", json={"channel_id": channel_id}),
        client.post(
            f"/api/v1/reviews/{review_id}/schedule",
            json={"channel_id": channel_id, "at": "2027-01-01T00:00:00Z"},
        ),
    ]

    for response in responses:
        assert_problem(response, 409)
        assert "Archive cards cannot be sent" in response.json()["detail"]
    assert telegram.names == []
