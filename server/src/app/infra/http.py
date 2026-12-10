from typing import final

import httpx


@final
class BodyTooLargeError(Exception):
    """A response body is over the limit."""

    def __init__(self, max_bytes: int) -> None:
        super().__init__(f"larger than {max_bytes} bytes")


async def read_body(response: httpx.Response, max_bytes: int) -> bytes:
    """Read a streamed body, stopping with `BodyTooLargeError` past the limit."""
    declared = response.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > max_bytes:
        raise BodyTooLargeError(max_bytes)
    data = bytearray()
    async for chunk in response.aiter_bytes():
        data += chunk
        if len(data) > max_bytes:
            raise BodyTooLargeError(max_bytes)
    return bytes(data)
