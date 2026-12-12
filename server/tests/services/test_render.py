from dataclasses import replace
from typing import Final

import pytest

from app.services.body import parse_body
from app.services.covers import Cover
from app.services.errors import InvalidInputError
from app.services.render import Entity, render_body, render_post, utf16_length
from app.services.techpart import LINK_SERVICES, ExtraLink, LinkSlot, TechPart

P1: Final[tuple[str, str, str, str, str]] = (
    "Угрюмое, мрачное, монотонное и протяжное инструментально электронное музло — ничего "
    "личного, ничего лишнего, ничего. В тэгах на бэндкемпе стоит ",
    "medieval",
    ", что-то реально средневековое тут вряд ли есть, но тень ",
    "dungeon synth music",
    ", наверное, сюда плотно падает. Единственная инфа, которую мне удалось найти: разносная "
    "рецензия на древнем блоге, посвященном прогрессивному року и соответственному джазу — и "
    "неудивительно, ибо музыка здесь тяготеет к регрессу, если не художественной деградации. "
    "А значит всячески рекомендую, очень такое ценю.",
)
P2: Final[str] = (
    "Оригинальный релиз был напечатан тиражом в 30 штук, сейчас на спотифае Дэниела Кромми 35 "
    "месячных слушателей — поэтому если этот альбом и hidden gem, то камень это явно "
    "поделочный: обсидиан, агат или малахит."
)
URLS: Final[dict[str, str]] = {
    "apple": "https://music.apple.com/album/animosity/1",
    "spotify": "https://open.spotify.com/album/2",
    "yandex": "https://music.yandex.ru/album/3",
    "youtube": "https://music.youtube.com/playlist?list=4",
    "bandcamp": "https://danielcrommie.bandcamp.com/album/animosity",
}
TECH: Final[TechPart] = TechPart(
    artist="Daniel Crommie",
    title="Animosity",
    year=1988,
    label="New Weave",
    tags=("ambient", "industrial", "instrumental", "experimental"),
    links=tuple(LinkSlot(service, URLS[service]) for service in LINK_SERVICES),
)
COVER: Final[Cover] = Cover(
    id="c1",
    review_id="r1",
    origin="upload",
    source=None,
    public_url=None,
    path="r1/c1.jpg",
    thumbnail_path=None,
    width=1000,
    height=1000,
    position=0,
)
BARE: Final[TechPart] = TechPart(artist="", title="", links=())


def text(value: str, *marks: str, href: str | None = None) -> dict[str, object]:
    node: dict[str, object] = {"type": "text", "text": value}
    items: list[dict[str, object]] = [{"type": mark} for mark in marks]
    if href is not None:
        items.append({"type": "link", "attrs": {"href": href, "target": "_blank", "rel": "x"}})
    if items:
        node["marks"] = items
    return node


def paragraph(*content: dict[str, object]) -> dict[str, object]:
    return {"type": "paragraph", "content": list(content)} if content else {"type": "paragraph"}


def doc(*blocks: dict[str, object]) -> dict[str, object]:
    return {"type": "doc", "content": list(blocks)}


def render(body: dict[str, object] | None, tech: TechPart = BARE) -> tuple[str, list[Entity]]:
    post = render_post(parse_body(body), tech, "caption", COVER)
    return post.text, list(post.entities)


def test_golden_post() -> None:
    body = doc(
        paragraph(
            text(P1[0]),
            text(P1[1], "italic"),
            text(P1[2]),
            text(P1[3], "italic"),
            text(P1[4]),
        ),
        paragraph(),
        paragraph(text(P2)),
        paragraph(),
    )

    post = render_post(parse_body(body), TECH, "caption", COVER)

    assert post.text == (
        "".join(P1) + "\n\n" + P2 + "\n\n"
        "Daniel Crommie\nAnimosity, 1988\n(New Weave)\n\n"
        "#ambient #industrial #instrumental #experimental\n\n"
        "apple // spotify // yandex // youtube // bandcamp"
    )
    assert post.entities == (
        Entity("italic", 144, 8),
        Entity("italic", 209, 19),
        Entity("code", 751, 42),
        Entity("text_link", 845, 5, URLS["apple"]),
        Entity("text_link", 854, 7, URLS["spotify"]),
        Entity("text_link", 865, 6, URLS["yandex"]),
        Entity("text_link", 875, 7, URLS["youtube"]),
        Entity("text_link", 886, 8, URLS["bandcamp"]),
    )
    assert post.length == 894 < post.limit == 1024
    assert post.problems == ()


def test_offsets_count_utf16_units() -> None:
    result = render(
        doc(
            paragraph(text("🎸 "), text("riff", "bold"), text(" 🥁")), paragraph(text("ok", "code"))
        )
    )

    assert result == ("🎸 riff 🥁\n\nok", [Entity("bold", 3, 4), Entity("code", 12, 2)])
    assert utf16_length("🎸 riff 🥁\n\nok") == 14 == len("🎸 riff 🥁\n\nok") + 2


def test_adjacent_runs_merge_and_nested_marks_nest() -> None:
    body = doc(
        paragraph(
            text("a", "bold"),
            text("b", "bold", "italic"),
            text("c", "bold"),
            {"type": "hardBreak", "marks": [{"type": "bold"}]},
            text("d", "bold", href="https://x.test"),
            text("e", "underline", "strike", "spoiler"),
        ),
    )

    assert render(body) == (
        "abc\nde",
        [
            Entity("bold", 0, 5),
            Entity("italic", 1, 1),
            Entity("text_link", 4, 1, "https://x.test"),
            Entity("underline", 5, 1),
            Entity("strikethrough", 5, 1),
            Entity("spoiler", 5, 1),
        ],
    )


