from typing import Annotated, Final

from fastapi import APIRouter, Depends

from app.api.dependencies.publishing import get_publishing_service
from app.api.errors import problem_responses
from app.api.v1.schemas import (
    Publication,
    PublishRequest,
    RenderedPost,
    Review,
    ScheduleRequest,
    TestSendRequest,
)
from app.services.publishing import PublishingService

router = APIRouter(prefix="/reviews/{review_id}", tags=["reviews"])

Publishing = Annotated[PublishingService, Depends(get_publishing_service)]

# Statuses of endpoints that send to Telegram.
SENDING: Final[tuple[int, ...]] = (404, 409, 429, 502, 503)


@router.get("/render", name="render", responses=problem_responses(404))
async def render(review_id: str, publishing: Publishing) -> RenderedPost:
    """Render the stored review as the Telegram post, with its length and problems."""
    return RenderedPost.of(await publishing.render(review_id))


@router.post("/publish", name="publish", responses=problem_responses(*SENDING))
async def publish(review_id: str, payload: PublishRequest, publishing: Publishing) -> Review:
    """Publish the review to a channel now; 422 lists the problems that block it."""
    return Review.of(
        await publishing.publish(review_id, payload.channel_id, silent=payload.silent),
    )


@router.post("/test-send", name="test-send", responses=problem_responses(*SENDING))
async def test_send(
    review_id: str, payload: TestSendRequest, publishing: Publishing
) -> Publication:
    """Send the review to a channel as a test, without changing its status."""
    return Publication.of(await publishing.test_send(review_id, payload.channel_id))


@router.post("/update-post", name="update-post", responses=problem_responses(*SENDING))
async def update_post(review_id: str, publishing: Publishing) -> Review:
    """Edit the published message to match the review."""
    return Review.of(await publishing.update_post(review_id))


@router.post("/schedule", name="schedule", responses=problem_responses(404, 409, 503))
async def schedule(review_id: str, payload: ScheduleRequest, publishing: Publishing) -> Review:
    """Schedule the review, or move its schedule; a missed review can be rescheduled."""
    return Review.of(
        await publishing.schedule(
            review_id,
            payload.channel_id,
            payload.at,
            silent=payload.silent,
        ),
    )


@router.delete("/schedule", name="unschedule", responses=problem_responses(404, 409))
async def unschedule(review_id: str, publishing: Publishing) -> Review:
    """Cancel the schedule of a scheduled or missed review; it becomes a draft."""
    return Review.of(await publishing.unschedule(review_id))
