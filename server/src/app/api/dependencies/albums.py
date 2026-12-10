from typing import Annotated

from fastapi import Depends

from app.api.dependencies.container import get_container
from app.container import AppContainer
from app.services.albums import AlbumService


def get_album_service(container: Annotated[AppContainer, Depends(get_container)]) -> AlbumService:
    """Return the album player use cases of the current application."""
    return container.albums
