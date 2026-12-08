import pytest

from app.services.channels import ChannelChanges, ChannelNotFoundError, ChannelService
from app.services.errors import InvalidInputError
from app.services.publications import is_chat_id, message_url
from app.services.telegram import (
    ChannelAccessError,
    ChatAccess,
    TelegramNotConfiguredError,
    TelegramUnavailableError,
)
from tests.fakes import START, FakeClock, FakeTelegramGateway, MemoryDatabase


@pytest.fixture
def gateway() -> FakeTelegramGateway:
    return FakeTelegramGateway()


@pytest.fixture
def service(gateway: FakeTelegramGateway) -> ChannelService:
    return ChannelService(
        unit_of_work=MemoryDatabase().unit_of_work,
        gateway=gateway,
        clock=FakeClock(),
    )


async def test_crud(service: ChannelService) -> None:
    first = await service.create(" Main ", " @uyepress ")
    second = await service.create("Test", "-1001234", is_test=True)
    third = await service.create("Top", "123", position=-1)

    assert (first.title, first.chat_id, first.position, first.created_at) == (
        "Main",
        "@uyepress",
        0,
        START,
    )
    assert second.position == 1
    assert [item.id for item in await service.list_channels()] == [third.id, first.id, second.id]

    updated = await service.update(
        first.id,
        ChannelChanges(title="Renamed", chat_id="-100999", is_test=True, position=5),
    )
    assert (updated.title, updated.chat_id, updated.is_test, updated.position) == (
        "Renamed",
        "-100999",
        True,
        5,
    )
    assert await service.update(first.id, ChannelChanges()) == updated

    await service.delete(first.id)
    with pytest.raises(ChannelNotFoundError):
        await service.delete(first.id)
    with pytest.raises(ChannelNotFoundError):
        await service.update(first.id, ChannelChanges())


@pytest.mark.parametrize(
    ("title", "chat_id"), [(" ", "@uyepress"), ("A", "uyepress"), ("A", "@ab")]
)
async def test_create_validates(service: ChannelService, title: str, chat_id: str) -> None:
    with pytest.raises(InvalidInputError):
        await service.create(title, chat_id)


async def test_check_reports_rights(service: ChannelService, gateway: FakeTelegramGateway) -> None:
    channel = await service.create("Main", "@uyepress")

    ok = await service.check(channel.id)
    gateway.access = ChatAccess(
        title="G", username=None, type="channel", status="member", can_post=False
    )
    member = await service.check(channel.id)
    gateway.access = ChatAccess(
        title="G", username=None, type="group", status="restricted", can_post=False
    )
    group = await service.check(channel.id)

    assert (ok.ok, ok.title, ok.username, ok.chat_type, ok.problems) == (
        True,
        "Uye",
        "uye",
        "channel",
        (),
    )
    assert not member.ok
    assert member.problems[0].code == "cannot_post"
    assert "Post messages" in member.problems[0].message
    assert "allowed to send messages" in group.problems[0].message
    assert gateway.calls[0] == ("check_chat", {"chat_id": "@uyepress"})


async def test_check_turns_access_errors_into_problems(
    service: ChannelService,
    gateway: FakeTelegramGateway,
) -> None:
    channel = await service.create("Main", "@uyepress")
    gateway.error = ChannelAccessError("The bot was kicked")

    check = await service.check(channel.id)

    assert (check.ok, check.problems[0].code) == (False, "chat_unavailable")
    gateway.error = TelegramUnavailableError("down")
    with pytest.raises(TelegramUnavailableError):
        await service.check(channel.id)


async def test_check_needs_a_channel_and_a_gateway() -> None:
    service = ChannelService(
        unit_of_work=MemoryDatabase().unit_of_work, gateway=None, clock=FakeClock()
    )
    channel = await service.create("Main", "@uyepress")

    with pytest.raises(TelegramNotConfiguredError):
        await service.check(channel.id)
    with pytest.raises(ChannelNotFoundError):
        await service.check("missing")


def test_chat_ids_and_message_urls() -> None:
    assert is_chat_id("-1001234567890")
    assert is_chat_id("@Uye_press")
    assert not is_chat_id("@1abc")
    assert message_url("@uyepress", 5) == "https://t.me/uyepress/5"
    assert message_url("-1001234", 5) == "https://t.me/c/1234/5"
    assert message_url("-1234", 5) is None
    assert message_url("1234", 5) is None
