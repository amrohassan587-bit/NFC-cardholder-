"""Generate Android launcher icons and splash screens for NFC Cardholder.

Run with Pillow available: python scripts/make-icons.py
Writes mipmap-*/ic_launcher*.png and drawable*/splash.png.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android" / "app" / "src" / "main" / "res"

BLUE_LIGHT = (86, 148, 255)
BLUE_DEEP = (18, 52, 140)
BG = (15, 17, 21)
CARD_TOP = (255, 255, 255)
CARD_BOTTOM = (226, 235, 250)
CHIP = (240, 180, 41)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def diagonal_gradient(size, c1, c2):
    big = size * 2
    img = Image.new("RGB", (big, big))
    draw = ImageDraw.Draw(img)
    for y in range(big):
        draw.line([(0, y), (big, y)], fill=lerp(c1, c2, y / max(1, big - 1)))
    rotated = img.rotate(-32, resample=Image.BICUBIC, expand=True)
    left = (rotated.width - size) // 2
    top = (rotated.height - size) // 2
    return rotated.crop([left, top, left + size, top + size])


def card_layer(size, scale=1.0, offset=(0, 0)):
    """White payment card with chip and number dots, drawn at 4x then shrunk."""
    s = size * 4
    layer = Image.new("RGBA", (s, s), (0, 0, 0, 0))

    w, h = int(0.58 * s * scale), int(0.35 * s * scale)
    cx, cy = int(0.47 * s + offset[0] * 4), int(0.555 * s + offset[1] * 4)
    box = [cx - w // 2, cy - h // 2, cx + w // 2, cy + h // 2]
    radius = int(0.075 * s * scale)

    # soft shadow under the card
    shadow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [box[0], box[1] + int(0.03 * s), box[2], box[3] + int(0.04 * s)],
        radius=radius,
        fill=(4, 12, 40, 120),
    )
    layer = Image.alpha_composite(layer, shadow.filter(ImageFilter.GaussianBlur(s * 0.02)))

    # card body with a subtle vertical gradient
    body = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    bdraw = ImageDraw.Draw(body)
    bdraw.rounded_rectangle(box, radius=radius, fill=(255, 255, 255, 255))
    grad = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(grad)
    for y in range(box[1], box[3] + 1):
        t = (y - box[1]) / max(1, box[3] - box[1])
        gdraw.line([(box[0], y), (box[2], y)], fill=lerp(CARD_TOP, CARD_BOTTOM, t) + (255,))
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle(box, radius=radius, fill=255)
    layer = Image.alpha_composite(layer, Image.composite(grad, body, mask))

    draw = ImageDraw.Draw(layer)

    # chip
    pad_x = int(0.085 * w)
    chip_w, chip_h = int(0.185 * w), int(0.30 * h)
    chip_x = box[0] + pad_x
    chip_y = box[1] + int(0.20 * h)
    draw.rounded_rectangle(
        [chip_x, chip_y, chip_x + chip_w, chip_y + chip_h],
        radius=int(0.018 * s * scale),
        fill=CHIP + (255,),
    )
    draw.line(
        [(chip_x + chip_w * 0.32, chip_y), (chip_x + chip_w * 0.32, chip_y + chip_h)],
        fill=(196, 140, 22, 255),
        width=max(1, int(0.008 * s * scale)),
    )
    draw.line(
        [(chip_x, chip_y + chip_h * 0.5), (chip_x + chip_w, chip_y + chip_h * 0.5)],
        fill=(196, 140, 22, 255),
        width=max(1, int(0.008 * s * scale)),
    )

    # card number dots: three groups of four inside the card
    dot_r = max(2, int(0.026 * h))
    base_y = box[3] - int(0.30 * h)
    inner = w - 2 * pad_x
    step = int(inner / 15.7)
    start_x = box[0] + pad_x
    for group in range(3):
        for i in range(4):
            x = start_x + (group * 5 + i) * step
            draw.ellipse(
                [x, base_y, x + dot_r * 2, base_y + dot_r * 2], fill=(163, 181, 207, 255)
            )
    # last four digits stand in as brighter dots
    for i in range(4):
        x = start_x + (12 + i) * step
        draw.ellipse(
            [x, base_y, x + dot_r * 2, base_y + dot_r * 2], fill=(88, 132, 210, 255)
        )

    return layer.resize((size, size), Image.LANCZOS)


def waves_layer(size, scale=1.0, offset=(0, 0)):
    """Three NFC arcs, drawn top-right of the card."""
    s = size * 4
    layer = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    cx = int(0.755 * s + offset[0] * 4)
    cy = int(0.285 * s + offset[1] * 4)
    stroke = max(2, int(0.024 * s * scale))
    for i, r in enumerate((0.055, 0.100, 0.145)):
        radius = int(r * s * scale)
        draw.arc(
            [cx - radius, cy - radius, cx + radius, cy + radius],
            start=-52,
            end=52,
            fill=(255, 255, 255, 235 - i * 25),
            width=stroke,
        )
    return layer.resize((size, size), Image.LANCZOS)


def rounded_mask(size, radius_ratio=0.225):
    s = size * 4
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, s - 1, s - 1], radius=int(radius_ratio * s), fill=255
    )
    return mask.resize((size, size), Image.LANCZOS)


def circle_mask(size):
    s = size * 4
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, s - 1, s - 1], fill=255)
    return mask.resize((size, size), Image.LANCZOS)


def background(size):
    img = diagonal_gradient(size, BLUE_LIGHT, BLUE_DEEP).convert("RGBA")
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse(
        [-size * 0.25, -size * 0.45, size * 0.85, size * 0.55], fill=(150, 200, 255, 90)
    )
    return Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(size * 0.08)))


def full_icon(size):
    img = background(size)
    img = Image.alpha_composite(img, waves_layer(size))
    img = Image.alpha_composite(img, card_layer(size))
    return img


def write_splash(width, height, path):
    img = Image.new("RGB", (width, height), BG)
    art_size = int(min(width, height) * 0.42)
    art = full_icon(art_size)
    img.paste(art.convert("RGB"), ((width - art_size) // 2, (height - art_size) // 2), art)
    img.save(path)


def main():
    icon_sizes = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    fg_sizes = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}

    for density, size in icon_sizes.items():
        out = RES / f"mipmap-{density}"
        out.mkdir(parents=True, exist_ok=True)
        icon = full_icon(size)
        icon.putalpha(rounded_mask(size))
        icon.save(out / "ic_launcher.png")

        round_icon = full_icon(size)
        round_icon.putalpha(circle_mask(size))
        round_icon.save(out / "ic_launcher_round.png")

    for density, size in fg_sizes.items():
        out = RES / f"mipmap-{density}"
        out.mkdir(parents=True, exist_ok=True)
        foreground = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        art_size = int(size * 0.74)
        art = Image.new("RGBA", (art_size, art_size), (0, 0, 0, 0))
        art = Image.alpha_composite(art, Image.new("RGBA", (art_size, art_size), (0, 0, 0, 0)))
        art = Image.alpha_composite(art, waves_layer(art_size))
        art = Image.alpha_composite(art, card_layer(art_size))
        foreground.paste(art, ((size - art_size) // 2, (size - art_size) // 2), art)
        foreground.save(out / "ic_launcher_foreground.png")
        background(size).save(out / "ic_launcher_background.png")

    for density, (w, h) in {
        "drawable": (480, 800),
        "drawable-land-mdpi": (800, 480),
        "drawable-land-hdpi": (1280, 800),
        "drawable-land-xhdpi": (1600, 960),
        "drawable-land-xxhdpi": (1920, 1280),
        "drawable-land-xxxhdpi": (2560, 1600),
        "drawable-port-mdpi": (480, 800),
        "drawable-port-hdpi": (800, 1280),
        "drawable-port-xhdpi": (960, 1600),
        "drawable-port-xxhdpi": (1280, 1920),
        "drawable-port-xxxhdpi": (1600, 2560),
    }.items():
        out = RES / density
        out.mkdir(parents=True, exist_ok=True)
        write_splash(w, h, out / "splash.png")

    full_icon(1024).save(ROOT / "docs" / "icon-1024.png")
    print("icons and splash screens written")


main()
