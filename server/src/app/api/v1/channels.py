from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.api.dependencies.publishing import get_channel_service
from app.api.errors import problem_responses
from app.api.v1.schemas import Channel, ChannelCheck, CreateChannel, UpdateChannel
from app.services.channels import ChannelService

router = APIRouter(prefix="/channels", tags=["channels"])

Channels = Annotated[ChannelService, Depends(get_channel_service)]


@router.get("", name="list")
async def list_channels(channels: Channels) -> list[Channel]:
    """List channels by position."""
    return [Channel.of(item) for item in await channels.list_channels()]


@router.post("", name="create", status_code=201)
async def create(payload: CreateChannel, channels: Channels) -> Channel:
    """Add a channel."""
    channel = await channels.create(
        payload.title,
        payload.chat_id,
        is_test=payload.is_test,
        position=payload.position,
    )
    return Channel.of(channel)


@router.patch("/{channel_id}", name="update", responses=problem_responses(404))
async def update(channel_id: str, payload: UpdateChannel, channels: Channels) -> Channel:
    """Change a channel."""
    return Channel.of(await channels.update(channel_id, payload.to_service()))


@router.delete("/{channel_id}", name="delete", status_code=204, responses=problem_responses(404))
async def delete(channel_id: str, channels: Channels) -> Response:
    """Delete a channel; its publications are kept."""
    await channels.delete(channel_id)
    return Response(status_code=204)


@router.post(
    "/{channel_id}/check",
    name="check",
    responses=problem_responses(404, 429, 502, 503),
)
async def check(channel_id: str, channels: Channels) -> ChannelCheck:
    """Ask Telegram whether the bot can post to the channel."""
    return ChannelCheck.of(await channels.check(channel_id))
