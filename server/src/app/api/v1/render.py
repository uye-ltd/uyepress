from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies.publishing import get_publishing_service
from app.api.errors import problem_responses
from app.api.v1.schemas import RenderedPost, RenderRequest
from app.services.publishing import PublishingService

router = APIRouter(tags=["render"])

Publishing = Annotated[PublishingService, Depends(get_publishing_service)]


@router.post("/render", name="preview", responses=problem_responses(404))
async def preview(payload: RenderRequest, publishing: Publishing) -> RenderedPost:
    """Render an unsaved body and tech part as the Telegram post, with its length and problems."""
    body = dict(payload.body) if payload.body is not None else None
    post = await publishing.preview(
        body,
        payload.tech.to_service(),
        payload.post_mode,
        payload.cover_id,
        payload.review_id,
    )
    return RenderedPost.of(post)
