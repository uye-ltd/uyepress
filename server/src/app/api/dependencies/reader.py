from typing import Annotated

from fastapi import Depends

from app.api.dependencies.container import get_container
from app.container import AppContainer
from app.services.reader import ReaderService


def get_reader_service(container: Annotated[AppContainer, Depends(get_container)]) -> ReaderService:
    """Return the public read use cases of the current application."""
    return container.reader
