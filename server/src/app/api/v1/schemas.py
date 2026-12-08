from datetime import datetime
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, JsonValue, computed_field, model_validator

from app.services import covers, lookup, reviews, techpart
from app.services.covers import CoverOrigin
from app.services.reviews import LookupStatus, PostMode, ReviewStatus
from app.services.techpart import LinkService, TechField


class Schema(BaseModel):
    """Base of wire schemas read from service dataclasses."""

    model_config = ConfigDict(from_attributes=True)


class LinkSlot(Schema):
    """One fixed streaming link; a disabled or empty slot is left out of the post."""

    service: LinkService
    url: str | None = Field(default=None, max_length=2048)
    enabled: bool = True

    def to_service(self) -> techpart.LinkSlot:
        """Convert to the service type."""
        return techpart.LinkSlot(self.service, self.url, self.enabled)


class TechPart(Schema):
    """Artist, album, year, label, hashtags, and links of a post."""

    artist: str = Field(max_length=300)
    title: str = Field(max_length=300)
    year: int | None = Field(default=None, ge=1000, le=9999)
    label: str | None = Field(default=None, max_length=300)
    tags: list[str] = Field(default_factory=list, max_length=30)
    links: list[LinkSlot] = Field(
        description="One slot per service in the order apple, spotify, yandex, youtube, bandcamp",
    )

    def to_service(self) -> techpart.TechPart:
        """Convert to the service type."""
        return techpart.TechPart(
            artist=self.artist,
            title=self.title,
            year=self.year,
            label=self.label,
            tags=tuple(self.tags),
            links=tuple(slot.to_service() for slot in self.links),
        )


class Review(Schema):
    """A review with its tech part and lookup state."""

    id: str
    artist_query: str
    album_query: str
    status: ReviewStatus
    post_mode: PostMode
    body: dict[str, JsonValue] | None = Field(description="ProseMirror document")
    tech: TechPart
    tech_auto: TechPart | None = Field(description="Tech part derived from the dossier")
    cover_id: str | None
    lookup_status: LookupStatus
    lookup_error: str | None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def of(cls, review: reviews.Review) -> Self:
        """Build from the service type."""
        return cls.model_validate(review)


class ReviewSummary(Schema):
    """A review in the list."""

    id: str
    artist: str
    album: str
    status: ReviewStatus
    lookup_status: LookupStatus
    updated_at: datetime
    cover_id: str | None


class CreateReview(BaseModel):
    """Artist and album of a new review."""

    artist: str = Field(min_length=1, max_length=300)
    album: str = Field(min_length=1, max_length=300)


class UpdateReview(BaseModel):
    """Partial update; omitted fields stay unchanged, a null `cover_id` clears the cover."""

    body: dict[str, JsonValue] | None = None
    tech: TechPart | None = None
    post_mode: PostMode | None = None
    cover_id: str | None = None

    @model_validator(mode="after")
    def required_values(self) -> Self:
        """Reject null for fields that cannot be cleared."""
        for name in ("tech", "post_mode"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self

    def to_service(self) -> reviews.ReviewChanges:
        """Convert the fields that were sent."""
        sent = self.model_fields_set
        body: dict[str, object] | None = dict(self.body) if self.body is not None else None
        return reviews.ReviewChanges(
            body=body if "body" in sent else reviews.UNSET,
            tech=self.tech.to_service() if self.tech is not None else reviews.UNSET,
            post_mode=self.post_mode if self.post_mode is not None else reviews.UNSET,
            cover_id=self.cover_id if "cover_id" in sent else reviews.UNSET,
        )


class ResetTechField(BaseModel):
    """The tech field to restore to its dossier value."""

    field: TechField


class TagSuggestion(Schema):
    """A ranked genre tag of the dossier with its hashtag."""

    name: str
    hashtag: str
    kind: str
    weight: float | None
    source_count: int

    @classmethod
    def of(cls, suggestion: lookup.TagSuggestion) -> Self:
        """Build from the service type."""
        return cls.model_validate(suggestion)


class Cover(Schema):
    """A cover candidate of a review."""

    id: str
    origin: CoverOrigin
    source: str | None
    public_url: str | None
    width: int
    height: int
    position: int
    has_thumbnail: bool

    @computed_field  # type: ignore[prop-decorator]  # Pydantic's documented property form
    @property
    def image_url(self) -> str:
        """URL of the JPEG image."""
        return f"/api/v1/covers/{self.id}/image"

    @computed_field  # type: ignore[prop-decorator]  # Pydantic's documented property form
    @property
    def thumbnail_url(self) -> str | None:
        """URL of the thumbnail, if there is one."""
        return f"/api/v1/covers/{self.id}/thumbnail" if self.has_thumbnail else None

    @classmethod
    def of(cls, cover: covers.Cover) -> Self:
        """Build from the service type."""
        return cls.model_validate(cover)
