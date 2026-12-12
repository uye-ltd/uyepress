from collections.abc import Mapping
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.services.errors import InvalidInputError


class Node(BaseModel):
    """Base of the ProseMirror nodes and marks a post body may contain."""

    # Editor attributes such as a link's target or rel are ignored; unknown types are not.
    model_config = ConfigDict(extra="ignore", frozen=True)


class PlainMark(Node):
    """A formatting mark without attributes."""

    type: Literal["bold", "italic", "underline", "strike", "code", "spoiler"]


class LinkAttrs(Node):
    """Attributes of a link mark."""

    href: str = Field(min_length=1, max_length=2048)


class LinkMark(Node):
    """A link mark."""

    type: Literal["link"]
    attrs: LinkAttrs


type Mark = Annotated[PlainMark | LinkMark, Field(discriminator="type")]


class Text(Node):
    """A run of text with its marks."""

    type: Literal["text"]
    text: str
    marks: tuple[Mark, ...] = ()


class HardBreak(Node):
    """A line break inside a paragraph."""

    type: Literal["hardBreak"]
    marks: tuple[Mark, ...] = ()


type Inline = Annotated[Text | HardBreak, Field(discriminator="type")]


class Paragraph(Node):
    """A paragraph; an empty one renders as nothing."""

    type: Literal["paragraph"]
    content: tuple[Inline, ...] = ()

    @property
    def is_blank(self) -> bool:
        """Whether the paragraph holds no visible text."""
        return not "".join(node.text for node in self.content if isinstance(node, Text)).strip()


class Blockquote(Node):
    """A quotation of paragraphs."""

    type: Literal["blockquote"]
    content: tuple[Paragraph, ...] = ()

    @property
    def is_blank(self) -> bool:
        """Whether every paragraph of the quotation is blank."""
        return all(paragraph.is_blank for paragraph in self.content)


type Block = Annotated[Paragraph | Blockquote, Field(discriminator="type")]


class Doc(Node):
    """The author's text as a TipTap document limited to Telegram formatting."""

    type: Literal["doc"]
    content: tuple[Block, ...] = ()


def parse_body(raw: Mapping[str, object] | None) -> Doc | None:
    """Validate a stored or submitted body, or raise `InvalidInputError` naming the first error."""
    if raw is None:
        return None
    try:
        return Doc.model_validate(raw)
    except ValidationError as exc:
        error = exc.errors()[0]
        location = ".".join(str(part) for part in error["loc"]) or "body"
        raise InvalidInputError(f"Invalid body at {location}: {error['msg']}") from None
