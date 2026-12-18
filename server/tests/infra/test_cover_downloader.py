from collections.abc import AsyncIterator

import httpx
import pytest

from app.infra.cover_downloader import HttpCoverDownloader, open_cover_downloader
from app.services.covers import CoverDownloadError


def downloader(handler: httpx.MockTransport, max_bytes: int = 100) -> HttpCoverDownloader:
    client = httpx.AsyncClient(transport=handler, follow_redirects=True)
    return HttpCoverDownloader(client, max_bytes=max_bytes)


async def test_follows_redirects_and_sends_a_user_agent() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.host == "coverartarchive.org":
            return httpx.Response(307, headers={"location": "https://archive.org/img.jpg"})
        return httpx.Response(200, content=b"data", headers={"content-type": "image/jpeg"})

    async with open_cover_downloader(transport=httpx.MockTransport(handler)) as client:
        assert await client.fetch("https://coverartarchive.org/release/1/front") == b"data"

    assert [r.url.host for r in seen] == ["coverartarchive.org", "archive.org"]
    assert "uyepress" in seen[0].headers["user-agent"]


@pytest.mark.parametrize(
    ("response", "message"),
    [
        (httpx.Response(404), "404"),
        (
            httpx.Response(200, content=b"<html>", headers={"content-type": "text/html"}),
            "not an image",
        ),
        (httpx.Response(200, content=b"x"), "no type"),
        (
            httpx.Response(200, content=b"x", headers={"content-type": "binary/octet-stream"}),
            "not an image",
        ),
        (
            httpx.Response(
                200, content=b"x", headers={"content-type": "image/png", "content-length": "999"}
            ),
            "larger",
        ),
        (httpx.Response(200, content=b"x" * 101, headers={"content-type": "image/png"}), "larger"),
    ],
)
async def test_rejects_bad_responses(response: httpx.Response, message: str) -> None:
    client = downloader(httpx.MockTransport(lambda _: response))

    with pytest.raises(CoverDownloadError, match=message):
        await client.fetch("https://x/img")


async def test_timeout_becomes_a_download_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(CoverDownloadError, match="ReadTimeout"):
        await downloader(httpx.MockTransport(handler)).fetch("https://x/img")


async def test_aborts_a_stream_without_declared_length() -> None:
    async def chunks() -> AsyncIterator[bytes]:
        yield b"x" * 60
        yield b"x" * 60

    response = httpx.Response(200, content=chunks(), headers={"content-type": "image/png"})
    client = downloader(httpx.MockTransport(lambda _: response))

    with pytest.raises(CoverDownloadError, match="larger"):
        await client.fetch("https://x/img")
