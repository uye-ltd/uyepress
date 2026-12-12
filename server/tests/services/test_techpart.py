from dataclasses import replace

import pytest

from app.services.errors import InvalidInputError
from app.services.lookup import LinkCandidate, TagCandidate
from app.services.techpart import (
    LINK_SERVICES,
    ExtraLink,
    LinkSlot,
    TechPart,
    derive_tech,
    initial_tech,
    map_links,
    merge_tech,
    normalize_hashtag,
    normalize_tech,
    parse_year,
    rank_tags,
    reset_field,
)
from tests.fakes import lookup_result


@pytest.mark.parametrize(
    ("name", "hashtag"),
    [
        ("Dungeon Synth", "dungeon_synth"),
        ("Post-Rock", "post_rock"),
        ("  #Hip Hop ", "hip_hop"),
        ("Drum & Bass", "drum_bass"),
        ("R&B", "rb"),
        ("Neo-Psychedelia / Space Rock", "neo_psychedelia_space_rock"),
        ("Лоу-фай", "лоу_фай"),
        ("Musique concrète", "musique_concrète"),
        ("!!!", ""),
    ],
)
def test_normalize_hashtag(name: str, hashtag: str) -> None:
    assert normalize_hashtag(name) == hashtag


def test_rank_tags_orders_by_weight_then_sources_and_dedupes() -> None:
    tags = [
        TagCandidate("Ambient", "style", 0.5, 1),
        TagCandidate("Electronic", "genre", 0.5, 3),
        TagCandidate("Dungeon Synth", "genre", 0.9, 1),
        TagCandidate("dungeon-synth", "style", 0.2, 5),
        TagCandidate("Dark", "mood", 1.0, 9),
        TagCandidate("Drone", "secondary_genre", None, 4),
        TagCandidate("Field Recordings", "tag", 1.0, 9),
        TagCandidate("???", "genre", 1.0, 9),
    ]

    suggestions = rank_tags(tags)

    assert [s.hashtag for s in suggestions] == ["dungeon_synth", "electronic", "ambient", "drone"]
    assert suggestions[0].name == "Dungeon Synth"
    assert suggestions[0].source_count == 1


def test_rank_tags_breaks_ties_by_kind_then_name() -> None:
    tags = [
        TagCandidate("Zeuhl", "style", 0.5, 1),
        TagCandidate("Ambient", "style", 0.5, 1),
        TagCandidate("Rock", "genre", 0.5, 1),
    ]

    assert [s.hashtag for s in rank_tags(tags)] == ["rock", "ambient", "zeuhl"]


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        (
            "Chill Out/Trip-Hop/Lounge",
            [("Chill Out", "chill_out"), ("Lounge", "lounge"), ("Trip-Hop", "trip_hop")],
        ),
        ("Funk / Soul", [("Funk", "funk"), ("Soul", "soul")]),
        ("Rock//", [("Rock", "rock")]),
        ("Drum & Bass", [("Drum & Bass", "drum_bass")]),
    ],
)
def test_rank_tags_splits_names_on_slashes(name: str, expected: list[tuple[str, str]]) -> None:
    suggestions = rank_tags([TagCandidate(name, "genre", None, 1)])

    assert [(s.name, s.hashtag) for s in suggestions] == expected


def test_rank_tags_merges_a_split_part_with_the_same_tag() -> None:
    tags = [
        TagCandidate("Lounge", "style", None, 2),
        TagCandidate("Trip-Hop/Lounge", "genre", None, 1),
    ]

    suggestions = rank_tags(tags)

    assert [(s.hashtag, s.source_count) for s in suggestions] == [("lounge", 2), ("trip_hop", 1)]


def test_map_links_fills_slots_with_preferred_album_pages() -> None:
    links = [
        LinkCandidate("youtube", "https://youtube.com/playlist?list=a", "album", 3),
        LinkCandidate("youtube_music", "https://music.youtube.com/playlist?list=b", "album", 1),
        LinkCandidate("spotify", "https://open.spotify.com/track/1", "track", 5),
        LinkCandidate("spotify", "https://open.spotify.com/album/1", "album", 1),
        LinkCandidate("spotify", "https://open.spotify.com/album/2", "album", 2),
        LinkCandidate("itunes_store", "https://itunes.apple.com/us/album/1", "album", 4),
        LinkCandidate("yandex", "https://music.yandex.ru/album/1", "album", 1),
        LinkCandidate("deezer", "https://deezer.com/album/1", "album", 1),
        LinkCandidate("bandcamp", "https://x.bandcamp.com", "artist", 1),
    ]

    slots = map_links(links)

    assert slots == (
        LinkSlot("apple", "https://itunes.apple.com/us/album/1"),
        LinkSlot("spotify", "https://open.spotify.com/album/2"),
        LinkSlot("yandex", "https://music.yandex.ru/album/1"),
        LinkSlot("youtube", "https://music.youtube.com/playlist?list=b"),
        LinkSlot("bandcamp", None),
    )


