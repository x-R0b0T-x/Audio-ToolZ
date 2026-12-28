"""
Build photorealistic 9-slice frame bezels, Metallic bolted title plaque,
and theme-native G/D channel switch checkboxes for Metallic, Dream, Candy, and Matrix.

Pure Python + Pillow (no numpy dependency).
Zero em-dash (U+2014).
"""

from pathlib import Path
import math
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ART_DIR = Path(
    r"C:\Users\Administrateur\.gemini\antigravity\brain\eb5a3498-449e-4477-af22-7ac1f377d7f4"
)
UP_DIR = ART_DIR / ".user_uploaded"
METALLIC_REF = UP_DIR / "media_1798243398390_5315b6cf.jpg"
DREAM_REF = UP_DIR / "media_1798243398382_3bde45f1.jpg"
CANDY_REF = UP_DIR / "media_1798243398378_06b6f224.webp"

OUT_ROOT = Path(r"C:\Users\Administrateur\Desktop\Audio-ToolZ-release-wt\src\assets\themes")
OUT_ROOT.mkdir(parents=True, exist_ok=True)


def draw_hollow_rounded_mask(size: int, pad: int, outer_r: int, inner_r: int) -> Image.Image:
    ss = 2
    m = Image.new("L", (size * ss, size * ss), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle((0, 0, size * ss - 1, size * ss - 1), radius=outer_r * ss, fill=255)
    d.rounded_rectangle(
        (pad * ss, pad * ss, (size - pad) * ss - 1, (size - pad) * ss - 1),
        radius=inner_r * ss,
        fill=0,
    )
    return m.resize((size, size), Image.Resampling.LANCZOS)


def draw_corner_bolt(draw: ImageDraw.ImageDraw, cx: int, cy: int, r: int, style: str) -> None:
    if style == "metal":
        draw.ellipse((cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2), fill=(36, 42, 50, 230))
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(168, 178, 190, 255), outline=(60, 68, 78, 255), width=2)
        draw.ellipse((cx - r + 2, cy - r + 2, cx + r - 3, cy + r - 3), fill=(198, 206, 216, 210))
        draw.line((cx - r + 4, cy + r - 4, cx + r - 4, cy - r + 4), fill=(50, 58, 68, 255), width=3)
    elif style == "bubble":
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(255, 255, 255, 165), outline=(255, 150, 210, 200), width=2)
        draw.ellipse((cx - r + 3, cy - r + 2, cx, cy - 1), fill=(255, 255, 255, 235))
    elif style == "crystal":
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(235, 246, 255, 190), outline=(92, 168, 232, 180), width=2)
        draw.ellipse((cx - r + 3, cy - r + 2, cx, cy), fill=(255, 255, 255, 230))
    elif style == "matrix":
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(8, 24, 14, 255), outline=(0, 180, 52, 220), width=2)
        draw.ellipse((cx - 3, cy - 3, cx + 3, cy + 3), fill=(0, 255, 65, 200))


