from datetime import datetime
from typing import Final, Literal, Self, cast

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    computed_field,
    model_validator,
)
from uyedig import Artwork, Credit, Identity, Link, Relation, ReviewLink, Tag, Text

from app.services import (
    albums,
    channels,
    covers,
    lookup,
    publications,
    reader,
    render,
    reviews,
    techpart,
)
from app.services.albums import AlbumSource
from app.services.body import parse_body
from app.services.covers import CoverOrigin
from app.services.identity import Denial
from app.services.publications import PublicationKind
from app.services.reader import RelatedKind
from app.services.render import EntityType, PostMode, ProblemCode, render_body
from app.services.reviews import LookupStatus, ReviewStatus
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


class ExtraLink(Schema):
    """A source the author added; it follows the fixed links in the post."""

    name: str = Field(max_length=200)
    url: str = Field(max_length=4096)
    enabled: bool = True

    def to_service(self) -> techpart.ExtraLink:
        """Convert to the service type."""
        return techpart.ExtraLink(self.name, self.url, self.enabled)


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
    extra_links: list[ExtraLink] = Field(
        default_factory=list,
        max_length=50,
        description="Author-added sources after the fixed links; omitted means none (as tags)",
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
            extra_links=tuple(link.to_service() for link in self.extra_links),
        )


class Publication(Schema):
    """A send of a review: its channel post (scheduled, sent, or missed) or a test."""

    id: str
    kind: PublicationKind
    channel_id: str | None = Field(description="None once the channel is deleted")
    channel_title: str | None
    message_id: int | None
    message_url: str | None = Field(description="t.me link for @username and -100… chats")
    mode: PostMode
    silent: bool
    scheduled_at: datetime | None
    published_at: datetime | None
    edited_at: datetime | None
    error: str | None = Field(description="Why a scheduled post was missed")

    @classmethod
    def of(cls, publication: publications.Publication) -> Self:
        """Build from the service type."""
        return cls.model_validate(publication)


class Review(Schema):
    """A review with its tech part, lookup state, and channel publication."""

    id: str
    slug: str | None = Field(
        default=None,
        description="Readable URL name of the public page; fixed once the review is published",
    )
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
    publication: Publication | None = Field(
        description="Channel post of the review: scheduled, published, or missed",
    )
    archive: AdminArchive | None = Field(
        default=None,
        description="Source posts and historical date of an archive card",
    )

    @classmethod
    def of(cls, review: reviews.Review) -> Self:
        """Build from the service type, rendering every archive source text."""
        data = {name: getattr(review, name) for name in cls.model_fields if name != "archive"}
        archive = None
        if review.archive is not None:
            posts: list[AdminArchivePost] = []
            for post in review.archive.posts:
                text, entities = render_body(parse_body(post.body))
                posts.append(
                    AdminArchivePost(
                        vk_id=post.vk_id,
                        url=post.url,
                        published_at=post.published_at,
                        signature=post.signature,
                        body=cast("dict[str, JsonValue] | None", post.body),
                        text=text,
                        entities=[PostEntity.model_validate(entity) for entity in entities],
                    )
                )
            archive = AdminArchive(
                release_key=review.archive.release_key,
                published_at=review.archive.published_at,
                date_source=review.archive.date_source,
                date_reason=review.archive.date_reason,
                vk_url=review.archive.vk_url,
                posts=posts,
                parts=[AdminReleasePart.model_validate(part) for part in review.archive.parts],
            )
        return cls.model_validate({**data, "archive": archive})


class ReviewSummary(Schema):
    """A review in the list."""

    id: str
    artist: str
    album: str
    status: ReviewStatus
    lookup_status: LookupStatus
    updated_at: datetime
    cover_id: str | None
    year: int | None = None
    label: str | None = None


class CreateReview(BaseModel):
    """Artist and album of a new review, with optional year and label that narrow the lookup."""

    artist: str = Field(min_length=1, max_length=300)
    album: str = Field(min_length=1, max_length=300)
    year: int | None = Field(default=None, ge=1000, le=9999)
    label: str | None = Field(default=None, max_length=300)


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
    source_format: str | None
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


class PostEntity(Schema):
    """A Telegram message entity; offset and length count UTF-16 code units."""

    type: EntityType
    offset: int
    length: int
    url: str | None = None


