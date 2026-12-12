from typing import Annotated, Any, Final

from fastapi import APIRouter, Depends, UploadFile
from fastapi.responses import FileResponse

from app.api.dependencies.reviews import get_review_service
from app.api.errors import problem_responses
from app.api.v1.schemas import Cover
from app.services.reviews import ReviewService

# A cover ID always names the same file; admin covers stay out of shared caches.
IMMUTABLE: Final[dict[str, str]] = {"Cache-Control": "private, max-age=31536000, immutable"}
JPEG_RESPONSE: Final[dict[int | str, dict[str, Any]]] = {
    200: {"content": {"image/jpeg": {}}, "description": "JPEG image"},
    **problem_responses(404),
}

router = APIRouter(tags=["covers"])

Reviews = Annotated[ReviewService, Depends(get_review_service)]


@router.get("/reviews/{review_id}/covers", name="list", responses=problem_responses(404))
async def list_covers(review_id: str, reviews: Reviews) -> list[Cover]:
    """List the cover candidates of a review."""
    return [Cover.of(cover) for cover in await reviews.list_covers(review_id)]


@router.post(
    "/reviews/{review_id}/covers",
    name="upload",
    status_code=201,
    responses=problem_responses(404),
)
async def upload(review_id: str, file: UploadFile, reviews: Reviews) -> Cover:
    """Upload a cover; it is converted to JPEG and selected if the review has none."""
    data = await file.read()
    return Cover.of(await reviews.upload_cover(review_id, data, file.filename))


@router.get(
    "/covers/{cover_id}/image",
    name="image",
    response_class=FileResponse,
    responses=JPEG_RESPONSE,
)
async def image(cover_id: str, reviews: Reviews) -> FileResponse:
    """Return the JPEG of a cover."""
    path = await reviews.cover_file(cover_id)
    return FileResponse(path, media_type="image/jpeg", headers=IMMUTABLE)


@router.get(
    "/covers/{cover_id}/thumbnail",
    name="thumbnail",
    response_class=FileResponse,
    responses=JPEG_RESPONSE,
)
async def thumbnail(cover_id: str, reviews: Reviews) -> FileResponse:
    """Return the thumbnail JPEG of a cover."""
    path = await reviews.cover_file(cover_id, thumbnail=True)
    return FileResponse(path, media_type="image/jpeg", headers=IMMUTABLE)