def build_metallic_kit() -> tuple[Image.Image, Image.Image, Image.Image, Image.Image]:
    tdir = OUT_ROOT / "metallic"
    tdir.mkdir(parents=True, exist_ok=True)
    # 1. 9-slice brushed aluminum frame bezel using real brushed-aluminum.png
    al_path = tdir / "brushed-aluminum.png"
    if al_path.exists():
        tex = Image.open(al_path).convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
    else:
        tex = Image.new("RGB", (512, 512), (168, 176, 186))
    tex = ImageEnhance.Contrast(tex).enhance(1.12)
    tex = ImageEnhance.Brightness(tex).enhance(0.96)
    rgba = tex.convert("RGBA")
    d = ImageDraw.Draw(rgba)
    pad = 58
    # Outer crisp steel bevel + machined groove + inner cyan-tinted recessed shadow
    d.rounded_rectangle((0, 0, 511, 511), radius=14, outline=(36, 44, 54, 255), width=6)
    d.rounded_rectangle((4, 4, 507, 507), radius=11, outline=(232, 240, 248, 220), width=3)
    d.rounded_rectangle((12, 12, 499, 499), radius=8, outline=(72, 82, 94, 160), width=2)
    d.rounded_rectangle((pad - 8, pad - 8, 511 - pad + 8, 511 - pad + 8), radius=10, outline=(228, 236, 244, 190), width=2)
    d.rounded_rectangle((pad - 5, pad - 5, 511 - pad + 5, 511 - pad + 5), radius=8, outline=(38, 200, 255, 110), width=2)
    d.rounded_rectangle((pad - 2, pad - 2, 511 - pad + 2, 511 - pad + 2), radius=6, outline=(18, 24, 32, 245), width=4)
    for (cx, cy) in [(26, 26), (485, 26), (26, 485), (485, 485)]:
        draw_corner_bolt(d, cx, cy, 11, "metal")
    mask = draw_hollow_rounded_mask(512, pad, 14, 6)
    rgba.putalpha(mask)
    rgba.save(tdir / "frame-bezel-9slice.png")

    # 2. Bolted brushed-aluminum title plaque (352x76, clean interior for live Audio ToolZ)
    plaque_base = tex.crop((40, 80, 392, 156)).resize((352, 76), Image.Resampling.LANCZOS)
    plaque_base = ImageEnhance.Brightness(plaque_base).enhance(0.92)
    plaque_base = ImageEnhance.Contrast(plaque_base).enhance(1.18)
    plaque = plaque_base.convert("RGBA")
    sheen = Image.new("RGBA", (352, 76), (0, 0, 0, 0))
    ds = ImageDraw.Draw(sheen)
    for y in range(76):
        alpha = int(34 * math.sin(math.pi * y / 75.0))
        ds.line((4, y, 347, y), fill=(255, 255, 255, alpha))
    plaque = Image.alpha_composite(plaque, sheen)
    dp = ImageDraw.Draw(plaque)
    dp.rounded_rectangle((0, 0, 351, 75), radius=8, outline=(32, 40, 48, 255), width=3)
    dp.rounded_rectangle((3, 3, 348, 72), radius=6, outline=(240, 246, 252, 220), width=2)
    dp.line((10, 72, 341, 72), fill=(38, 200, 255, 165), width=2)
    for (cx, cy) in [(18, 18), (333, 18), (18, 57), (333, 57)]:
        draw_corner_bolt(dp, cx, cy, 7, "metal")
    pmask = Image.new("L", (352, 76), 0)
    ImageDraw.Draw(pmask).rounded_rectangle((0, 0, 351, 75), radius=8, fill=255)
    plaque.putalpha(pmask)
    plaque.save(tdir / "title-plaque-bezel.png")

    # 3. G/D machined aluminum toggle switches (OFF / ON cyan LED)
    def mk_cb(on: bool) -> Image.Image:
        cb = tex.crop((20, 20, 116, 116)).resize((48, 48), Image.Resampling.LANCZOS).convert("RGBA")
        dc = ImageDraw.Draw(cb)
        dc.rounded_rectangle((0, 0, 47, 47), radius=5, outline=(32, 40, 50, 255), width=3)
        dc.rounded_rectangle((2, 2, 45, 45), radius=4, outline=(232, 240, 248, 210), width=1)
        dc.rounded_rectangle((9, 18, 38, 39), radius=3, fill=(22, 28, 36, 255), outline=(72, 82, 96, 255), width=1)
        if on:
            dc.rounded_rectangle((12, 27, 35, 36), radius=2, fill=(176, 188, 202, 255), outline=(38, 48, 60, 255), width=1)
            glow = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
            ImageDraw.Draw(glow).ellipse((11, 1, 37, 23), fill=(38, 200, 255, 165))
            glow = glow.filter(ImageFilter.GaussianBlur(4))
            cb = Image.alpha_composite(cb, glow)
            d2 = ImageDraw.Draw(cb)
            d2.ellipse((18, 5, 30, 17), fill=(38, 200, 255, 255), outline=(14, 52, 74, 255), width=1)
            d2.ellipse((21, 7, 27, 13), fill=(228, 250, 255, 255))
        else:
            dc.rounded_rectangle((12, 20, 35, 29), radius=2, fill=(92, 102, 114, 255), outline=(28, 34, 42, 255), width=1)
            dc.ellipse((18, 5, 30, 17), fill=(28, 36, 44, 255), outline=(12, 16, 20, 255), width=1)
        return cb

    cb_off = mk_cb(False)
    cb_on = mk_cb(True)
    cb_off.save(tdir / "checkbox-off.png")
    cb_on.save(tdir / "checkbox-on.png")
    return rgba, plaque, cb_off, cb_on


