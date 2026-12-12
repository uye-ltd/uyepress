import re
import unicodedata
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, fields, replace
from typing import Final, Literal, final
from urllib.parse import urlsplit

from app.services.errors import InvalidInputError
from app.services.lookup import LinkCandidate, LookupResult, TagCandidate, TagSuggestion

type LinkService = Literal["apple", "spotify", "yandex", "youtube", "bandcamp"]
type TechField = Literal["artist", "title", "year", "label", "tags", "links"]

LINK_SERVICES: Final[tuple[LinkService, ...]] = (
    "apple",
    "spotify",
    "yandex",
    "youtube",
    "bandcamp",
)
TECH_FIELDS: Final[tuple[TechField, ...]] = ("artist", "title", "year", "label", "tags", "links")

# deadwax `Link.service` names that fill each slot, preferred first.
SLOT_SERVICES: Final[Mapping[LinkService, tuple[str, ...]]] = {
    "apple": ("apple_music", "itunes_store"),
    "spotify": ("spotify",),
    "yandex": ("yandex", "yandex_music"),
    "youtube": ("youtube_music", "youtube"),
    "bandcamp": ("bandcamp",),
}

# deadwax tag kinds that become hashtags, by rank when weights and support tie.
TAG_KINDS: Final[Mapping[str, int]] = {"genre": 0, "secondary_genre": 1, "style": 2}

DEFAULT_TAG_COUNT: Final[int] = 4
ALBUM_TARGET: Final[str] = "album"

MAX_EXTRA_LINKS: Final[int] = 10
MAX_EXTRA_NAME: Final[int] = 40
MAX_URL: Final[int] = 2048

COMPILATION_ARTISTS: Final[frozenset[str]] = frozenset(
    {"various artists", "various artist", "various", "va", "v.a.", "v.a", "v/a"}
)

YEAR: Final[re.Pattern[str]] = re.compile(r"^(\d{4})")
SEPARATORS: Final[re.Pattern[str]] = re.compile(r"[\s\-]+")
UNDERSCORES: Final[re.Pattern[str]] = re.compile(r"_+")


@final
@dataclass(frozen=True, slots=True)
class LinkSlot:
    """One of the fixed streaming links of the tech part."""

    service: LinkService
    url: str | None = None
    enabled: bool = True


@final
@dataclass(frozen=True, slots=True)
class ExtraLink:
    """A source the author added besides the fixed services."""

    name: str
    url: str
    enabled: bool = True


@final
@dataclass(frozen=True, slots=True)
class TechPart:
    """The reference block of a post: artist, album, year, label, hashtags and links."""

    artist: str
    title: str
    year: int | None = None
    label: str | None = None
    tags: tuple[str, ...] = ()
    links: tuple[LinkSlot, ...] = tuple(LinkSlot(service) for service in LINK_SERVICES)
    extra_links: tuple[ExtraLink, ...] = ()


def _display_artist(name: str) -> str:
    """Show every compilation artist spelling as `VA`; other names stay as they are."""
    return "VA" if name.strip().casefold() in COMPILATION_ARTISTS else name


def initial_tech(
    artist: str,
    album: str,
    year: int | None = None,
    label: str | None = None,
) -> TechPart:
    """Build the tech part of a new review from the author's query."""
    return TechPart(artist=_display_artist(artist), title=album, year=year, label=label)


def normalize_hashtag(name: str) -> str:
    """Turn a tag name into a Telegram hashtag body: `Dungeon Synth` becomes `dungeon_synth`."""
    text = SEPARATORS.sub("_", name.strip().lstrip("#").lower())
    text = "".join(char for char in text if char.isalnum() or char == "_")
    return UNDERSCORES.sub("_", text).strip("_")


def _tag_rank(tag: TagCandidate) -> tuple[float, int, int, str]:
    return (-(tag.weight or 0.0), -tag.source_count, TAG_KINDS[tag.kind], tag.name.lower())


def _split_tag(tag: TagCandidate) -> list[TagCandidate]:
    """Split genres a source joins with slashes: `Funk / Soul` becomes `Funk` and `Soul`."""
    return [replace(tag, name=name.strip()) for name in tag.name.split("/")]


def rank_tags(tags: Iterable[TagCandidate]) -> tuple[TagSuggestion, ...]:
    """Rank genre and style tags by weight, then by the number of sources; one per hashtag."""
    parts = (part for tag in tags if tag.kind in TAG_KINDS for part in _split_tag(tag))
    ranked = sorted(parts, key=_tag_rank)
    suggestions: dict[str, TagSuggestion] = {}
    for tag in ranked:
        hashtag = normalize_hashtag(tag.name)
        if hashtag and hashtag not in suggestions:
            suggestions[hashtag] = TagSuggestion(
                name=tag.name,
                hashtag=hashtag,
                kind=tag.kind,
                weight=tag.weight,
                source_count=tag.source_count,
            )
    return tuple(suggestions.values())


def _link_rank(slot: LinkService, link: LinkCandidate) -> tuple[int, int]:
    return SLOT_SERVICES[slot].index(link.service), -link.source_count


