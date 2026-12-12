import re
from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal, Protocol, final

from app.services.render import PostMode

type PublicationKind = Literal["channel", "test"]

USERNAME_CHAT: Final[re.Pattern[str]] = re.compile(r"^@([A-Za-z][A-Za-z0-9_]{3,31})$")
NUMERIC_CHAT: Final[re.Pattern[str]] = re.compile(r"^-?\d{1,20}$")

# Channels and supergroups have IDs `-100<internal id>`; t.me/c/<internal id> links to them.
SUPERGROUP_PREFIX: Final[str] = "-100"


@final
@dataclass(frozen=True, slots=True)
class Channel:
    """A Telegram channel or chat the bot publishes to."""

    id: str
    title: str

    # Numeric chat ID or `@username`.
    chat_id: str

    is_test: bool
    position: int
    created_at: datetime


@final
@dataclass(frozen=True, slots=True)
class Publication:
    """One send of a review: a channel post (scheduled, sent, or missed) or a test."""

    id: str
    review_id: str
    channel_id: str | None
    kind: PublicationKind
    mode: PostMode
    silent: bool
    created_at: datetime
    message_id: int | None = None

    # Cover sent with the message, to tell whether an update must replace the photo.
    cover_id: str | None = None

    scheduled_at: datetime | None = None

    # Set when the scheduler starts sending, before the request; guards against a second send.
    claimed_at: datetime | None = None

    published_at: datetime | None = None
    edited_at: datetime | None = None
    error: str | None = None

    # Read from the channel when loaded; None once the channel is deleted.
    channel_title: str | None = None
    chat_id: str | None = None

    @property
    def message_url(self) -> str | None:
        """Link to the sent message, when the chat ID allows one."""
        if self.message_id is None or self.chat_id is None:
            return None
        return message_url(self.chat_id, self.message_id)


def message_url(chat_id: str, message_id: int) -> str | None:
    """Link to a message of a public `@username` chat or a channel or supergroup ID."""
    if match := USERNAME_CHAT.match(chat_id):
        return f"https://t.me/{match.group(1)}/{message_id}"
    if chat_id.startswith(SUPERGROUP_PREFIX) and NUMERIC_CHAT.match(chat_id):
        return f"https://t.me/c/{chat_id.removeprefix(SUPERGROUP_PREFIX)}/{message_id}"
    return None


def is_chat_id(value: str) -> bool:
    """Whether a value is a numeric chat ID or a public `@username`."""
    return bool(USERNAME_CHAT.match(value) or NUMERIC_CHAT.match(value))


class ChannelRepository(Protocol):
    """Store channels within a unit of work."""

    async def list_all(self) -> list[Channel]:
        """List channels by position."""
        ...

    async def get(self, channel_id: str) -> Channel | None:
        """Find a channel by ID."""
        ...

    async def add(self, channel: Channel) -> None:
        """Stage a new channel."""
        ...

    async def save(self, channel: Channel) -> None:
        """Overwrite a stored channel."""
        ...

    async def delete(self, channel_id: str) -> bool:
        """Delete a channel, keeping its publications; report whether it existed."""
        ...


class PublicationRepository(Protocol):
    """Store publications within a unit of work."""

    async def add(self, publication: Publication) -> None:
        """Stage a new publication."""
        ...

    async def save(self, publication: Publication) -> None:
        """Overwrite a stored publication."""
        ...

    async def delete(self, publication_id: str) -> None:
        """Delete a publication."""
        ...

    async def current(self, review_id: str) -> Publication | None:
        """Return the channel publication of a review, the latest if there are several."""
        ...

    async def due(self, now: datetime) -> list[Publication]:
        """List unclaimed channel publications of scheduled reviews due by now, oldest first."""
        ...

    async def claim(self, publication_id: str, now: datetime) -> bool:
        """Mark an unclaimed publication as being sent; report whether this call claimed it."""
        ...

    async def interrupted(self) -> list[Publication]:
        """List claimed channel publications of scheduled reviews that never finished."""
        ...