def build_dream_kit() -> tuple[Image.Image, Image.Image, Image.Image]:
    tdir = OUT_ROOT / "dream"
    tdir.mkdir(parents=True, exist_ok=True)
    pad = 54
    frame = Image.new("RGBA", (512, 512), (224, 240, 255, 212))
    px = frame.load()
    for y in range(512):
        t = y / 511.0
        for x in range(512):
            u = x / 511.0
            # Soft pearlescent sky glass gradient
            r = int(244 - 28 * t + 10 * math.sin(u * math.pi))
            g = int(250 - 20 * t + 6 * math.sin(u * math.pi))
            b = int(255 - 8 * t)
            a = int(198 + 38 * (1.0 - t))
            px[x, y] = (min(255, r), min(255, g), min(255, b), min(255, a))
    d = ImageDraw.Draw(frame)
    d.rounded_rectangle((0, 0, 511, 511), radius=34, outline=(126, 184, 238, 220), width=4)
    d.rounded_rectangle((4, 4, 507, 507), radius=30, outline=(255, 255, 255, 245), width=4)
    d.rounded_rectangle((pad - 5, pad - 5, 511 - pad + 5, 511 - pad + 5), radius=24, outline=(255, 255, 255, 235), width=3)
    d.rounded_rectangle((pad - 2, pad - 2, 511 - pad + 2, 511 - pad + 2), radius=22, outline=(96, 166, 232, 185), width=2)
    for (cx, cy) in [(24, 24), (487, 24), (24, 487), (487, 487)]:
        draw_corner_bolt(d, cx, cy, 8, "crystal")
    frame.putalpha(draw_hollow_rounded_mask(512, pad, 34, 22))
    frame.save(tdir / "frame-bezel-9slice.png")

    def mk_cb(on: bool) -> Image.Image:
        cb = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
        d = ImageDraw.Draw(cb)
        d.rounded_rectangle((2, 2, 45, 45), radius=12, fill=(238, 248, 255, 230), outline=(104, 168, 230, 230), width=2)
        d.rounded_rectangle((4, 4, 43, 43), radius=10, outline=(255, 255, 255, 240), width=2)
        if on:
            d.ellipse((11, 11, 37, 37), fill=(43, 144, 232, 245), outline=(255, 255, 255, 245), width=2)
            d.ellipse((16, 14, 26, 22), fill=(224, 244, 255, 240))
        else:
            d.ellipse((13, 13, 35, 35), fill=(196, 220, 242, 190), outline=(142, 188, 228, 210), width=1)
        return cb

    cb_off, cb_on = mk_cb(False), mk_cb(True)
    cb_off.save(tdir / "checkbox-off.png")
    cb_on.save(tdir / "checkbox-on.png")
    return frame, cb_off, cb_on