class AdminArchivePost(Schema):
    """A source VK post of an archive card, with its text for review in the admin."""

    vk_id: str
    url: str = Field(description="Canonical VK wall URL built from the VK id")
    published_at: datetime | None
    signature: str | None
    body: dict[str, JsonValue] | None = Field(description="ProseMirror document")
    text: str = Field(description="Rendered text of the post")
    entities: list[PostEntity]


class ReleasePartIdentity(Schema):
    """The catalog identity and order of one release on a card."""

    part_index: int
    artist: str
    title: str
    year: int | None
    label: str | None


class AdminReleasePart(ReleasePartIdentity):
    """An imported catalog part and its confirmed lookup outcome."""

    cover: Cover | None
    status: Literal["matched", "no_match"]


class AdminArchive(Schema):
    """Historical metadata of an archive card."""

    release_key: str
    published_at: datetime | None
    date_source: Literal["post", "playlist", "none"]
    date_reason: str | None
    vk_url: str | None = Field(description="VK post the public card opens")
    posts: list[AdminArchivePost]
    parts: list[AdminReleasePart] = Field(default_factory=list, exclude_if=lambda parts: not parts)


class PostProblem(Schema):
    """A reason the post cannot be sent as it is."""

    code: ProblemCode
    message: str


class RenderedPost(Schema):
    """Post text and entities exactly as they are sent to Telegram."""

    text: str
    entities: list[PostEntity]
    length: int = Field(description="UTF-16 code units of the text")
    limit: int = Field(description="1024 for a caption, 4096 for a text message")
    mode: PostMode
    problems: list[PostProblem]

    @classmethod
    def of(cls, post: render.RenderedPost) -> Self:
        """Build from the service type."""
        return cls.model_validate(post)


class RenderRequest(BaseModel):
    """An unsaved body and tech part to render."""

    body: dict[str, JsonValue] | None = Field(description="ProseMirror document")
    tech: TechPart
    post_mode: PostMode
    cover_id: str | None = None
    review_id: str | None = Field(
        default=None,
        description="Review being edited; its public page link is added as in the sent post",
    )


class PublishRequest(BaseModel):
    """Channel to publish to now."""

    channel_id: str
    silent: bool = Field(default=False, description="Send without a notification sound")


class ScheduleRequest(BaseModel):
    """Channel and time of a scheduled publication."""

    channel_id: str
    at: AwareDatetime = Field(description="Future time with a time zone")
    silent: bool = Field(default=False, description="Send without a notification sound")


class TestSendRequest(BaseModel):
    """Channel or chat to send a test post to."""

    channel_id: str


class Channel(Schema):
    """A Telegram channel or chat posts are published to."""

    id: str
    title: str
    chat_id: str
    is_test: bool
    position: int
    created_at: datetime

    @classmethod
    def of(cls, channel: publications.Channel) -> Self:
        """Build from the service type."""
        return cls.model_validate(channel)


CHAT_ID_DESCRIPTION: Final[str] = "Numeric chat ID such as -1001234567890, or a public @username"


class CreateChannel(BaseModel):
    """A new channel; it goes last unless a position is given."""

    title: str = Field(min_length=1, max_length=255)
    chat_id: str = Field(min_length=1, max_length=64, description=CHAT_ID_DESCRIPTION)
    is_test: bool = False
    position: int | None = None


class UpdateChannel(BaseModel):
    """Partial update of a channel; omitted fields stay unchanged."""

    title: str | None = Field(default=None, min_length=1, max_length=255)
    chat_id: str | None = Field(
        default=None,
        min_length=1,
        max_length=64,
        description=CHAT_ID_DESCRIPTION,
    )
    is_test: bool | None = None
    position: int | None = None

    def to_service(self) -> channels.ChannelChanges:
        """Convert the fields that were sent; null means unchanged."""
        return channels.ChannelChanges(
            title=self.title if self.title is not None else reviews.UNSET,
            chat_id=self.chat_id if self.chat_id is not None else reviews.UNSET,
            is_test=self.is_test if self.is_test is not None else reviews.UNSET,
            position=self.position if self.position is not None else reviews.UNSET,
        )


class ChannelProblem(Schema):
    """A reason the bot cannot post to a channel."""

    code: str
    message: str


