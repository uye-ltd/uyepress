import json
from collections.abc import AsyncGenerator
from pathlib import Path
from typing import Any, override

import pytest
from aiogram import Bot
from aiogram.client.session.base import BaseSession
from aiogram.exceptions import TelegramNetworkError
from aiogram.methods import (
    EditMessageCaption,
    EditMessageMedia,
    EditMessageText,
    GetChat,
    GetChatMember,
    SendMessage,
    SendPhoto,
    TelegramMethod,
)
from aiogram.methods.base import TelegramType
from aiogram.types import (
    AcceptedGiftTypes,
    ChatMemberAdministrator,
    ChatMemberRestricted,
    FSInputFile,
    InputMediaPhoto,
    LinkPreviewOptions,
    MessageEntity,
)
from pydantic import BaseModel, SecretStr

from app.config.settings import TelegramSettings
from app.infra.telegram import AiogramTelegramGateway, chat, open_telegram, telegram_api
from app.services.render import Entity
from app.services.telegram import (
    ChannelAccessError,
    TelegramRateLimitError,
    TelegramRequestError,
    TelegramUnavailableError,
)

BOT_ID = 42
MESSAGE: dict[str, object] = {
    "message_id": 7,
    "date": 0,
    "chat": {"id": -1001234, "type": "channel"},
}


def required(model: type[BaseModel], **values: object) -> dict[str, object]:
    """Fill the required fields of an aiogram type: booleans false, nested types recursively."""
    data: dict[str, object] = {}
    for name, field in model.model_fields.items():
        if name in values or not field.is_required():
            continue
        if field.annotation is bool:
            data[name] = False
        elif isinstance(field.annotation, type) and issubclass(field.annotation, BaseModel):
            data[name] = required(field.annotation)
    return {**data, **values}


USER: dict[str, object] = {"id": BOT_ID, "is_bot": True, "first_name": "Bot"}


def chat_info(chat_type: str = "channel") -> dict[str, object]:
    return {
        "id": -1001234,
        "type": chat_type,
        "title": "Uye",
        "username": "uyepress",
        "accent_color_id": 0,
        "max_reaction_count": 0,
        "accepted_gift_types": required(AcceptedGiftTypes),
    }


class FakeSession(BaseSession):
    """A session that records methods and answers with canned Bot API responses."""

    def __init__(self) -> None:
        super().__init__()
        self.requests: list[TelegramMethod[Any]] = []
        self.responses: list[tuple[int, dict[str, object]]] = []
        self.error: Exception | None = None
        self.closed = False

    def answer(self, result: object, status: int = 200) -> None:
        self.responses.append((status, {"ok": True, "result": result}))

    def fail(self, status: int, description: str, **parameters: object) -> None:
        body: dict[str, object] = {"ok": False, "error_code": status, "description": description}
        if parameters:
            body["parameters"] = parameters
        self.responses.append((status, body))

    @override
    async def close(self) -> None:
        self.closed = True

    @override
    async def make_request(
        self,
        bot: Bot,
        method: TelegramMethod[TelegramType],
        timeout: int | None = None,
    ) -> TelegramType:
        self.requests.append(method)
        if self.error is not None:
            raise self.error
        status, body = self.responses.pop(0)
        return self.check_response(bot, method, status, json.dumps(body)).result  # type: ignore[return-value]

    @override
    async def stream_content(
        self,
        url: str,
        headers: dict[str, Any] | None = None,
        timeout: int = 30,
        chunk_size: int = 65536,
        raise_for_status: bool = True,
    ) -> AsyncGenerator[bytes]:  # pragma: no cover
        yield b""


@pytest.fixture
def session() -> FakeSession:
    return FakeSession()


@pytest.fixture
def gateway(session: FakeSession) -> AiogramTelegramGateway:
    return AiogramTelegramGateway(Bot(f"{BOT_ID}:TEST", session=session))


ENTITIES = (Entity("bold", 0, 2), Entity("text_link", 3, 4, "https://x.test"))


async def test_send_photo(gateway: AiogramTelegramGateway, session: FakeSession) -> None:
    session.answer(MESSAGE)

    message_id = await gateway.send_photo(
        "-1001234", Path("/c.jpg"), "Hi link", ENTITIES, silent=True
    )

    [method] = session.requests
    assert isinstance(method, SendPhoto)
    assert message_id == 7
    assert method.chat_id == -1001234
    assert isinstance(method.photo, FSInputFile)
    assert method.photo.path == Path("/c.jpg")
    assert method.caption == "Hi link"
    assert method.caption_entities == [
        MessageEntity(type="bold", offset=0, length=2),
        MessageEntity(type="text_link", offset=3, length=4, url="https://x.test"),
    ]
    assert method.disable_notification is True


async def test_send_text_with_a_large_preview(
    gateway: AiogramTelegramGateway,
    session: FakeSession,
) -> None:
    session.answer(MESSAGE)
    session.answer(MESSAGE)

    await gateway.send_text(
        "@uyepress", "Hi", (), preview_url="https://img.test/c.jpg", silent=False
    )
    await gateway.send_text("@uyepress", "Hi", (), preview_url=None, silent=False)

    first, second = session.requests
    assert isinstance(first, SendMessage)
    assert isinstance(second, SendMessage)
    assert first.chat_id == "@uyepress"
    assert isinstance(first.link_preview_options, LinkPreviewOptions)
    options = first.link_preview_options
    assert (options.url, options.prefer_large_media, options.show_above_text) == (
        "https://img.test/c.jpg",
        True,
        True,
    )
    assert isinstance(second.link_preview_options, LinkPreviewOptions)
    assert second.link_preview_options.is_disabled is True


