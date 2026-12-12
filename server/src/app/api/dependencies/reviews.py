from typing import Annotated

from fastapi import Depends

from app.api.dependencies.container import get_container
from app.container import AppContainer
from app.services.reviews import ReviewService


def get_review_service(container: Annotated[AppContainer, Depends(get_container)]) -> ReviewService:
    """Return the review use cases of the current application."""
    return container.reviews
