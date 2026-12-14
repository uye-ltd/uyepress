from typing import Annotated, Any, Final

import structlog
from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse

from app.api.dependencies.config import get_config
from app.api.dependencies.reader import get_reader_service
from app.api.errors import problem_responses
from app.api.v1.meta import (
    is_review_id,
    render_meta,
    request_path,
    review_key,
    review_meta,
    site_meta,
)
from app.api.v1.schemas import (
    AlbumTracks,
    PublicDossier,
    PublicPartReference,
    PublicRelated,
    PublicReview,
    PublicReviewPage,
    SpotifyClient,
    TrackStream,
)
from app.config import Settings
from app.services.albums import AlbumSource
from app.services.reader import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    PublishedReview,
    PublishedReviewNotFoundError,
    ReaderQuery,
    ReaderService,
    ReaderSort,
)

# Public reads may be cached by browsers and the edge for a minute and served stale for five.
PUBLIC_CACHE: Final[str] = "public, max-age=60, stale-while-revalidate=300"

# A cover ID always names the same file.
IMMUTABLE_CACHE: Final[str] = "public, max-age=31536000, immutable"

JPEG_RESPONSE: Final[dict[int | str, dict[str, Any]]] = {
    200: {"content": {"image/jpeg": {}}, "description": "JPEG image"},
    **problem_responses(404),
}
REDIRECT_RESPONSE: Final[dict[int | str, dict[str, Any]]] = {
    308: {"description": "An old ID link: `Location` is the slug path of the review"},
    **problem_responses(404),
}


def public_cache(response: Response) -> None:
    """Let shared caches keep successful public reads briefly."""
    response.headers["Cache-Control"] = PUBLIC_CACHE


router = APIRouter(prefix="/public", tags=["public"], dependencies=[Depends(public_cache)])

Reader = Annotated[ReaderService, Depends(get_reader_service)]
Config = Annotated[Settings, Depends(get_config)]


@router.get("/reviews", name="list")
async def list_reviews(  # noqa: PLR0913, PLR0917 - one query parameter per filter
    reader: Reader,
    q: Annotated[
        str | None, Query(max_length=200, description="Words of artist, title, label")
    ] = None,
    tags: Annotated[
        list[str] | None, Query(max_length=20, description="Every hashtag must match")
    ] = None,
    decade: Annotated[int | None, Query(ge=1000, le=9990, multiple_of=10)] = None,
    year: Annotated[int | None, Query(ge=1000, le=9999)] = None,
    sort: ReaderSort = "newest",
    cursor: Annotated[str | None, Query(max_length=500)] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = DEFAULT_PAGE_SIZE,
) -> PublicReviewPage:
    """List published reviews with filters, facets for them, and a cursor for the next page."""
    query = ReaderQuery(
        q=q,
        tags=tuple(tags or ()),
        decade=decade,
        year=year,
        sort=sort,
        cursor=cursor,
        limit=limit,
    )
    return PublicReviewPage.of(await reader.list_reviews(query))


@router.get(
    "/reviews/{slug}",
    name="read",
    response_model=PublicReview,
    responses=REDIRECT_RESPONSE,
)
async def read(slug: str, reader: Reader) -> PublicReview | RedirectResponse:
    """Return a published review; an old ID link answers 308 to its slug path."""
    try:
        return PublicReview.of_review(await reader.get(slug))
    except PublishedReviewNotFoundError:
        if not is_review_id(slug):
            raise
    target = await reader.slug_for_id(slug)
    return RedirectResponse(
        f"/api/v1/public/reviews/{target}",
        status_code=308,
        headers={"Cache-Control": PUBLIC_CACHE},
    )


@router.get("/reviews/{slug}/related", name="related", responses=problem_responses(404))
async def related(slug: str, reader: Reader) -> PublicRelated:
    """Return published reviews of the same artist, label, or hashtags; no empty groups."""
    return PublicRelated.of(await reader.related(slug))


