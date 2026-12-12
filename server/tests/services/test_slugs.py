import pytest

from app.services.slugs import belongs_to, slug_base, slugify, unique_slug


@pytest.mark.parametrize(
    ("artist", "title", "slug"),
    [
        ("GB —", "Herzsprung", "gb-herzsprung"),
        ("Björk", "Homogenic", "bjork-homogenic"),
        ("Гражданская Оборона", "Всё идёт по плану", "grazhdanskaya-oborona-vse-idet-po-planu"),
        (
            "Bohren & der Club of Gore",
            "Sunset Mission",
            "bohren-and-der-club-of-gore-sunset-mission",
        ),
        ("Straße", "Æon", "strasse-aeon"),
        ("坂本龍一", "???", "review"),
    ],
)
def test_slug_base_transliterates(artist: str, title: str, slug: str) -> None:
    assert slug_base(artist, title) == slug


def test_slugs_are_capped_without_a_trailing_hyphen() -> None:
    slug = slugify("a" * 79 + " b")

    assert len(slug) <= 80
    assert not slug.endswith("-")


def test_unique_slug_takes_the_lowest_free_suffix() -> None:
    assert unique_slug("x", set()) == "x"
    assert unique_slug("x", {"x"}) == "x-2"
    assert unique_slug("x", {"x", "x-2", "x-4"}) == "x-3"


@pytest.mark.parametrize(
    ("slug", "expected"),
    [("x", True), ("x-2", True), ("x-live", False), ("x-0", False), ("y-2", False)],
)
def test_belongs_to(slug: str, expected: bool) -> None:
    assert belongs_to(slug, "x") is expected
