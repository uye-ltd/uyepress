import re
from dataclasses import dataclass
from html import escape
from typing import Final, final

from app.services.reader import PublishedReview

SITE_NAME: Final[str] = "uyepress"
MAX_PATH_LENGTH: Final[int] = 2048
DESCRIPTION_LENGTH: Final[int] = 200
REVIEW_PATH: Final[re.Pattern[str]] = re.compile(r"^/reviews/([A-Za-z0-9-]{1,100})/?$")
UUID_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
)
PAGE_TITLES: Final[dict[str, str]] = {"/": SITE_NAME, "/about": f"About · {SITE_NAME}"}


@final
@dataclass(frozen=True, slots=True)
class PageMeta:
    """What link previews and search engines learn about one page."""

    title: str
    description: str
    url: str
    type: str = "website"
    image: str | None = None
    image_width: int | None = None
    image_height: int | None = None


def request_path(raw: str | None) -> str:
    """The path of a request URI as nginx passes it, without query or fragment."""
    path = re.split(r"[?#]", raw or "", maxsplit=1)[0][:MAX_PATH_LENGTH]
    return path if path.startswith("/") else f"/{path}"


def review_key(path: str) -> str | None:
    """The slug or ID in a `/reviews/<key>` path."""
    match = REVIEW_PATH.match(path)
    return match[1] if match else None


def is_review_id(key: str) -> bool:
    """Whether a key looks like a review ID rather than a slug."""
    return bool(UUID_PATTERN.match(key.lower()))


def excerpt(text: str, length: int = DESCRIPTION_LENGTH) -> str:
    """The text on one line, cut at a word boundary with an ellipsis."""
    flat = " ".join(text.split())
    if len(flat) <= length:
        return flat
    return flat[:length].rsplit(" ", 1)[0].rstrip(".,;:—- ") + "…"


def site_meta(path: str, base_url: str, description: str) -> PageMeta:
    """Default tags: the home and About pages by name, anything else as the home page."""
    known = path.rstrip("/") or "/"
    title = PAGE_TITLES.get(known)
    if title is None:
        return PageMeta(SITE_NAME, description, f"{base_url}/")
    return PageMeta(title, description, f"{base_url}{known}" if known != "/" else f"{base_url}/")


def review_meta(review: PublishedReview, base_url: str) -> PageMeta:
    """Tags of a published review page."""
    card = review.card
    record = f"{card.artist} — {card.title}"
    facts = ", ".join(str(part) for part in (card.year, card.label) if part)
    description = excerpt(review.text) or (f"{record} ({facts})" if facts else record)
    cover = card.cover
    return PageMeta(
        title=f"{record} · {SITE_NAME}",
        description=description,
        url=f"{base_url}/reviews/{card.slug}",
        type="article",
        image=f"{base_url}/api/v1/public/covers/{cover.id}/image" if cover else None,
        image_width=cover.width if cover else None,
        image_height=cover.height if cover else None,
    )


def render_meta(meta: PageMeta) -> str:
    """Render the tags as an HTML fragment for `<head>`; every value is escaped."""
    properties = [
        ("og:site_name", SITE_NAME),
        ("og:title", meta.title),
        ("og:description", meta.description),
        ("og:url", meta.url),
        ("og:type", meta.type),
    ]
    if meta.image is not None:
        properties.append(("og:image", meta.image))
        if meta.image_width and meta.image_height:
            properties += [
                ("og:image:width", str(meta.image_width)),
                ("og:image:height", str(meta.image_height)),
            ]
    card = "summary_large_image" if meta.image is not None else "summary"
    lines = [
        f"<title>{escape(meta.title)}</title>",
        f'<meta name="description" content="{escape(meta.description)}">',
        f'<link rel="canonical" href="{escape(meta.url)}">',
        *(f'<meta property="{name}" content="{escape(value)}">' for name, value in properties),
        f'<meta name="twitter:card" content="{card}">',
    ]
    return "\n".join(lines) + "\n"
