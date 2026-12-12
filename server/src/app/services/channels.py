import uuid
from collections.abc import Callable
from dataclasses import dataclass, replace
from typing import Final, final

from app.services.clock import Clock
from app.services.errors import InvalidInputError, NotFoundError
from app.services.publications import Channel, is_chat_id
from app.services.reviews import UNSET, ReviewUnitOfWork, Unset
from app.services.telegram import (
    ChannelAccessError,
    TelegramGateway,
    TelegramNotConfiguredError,
    TelegramRequestError,
)

CHAT_ID_RULE: Final[str] = "a numeric chat ID such as -1001234567890 or a public @username"


@final
@dataclass(frozen=True, slots=True)
class ChannelChanges:
    """A partial update of a channel; `UNSET` fields stay unchanged."""

    title: str | Unset = UNSET
    chat_id: str | Unset = UNSET
    is_test: bool | Unset = UNSET
    position: int | Unset = UNSET


@final
@dataclass(frozen=True, slots=True)
class ChannelProblem:
    """A reason the bot cannot post to a channel."""

    code: str
    message: str


@final
@dataclass(frozen=True, slots=True)
class ChannelCheck:
    """Whether the bot can post to a channel, with what Telegram reports about it."""

    ok: bool
    title: str | None
    username: str | None
    chat_type: str | None
    problems: tuple[ChannelProblem, ...]


@final
class ChannelNotFoundError(NotFoundError):
    """No channel has the requested ID."""

    def __init__(self, channel_id: str) -> None:
        self.channel_id = channel_id
        super().__init__(f"Channel {channel_id} was not found")


def clean_title(title: str) -> str:
    """Trim a channel title, rejecting a blank one."""
    title = title.strip()
    if not title:
        raise InvalidInputError("The channel title must not be blank")
    return title


def clean_chat_id(chat_id: str) -> str:
    """Trim a chat ID, rejecting anything but a numeric ID or `@username`."""
    chat_id = chat_id.strip()
    if not is_chat_id(chat_id):
        raise InvalidInputError(f"The chat ID must be {CHAT_ID_RULE}")
    return chat_id


@final
class ChannelService:
    """Use cases of the channels posts are published to."""

    def __init__(
        self,
        *,
        unit_of_work: Callable[[], ReviewUnitOfWork],
        gateway: TelegramGateway | None,
        clock: Clock,
    ) -> None:
        self._unit_of_work = unit_of_work
        self._gateway = gateway
        self._clock = clock

    async def list_channels(self) -> list[Channel]:
        """List channels by position."""
        async with self._unit_of_work() as uow:
            return await uow.channels.list_all()

    async def create(
        self,
        title: str,
        chat_id: str,
        *,
        is_test: bool = False,
        position: int | None = None,
    ) -> Channel:
        """Add a channel, last in the list unless a position is given."""
        async with self._unit_of_work() as uow:
            existing = await uow.channels.list_all()
            channel = Channel(
                id=str(uuid.uuid4()),
                title=clean_title(title),
                chat_id=clean_chat_id(chat_id),
                is_test=is_test,
                position=(
                    position
                    if position is not None
                    else max((item.position for item in existing), default=-1) + 1
                ),
                created_at=self._clock.now(),
            )
            await uow.channels.add(channel)
            await uow.commit()
        return channel

    async def update(self, channel_id: str, changes: ChannelChanges) -> Channel:
        """Apply a partial update of a channel."""
        async with self._unit_of_work() as uow:
            channel = await self._require(uow, channel_id)
            if not isinstance(changes.title, Unset):
                channel = replace(channel, title=clean_title(changes.title))
            if not isinstance(changes.chat_id, Unset):
                channel = replace(channel, chat_id=clean_chat_id(changes.chat_id))
            if not isinstance(changes.is_test, Unset):
                channel = replace(channel, is_test=changes.is_test)
            if not isinstance(changes.position, Unset):
                channel = replace(channel, position=changes.position)
            await uow.channels.save(channel)
            await uow.commit()
        return channel

    async def delete(self, channel_id: str) -> None:
        """Delete a channel; its publications stay, without a channel."""
        async with self._unit_of_work() as uow:
            if not await uow.channels.delete(channel_id):
                raise ChannelNotFoundError(channel_id)
            await uow.commit()

    async def check(self, channel_id: str) -> ChannelCheck:
        """Ask Telegram whether the bot can post to a channel."""
        async with self._unit_of_work() as uow:
            channel = await self._require(uow, channel_id)
        if self._gateway is None:
            raise TelegramNotConfiguredError
        try:
            access = await self._gateway.check_chat(channel.chat_id)
        except (ChannelAccessError, TelegramRequestError) as exc:
            problem = ChannelProblem("chat_unavailable", str(exc))
            return ChannelCheck(
                ok=False,
                title=None,
                username=None,
                chat_type=None,
                problems=(problem,),
            )
        problems: tuple[ChannelProblem, ...] = ()
        if not access.can_post:
            needed = (
                "an administrator with the Post messages right"
                if access.type == "channel"
                else "a member allowed to send messages"
            )
            problems = (
                ChannelProblem(
                    "cannot_post",
                    f"The bot is {access.status} in this {access.type}; make it {needed}",
                ),
            )
        return ChannelCheck(
            ok=not problems,
            title=access.title,
            username=access.username,
            chat_type=access.type,
            problems=problems,
        )

    async def _require(self, uow: ReviewUnitOfWork, channel_id: str) -> Channel:
        channel = await uow.channels.get(channel_id)
        if channel is None:
            raise ChannelNotFoundError(channel_id)
        return channel
