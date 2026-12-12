from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Final, Literal, assert_never, final

from app.services.body import Blockquote, Doc, HardBreak, LinkMark, Mark, Paragraph, Text
from app.services.covers import Cover
from app.services.techpart import TechPart

type PostMode = Literal["caption", "text"]
type EntityType = Literal[
    "bold",
    "italic",
    "underline",
    "strikethrough",
    "spoiler",
    "code",
    "text_link",
    "blockquote",
]
type ProblemCode = Literal["too_long", "empty_body", "no_cover", "no_public_cover_url"]

LIMITS: Final[Mapping[PostMode, int]] = {"caption": 1024, "text": 4096}

# Telegram entity type of each mark without attributes.
MARK_ENTITIES: Final[Mapping[str, EntityType]] = {
    "bold": "bold",
    "italic": "italic",
    "underline": "underline",
    "strike": "strikethrough",
    "code": "code",
    "spoiler": "spoiler",
}

# Order of entities that start at the same offset and have the same length.
ENTITY_ORDER: Final[tuple[EntityType, ...]] = (
    "blockquote",
    "text_link",
    "bold",
    "italic",
    "underline",
    "strikethrough",
    "spoiler",
    "code",
)

PARAGRAPH_SEPARATOR: Final[str] = "\n\n"
LINK_SEPARATOR: Final[str] = " // "

# Label of the link to the review on the public site, the last of the links.
SITE_LINK_LABEL: Final[str] = "uyepress"


@final
@dataclass(frozen=True, slots=True)
class Entity:
    """A Telegram message entity; offsets and lengths count UTF-16 code units."""

    type: EntityType
    offset: int
    length: int
    url: str | None = None


@final
@dataclass(frozen=True, slots=True)
class Problem:
    """A reason the post cannot be published as it is."""

    code: ProblemCode
    message: str


@final
@dataclass(frozen=True, slots=True)
class RenderedPost:
    """The post text with its entities, as Telegram receives it."""

    text: str
    entities: tuple[Entity, ...]
    length: int
    limit: int
    mode: PostMode
    problems: tuple[Problem, ...]


def utf16_length(text: str) -> int:
    """Count UTF-16 code units, the unit of Telegram lengths and offsets."""
    return len(text.encode("utf-16-le")) // 2


type SpanKey = tuple[EntityType, str | None]


@dataclass
class TextBuilder:
    """Accumulate text and merge adjacent runs with the same mark into one entity."""

    parts: list[str] = field(default_factory=list)
    position: int = 0
    entities: list[Entity] = field(default_factory=list)
    open: dict[SpanKey, int] = field(default_factory=dict)

    def append(self, text: str, keys: Iterable[SpanKey] = ()) -> None:
        """Add text carrying these entity keys; a key absent from the next run closes."""
        wanted = list(dict.fromkeys(keys))
        for key in [key for key in self.open if key not in wanted]:
            self._close(key)
        for key in wanted:
            self.open.setdefault(key, self.position)
        self.parts.append(text)
        self.position += utf16_length(text)

    def add_entity(self, entity_type: EntityType, start: int) -> None:
        """Add an entity from a start offset to the current position."""
        if self.position > start:
            self.entities.append(Entity(entity_type, start, self.position - start))

    def close_all(self) -> None:
        """Close every open run."""
        for key in list(self.open):
            self._close(key)

    def _close(self, key: SpanKey) -> None:
        start = self.open.pop(key)
        if self.position > start:
            self.entities.append(Entity(key[0], start, self.position - start, key[1]))

    @property
    def text(self) -> str:
        """The text so far."""
        return "".join(self.parts)


def mark_key(mark: Mark) -> SpanKey:
    """Entity type and URL of a mark."""
    if isinstance(mark, LinkMark):
        return "text_link", mark.attrs.href
    return MARK_ENTITIES[mark.type], None


def render_paragraph(builder: TextBuilder, paragraph: Paragraph) -> None:
    """Append the inline content of a paragraph."""
    for node in paragraph.content:
        keys = [mark_key(mark) for mark in node.marks]
        match node:
            case Text():
                builder.append(node.text, keys)
            case HardBreak():
                builder.append("\n", keys)
            case _:  # pragma: no cover
                assert_never(node)
    builder.close_all()


def render_block(builder: TextBuilder, block: Paragraph | Blockquote) -> None:
    """Append a paragraph, or a quotation whose paragraphs are separated by line breaks."""
    if isinstance(block, Paragraph):
        render_paragraph(builder, block)
        return
    start = builder.position
    for index, paragraph in enumerate(item for item in block.content if not item.is_blank):
        if index:
            builder.append("\n")
        render_paragraph(builder, paragraph)
    builder.add_entity("blockquote", start)