def map_links(links: Iterable[LinkCandidate]) -> tuple[LinkSlot, ...]:
    """Fill each slot with the best album page of its services."""
    albums = [link for link in links if link.target == ALBUM_TARGET]
    slots: list[LinkSlot] = []
    for service in LINK_SERVICES:
        candidates = [link for link in albums if link.service in SLOT_SERVICES[service]]
        best = min(candidates, key=lambda link: _link_rank(service, link), default=None)
        slots.append(LinkSlot(service, best.url if best is not None else None))
    return tuple(slots)


def parse_year(date: str | None) -> int | None:
    """Read the year of a possibly partial ISO date."""
    match = YEAR.match(date or "")
    return int(match.group(1)) if match else None


def _query_label(found: str | None, wanted: str | None) -> str | None:
    """Keep the author's label, spelled as the dossier spells it when they match ignoring case."""
    if wanted is None:
        return found
    if found is not None and found.casefold() == wanted.casefold():
        return found
    return wanted


def derive_tech(
    result: LookupResult,
    artist: str,
    album: str,
    year: int | None = None,
    label: str | None = None,
) -> TechPart:
    """Build the tech part from lookup facts, falling back to the author's query."""
    found_label = result.labels[0] if result.labels else None
    return TechPart(
        artist=_display_artist(result.artist or artist),
        title=result.title or album,
        year=year if year is not None else parse_year(result.date),
        label=_query_label(found_label, label),
        tags=tuple(tag.hashtag for tag in rank_tags(result.tags)[:DEFAULT_TAG_COUNT]),
        links=map_links(result.links),
    )


def merge_tech(current: TechPart, previous_auto: TechPart, new_auto: TechPart) -> TechPart:
    """Take new dossier values for every field, or link slot, the author has not edited."""
    changes: dict[str, object] = {}
    for item in fields(TechPart):
        if item.name in {"links", "extra_links"}:  # extras are the author's alone
            continue
        if getattr(current, item.name) == getattr(previous_auto, item.name):
            changes[item.name] = getattr(new_auto, item.name)
    links = tuple(
        new if mine == old else mine
        for mine, old, new in zip(current.links, previous_auto.links, new_auto.links, strict=True)
    )
    return replace(current, links=links, **changes)  # type: ignore[arg-type]  # field names from fields()


def reset_field(current: TechPart, auto: TechPart, field: TechField) -> TechPart:
    """Restore one field to its dossier value."""
    return replace(current, **{field: getattr(auto, field)})


def _is_web_url(url: str) -> bool:
    try:
        parts = urlsplit(url)
    except ValueError:  # a malformed IPv6 host
        return False
    return parts.scheme in {"http", "https"} and bool(parts.hostname)


def _normalize_extra(link: ExtraLink) -> ExtraLink:
    name = link.name.strip()
    if not 1 <= len(name) <= MAX_EXTRA_NAME:
        raise InvalidInputError(f"Source name must be 1-{MAX_EXTRA_NAME} characters")
    if any(unicodedata.category(char) == "Cc" for char in name):
        raise InvalidInputError("Source name must not contain control characters")
    if "//" in name:
        raise InvalidInputError("Source name must not contain //")
    url = link.url.strip()
    if len(url) > MAX_URL or not _is_web_url(url):
        raise InvalidInputError(
            f"Source URL for {name} must be an http(s) URL of up to {MAX_URL} characters"
        )
    return ExtraLink(name, url, link.enabled)


def normalize_extra_links(links: Iterable[ExtraLink]) -> tuple[ExtraLink, ...]:
    """Validate the author's extra sources: count, names, uniqueness, and URLs."""
    result = tuple(_normalize_extra(link) for link in links)
    if len(result) > MAX_EXTRA_LINKS:
        raise InvalidInputError(f"At most {MAX_EXTRA_LINKS} extra sources are allowed")
    seen = {str(service) for service in LINK_SERVICES}
    for link in result:
        key = link.name.casefold()
        if key in seen:
            raise InvalidInputError(f"Source name {link.name} is already used")
        seen.add(key)
    return result


def normalize_tech(tech: TechPart) -> TechPart:
    """Clean an author-edited tech part: trimmed text, hashtags, and links in slot order."""
    by_service = {slot.service: slot for slot in tech.links}
    if len(by_service) != len(tech.links) or set(by_service) != set(LINK_SERVICES):
        raise InvalidInputError(f"Links must have one slot for each of {', '.join(LINK_SERVICES)}")
    tags = dict.fromkeys(hashtag for tag in tech.tags if (hashtag := normalize_hashtag(tag)))
    links = tuple(
        replace(slot, url=(slot.url or "").strip() or None)
        for slot in (by_service[service] for service in LINK_SERVICES)
    )
    label = (tech.label or "").strip() or None
    return TechPart(
        artist=tech.artist.strip(),
        title=tech.title.strip(),
        year=tech.year,
        label=label,
        tags=tuple(tags),
        links=links,
        extra_links=normalize_extra_links(tech.extra_links),
    )
