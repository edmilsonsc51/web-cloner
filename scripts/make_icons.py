"""Generate the extension icon set.

The icon is drawn programmatically with Pillow so the source-of-truth is
checked into the repo as a script. Re-run from the repo root with:

    python3 scripts/make_icons.py
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


SIZES = (16, 48, 128)
ICON_DIR = Path(__file__).resolve().parents[1] / "icons"

BG_TOP = (15, 23, 42)
BG_BOTTOM = (30, 58, 138)
ACCENT = (56, 189, 248)
TEXT_COLOR = (241, 245, 249)


def _vertical_gradient(size: int) -> Image.Image:
    img = Image.new("RGB", (size, size), BG_TOP)
    for y in range(size):
        t = y / max(size - 1, 1)
        r = int(BG_TOP[0] * (1 - t) + BG_BOTTOM[0] * t)
        g = int(BG_TOP[1] * (1 - t) + BG_BOTTOM[1] * t)
        b = int(BG_TOP[2] * (1 - t) + BG_BOTTOM[2] * t)
        ImageDraw.Draw(img).line([(0, y), (size, y)], fill=(r, g, b))
    return img


def _rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, size - 1, size - 1), radius=radius, fill=255
    )
    return mask


def _load_font(size_px: int) -> ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size_px)
        except OSError:
            continue
    return ImageFont.load_default()


def make_icon(size: int) -> Image.Image:
    radius = max(2, size // 6)
    bg = _vertical_gradient(size).convert("RGBA")
    bg.putalpha(_rounded_mask(size, radius))

    draw = ImageDraw.Draw(bg)

    # Decorative angle brackets and a download arrow centered in the icon.
    if size >= 32:
        font = _load_font(int(size * 0.42))
        text = "</>"
        bbox = draw.textbbox((0, 0), text, font=font)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        tx = (size - tw) // 2 - bbox[0]
        ty = int(size * 0.10) - bbox[1]
        draw.text((tx, ty), text, font=font, fill=TEXT_COLOR)

        arrow_top = int(size * 0.58)
        arrow_bottom = int(size * 0.86)
        arrow_w = int(size * 0.20)
        cx = size // 2
        shaft = max(2, size // 16)
        draw.rectangle(
            (cx - shaft // 2, arrow_top, cx + shaft // 2 + shaft % 2, arrow_bottom - arrow_w // 2),
            fill=ACCENT,
        )
        draw.polygon(
            [
                (cx - arrow_w, arrow_bottom - arrow_w),
                (cx + arrow_w, arrow_bottom - arrow_w),
                (cx, arrow_bottom),
            ],
            fill=ACCENT,
        )
    else:
        # At 16px the glyph approach reads as noise — use a simple icon.
        cx = size // 2
        draw.rectangle((cx - 5, 3, cx + 5, 8), fill=ACCENT)
        draw.polygon([(cx - 5, 8), (cx + 5, 8), (cx, 13)], fill=ACCENT)

    return bg


def main() -> None:
    ICON_DIR.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        icon = make_icon(size)
        out = ICON_DIR / f"icon{size}.png"
        icon.save(out, format="PNG")
        print(f"wrote {out} ({size}x{size})")


if __name__ == "__main__":
    main()