def build_candy_kit() -> tuple[Image.Image, Image.Image, Image.Image]:
    tdir = OUT_ROOT / "candy"
    tdir.mkdir(parents=True, exist_ok=True)
    pad = 54
    frame = Image.new("RGBA", (512, 512), (255, 240, 250, 215))
    px = frame.load()
    for y in range(512):
        t = y / 511.0
        for x in range(512):
            u = x / 511.0
            # Iridescent MSN-2006 pastel soap-bubble pearl gradient (pink -> lilac -> aqua)
            wave = 0.5 + 0.5 * math.sin((u * 1.4 + t * 0.9) * math.pi)
            r = int(255 - 28 * (1.0 - wave))
            g = int(214 + 34 * (1.0 - wave))
            b = int(244 + 11 * wave)
            a = int(202 + 34 * math.sin((u + t) * 0.5 * math.pi))
            px[x, y] = (min(255, r), min(255, g), min(255, b), min(255, a))
    d = ImageDraw.Draw(frame)
    d.rounded_rectangle((0, 0, 511, 511), radius=38, outline=(255, 148, 212, 220), width=4)
    d.rounded_rectangle((4, 4, 507, 507), radius=34, outline=(255, 255, 255, 250), width=5)
    d.rounded_rectangle((pad - 6, pad - 6, 511 - pad + 6, 511 - pad + 6), radius=26, outline=(120, 220, 255, 195), width=3)
    d.rounded_rectangle((pad - 2, pad - 2, 511 - pad + 2, 511 - pad + 2), radius=24, outline=(255, 255, 255, 245), width=3)
    for (cx, cy) in [(25, 25), (486, 25), (25, 486), (486, 486)]:
        draw_corner_bolt(d, cx, cy, 10, "bubble")
    frame.putalpha(draw_hollow_rounded_mask(512, pad, 38, 24))
    frame.save(tdir / "frame-bezel-9slice.png")

    def mk_cb(on: bool) -> Image.Image:
        cb = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
        d = ImageDraw.Draw(cb)
        d.rounded_rectangle((2, 2, 45, 45), radius=14, fill=(255, 244, 252, 232), outline=(255, 128, 198, 225), width=2)
        d.rounded_rectangle((4, 4, 43, 43), radius=12, outline=(255, 255, 255, 250), width=2)
        if on:
            d.ellipse((10, 10, 38, 38), fill=(255, 95, 178, 248), outline=(255, 255, 255, 250), width=2)
            d.ellipse((15, 13, 25, 21), fill=(255, 240, 250, 245))
        else:
            d.ellipse((13, 13, 35, 35), fill=(238, 214, 236, 195), outline=(212, 168, 206, 210), width=1)
        return cb

    cb_off, cb_on = mk_cb(False), mk_cb(True)
    cb_off.save(tdir / "checkbox-off.png")
    cb_on.save(tdir / "checkbox-on.png")
    return frame, cb_off, cb_on