async def test_edits(gateway: AiogramTelegramGateway, session: FakeSession) -> None:
    for _ in range(3):
        session.answer(MESSAGE)

    await gateway.edit_caption("@uyepress", 7, "New", ENTITIES)
    await gateway.edit_photo("@uyepress", 7, Path("/d.jpg"), "New", ())
    await gateway.edit_text("@uyepress", 7, "New", (), preview_url="https://img.test/d.jpg")

    caption, media, text = session.requests
    assert isinstance(caption, EditMessageCaption)
    assert (caption.message_id, caption.caption) == (7, "New")
    assert isinstance(media, EditMessageMedia)
    assert isinstance(media.media, InputMediaPhoto)
    assert media.media.caption == "New"
    assert isinstance(text, EditMessageText)
    assert isinstance(text.link_preview_options, LinkPreviewOptions)
    assert text.link_preview_options.url == "https://img.test/d.jpg"


async def test_unchanged_edit_is_not_an_error(
    gateway: AiogramTelegramGateway,
    session: FakeSession,
) -> None:
    session.fail(400, "Bad Request: message is not modified: specified new message content")

    await gateway.edit_caption("@uyepress", 7, "Same", ())


@pytest.mark.parametrize(
    ("status", "description", "error"),
    [
        (400, "Bad Request: chat not found", TelegramRequestError),
        (400, "Bad Request: message is not modified", TelegramRequestError),
        (403, "Forbidden: bot was kicked from the channel chat", ChannelAccessError),
        (401, "Unauthorized", TelegramRequestError),
        (429, "Too Many Requests: retry after 5", TelegramRateLimitError),
        (500, "Internal Server Error", TelegramUnavailableError),
        (409, "Conflict", TelegramRequestError),
    ],
)
async def test_errors_become_service_errors(
    gateway: AiogramTelegramGateway,
    session: FakeSession,
    status: int,
    description: str,
    error: type[Exception],
) -> None:
    session.fail(status, description, **({"retry_after": 5} if status == 429 else {}))

    with pytest.raises(error) as raised:
        await gateway.send_text("@uyepress", "Hi", (), preview_url=None, silent=False)

    assert "42:TEST" not in str(raised.value)
    if isinstance(raised.value, TelegramRateLimitError):
        assert raised.value.retry_after == 5


async def test_network_errors_are_unavailable(
    gateway: AiogramTelegramGateway,
    session: FakeSession,
) -> None:
    session.error = TelegramNetworkError(SendMessage(chat_id=1, text="x"), "timeout")

    with pytest.raises(TelegramUnavailableError, match="timeout"):
        await gateway.send_text("@uyepress", "Hi", (), preview_url=None, silent=False)


@pytest.mark.parametrize(
    ("chat_type", "member", "can_post"),
    [
        (
            "channel",
            required(
                ChatMemberAdministrator, status="administrator", user=USER, can_post_messages=True
            ),
            True,
        ),
        ("channel", required(ChatMemberAdministrator, status="administrator", user=USER), False),
        ("channel", {"status": "member", "user": USER}, False),
        ("supergroup", {"status": "member", "user": USER}, True),
        ("group", {"status": "creator", "user": USER, "is_anonymous": False}, True),
        (
            "group",
            required(
                ChatMemberRestricted,
                status="restricted",
                user=USER,
                until_date=0,
                can_send_messages=True,
            ),
            True,
        ),
        ("supergroup", {"status": "left", "user": USER}, False),
    ],
)
async def test_check_chat(
    gateway: AiogramTelegramGateway,
    session: FakeSession,
    chat_type: str,
    member: dict[str, object],
    can_post: bool,
) -> None:
    session.answer(chat_info(chat_type))
    session.answer(member)

    access = await gateway.check_chat("@uyepress")

    get_chat, get_member = session.requests
    assert isinstance(get_chat, GetChat)
    assert isinstance(get_member, GetChatMember)
    assert get_member.user_id == BOT_ID
    assert (access.title, access.username, access.type) == ("Uye", "uyepress", chat_type)
    assert access.status == member["status"]
    assert access.can_post is can_post


async def test_check_private_chat(gateway: AiogramTelegramGateway, session: FakeSession) -> None:
    session.answer(chat_info("private"))

    access = await gateway.check_chat("12345")

    assert (access.type, access.can_post) == ("private", True)
    assert len(session.requests) == 1


def test_chat_ids() -> None:
    assert chat("-1001234") == -1001234
    assert chat("@uyepress") == "@uyepress"


def test_api_server() -> None:
    assert telegram_api(TelegramSettings()).base.startswith("https://api.telegram.org/")
    local = telegram_api(TelegramSettings(api_base_url="http://127.0.0.1:9/"))
    assert local.base == "http://127.0.0.1:9/bot{token}/{method}"


async def test_open_telegram_without_a_token_yields_none() -> None:
    async with open_telegram(TelegramSettings()) as gateway:
        assert gateway is None


async def test_open_telegram_closes_the_session(session: FakeSession) -> None:
    settings = TelegramSettings(bot_token=SecretStr("42:TEST"))

    async with open_telegram(settings, session) as gateway:
        assert isinstance(gateway, AiogramTelegramGateway)
    async with open_telegram(TelegramSettings(bot_token=SecretStr("42:TEST"))) as default:
        assert default is not None

    assert session.closed