def append_body(builder: TextBuilder, body: Doc | None) -> None:
    """Append the non-blank blocks of the body, separated by blank lines."""
    blocks = [block for block in (body.content if body else ()) if not block.is_blank]
    for index, block in enumerate(blocks):
        if index:
            builder.append(PARAGRAPH_SEPARATOR)
        render_block(builder, block)


def append_separator(builder: TextBuilder) -> None:
    """Separate a section from the text before it, if there is any."""
    if builder.position:
        builder.append(PARAGRAPH_SEPARATOR)


def append_tech(builder: TextBuilder, tech: TechPart, site_url: str | None = None) -> None:
    """Append the reference lines, hashtags, and links, skipping empty sections."""
    album = ", ".join(part for part in (tech.title.strip(), str(tech.year or "")) if part)
    label = f"({tech.label.strip()})" if tech.label and tech.label.strip() else ""
    lines = [line for line in (tech.artist.strip(), album, label) if line]
    if lines:
        append_separator(builder)
        builder.append("\n".join(lines), [("code", None)])
        builder.close_all()

    if tech.tags:
        append_separator(builder)
        builder.append(" ".join(f"#{tag}" for tag in tech.tags))

    links: list[tuple[str, str]] = [
        (slot.service, slot.url) for slot in tech.links if slot.enabled and slot.url
    ]
    links += [(link.name, link.url) for link in tech.extra_links if link.enabled and link.url]
    if site_url:
        links.append((SITE_LINK_LABEL, site_url))
    if links:
        append_separator(builder)
        for index, (name, url) in enumerate(links):
            if index:
                builder.append(LINK_SEPARATOR)
            builder.append(name, [("text_link", url)])
        builder.close_all()


def trim(text: str, entities: Sequence[Entity]) -> tuple[str, list[Entity]]:
    """Strip surrounding whitespace and clip entities to the remaining text."""
    stripped = text.strip()
    if not stripped:
        return "", []
    shift = utf16_length(text[: len(text) - len(text.lstrip())])
    length = utf16_length(stripped)
    clipped: list[Entity] = []
    for entity in entities:
        start = max(entity.offset - shift, 0)
        end = min(entity.offset + entity.length - shift, length)
        if end > start:
            clipped.append(Entity(entity.type, start, end - start, entity.url))
    return stripped, clipped


def entity_sort_key(entity: Entity) -> tuple[int, int, int]:
    """Order entities by offset, outer before inner."""
    return entity.offset, -entity.length, ENTITY_ORDER.index(entity.type)


def check(
    mode: PostMode,
    cover: Cover | None,
    length: int,
) -> tuple[Problem, ...]:
    """List the problems that block publishing."""
    problems: list[Problem] = []
    limit = LIMITS[mode]
    if length > limit:
        noun = "caption" if mode == "caption" else "message"
        problems.append(
            Problem("too_long", f"The post is {length} characters; a {noun} allows {limit}"),
        )
    if length == 0:
        problems.append(Problem("empty_body", "The rendered post is empty"))
    if cover is None:
        problems.append(Problem("no_cover", "Select a cover"))
    elif mode == "text" and not cover.public_url:
        problems.append(
            Problem(
                "no_public_cover_url",
                "A text post shows the cover as a link preview and needs a cover with a public URL",
            ),
        )
    return tuple(problems)


def render_post(
    body: Doc | None,
    tech: TechPart,
    mode: PostMode,
    cover: Cover | None,
    site_url: str | None = None,
) -> RenderedPost:
    """Render the body, tech part, and site link as Telegram text and entities; never raise."""
    builder = TextBuilder()
    append_body(builder, body)
    append_tech(builder, tech, site_url)
    builder.close_all()

    text, entities = trim(builder.text, builder.entities)
    length = utf16_length(text)
    return RenderedPost(
        text=text,
        entities=tuple(sorted(entities, key=entity_sort_key)),
        length=length,
        limit=LIMITS[mode],
        mode=mode,
        problems=check(mode, cover, length),
    )


def render_body(body: Doc | None) -> tuple[str, tuple[Entity, ...]]:
    """Render only the author's text, without the tech part, as text and entities."""
    builder = TextBuilder()
    append_body(builder, body)
    builder.close_all()
    text, entities = trim(builder.text, builder.entities)
    return text, tuple(sorted(entities, key=entity_sort_key))
