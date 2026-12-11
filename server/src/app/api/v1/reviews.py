from typing import Annotated

from deadwax import Dossier
from fastapi import APIRouter, Depends, Query, Response

from app.api.dependencies.reviews import get_review_service
from app.api.errors import problem_responses
from app.api.v1.schemas import (
    CreateReview,
    ResetTechField,
    Review,
    ReviewSummary,
    TagSuggestion,
    UpdateReview,
)
from app.services.reviews import ReviewService, ReviewStatus

router = APIRouter(prefix="/reviews", tags=["reviews"])

Reviews = Annotated[ReviewService, Depends(get_review_service)]


@router.post("", status_code=201)
async def create(payload: CreateReview, reviews: Reviews) -> Review:
    """Create a draft review and queue its reference lookup."""
    return Review.of(
        await reviews.create(payload.artist, payload.album, year=payload.year, label=payload.label)
    )


@router.get("", name="list")
async def list_reviews(
    reviews: Reviews,
    status: ReviewStatus | None = None,
    q: Annotated[str | None, Query(max_length=200, description="Words of artist or album")] = None,
) -> list[ReviewSummary]:
    """List reviews, most recently updated first."""
    return [ReviewSummary.model_validate(item) for item in await reviews.list_reviews(status, q)]


@router.get("/{review_id}", responses=problem_responses(404))
async def read(review_id: str, reviews: Reviews) -> Review:
    """Return a review."""
    return Review.of(await reviews.get(review_id))


@router.patch("/{review_id}", responses=problem_responses(404))
async def update(review_id: str, payload: UpdateReview, reviews: Reviews) -> Review:
    """Save part of a review: body, tech part, post mode, or selected cover."""
    return Review.of(await reviews.update(review_id, payload.to_service()))


@router.delete("/{review_id}", status_code=204, responses=problem_responses(404))
async def delete(review_id: str, reviews: Reviews) -> Response:
    """Delete a review with its dossier and covers."""
    await reviews.delete(review_id)
    return Response(status_code=204)


@router.post("/{review_id}/lookup", status_code=202, responses=problem_responses(404, 409))
async def lookup(review_id: str, reviews: Reviews) -> Review:
    """Queue the reference lookup again; tech fields the author edited are kept."""
    return Review.of(await reviews.refresh_lookup(review_id))


@router.get("/{review_id}/dossier", responses=problem_responses(404))
async def dossier(review_id: str, reviews: Reviews) -> Dossier:
    """Return the deadwax dossier of a review; 404 until a lookup has completed."""
    return Dossier.model_validate((await reviews.get_dossier(review_id)).payload)


@router.get(
    "/{review_id}/tag-suggestions",
    name="tag-suggestions",
    responses=problem_responses(404),
)
async def tag_suggestions(review_id: str, reviews: Reviews) -> list[TagSuggestion]:
    """Return the ranked genre hashtags of the dossier; empty before a lookup completes."""
    return [TagSuggestion.of(item) for item in await reviews.tag_suggestions(review_id)]


@router.post("/{review_id}/tech/reset", name="reset-tech", responses=problem_responses(404, 409))
async def reset_tech(review_id: str, payload: ResetTechField, reviews: Reviews) -> Review:
    """Restore one tech field to its dossier value."""
    return Review.of(await reviews.reset_tech_field(review_id, payload.field))
