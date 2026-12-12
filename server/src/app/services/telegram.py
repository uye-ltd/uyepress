from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import ClassVar, Literal, Protocol, final

from app.services.errors import ConflictError, ServiceError, UnavailableError
from app.services.render import Entity

type ChatType = Literal["channel", "group", "supergroup", "private"]


@final
@dataclass(frozen=True, slots=True)
class ChatAccess:
    """What the bot knows about a chat and whether it may post there."""

    title: str | None
    username: str | None
    type: ChatType

    # Bot's membership status: creator, administrator, member, restricted, left, or kicked.
    status: str

    can_post: bool


class TelegramGateway(Protocol):
    """Send and edit posts through the Telegram Bot API; chat IDs are numeric or `@username`."""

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
        ...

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
        ...

    async def edit_caption(
        self,
        chat_id: str,
        message_id: int,
        caption: str,
        entities: Sequence[Entity],
    ) -> None:
        """Replace the caption of a photo message."""
        ...

    async def edit_photo(
        self,
        chat_id: str,
        message_id: int,
        photo: Path,
        caption: str,
        entities: Sequence[Entity],
    ) -> None:
        """Replace the photo and caption of a photo message."""
        ...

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
        ...

    async def check_chat(self, chat_id: str) -> ChatAccess:
        """Look up a chat and the bot's rights in it."""
        ...


@final
class TelegramNotConfiguredError(UnavailableError):
    """No bot token is set."""

    problem_type: ClassVar[str | None] = "telegram-not-configured"

    def __init__(self) -> None:
        super().__init__("Telegram is not configured: set UYEPRESS_TELEGRAM__BOT_TOKEN")


class TelegramError(ServiceError):
    """The Telegram Bot API request failed."""

    problem_type: ClassVar[str | None] = "telegram-error"


@final
class TelegramRequestError(TelegramError):
    """Telegram rejected the request."""

    problem_type: ClassVar[str | None] = "telegram-rejected"


@final
class TelegramUnavailableError(TelegramError):
    """Telegram could not be reached or failed on its side."""

    problem_type: ClassVar[str | None] = "telegram-unavailable"


@final
class TelegramRateLimitError(TelegramError):
    """Telegram asks to wait before the next request."""

    problem_type: ClassVar[str | None] = "telegram-rate-limited"

    def __init__(self, retry_after: int) -> None:
        self.retry_after = retry_after
        super().__init__(f"Telegram flood control: retry in {retry_after} seconds")


@final
class ChannelAccessError(ConflictError):
    """The bot may not post to the chat: it was removed, blocked, or lacks rights."""

    problem_type: ClassVar[str | None] = "channel-access"
