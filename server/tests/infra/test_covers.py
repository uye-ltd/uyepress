import io
from pathlib import Path

import pytest
from PIL import Image

from app.infra.covers import MAX_LONG_SIDE, THUMBNAIL_SIZE, FileCoverStore, encode_jpeg
from app.services.covers import InvalidImageError


def image_bytes(size: tuple[int, int], mode: str = "RGB", fmt: str = "PNG") -> bytes:
    color = (200, 10, 10, 0) if mode == "RGBA" else "red"
    buffer = io.BytesIO()
    Image.new(mode, size, color).save(buffer, fmt)
    return buffer.getvalue()


@pytest.fixture
def store(tmp_path: Path) -> FileCoverStore:
    return FileCoverStore(tmp_path / "covers")


def open_file(path: Path) -> Image.Image:
    image = Image.open(path)
    image.load()
    return image


async def test_png_with_alpha_becomes_rgb_jpeg_with_thumbnail(store: FileCoverStore) -> None:
    stored = await store.save("r1", "c1", image_bytes((800, 600), "RGBA"))

    image = open_file(store.locate(stored.path))
    thumbnail = open_file(store.locate(str(stored.thumbnail_path)))
    assert (stored.path, stored.thumbnail_path) == ("r1/c1.jpg", "r1/c1_thumb.jpg")
    assert (stored.width, stored.height) == (800, 600)
    assert stored.source_format == "PNG"
    assert (image.format, image.mode, image.size) == ("JPEG", "RGB", (800, 600))
    assert image.getpixel((0, 0)) == pytest.approx((255, 255, 255), abs=3)
    assert thumbnail.size == (THUMBNAIL_SIZE, 240)


@pytest.mark.parametrize("fmt", ["JPEG", "PNG", "WEBP", "GIF"])
async def test_source_format_is_the_detected_one(store: FileCoverStore, fmt: str) -> None:
    stored = await store.save("r1", "c1", image_bytes((40, 40), fmt=fmt))

    assert stored.source_format == fmt


async def test_oversized_image_is_scaled_to_the_long_side(store: FileCoverStore) -> None:
    stored = await store.save("r1", "c1", image_bytes((4000, 3000), fmt="JPEG"))

    assert (stored.width, stored.height) == (MAX_LONG_SIDE, 1920)
    assert open_file(store.locate(stored.path)).size == (MAX_LONG_SIDE, 1920)


async def test_palette_image_with_transparency(store: FileCoverStore) -> None:
    image = Image.new("P", (50, 50))
    image.info["transparency"] = 0
    buffer = io.BytesIO()
    image.save(buffer, "GIF")

    stored = await store.save("r1", "c1", buffer.getvalue())

    assert open_file(store.locate(stored.path)).mode == "RGB"


@pytest.mark.parametrize(
    ("data", "message"),
    [
        (b"not an image", "not a readable image"),
        (image_bytes((100, 100))[:60], "not a readable image"),
        (image_bytes((2100, 100)), "20 times"),
    ],
)
async def test_invalid_images_are_rejected(
    store: FileCoverStore, data: bytes, message: str
) -> None:
    with pytest.raises(InvalidImageError, match=message):
        await store.save("r1", "c1", data)

    assert not (store.root / "r1").exists()


async def test_too_large_upload_is_rejected(
    store: FileCoverStore,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.infra.covers.MAX_UPLOAD_BYTES", 10)

    with pytest.raises(InvalidImageError, match="25 MiB"):
        await store.save("r1", "c1", image_bytes((10, 10)))


def test_encode_jpeg_lowers_quality_then_gives_up() -> None:
    image = Image.effect_noise((256, 256), 100).convert("RGB")
    best = encode_jpeg(image, (95,), 10**9)

    assert len(encode_jpeg(image, (95, 30), len(best) - 1)) < len(best)
    with pytest.raises(InvalidImageError, match="10 MB"):
        encode_jpeg(image, (90,), 10)


async def test_delete_files(store: FileCoverStore) -> None:
    first = await store.save("r1", "c1", image_bytes((10, 10)))
    await store.save("r1", "c2", image_bytes((10, 10)))

    await store.delete("r1", "c1")

    assert not store.locate(first.path).exists()
    assert sorted(p.name for p in (store.root / "r1").iterdir()) == ["c2.jpg", "c2_thumb.jpg"]

    await store.delete_review("r1")
    await store.delete_review("r1")

    assert not (store.root / "r1").exists()


def test_locate_stays_inside_the_root(store: FileCoverStore) -> None:
    assert store.locate("r1/c1.jpg") == (store.root / "r1/c1.jpg").resolve()
    with pytest.raises(ValueError, match="outside"):
        store.locate("../escape.jpg")
