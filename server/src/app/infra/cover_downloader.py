from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Final, final

import httpx

from app.services.covers import CoverDownloadError

MAX_DOWNLOAD_BYTES: Final[int] = 25 * 1024 * 1024
TIMEOUT: Final[httpx.Timeout] = httpx.Timeout(30.0, connect=10.0)
USER_AGENT: Final[str] = "uyepress/0.1 (cover downloader)"


@final
class HttpCoverDownloader:
    """Downloads cover images over one shared client; implements `CoverDownloader`."""

    def __init__(self, client: httpx.AsyncClient, *, max_bytes: int = MAX_DOWNLOAD_BYTES) -> None:
        self._client = client
        self._max_bytes = max_bytes

    async def fetch(self, url: str) -> bytes:
        """Download an image, following redirects, or raise `CoverDownloadError`."""
        try:
            async with self._client.stream("GET", url) as response:
                if response.status_code != httpx.codes.OK:
                    raise CoverDownloadError(f"{url} answered {response.status_code}")
                content_type = response.headers.get("content-type", "")
                if not content_type.lower().startswith("image/"):
                    raise CoverDownloadError(f"{url} is not an image ({content_type or 'no type'})")
                declared = response.headers.get("content-length", "")
                if declared.isdigit() and int(declared) > self._max_bytes:
                    raise CoverDownloadError(f"{url} is larger than {self._max_bytes} bytes")
                data = bytearray()
                async for chunk in response.aiter_bytes():
                    data += chunk
                    if len(data) > self._max_bytes:
                        raise CoverDownloadError(f"{url} is larger than {self._max_bytes} bytes")
        except httpx.HTTPError as exc:
            raise CoverDownloadError(f"{url} failed: {type(exc).__name__}") from exc
        return bytes(data)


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