def build_matrix_kit() -> tuple[Image.Image, Image.Image, Image.Image]:
    tdir = OUT_ROOT / "matrix"
    tdir.mkdir(parents=True, exist_ok=True)
    pad = 50
    bg_path = tdir / "crt-chassis-bg.png"
    if bg_path.exists():
        tex = Image.open(bg_path).convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
        tex = ImageEnhance.Brightness(tex).enhance(0.85)
    else:
        tex = Image.new("RGB", (512, 512), (4, 14, 8))
    frame = tex.convert("RGBA")
    d = ImageDraw.Draw(frame)
    # Rounded matte obsidian CRT bezel (zero sharp square corners!)
    d.rounded_rectangle((0, 0, 511, 511), radius=26, outline=(0, 168, 45, 220), width=3)
    d.rounded_rectangle((4, 4, 507, 507), radius=23, outline=(18, 52, 28, 230), width=3)
    d.rounded_rectangle((pad - 6, pad - 6, 511 - pad + 6, 511 - pad + 6), radius=18, outline=(0, 255, 65, 165), width=2)
    d.rounded_rectangle((pad - 2, pad - 2, 511 - pad + 2, 511 - pad + 2), radius=16, outline=(2, 10, 5, 245), width=3)
    for (cx, cy) in [(24, 24), (487, 24), (24, 487), (487, 487)]:
        draw_corner_bolt(d, cx, cy, 8, "matrix")
    frame.putalpha(draw_hollow_rounded_mask(512, pad, 26, 16))
    frame.save(tdir / "frame-bezel-9slice.png")

    def mk_cb(on: bool) -> Image.Image:
        cb = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
        d = ImageDraw.Draw(cb)
        d.rounded_rectangle((2, 2, 45, 45), radius=10, fill=(4, 18, 9, 245), outline=(0, 168, 45, 235), width=2)
        if on:
            glow = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
            ImageDraw.Draw(glow).ellipse((9, 9, 39, 39), fill=(0, 255, 65, 160))
            glow = glow.filter(ImageFilter.GaussianBlur(4))
            cb = Image.alpha_composite(cb, glow)
            d2 = ImageDraw.Draw(cb)
            d2.ellipse((13, 13, 35, 35), fill=(0, 255, 65, 255), outline=(228, 255, 236, 255), width=1)
        else:
            d.ellipse((14, 14, 34, 34), fill=(6, 28, 13, 255), outline=(0, 110, 32, 200), width=1)
        return cb

    cb_off, cb_on = mk_cb(False), mk_cb(True)
    cb_off.save(tdir / "checkbox-off.png")
    cb_on.save(tdir / "checkbox-on.png")
    return frame, cb_off, cb_on


def main() -> None:
    mt_f, mt_p, mt_off, mt_on = build_metallic_kit()
    dr_f, dr_off, dr_on = build_dream_kit()
    cd_f, cd_off, cd_on = build_candy_kit()
    mx_f, mx_off, mx_on = build_matrix_kit()

    sheet = Image.new("RGBA", (1180, 560), (24, 28, 36, 255))
    d = ImageDraw.Draw(sheet)
    for y in range(0, 560, 24):
        for x in range(0, 1180, 24):
            if ((x // 24) + (y // 24)) % 2 == 0:
                d.rectangle((x, y, x + 23, y + 23), fill=(36, 42, 52, 255))

    d.text((20, 12), "All 4 Non-Foundry PNG Asset Kits (9-Slice Bezels + Switches + Metallic Plaque)", fill=(235, 242, 255, 255))
    cols = [
        ("METALLIC", mt_f, mt_off, mt_on),
        ("DREAM", dr_f, dr_off, dr_on),
        ("CANDY", cd_f, cd_off, cd_on),
        ("MATRIX", mx_f, mx_off, mx_on),
    ]
    for i, (label, fr, off, on) in enumerate(cols):
        x = 20 + i * 288
        d.text((x, 42), label, fill=(235, 242, 255, 255))
        sheet.alpha_composite(fr.resize((240, 240), Image.Resampling.LANCZOS), (x, 66))
        sheet.alpha_composite(off.resize((56, 56), Image.Resampling.NEAREST), (x + 28, 324))
        sheet.alpha_composite(on.resize((56, 56), Image.Resampling.NEAREST), (x + 112, 324))
        d.text((x + 42, 386), "OFF", fill=(190, 200, 215, 255))
        d.text((x + 130, 386), "ON", fill=(255, 255, 255, 255))

    d.text((20, 424), "Metallic bolted Audio ToolZ plaque (clean interior, no v2.1):", fill=(210, 232, 255, 255))
    sheet.alpha_composite(mt_p, (20, 448))

    out_sheet = ART_DIR / "all_themes_png_kits_sheet.png"
    sheet.convert("RGB").save(out_sheet)
    print(f"OK: built PNG kits for Metallic, Dream, Candy, Matrix -> {out_sheet}")


if __name__ == "__main__":
    main()