class ChannelCheck(Schema):
    """Whether the bot can post to a channel, with what Telegram reports about it."""

    ok: bool
    title: str | None
    username: str | None
    chat_type: str | None
    problems: list[ChannelProblem]

    @classmethod
    def of(cls, check: channels.ChannelCheck) -> Self:
        """Build from the service type."""
        return cls.model_validate(check)


class AlbumTrack(Schema):
    """One track of an album."""

    id: str = Field(description="Spotify or Bandcamp track ID, unique in the album")
    position: int = Field(description="Number in the whole album, from 1, across discs")
    title: str
    duration_seconds: float = Field(description="0 when unknown")
    playable: bool = Field(
        description="False when the track has no Bandcamp stream or Spotify restricts it",
    )
    uri: str | None = Field(description="Spotify URI; null on Bandcamp")
    artist: str | None = Field(
        description="Artists joined by commas; null when the service names none for the track",
    )


class AlbumTracks(Schema):
    """The tracks of an album, in order."""

    service: AlbumSource
    url: str = Field(description="Canonical album page, without query or locale")
    uri: str | None = Field(description="Spotify URI for `context_uri`; null on Bandcamp")
    tracks: list[AlbumTrack]

    @classmethod
    def of(cls, album: albums.AlbumTracks) -> Self:
        """Build from the service type."""
        return cls.model_validate(album)


class TrackStream(Schema):
    """A short-lived audio URL."""

    url: str


class SpotifyClient(Schema):
    """The Spotify app the browser signs in to."""

    client_id: str | None = Field(description="Null when Spotify is not configured")


class LoginRequest(BaseModel):
    """The admin password."""

    password: str = Field(min_length=1, max_length=1024)


class AuthState(Schema):
    """Whether the request comes from the admin, and how the admin can sign in."""

    admin: bool

    # Why a person who is signed in through Keycloak is not the admin.
    denied: Denial | None = None

    # Whether the server accepts the login through Keycloak.
    keycloak: bool = False


class PublicCover(Schema):
    """The selected cover of a published review."""

    id: str
    width: int
    height: int
    has_thumbnail: bool

    @computed_field  # type: ignore[prop-decorator]  # Pydantic's documented property form
    @property
    def image_url(self) -> str:
        """URL of the JPEG image."""
        return f"/api/v1/public/covers/{self.id}/image"

    @computed_field  # type: ignore[prop-decorator]  # Pydantic's documented property form
    @property
    def thumbnail_url(self) -> str | None:
        """URL of the thumbnail, if there is one."""
        return f"/api/v1/public/covers/{self.id}/thumbnail" if self.has_thumbnail else None


class PublicReviewCard(Schema):
    """A published review in the public list."""

    id: str
    slug: str
    artist: str
    title: str
    year: int | None
    label: str | None
    tags: list[str] = Field(description="Hashtags without `#`")
    cover: PublicCover | None
    published_at: datetime | None = Field(description="Publication or historical archive date")
    status: Literal["published", "archive"]
    vk_url: str | None = Field(description="Source VK post of an archive card")
    channel_title: str | None = Field(description="Telegram channel of the post")
    telegram_url: str | None = Field(
        description="t.me link of the post, when the channel allows one",
    )

    @computed_field  # type: ignore[prop-decorator]  # Pydantic's documented property form
    @property
    def path(self) -> str:
        """Path of the review on the public site."""
        return f"/reviews/{self.slug}"

    @classmethod
    def of(cls, card: reader.PublishedCard) -> Self:
        """Build from the service type."""
        return cls.model_validate(card_fields(card))


def card_fields(card: reader.PublishedCard) -> dict[str, object]:
    """Fields of a public card from the service type."""
    names = (
        "id",
        "slug",
        "artist",
        "title",
        "year",
        "label",
        "tags",
        "cover",
        "published_at",
        "status",
        "vk_url",
    )
    fields = {name: getattr(card, name) for name in names}
    return {**fields, "channel_title": card.channel_title, "telegram_url": card.message_url}


class TagFacet(Schema):
    """A hashtag with the number of listed reviews that carry it."""

    tag: str
    count: int


class YearFacet(Schema):
    """A decade (such as 1990) or a year with its number of listed reviews."""

    value: int
    count: int


