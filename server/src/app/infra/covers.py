import asyncio
import io
import shutil
from pathlib import Path
from typing import Final, final

from PIL import Image, ImageOps, UnidentifiedImageError

from app.services.covers import InvalidImageError, StoredImage

# Telegram photo limits: 10 MB, width plus height at most 10000, aspect ratio at most 20.
MAX_FILE_BYTES: Final[int] = 10 * 1024 * 1024
MAX_ASPECT: Final[float] = 20.0

MAX_UPLOAD_BYTES: Final[int] = 25 * 1024 * 1024
MAX_LONG_SIDE: Final[int] = 2560
THUMBNAIL_SIZE: Final[int] = 320
QUALITIES: Final[tuple[int, ...]] = (90, 85, 80, 70, 60)
THUMBNAIL_QUALITY: Final[int] = 80
BACKGROUND: Final[tuple[int, int, int]] = (255, 255, 255)


def to_rgb(image: Image.Image) -> Image.Image:
    """Flatten transparency onto white and convert to RGB."""
    if image.mode in {"RGBA", "LA", "PA"} or "transparency" in image.info:
        rgba = image.convert("RGBA")
        flat = Image.new("RGB", rgba.size, BACKGROUND)
        flat.paste(rgba, mask=rgba.getchannel("A"))
        return flat
    return image.convert("RGB")


def encode_jpeg(image: Image.Image, qualities: tuple[int, ...], limit: int) -> bytes:
    """Encode at the highest quality whose file fits the limit."""
    for quality in qualities:
        buffer = io.BytesIO()
        image.save(buffer, "JPEG", quality=quality, optimize=True, progressive=True)
        data = buffer.getvalue()
        if len(data) <= limit:
            return data
    raise InvalidImageError("The image does not fit 10 MB as a JPEG")


def open_image(data: bytes) -> Image.Image:
    """Open and fully decode an image, or raise `InvalidImageError`."""
    if len(data) > MAX_UPLOAD_BYTES:
        raise InvalidImageError("The image is larger than 25 MiB")
    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()
        image = Image.open(io.BytesIO(data))
        image.load()
    except (
        UnidentifiedImageError,
        OSError,
        SyntaxError,
        ValueError,
        Image.DecompressionBombError,
    ) as exc:
        raise InvalidImageError("The file is not a readable image") from exc
    return image


def normalize(data: bytes) -> tuple[bytes, bytes, int, int, str | None]:
    """Convert an image to a Telegram-ready RGB JPEG and a thumbnail, and name its source format."""
    original = open_image(data)
    source_format = original.format
    image = to_rgb(ImageOps.exif_transpose(original))
    width, height = image.size
    if max(width, height) / min(width, height) > MAX_ASPECT:
        raise InvalidImageError("The image is more than 20 times longer than it is wide")
    image.thumbnail((MAX_LONG_SIDE, MAX_LONG_SIDE), Image.Resampling.LANCZOS)

    # The long-side cap keeps width plus height under Telegram's 10000.
    width, height = image.size
    jpeg = encode_jpeg(image, QUALITIES, MAX_FILE_BYTES)
    thumbnail = image.copy()
    thumbnail.thumbnail((THUMBNAIL_SIZE, THUMBNAIL_SIZE), Image.Resampling.LANCZOS)
    thumbnail_jpeg = encode_jpeg(thumbnail, (THUMBNAIL_QUALITY,), MAX_FILE_BYTES)
    return jpeg, thumbnail_jpeg, width, height, source_format


@final
class FileCoverStore:
    """Cover files under the covers directory; implements `CoverStore`."""

    def __init__(self, root: Path) -> None:
        self.root = root

    @staticmethod
    def _names(review_id: str, cover_id: str) -> tuple[str, str]:
        return f"{review_id}/{cover_id}.jpg", f"{review_id}/{cover_id}_thumb.jpg"

    def _write(self, review_id: str, cover_id: str, data: bytes) -> StoredImage:
        jpeg, thumbnail, width, height, source_format = normalize(data)
        path, thumbnail_path = self._names(review_id, cover_id)
        (self.root / review_id).mkdir(parents=True, exist_ok=True)
        (self.root / path).write_bytes(jpeg)
        (self.root / thumbnail_path).write_bytes(thumbnail)
        return StoredImage(
            path=path,
            thumbnail_path=thumbnail_path,
            width=width,
            height=height,
            source_format=source_format,
        )

    async def save(self, review_id: str, cover_id: str, data: bytes) -> StoredImage:
        """Validate an image, write it as JPEG with a thumbnail, or raise `InvalidImageError`."""
        return await asyncio.to_thread(self._write, review_id, cover_id, data)

    async def delete(self, review_id: str, cover_id: str) -> None:
        """Remove the files of one cover."""
        for name in self._names(review_id, cover_id):
            (self.root / name).unlink(missing_ok=True)

    async def delete_review(self, review_id: str) -> None:
        """Remove the files of every cover of a review."""
        await asyncio.to_thread(shutil.rmtree, self.root / review_id, ignore_errors=True)

    def locate(self, relative_path: str) -> Path:
        """Resolve a stored relative path to a file path inside the covers directory."""
        path = (self.root / relative_path).resolve()
        if not path.is_relative_to(self.root.resolve()):
            raise ValueError(f"{relative_path} is outside the covers directory")
        return path
