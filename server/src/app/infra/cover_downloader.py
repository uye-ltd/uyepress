from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Final, final

import httpx

from app.infra.http import BodyTooLargeError, read_body
from app.services.covers import CoverDownloadError

MAX_DOWNLOAD_BYTES: Final[int] = 25 * 1024 * 1024
TIMEOUT: Final[httpx.Timeout] = httpx.Timeout(30.0, connect=10.0)
USER_AGENT: Final[str] = "uyepress/0.1 (cover downloader)"
OCTET_STREAM_TYPES: Final[frozenset[str]] = frozenset(
    {"application/octet-stream", "binary/octet-stream"}
)


@final
class HttpCoverDownloader:
    """Downloads cover images over one shared client; implements `CoverDownloader`."""

    def __init__(
        self,
        client: httpx.AsyncClient,
        *,
        max_bytes: int = MAX_DOWNLOAD_BYTES,
        allow_octet_stream: bool = False,
    ) -> None:
        self._client = client
        self._max_bytes = max_bytes
        self._allow_octet_stream = allow_octet_stream

    async def fetch(self, url: str) -> bytes:
        """Download an image, following redirects, or raise `CoverDownloadError`."""
        try:
            async with self._client.stream("GET", url) as response:
                if response.status_code != httpx.codes.OK:
                    raise CoverDownloadError(f"{url} answered {response.status_code}")
                content_type = response.headers.get("content-type", "")
                media_type = content_type.partition(";")[0].strip().lower()
                if not media_type.startswith("image/") and not (
                    self._allow_octet_stream and media_type in OCTET_STREAM_TYPES
                ):
                    raise CoverDownloadError(f"{url} is not an image ({content_type or 'no type'})")
                return await read_body(response, self._max_bytes)
        except BodyTooLargeError as exc:
            raise CoverDownloadError(f"{url} is {exc}") from exc
        except httpx.HTTPError as exc:
            raise CoverDownloadError(f"{url} failed: {type(exc).__name__}") from exc


@asynccontextmanager
async def open_cover_downloader(
    *, transport: httpx.AsyncBaseTransport | None = None
) -> AsyncIterator[HttpCoverDownloader]:
    """Open the shared HTTP client for one application lifespan and close it on exit."""
    async with httpx.AsyncClient(
        follow_redirects=True,
        timeout=TIMEOUT,
        headers={"User-Agent": USER_AGENT},
        transport=transport,
    ) as client:
        yield HttpCoverDownloader(client)