@router.get(
    "/reviews/{slug}/dossier",
    name="dossier",
    response_model_exclude={"identity": {"external_ids", "discrepancies"}},
    responses=problem_responses(404),
)
async def dossier(slug: str, reader: Reader) -> PublicDossier:
    """Return the reference data without errors, metrics, discrepancies, and external IDs."""
    return PublicDossier.of((await reader.dossier(slug)).payload)


@router.get(
    "/reviews/{slug}/part-references",
    name="part-references",
    response_model_exclude={
        "__all__": {"dossier": {"identity": {"external_ids", "discrepancies"}}}
    },
    responses=problem_responses(404),
)
async def part_references(slug: str, reader: Reader) -> list[PublicPartReference]:
    """Return sanitized reference dossiers in catalog part order."""
    return [
        PublicPartReference(
            part_index=part.part_index,
            dossier=PublicDossier.of(part.dossier) if part.dossier is not None else None,
        )
        for part in await reader.part_references(slug)
    ]


@router.get(
    "/reviews/{slug}/albums/{service}/tracks",
    name="tracks",
    responses=problem_responses(404, 502),
)
async def tracks(slug: str, service: AlbumSource, reader: Reader) -> AlbumTracks:
    """List the tracks of the review's album on Spotify or Bandcamp."""
    return AlbumTracks.of(await reader.album_tracks(slug, service))


@router.get(
    "/reviews/{slug}/albums/{service}/tracks/{track_id}/stream",
    name="stream",
    responses=problem_responses(404, 502),
)
async def stream(
    slug: str,
    service: AlbumSource,
    track_id: str,
    reader: Reader,
    response: Response,
) -> TrackStream:
    """Return a short-lived audio URL of a Bandcamp track of the review's album."""
    response.headers["Cache-Control"] = "no-store"
    return TrackStream(url=await reader.stream_url(slug, service, track_id))


@router.get("/spotify-client", name="spotify-client")
async def spotify_client(config: Config) -> SpotifyClient:
    """Return the public client ID for Spotify sign-in with PKCE."""
    return SpotifyClient(client_id=config.spotify.public_client_id)


@router.get(
    "/covers/{cover_id}/image",
    name="cover-image",
    response_class=FileResponse,
    responses=JPEG_RESPONSE,
)
async def cover_image(cover_id: str, reader: Reader) -> FileResponse:
    """Return the JPEG of a cover that a published review shows."""
    path = await reader.cover_file(cover_id)
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": IMMUTABLE_CACHE})


@router.get(
    "/covers/{cover_id}/thumbnail",
    name="cover-thumbnail",
    response_class=FileResponse,
    responses=JPEG_RESPONSE,
)
async def cover_thumbnail(cover_id: str, reader: Reader) -> FileResponse:
    """Return the thumbnail of a cover that a published review shows."""
    path = await reader.cover_file(cover_id, thumbnail=True)
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": IMMUTABLE_CACHE})


async def find_review(reader: ReaderService, key: str) -> PublishedReview | None:
    """A published review by slug, or by an old ID link."""
    review = await reader.find(key)
    if review is None and is_review_id(key):
        try:
            review = await reader.find(await reader.slug_for_id(key))
        except PublishedReviewNotFoundError:
            return None
    return review


@router.get(
    "/meta",
    name="meta",
    response_class=HTMLResponse,
    responses={200: {"content": {"text/html": {}}, "description": "Tags for `<head>`"}},
)
async def meta(reader: Reader, config: Config, path: str | None = None) -> HTMLResponse:
    """Render title, description, canonical, Open Graph, and Twitter tags for a site path.

    Server-side includes call it with the raw request URI; unknown paths, extra parameters,
    and failures give the default tags, never an error.
    """
    page = request_path(path)
    base = config.public_base_url
    tags = site_meta(page, base, config.site_description)
    key = review_key(page)
    if key is not None:
        try:
            review = await find_review(reader, key)
        except Exception:  # noqa: BLE001 - link previews fall back to the defaults
            structlog.get_logger().exception("meta_lookup_failed", path=page)
            review = None
        if review is not None:
            tags = review_meta(review, base)
    return HTMLResponse(render_meta(tags), headers={"Cache-Control": PUBLIC_CACHE})
