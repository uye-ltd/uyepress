from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Final, final

from aiogram import Bot
from aiogram.client.session.aiohttp import AiohttpSession
from aiogram.client.session.base import BaseSession
from aiogram.client.telegram import PRODUCTION, TelegramAPIServer
from aiogram.enums import ChatMemberStatus
from aiogram.exceptions import (
    TelegramAPIError,
    TelegramBadRequest,
    TelegramForbiddenError,
    TelegramNetworkError,
    TelegramRetryAfter,
    TelegramServerError,
    TelegramUnauthorizedError,
)
from aiogram.types import (
    ChatMemberAdministrator,
    ChatMemberMember,
    ChatMemberOwner,
    ChatMemberRestricted,
    FSInputFile,
    InputMediaPhoto,
    LinkPreviewOptions,
    MessageEntity,
)

from app.config.settings import TelegramSettings
from app.services.render import Entity
from app.services.telegram import (
    ChannelAccessError,
    ChatAccess,
    ChatType,
    TelegramRateLimitError,
    TelegramRequestError,
    TelegramUnavailableError,
)

# Telegram's answer to an edit that changes nothing; the post already matches.
NOT_MODIFIED: Final[str] = "message is not modified"

CHAT_TYPES: Final[frozenset[str]] = frozenset({"channel", "group", "supergroup", "private"})


def chat(chat_id: str) -> int | str:
    """Pass numeric chat IDs as integers and `@username` as is."""
    return int(chat_id) if chat_id.lstrip("-").isdigit() else chat_id


def to_entities(items: Sequence[Entity]) -> list[MessageEntity]:
    """Convert rendered entities to aiogram's type."""
    return [
        MessageEntity(type=item.type, offset=item.offset, length=item.length, url=item.url)
        for item in items
    ]


def preview(url: str | None) -> LinkPreviewOptions:
    """Show the cover as a large preview above the text, or no preview without a URL."""
    if url is None:
        return LinkPreviewOptions(is_disabled=True)
    return LinkPreviewOptions(url=url, prefer_large_media=True, show_above_text=True)


@asynccontextmanager
async def translate_errors(*, not_modified_ok: bool = False) -> AsyncIterator[None]:
    """Turn aiogram exceptions into service errors; the token never reaches a message."""
    try:
        yield
    except TelegramRetryAfter as exc:
        raise TelegramRateLimitError(exc.retry_after) from None
    except TelegramForbiddenError as exc:
        raise ChannelAccessError(f"The bot cannot post to this chat: {exc.message}") from None
    except TelegramUnauthorizedError:
        raise TelegramRequestError("Telegram rejected the bot token") from None
    except TelegramBadRequest as exc:
        if not_modified_ok and NOT_MODIFIED in exc.message:
            return
        raise TelegramRequestError(f"Telegram rejected the request: {exc.message}") from None
    except (TelegramNetworkError, TelegramServerError) as exc:
        raise TelegramUnavailableError(f"Telegram is unavailable: {exc.message}") from None
    except TelegramAPIError as exc:
        raise TelegramRequestError(f"Telegram rejected the request: {exc.message}") from None


@final
class AiogramTelegramGateway:
    """Telegram Bot API through an aiogram `Bot`; implements `TelegramGateway`."""

    def __init__(self, bot: Bot) -> None:
        self._bot = bot

    async def send_photo(
        self,
        chat_id: str,
        photo: Path,
        caption: str,
        entities: Sequence[Entity],
        *,
        silent: bool,
    ) -> int:
        """Send a photo with a caption; return the message ID."""
        async with translate_errors():
            message = await self._bot.send_photo(
                chat_id=chat(chat_id),
                photo=FSInputFile(photo),
                caption=caption,
                caption_entities=to_entities(entities),
                disable_notification=silent,
            )
        return message.message_id

    async def send_text(
        self,
        chat_id: str,
        text: str,
        entities: Sequence[Entity],
        *,
        preview_url: str | None,
        silent: bool,
    ) -> int:
        """Send a text message with a large link preview above it; return the message ID."""
        async with translate_errors():
            message = await self._bot.send_message(
                chat_id=chat(chat_id),
                text=text,
                entities=to_entities(entities),
                link_preview_options=preview(preview_url),
                disable_notification=silent,
            )
        return message.message_id

    async def edit_caption(
        self,
        chat_id: str,
        message_id: int,
        caption: str,
        entities: Sequence[Entity],
    ) -> None:
        """Replace the caption of a photo message."""
        async with translate_errors(not_modified_ok=True):
            await self._bot.edit_message_caption(
                chat_id=chat(chat_id),
                message_id=message_id,
                caption=caption,
                caption_entities=to_entities(entities),
            )

    async def edit_photo(
        self,
        chat_id: str,
        message_id: int,
        photo: Path,
        caption: str,
        entities: Sequence[Entity],
    ) -> None:
        """Replace the photo and caption of a photo message."""
        media = InputMediaPhoto(
            media=FSInputFile(photo),
            caption=caption,
            caption_entities=to_entities(entities),
        )
        async with translate_errors(not_modified_ok=True):
            await self._bot.edit_message_media(
                media=media,
                chat_id=chat(chat_id),
                message_id=message_id,
            )

    async def edit_text(
        self,
        chat_id: str,
        message_id: int,
        text: str,
        entities: Sequence[Entity],
        *,
        preview_url: str | None,
    ) -> None:
        """Replace the text and link preview of a text message."""
        async with translate_errors(not_modified_ok=True):
            await self._bot.edit_message_text(
                text=text,
                chat_id=chat(chat_id),
                message_id=message_id,
                entities=to_entities(entities),
                link_preview_options=preview(preview_url),
            )

    async def check_chat(self, chat_id: str) -> ChatAccess:
        """Look up a chat and whether the bot may post there."""
        async with translate_errors():
            info = await self._bot.get_chat(chat_id=chat(chat_id))
            chat_type: ChatType = info.type if info.type in CHAT_TYPES else "group"  # type: ignore[assignment]  # narrowed by CHAT_TYPES
            if chat_type == "private":
                return ChatAccess(
                    title=info.title,
                    username=info.username,
                    type=chat_type,
                    status="member",
                    can_post=True,
                )
            member = await self._bot.get_chat_member(chat_id=chat(chat_id), user_id=self._bot.id)
        match member:
            case ChatMemberOwner():
                can_post = True
            case ChatMemberAdministrator():
                can_post = chat_type != "channel" or member.can_post_messages is True
            case ChatMemberMember():
                can_post = chat_type != "channel"
            case ChatMemberRestricted():
                can_post = chat_type != "channel" and member.can_send_messages
            case _:
                can_post = False
        return ChatAccess(
            title=info.title,
            username=info.username,
            type=chat_type,
            status=ChatMemberStatus(member.status).value,
            can_post=can_post,
        )


def telegram_api(settings: TelegramSettings) -> TelegramAPIServer:
    """The Bot API server: the official one unless a base URL is set."""
    if settings.api_base_url:
        return TelegramAPIServer.from_base(settings.api_base_url)
    return PRODUCTION


@asynccontextmanager
async def open_telegram(
    settings: TelegramSettings,
    session: BaseSession | None = None,
) -> AsyncIterator[AiogramTelegramGateway | None]:
    """Create the bot when a token is set and close its HTTP session on exit; no request is made."""
    if settings.bot_token is None:
        yield None
        return
    bot = Bot(
        settings.bot_token.get_secret_value(),
        session=session or AiohttpSession(api=telegram_api(settings)),
    )
    try:
        yield AiogramTelegramGateway(bot)
    finally:
        await bot.session.close()