@pytest.mark.parametrize(
    ("date", "year"),
    [("1994-05-02", 1994), ("1994", 1994), ("94", None), (None, None), ("", None)],
)
def test_parse_year(date: str | None, year: int | None) -> None:
    assert parse_year(date) == year


def test_derive_tech_from_lookup() -> None:
    tech = derive_tech(lookup_result(), "daniel crommie", "animosity")

    assert tech == TechPart(
        artist="Daniel Crommie",
        title="Animosity",
        year=2019,
        label="Mental Experience",
        tags=("dungeon_synth", "electronic", "ambient"),
        links=(
            LinkSlot("apple", "https://music.apple.com/us/album/animosity/1"),
            LinkSlot("spotify"),
            LinkSlot("yandex"),
            LinkSlot("youtube"),
            LinkSlot("bandcamp", "https://crommie.bandcamp.com/album/animosity"),
        ),
    )


def test_derive_tech_selects_top_four_tags_and_falls_back_to_query() -> None:
    tags = tuple(TagCandidate(f"Genre {n}", "genre", n / 10, 1) for n in range(6))
    result = lookup_result(artist=None, title=None, date=None, labels=(), tags=tags, links=())

    tech = derive_tech(result, "Artist", "Album")

    assert (tech.artist, tech.title, tech.year, tech.label) == ("Artist", "Album", None, None)
    assert tech.tags == ("genre_5", "genre_4", "genre_3", "genre_2")
    assert tech.links == initial_tech("a", "b").links


def test_initial_tech_prefills_year_and_label() -> None:
    tech = initial_tech("Artist", "Album", 2019, "Label")

    assert (tech.year, tech.label) == (2019, "Label")


def test_derive_tech_prefers_the_authors_year_and_label() -> None:
    tech = derive_tech(lookup_result(), "a", "b", 1999, "Other Label")

    assert (tech.year, tech.label) == (1999, "Other Label")


def test_derive_tech_spells_the_label_as_found_when_it_matches_ignoring_case() -> None:
    tech = derive_tech(lookup_result(), "a", "b", None, "mental EXPERIENCE")

    assert (tech.year, tech.label) == (2019, "Mental Experience")


def test_derive_tech_keeps_the_authors_label_without_a_found_one() -> None:
    tech = derive_tech(lookup_result(labels=()), "a", "b", None, "Mine")

    assert tech.label == "Mine"


def test_merge_keeps_prefilled_values_untouched_by_the_author_in_step_with_the_dossier() -> None:
    previous = initial_tech("a", "b", 2019, "mental experience")
    new = derive_tech(lookup_result(), "a", "b", 2019, "mental experience")

    merged = merge_tech(previous, previous, new)

    assert (merged.year, merged.label) == (2019, "Mental Experience")


def test_initial_tech_has_every_slot_in_order() -> None:
    tech = initial_tech("Artist", "Album")

    assert [slot.service for slot in tech.links] == list(LINK_SERVICES)
    assert all(slot.url is None and slot.enabled for slot in tech.links)


def test_merge_keeps_author_edits_and_takes_new_values_elsewhere() -> None:
    previous = derive_tech(lookup_result(), "a", "b")
    current = replace(
        previous,
        label="Edited Label",
        tags=("my_tag",),
        links=(replace(previous.links[0], enabled=False), *previous.links[1:]),
    )
    new = replace(
        previous,
        year=2020,
        label="New Label",
        tags=("new",),
        links=tuple(replace(slot, url=f"https://new/{slot.service}") for slot in previous.links),
    )

    merged = merge_tech(current, previous, new)

    assert merged.year == 2020
    assert merged.artist == previous.artist
    assert merged.label == "Edited Label"
    assert merged.tags == ("my_tag",)
    assert merged.links[0] == current.links[0]
    assert [slot.url for slot in merged.links[1:]] == [
        f"https://new/{service}" for service in LINK_SERVICES[1:]
    ]


def test_reset_field_restores_dossier_value() -> None:
    auto = derive_tech(lookup_result(), "a", "b")
    current = replace(auto, label="Mine", tags=())

    assert reset_field(current, auto, "label") == replace(current, label=auto.label)
    assert reset_field(current, auto, "tags").tags == auto.tags


