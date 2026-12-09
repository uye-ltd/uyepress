from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol, final

from app.services.errors import InvalidInputError

type CoverOrigin = Literal["upload", "deadwax"]


@final
class InvalidImageError(InvalidInputError):
    """The uploaded file is not an image Telegram can publish."""


@final
@dataclass(frozen=True, slots=True)
class StoredImage:
    """A normalized cover written to disk; paths are relative to the covers directory."""

    path: str
    thumbnail_path: str | None
    width: int
    height: int

    # Image format before normalization ("JPEG", "PNG", "WEBP"); None when not recorded.
    source_format: str | None = None


@final
@dataclass(frozen=True, slots=True)
class Cover:
    """A cover candidate of a review."""

    id: str
    review_id: str
    origin: CoverOrigin

    # deadwax source of a downloaded candidate, or the file name of an upload.
    source: str | None

    # Original URL usable as a link preview; uploads have none.
    public_url: str | None

    path: str
    thumbnail_path: str | None
    width: int
    height: int
    position: int

    # Image format before normalization; None for covers stored before it was recorded.
    source_format: str | None = None

    @property
    def has_thumbnail(self) -> bool:
        """Whether a thumbnail file exists for the cover."""
        return self.thumbnail_path is not None


class CoverRepository(Protocol):
    """Store cover records within a unit of work."""

    async def add(self, cover: Cover) -> None:
        """Stage a new cover."""
        ...

    async def get(self, cover_id: str) -> Cover | None:
        """Find a cover by ID."""
        ...

    async def for_review(self, review_id: str) -> list[Cover]:
        """List the covers of a review by position."""
        ...


class CoverStore(Protocol):
    """Normalize cover images and keep their files."""

    async def save(self, review_id: str, cover_id: str, data: bytes) -> StoredImage:
        """Validate an image, write it as JPEG with a thumbnail, or raise `InvalidImageError`."""
        ...

    async def delete(self, review_id: str, cover_id: str) -> None:
        """Remove the files of one cover."""
        ...

    async def delete_review(self, review_id: str) -> None:
        """Remove the files of every cover of a review."""
        ...

    def locate(self, relative_path: str) -> Path:
        """Resolve a stored relative path to a file path."""
        ...


@final
class CoverDownloadError(Exception):
    """A cover candidate could not be downloaded."""


class CoverDownloader(Protocol):
    """Fetch cover candidates offered by the reference lookup."""

    async def fetch(self, url: str) -> bytes:
        """Download an image, or raise `CoverDownloadError`."""
        ...
