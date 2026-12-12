import re
import unicodedata
from collections.abc import Container, Mapping
from typing import Final

# Readable URLs keep at most this many characters before a collision suffix.
MAX_SLUG_LENGTH: Final[int] = 80
FALLBACK_SLUG: Final[str] = "review"

# Letters that Unicode decomposition does not reduce to ASCII.
TRANSLITERATION: Final[Mapping[str, str]] = {
    "а": "a",
    "б": "b",
    "в": "v",
    "г": "g",
    "д": "d",
    "е": "e",
    "ё": "e",
    "ж": "zh",
    "з": "z",
    "и": "i",
    "й": "y",
    "к": "k",
    "л": "l",
    "м": "m",
    "н": "n",
    "о": "o",
    "п": "p",
    "р": "r",
    "с": "s",
    "т": "t",
    "у": "u",
    "ф": "f",
    "х": "kh",
    "ц": "ts",
    "ч": "ch",
    "ш": "sh",
    "щ": "shch",
    "ъ": "",
    "ы": "y",
    "ь": "",
    "э": "e",
    "ю": "yu",
    "я": "ya",
    "є": "ye",
    "і": "i",
    "ї": "yi",
    "ґ": "g",
    "ў": "u",
    "ß": "ss",
    "æ": "ae",
    "œ": "oe",
    "ø": "o",
    "đ": "d",
    "ð": "d",
    "ł": "l",
    "þ": "th",
    "ı": "i",
    "&": " and ",
}
NOT_ALPHANUMERIC: Final[re.Pattern[str]] = re.compile(r"[^a-z0-9]+")
SUFFIXED: Final[re.Pattern[str]] = re.compile(r"^(?P<base>.+)-(?P<number>[1-9][0-9]*)$")


def slugify(text: str) -> str:
    """Transliterate text to lowercase ASCII words joined by hyphens; empty when nothing is left."""
    lowered = "".join(TRANSLITERATION.get(char, char) for char in text.casefold())
    ascii_text = unicodedata.normalize("NFKD", lowered).encode("ascii", "ignore").decode("ascii")
    slug = NOT_ALPHANUMERIC.sub("-", ascii_text).strip("-")
    return slug[:MAX_SLUG_LENGTH].rstrip("-")


def slug_base(artist: str, title: str) -> str:
    """Slug of a record from its artist and title, such as `gb-herzsprung`."""
    return slugify(f"{artist} {title}") or FALLBACK_SLUG


def belongs_to(slug: str, base: str) -> bool:
    """Whether a slug is the base itself or the base with a collision suffix."""
    match = SUFFIXED.match(slug)
    return slug == base or (match is not None and match["base"] == base)


def unique_slug(base: str, taken: Container[str]) -> str:
    """The base, or the base with the lowest free suffix from `-2`."""
    if base not in taken:
        return base
    number = 2
    while f"{base}-{number}" in taken:
        number += 1
    return f"{base}-{number}"
