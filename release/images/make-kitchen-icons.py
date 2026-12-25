#!/usr/bin/env python3
"""Draws Kitchen's logo (a retro gamepad wearing a chef's hat) and writes every icon made from it:

- release/images/kitchen-icons/ (itch.ico is the name packaging looks for)
- src/static/images/{tray,window}/ and logos/kitchen*.svg

Everything is original art, drawn from the geometry below. Needs Pillow.
Run it from anywhere: python release/images/make-kitchen-icons.py
"""

import os

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
IMAGES = os.path.join(HERE, "..", "..", "src", "static", "images")
OUT = os.path.join(HERE, "kitchen-icons")

TOP, BOTTOM = (124, 58, 237), (13, 148, 136)

# Everything is on a 100x100 canvas. A generic retro pad: rounded slab, D-pad
# and round buttons, not any manufacturer's model...
BODY = (8, 47, 92, 88, 13)  # left, top, right, bottom, corner radius
PAD = (27, 67.5, 11, 4)  # center, arm length, half the arm's thickness
BUTTONS = [(67, 73, 6), (80, 62.5, 6)]
PILLS = [(43.5, 71, 48.5, 74.5, 1.7), (52, 71, 57, 74.5, 1.7)]
# ...wearing a chef's hat: puffs, and the block that joins them to the band
PUFFS = [(36.5, 23, 9.5), (50, 18, 11.5), (63.5, 23, 9.5)]
CROWN = (35.5, 20, 64.5, 34, 2)
BAND = (35.5, 36.5, 64.5, 43.5, 2)


def pad_outline():
    cx, cy, arm, half = PAD
    return [
        (cx + x, cy + y)
        for x, y in [
            (-half, -arm), (half, -arm), (half, -half), (arm, -half),
            (arm, half), (half, half), (half, arm), (-half, arm),
            (-half, half), (-arm, half), (-arm, -half), (-half, -half),
        ]
    ]


def icon(size):
    big = 2048 if size < 512 else size * 4
    unit = big / 100
    column = Image.new("RGB", (1, big))
    for y in range(big):
        t = y / (big - 1)
        column.putpixel(
            (0, y), tuple(round(a + (b - a) * t) for a, b in zip(TOP, BOTTOM))
        )
    image = column.resize((big, big)).convert("RGBA")
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, big - 1, big - 1), radius=big * 0.22, fill=255
    )
    image.putalpha(mask)

    # white shapes; the controls are cut out so that the background shows
    glyph = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(glyph)

    def slab(rect, fill):
        left, top, right, bottom, radius = [v * unit for v in rect]
        draw.rounded_rectangle((left, top, right, bottom), radius, fill)

    def disc(circle, fill):
        x, y, r = [v * unit for v in circle]
        draw.ellipse((x - r, y - r, x + r, y + r), fill)

    for rect in (BODY, CROWN, BAND):
        slab(rect, 255)
    for puff in PUFFS:
        disc(puff, 255)
    draw.polygon([(x * unit, y * unit) for x, y in pad_outline()], fill=0)
    for button in BUTTONS:
        disc(button, 0)
    if size > 32:  # just a smudge in small icons
        for pill in PILLS:
            slab(pill, 0)
    image.paste((255, 255, 255, 255), (0, 0), glyph)
    return image.resize((size, size), Image.LANCZOS)


# The word, as strokes: (paths relative to the letter's corner, advance)
LETTERS = {
    "k": (["M0 60V-28", "M34 2L2 34", "M14 24L38 60"], 56),
    "i": (["M0 60V2", "M0 -22V-21"], 24),
    "t": (["M10 -18V44A16 16 0 0 0 32 57", "M-4 2H30"], 48),
    "c": (["M48 13A26 28 0 1 0 48 47"], 66),
    "h": (["M0 60V-28", "M0 24C4 -4 42 -6 42 24V60"], 62),
    "e": (["M1 29H52C50 -10 0 -8 0 30C0 62 36 68 50 47"], 72),
    "n": (["M0 60V2", "M0 24C4 -4 42 -6 42 24V60"], 42),
}


def number(n):
    return f"{n:.2f}".rstrip("0").rstrip(".")


def logo(contour):
    scale, dy = 1.4, 6

    def at(x, y):
        return f"{number(x * scale)} {number(y * scale + dy)}"

    def slab(left, top, right, bottom, r):
        arc = f"A{number(r * scale)} {number(r * scale)} 0 0 1 "
        return (
            f"M{at(left + r, top)}L{at(right - r, top)}{arc}{at(right, top + r)}"
            f"L{at(right, bottom - r)}{arc}{at(right - r, bottom)}"
            f"L{at(left + r, bottom)}{arc}{at(left, bottom - r)}"
            f"L{at(left, top + r)}{arc}{at(left + r, top)}Z"
        )

    def disc(x, y, r):
        arc = f"A{number(r * scale)} {number(r * scale)} 0 1 1 "
        return f"M{at(x - r, y)}{arc}{at(x + r, y)}{arc}{at(x - r, y)}Z"

    holes = [
        "M" + "L".join(at(x, y) for x, y in pad_outline()) + "Z",
        *[disc(*button) for button in BUTTONS],
        *[slab(*pill) for pill in PILLS],
    ]
    pad = [slab(*BODY), *holes]
    hat = [disc(*puff) for puff in PUFFS] + [slab(*CROWN)]
    if contour:
        style = 'fill="none" stroke="#fff" stroke-width="2"'
        body = [f'<path {style} d="{d}"/>' for d in [*pad, *hat[:3], slab(*BAND)]]
    else:
        body = [f'<path fill="#fff" fill-rule="evenodd" d="{"".join(pad)}"/>']
        body += [f'<path fill="#fff" d="{d}"/>' for d in [*hat, slab(*BAND)]]
    x = 162
    width = 4 if contour else 13
    for letter in "kitchen":
        strokes, advance = LETTERS[letter]
        for d in strokes:
            body.append(
                f'<path transform="translate({x} 62)" fill="none" stroke="#fff" '
                f'stroke-width="{width}" stroke-linecap="round" d="{d}"/>'
            )
        x += advance
    size = f"{x + 10}"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="148" '
        f'viewBox="0 0 {size} 148">\n' + "\n".join(body) + "\n</svg>\n"
    )


def save(image, *path):
    target = os.path.join(*path)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    image.save(target)


def main():
    for size in (16, 32, 48, 64, 128, 256, 512, 1024):
        save(icon(size), OUT, f"icon{size}.png")
    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    icons = [icon(size) for size in sizes]
    icons[-1].save(
        os.path.join(OUT, "itch.ico"),
        sizes=[(size, size) for size in sizes],
        append_images=icons[:-1],
    )
    save(icon(256), IMAGES, "tray", "kitchen.png")
    save(icon(32), IMAGES, "window", "kitchen", "icon-32.png")
    save(icon(128), IMAGES, "window", "kitchen", "icon.png")
    save(icon(512), IMAGES, "window", "kitchen", "icon-macos.png")
    for name, contour in (("kitchen", False), ("kitchen-contour", True)):
        path = os.path.join(IMAGES, "logos", f"{name}.svg")
        with open(path, "w", encoding="utf-8", newline="\n") as file:
            file.write(logo(contour))


main()