def test_normalize_tech_cleans_author_input() -> None:
    tech = TechPart(
        artist="  Artist ",
        title=" Album",
        year=2001,
        label="  ",
        tags=("#Post Rock", "post-rock", "", "Ambient"),
        links=(
            LinkSlot("bandcamp", " https://x.bandcamp.com/album/y "),
            LinkSlot("youtube", ""),
            LinkSlot("yandex", None, enabled=False),
            LinkSlot("spotify"),
            LinkSlot("apple"),
        ),
    )

    normalized = normalize_tech(tech)

    assert normalized == TechPart(
        artist="Artist",
        title="Album",
        year=2001,
        label=None,
        tags=("post_rock", "ambient"),
        links=(
            LinkSlot("apple"),
            LinkSlot("spotify"),
            LinkSlot("yandex", None, enabled=False),
            LinkSlot("youtube"),
            LinkSlot("bandcamp", "https://x.bandcamp.com/album/y"),
        ),
    )


@pytest.mark.parametrize(
    "links",
    [
        (LinkSlot("apple"),),
        (*(LinkSlot(service) for service in LINK_SERVICES), LinkSlot("apple")),
    ],
)
def test_normalize_tech_requires_each_slot_once(links: tuple[LinkSlot, ...]) -> None:
    with pytest.raises(InvalidInputError, match="one slot"):
        normalize_tech(TechPart(artist="a", title="b", links=links))


def test_merge_and_reset_leave_extra_links_alone() -> None:
    previous = derive_tech(lookup_result(), "a", "b")
    extras = (ExtraLink("Discogs", "https://discogs.test/1"),)
    current = replace(previous, extra_links=extras, label="Mine")

    merged = merge_tech(current, previous, replace(previous, year=2020))

    assert merged.extra_links == extras
    assert merged.year == 2020
    assert reset_field(current, previous, "links").extra_links == extras


def test_normalize_extra_links_cleans_and_keeps_order() -> None:
    tech = TechPart(
        artist="A",
        title="B",
        extra_links=(
            ExtraLink("  Discogs ", " https://discogs.test/x ", enabled=False),
            ExtraLink("Музыка 🎵", "http://m.test"),
        ),
    )

    assert normalize_tech(tech).extra_links == (
        ExtraLink("Discogs", "https://discogs.test/x", enabled=False),
        ExtraLink("Музыка 🎵", "http://m.test"),
    )


@pytest.mark.parametrize(
    "extras",
    [
        (ExtraLink("  ", "https://a.test"),),
        (ExtraLink("x" * 41, "https://a.test"),),
        (ExtraLink("a\nb", "https://a.test"),),
        (ExtraLink("a\tb", "https://a.test"),),
        (ExtraLink("a // b", "https://a.test"),),
        (ExtraLink("A", ""),),
        (ExtraLink("A", "ftp://a.test"),),
        (ExtraLink("A", "http://["),),
        (ExtraLink("A", "https://"),),
        (ExtraLink("A", "not a url"),),
        (ExtraLink("A", "https://a.test/" + "x" * 2048),),
        (ExtraLink("A", "https://a.test"), ExtraLink(" a ", "https://b.test")),
        (ExtraLink("Spotify", "https://a.test"),),
        tuple(ExtraLink(f"n{i}", "https://a.test") for i in range(11)),
    ],
)
def test_normalize_extra_links_rejects_invalid(extras: tuple[ExtraLink, ...]) -> None:
    with pytest.raises(InvalidInputError):
        normalize_tech(TechPart(artist="A", title="B", extra_links=extras))


def test_normalize_extra_links_allows_ten() -> None:
    extras = tuple(ExtraLink(f"n{i}", "https://a.test") for i in range(10))

    assert normalize_tech(TechPart(artist="A", title="B", extra_links=extras)).extra_links == extras


_COMPILATION_NAMES = ["Various Artists", "various artist", " Various ", "VA", "v.a.", "V.A", "V/A"]


@pytest.mark.parametrize("name", _COMPILATION_NAMES)
def test_initial_tech_shows_compilations_as_va(name: str) -> None:
    assert initial_tech(name, "Album").artist == "VA"


@pytest.mark.parametrize("name", _COMPILATION_NAMES)
def test_derive_tech_shows_compilations_as_va(name: str) -> None:
    assert derive_tech(lookup_result(artist=name), "Query", "Album").artist == "VA"
    assert derive_tech(lookup_result(artist=""), name, "Album").artist == "VA"


@pytest.mark.parametrize("name", ["Various Production", "VAST", "Ava", "Daniel Crommie"])
def test_ordinary_artists_stay_unchanged(name: str) -> None:
    assert initial_tech(name, "Album").artist == name
    assert derive_tech(lookup_result(artist=name), "Query", "Album").artist == name