class PublicFacets(Schema):
    """Counts for the filters; decades ignore the decade and year filters, years the year."""

    tags: list[TagFacet]
    decades: list[YearFacet]
    years: list[YearFacet]


class PublicReviewPage(Schema):
    """A page of published reviews."""

    items: list[PublicReviewCard]
    total: int = Field(description="Reviews matching the filters, on every page")
    next_cursor: str | None = Field(description="Pass as `cursor` for the next page")
    facets: PublicFacets

    @classmethod
    def of(cls, page: reader.ReaderPage) -> Self:
        """Build from the service type."""
        return cls(
            items=[PublicReviewCard.of(card) for card in page.items],
            total=page.total,
            next_cursor=page.next_cursor,
            facets=PublicFacets.model_validate(page),
        )


class PublicLink(Schema):
    """A link of the post: a streaming service or a source the author added."""

    name: str
    url: str


class PublicAlbum(Schema):
    """An album page the player lists tracks of."""

    service: AlbumSource
    url: str


class PublicBody(Schema):
    """The author's text without the tech part, as Telegram text and entities."""

    text: str
    entities: list[PostEntity]


class PublicPostText(Schema):
    """One source VK post of an archive card, rendered for the public page."""

    vk_id: str
    url: str = Field(description="Canonical VK wall URL built from the VK id")
    published_at: datetime | None
    signature: str | None
    body: PublicBody


class PublicReleasePart(ReleasePartIdentity):
    """One release in the public archive detail."""

    cover: PublicCover | None


class PublicReview(PublicReviewCard):
    """A visible review with its text, links, and playable albums."""

    body: PublicBody
    posts: list[PublicPostText] = Field(
        default_factory=list,
        description="Every source post of an archive card, oldest first",
    )
    links: list[PublicLink]
    albums: list[PublicAlbum] = Field(description="Use with the public album routes")
    parts: list[PublicReleasePart] = Field(default_factory=list, exclude_if=lambda parts: not parts)

    @classmethod
    def of_review(cls, review: reader.PublishedReview) -> Self:
        """Build from the service type."""
        return cls.model_validate(
            {
                **card_fields(review.card),
                "body": {"text": review.text, "entities": review.entities},
                "posts": [
                    {
                        "vk_id": post.vk_id,
                        "url": post.url,
                        "published_at": post.published_at,
                        "signature": post.signature,
                        "body": {"text": post.text, "entities": post.entities},
                    }
                    for post in review.posts
                ],
                "links": review.links,
                "albums": review.albums,
                "parts": review.parts,
            },
        )


class RelatedGroup(Schema):
    """Other published reviews of the same artist, the same label, or with shared hashtags."""

    kind: RelatedKind
    reviews: list[PublicReviewCard]


class PublicRelated(Schema):
    """Related groups; empty groups are left out."""

    groups: list[RelatedGroup]

    @classmethod
    def of(cls, groups: tuple[reader.RelatedGroup, ...]) -> Self:
        """Build from the service type."""
        return cls(
            groups=[
                RelatedGroup(
                    kind=group.kind,
                    reviews=[PublicReviewCard.of(card) for card in group.reviews],
                )
                for group in groups
            ],
        )


class PublicDossier(BaseModel):
    """Reference data of a published review, without errors, metrics, and identity IDs."""

    identity: Identity
    tags: list[Tag] = Field(default_factory=list)
    credits: list[Credit] = Field(default_factory=list)
    texts: list[Text] = Field(default_factory=list)
    relations: list[Relation] = Field(default_factory=list)
    links: list[Link] = Field(default_factory=list)
    review_links: list[ReviewLink] = Field(default_factory=list)
    artwork: list[Artwork] = Field(default_factory=list)
    generated_at: datetime

    @classmethod
    def of(cls, payload: dict[str, object]) -> Self:
        """Read a stored uyedig dossier and drop identity IDs and discrepancies."""
        dossier = cls.model_validate(payload)
        identity = dossier.identity.model_copy(update={"external_ids": [], "discrepancies": []})
        return dossier.model_copy(update={"identity": identity})


class PublicPartReference(Schema):
    """Public reference data of one catalog release, keyed by its position on the card."""

    part_index: int
    dossier: PublicDossier | None


# `Review` refers to the archive schemas defined after `PostEntity`.
Review.model_rebuild()
