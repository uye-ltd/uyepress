from typing import Annotated

from fastapi import Depends

from app.api.dependencies.container import get_container
from app.container import AppContainer
from app.services.channels import ChannelService
from app.services.publishing import PublishingService


def get_publishing_service(
    container: Annotated[AppContainer, Depends(get_container)],
) -> PublishingService:
    """Return the rendering and publishing use cases of the current application."""
    return container.publishing


def get_channel_service(
    container: Annotated[AppContainer, Depends(get_container)],
) -> ChannelService:
    """Return the channel use cases of the current application."""
    return container.channels