def test_links_with_different_urls_stay_apart() -> None:
    body = doc(paragraph(text("a", href="https://a.test"), text("b", href="https://b.test")))

    assert render(body)[1] == [
        Entity("text_link", 0, 1, "https://a.test"),
        Entity("text_link", 1, 1, "https://b.test"),
    ]


def test_blockquote_joins_paragraphs_with_line_breaks() -> None:
    body = doc(
        paragraph(text("intro")),
        {
            "type": "blockquote",
            "content": [paragraph(text("one", "italic")), paragraph(), paragraph(text("two"))],
        },
        {"type": "blockquote", "content": [paragraph()]},
        paragraph(text("outro")),
    )

    assert render(body) == (
        "intro\n\none\ntwo\n\noutro",
        [Entity("blockquote", 7, 7), Entity("italic", 7, 3)],
    )


def test_surrounding_whitespace_is_trimmed_with_entities() -> None:
    body = doc(paragraph(text("  lead", "bold")), paragraph(text("tail  ", "italic")))

    assert render(body) == ("lead\n\ntail", [Entity("bold", 0, 4), Entity("italic", 6, 4)])


def test_whitespace_only_post_is_empty() -> None:
    post = render_post(parse_body(doc(paragraph(text("   ", "bold")))), BARE, "text", None)

    assert (post.text, post.entities, post.length, post.limit) == ("", (), 0, 4096)
    assert [problem.code for problem in post.problems] == ["empty_body", "no_cover"]


@pytest.mark.parametrize(
    ("tech", "expected"),
    [
        (TechPart(artist="A", title="B"), "A\nB"),
        (TechPart(artist="A", title="", year=1999), "A\n1999"),
        (TechPart(artist="", title="B", label=" L "), "B\n(L)"),
    ],
)
def test_tech_lines_skip_empty_fields(tech: TechPart, expected: str) -> None:
    assert render(None, tech) == (expected, [Entity("code", 0, len(expected))])


def test_tech_sections_skip_empty_ones() -> None:
    links = (
        LinkSlot("apple", "https://a.test", enabled=False),
        LinkSlot("spotify", None),
        LinkSlot("bandcamp", "https://b.test"),
    )

    assert render(None, TechPart(artist="", title="", tags=("x",), links=links)) == (
        "#x\n\nbandcamp",
        [Entity("text_link", 4, 8, "https://b.test")],
    )
    assert render(doc(paragraph(text("hi"))), TechPart(artist="", title="", tags=("x", "y"))) == (
        "hi\n\n#x #y",
        [],
    )


def test_problems() -> None:
    body = parse_body(doc(paragraph(text("x" * 1100))))
    public = replace(COVER, public_url="https://img.test/c.jpg")

    assert [p.code for p in render_post(body, BARE, "caption", COVER).problems] == ["too_long"]
    assert render_post(body, BARE, "text", public).problems == ()
    assert [p.code for p in render_post(body, BARE, "text", COVER).problems] == [
        "no_public_cover_url",
    ]
    assert "1100" in render_post(body, BARE, "caption", COVER).problems[0].message


@pytest.mark.parametrize(
    "body",
    [
        {"type": "doc", "content": [{"type": "heading", "content": []}]},
        doc(paragraph({"type": "text", "text": "x", "marks": [{"type": "highlight"}]})),
        doc(paragraph({"type": "text", "text": "x", "marks": [{"type": "link", "attrs": {}}]})),
        doc(paragraph({"type": "image"})),
        {"type": "paragraph"},
    ],
)
def test_unknown_nodes_and_marks_are_rejected(body: dict[str, object]) -> None:
    with pytest.raises(InvalidInputError, match="Invalid body at"):
        parse_body(body)


def test_missing_body_is_none() -> None:
    assert parse_body(None) is None


def test_extra_links_follow_fixed_ones_with_utf16_offsets() -> None:
    tech = TechPart(
        artist="",
        title="",
        links=(LinkSlot("apple", "https://a.test"), LinkSlot("bandcamp", "https://b.test")),
        extra_links=(
            ExtraLink("🎵 Mix", "https://m.test"),
            ExtraLink("Off", "https://o.test", enabled=False),
            ExtraLink("Last", "https://l.test"),
        ),
    )

    text, entities = render(None, tech)

    assert text == "apple // bandcamp // 🎵 Mix // Last"
    assert entities == [
        Entity("text_link", 0, 5, "https://a.test"),
        Entity("text_link", 9, 8, "https://b.test"),
        Entity("text_link", 21, 6, "https://m.test"),
        Entity("text_link", 31, 4, "https://l.test"),
    ]
    assert utf16_length(text) == 35


def test_extra_links_alone_make_the_links_section() -> None:
    tech = TechPart(
        artist="", title="", tags=("x",), extra_links=(ExtraLink("A", "https://a.test"),)
    )

    assert render(None, tech) == ("#x\n\nA", [Entity("text_link", 4, 1, "https://a.test")])


def test_site_link_ends_the_links() -> None:
    tech = TechPart(artist="A", title="B", links=(LinkSlot("apple", "https://a"),))

    post = render_post(None, tech, "caption", COVER, "https://press.uye.rocks/reviews/a-b")
    alone = render_post(None, BARE, "caption", COVER, "https://press.uye.rocks/reviews/x")

    assert post.text == "A\nB\n\napple // uyepress"
    assert post.entities[-1] == Entity("text_link", 14, 8, "https://press.uye.rocks/reviews/a-b")
    assert alone.text == "uyepress"


def test_render_body_leaves_out_the_tech_part() -> None:
    body = parse_body(doc(paragraph(text("Hi", "bold")), paragraph(), paragraph(text("there"))))

    assert render_body(body) == ("Hi\n\nthere", (Entity("bold", 0, 2),))
    assert render_body(None) == ("", ())
