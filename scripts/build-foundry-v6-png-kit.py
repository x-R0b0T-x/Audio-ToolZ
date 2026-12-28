"""
Build the complete photorealistic Foundry v6 PNG asset kit from generated
master textures and direct extractions of the approved mock-up.

Outputs into src/assets/themes/foundry/:
  - frame-bezel-9slice.png      (512x512 RGBA, hollow alpha center, corner hex bolts)
  - plexiglass-cracked-overlay.png (768x512 RGBA, delicate cracks + diagonal reflection + smoke)
  - armor-steel-seamless.png    (640x640 RGB, weathered oxidized cast iron with subtle rust)
  - furnace-sill-grate.png      (1024x112 RGBA, seamless blazing grate + molten glow fade)
  - vent-grate-glow.png         (240x52 RGBA, extracted mock-up glowing vent grate)
  - title-plaque-bezel.png      (352x76 RGBA, extracted mock-up 4-screw plaque, clean interior)
  - checkbox-off.png            (48x48 RGBA, forged iron switch OFF)
  - checkbox-on.png             (48x48 RGBA, forged iron switch ON with orange pilot dot)

Pure Python + Pillow (no numpy dependency).
Zero em-dash (U+2014).
"""

from pathlib import Path
import math
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

ART_DIR = Path(
    r"C:\Users\Administrateur\.gemini\antigravity\brain\eb5a3498-449e-4477-af22-7ac1f377d7f4"
)
MOCKUP = ART_DIR / ".user_uploaded" / "media_1798242213012_48d3b5e9.jpg"
BEZEL_SRC = ART_DIR / "forged_iron_bezel_9slice_1798242361569.jpg"
PLEXI_SRC = ART_DIR / "plexiglass_overlay_1798242359236.jpg"
STEEL_SRC = ART_DIR / "dark_forged_steel_texture_1798240378868.jpg"
FURNACE_SRC = ART_DIR / "foundry_furnace_underglow_1798242362473.jpg"

OUT_DIR = Path(
    r"C:\Users\Administrateur\Desktop\Audio-ToolZ-release-wt\src\assets\themes\foundry"
)
OUT_DIR.mkdir(parents=True, exist_ok=True)


def build_frame_bezel_9slice() -> Image.Image:
    im = Image.open(BEZEL_SRC).convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
    px = im.load()
    # Programmatically find inner pure-black hollow bounds by scanning central row & column
    mid = 256
    def is_black(rgb):
        return rgb[0] < 10 and rgb[1] < 10 and rgb[2] < 10

    x0 = mid
    while x0 > 0 and is_black(px[x0, mid]):
        x0 -= 1
    x1 = mid
    while x1 < 511 and is_black(px[x1, mid]):
        x1 += 1
    y0 = mid
    while y0 > 0 and is_black(px[mid, y0]):
        y0 -= 1
    y1 = mid
    while y1 < 511 and is_black(px[mid, y1]):
        y1 += 1

    # Add tiny safety inset (2px inside black opening) so we keep the crisp inner shadow lip
    pad = 2
    ix0, iy0, ix1, iy1 = x0 + pad, y0 + pad, x1 - pad, y1 - pad
    print(f"bezel inner opening detected: ({x0},{y0})..({x1},{y1}), cutout=({ix0},{iy0})..({ix1},{iy1})")

    alpha = Image.new("L", (512, 512), 255)
    d = ImageDraw.Draw(alpha)
    d.rectangle((ix0, iy0, ix1, iy1), fill=0)
    alpha = alpha.filter(ImageFilter.GaussianBlur(0.8))
    # Keep outer frame 100% opaque
    apx = alpha.load()
    for y in range(512):
        for x in range(512):
            if x < ix0 - 2 or x > ix1 + 2 or y < iy0 - 2 or y > iy1 + 2:
                apx[x, y] = 255

    rgba = im.convert("RGBA")
    rgba.putalpha(alpha)
    # Slightly boost contrast & subtle warm iron feel so bolts and bevels pop crisply
    out = rgba
    out.save(OUT_DIR / "frame-bezel-9slice.png")
    return out


def build_plexiglass_cracked_overlay() -> Image.Image:
    im = Image.open(PLEXI_SRC).convert("RGB")
    # Crop 16px inside outer perimeter to remove the faint 1-2px worn white border scuff
    w, h = im.size
    cropped = im.crop((18, 18, w - 18, h - 18))
    # Preserve top-left and bottom-right corner cracks nicely while scaling to 768x512
    resized = cropped.resize((768, 512), Image.Resampling.LANCZOS)
    resized = ImageEnhance.Contrast(resized).enhance(1.12)
    px = resized.load()
    rgba = Image.new("RGBA", (768, 512))
    out_px = rgba.load()

    for y in range(512):
        # Normalized edge distance for subtle smoky warm vignette
        ny = (y / 511.0) * 2.0 - 1.0
        for x in range(768):
            nx = (x / 767.0) * 2.0 - 1.0
            r, g, b = px[x, y]
            lum = 0.299 * r + 0.587 * g + 0.114 * b

            # Diagonal reflection streak intensity comes smoothly from source luminance
            if lum > 42:
                # Crisp bright hairline cracks stay sharply visible
                a = min(245, int(165 + (lum - 42) * 1.15))
                cr = min(255, int(r * 1.12 + 28))
                cg = min(255, int(g * 1.08 + 20))
                cb = min(255, int(b * 1.02 + 10))
            elif lum > 6:
                # Subtle hazy diagonal reflection sheen & fine scuffs (clearly readable like mock-up glass)
                a = min(92, int((lum - 6) * 2.35))
                cr = min(255, int(r + 42))
                cg = min(255, int(g + 32))
                cb = min(255, int(b + 20))
            else:
                # Near-black interior: subtle warm smoked acrylic corner tint only
                dist = math.sqrt(nx * nx + ny * ny)
                edge = max(0.0, min(1.0, (dist - 0.50) / 0.85))
                a = int(edge * 42)
                cr, cg, cb = 72, 40, 18

            # Diagonal soft reflection band mirroring the mock-up glass streak
            diag = abs((nx * 0.72) + (ny * 0.69) + 0.08)
            if diag < 0.42:
                sheen = (1.0 - (diag / 0.42)) ** 2.2
                sa = int(sheen * 34)
                if sa > a:
                    a = sa
                    cr = int(cr * 0.35 + 210 * 0.65)
                    cg = int(cg * 0.35 + 190 * 0.65)
                    cb = int(cb * 0.35 + 165 * 0.65)

            # Extra faint warm amber heat smoke along bottom edge (like mock-up glass)
            if y > 395:
                bt = (y - 395) / 116.0
                a = max(a, int(bt * bt * 62))
                cr = int(cr * 0.55 + 168 * 0.45)
                cg = int(cg * 0.55 + 72 * 0.45)
                cb = int(cb * 0.55 + 20 * 0.45)

            out_px[x, y] = (cr, cg, cb, max(0, min(255, a)))

    rgba.save(OUT_DIR / "plexiglass-cracked-overlay.png")
    return rgba


def build_armor_steel_seamless() -> Image.Image:
    im = Image.open(STEEL_SRC).convert("RGB").resize((640, 640), Image.Resampling.LANCZOS)
    # Enhance tactile forged grain & subtle warm burnt-umber rust undertone
    im = ImageEnhance.Contrast(im).enhance(1.18)
    im = ImageEnhance.Brightness(im).enhance(0.92)
    px = im.load()
    # Deterministic organic subtle rust mottling (zero repeating pattern)
    for y in range(640):
        vy = y * (2.0 * math.pi / 640.0)
        for x in range(640):
            vx = x * (2.0 * math.pi / 640.0)
            # Periodic trigonometric mottling so texture stays 100% seamless
            n = (
                math.sin(vx * 2.0 + 0.7) * math.cos(vy * 3.0 - 0.4)
                + 0.6 * math.sin(vx * 5.0 - vy * 2.0 + 1.3)
                + 0.35 * math.cos(vx * 3.0 + vy * 5.0 - 1.1)
            )
            rust = max(0.0, (n - 0.35) * 0.22)
            r, g, b = px[x, y]
            nr = int(r * (1.0 - rust) + min(255, r * 1.45 + 34) * rust)
            ng = int(g * (1.0 - rust) + min(255, g * 1.05 + 12) * rust)
            nb = int(b * (1.0 - rust) + min(255, b * 0.72 + 2) * rust)
            px[x, y] = (max(0, min(255, nr)), max(0, min(255, ng)), max(0, min(255, nb)))
    im.save(OUT_DIR / "armor-steel-seamless.png")
    return im


def build_furnace_sill_grate() -> Image.Image:
    im = Image.open(FURNACE_SRC).convert("RGB")
    w, h = im.size
    # Crop bottom glowing furnace + steel grate underside (avoid pure black top half)
    strip = im.crop((int(w * 0.08), int(h * 0.68), int(w * 0.92), h))
    sw, sh = strip.size
    # Make horizontally seamless with offset + cosine-squared wrap
    shifted = ImageChops.offset(strip, sw // 2, 0)
    mask = Image.new("L", (sw, sh))
    mpx = mask.load()
    for x in range(sw):
        u = x / max(1, sw - 1)
        val = int(255 * (math.sin(math.pi * u) ** 2))
        for y in range(sh):
            mpx[x, y] = val
    seamless = Image.composite(shifted, strip, mask)
    out_w, out_h = 1024, 112
    resized = seamless.resize((out_w, out_h), Image.Resampling.LANCZOS)
    resized = ImageEnhance.Contrast(resized).enhance(1.12)
    rgba = resized.convert("RGBA")
    apx = rgba.load()
    for y in range(out_h):
        # Soft fade at very top, solid bright furnace fire along bottom edge
        if y < 14:
            a_row = 0
        elif y < 56:
            t = (y - 14) / 42.0
            a_row = int(255 * (t ** 1.45))
        else:
            a_row = 255
        for x in range(out_w):
            r, g, b, _ = apx[x, y]
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            ea = int(a_row * min(1.0, (lum / 85.0) ** 0.55))
            apx[x, y] = (r, g, b, max(0, min(255, ea)))
    rgba.save(OUT_DIR / "furnace-sill-grate.png")
    return rgba


def build_vent_grate_glow(mock: Image.Image) -> Image.Image:
    # Exact mock-up bottom-left glowing vent grate (116, 666, 354, 710)
    crop = mock.crop((116, 666, 354, 710)).convert("RGB")
    up = crop.resize((240, 52), Image.Resampling.LANCZOS)
    up = up.filter(ImageFilter.UnsharpMask(radius=0.8, percent=105, threshold=2))
    # Soft feather mask on outer edges
    mask = Image.new("L", (240, 52), 255)
    mpx = mask.load()
    for y in range(52):
        fy = min(1.0, y / 6.0, (51 - y) / 5.0)
        for x in range(240):
            fx = min(1.0, x / 10.0, (239 - x) / 10.0)
            mpx[x, y] = int(255 * max(0.0, min(1.0, fx * fy)))
    rgba = up.convert("RGBA")
    rgba.putalpha(mask)
    rgba.save(OUT_DIR / "vent-grate-glow.png")
    return rgba


def build_title_plaque_bezel(mock: Image.Image, armor: Image.Image) -> Image.Image:
    # Extract exact 4-screw bolted top center plaque (502, 0, 842, 76)
    crop = mock.crop((502, 0, 842, 76)).convert("RGB")
    w, h = crop.size
    # Use genuine seamless weathered armor steel as a continuous inner plate (zero patch seam!)
    inner_tex = armor.crop((40, 120, 40 + w, 120 + h)).resize((w, h), Image.Resampling.LANCZOS)
    inner_tex = ImageEnhance.Brightness(inner_tex).enhance(1.18)
    inner_tex = ImageEnhance.Contrast(inner_tex).enhance(1.10)
    # Feather mask covering ONLY the lettering region between the 4 corner screws
    pmask = Image.new("L", (w, h), 0)
    dp = ImageDraw.Draw(pmask)
    dp.rectangle((46, 10, w - 46, h - 10), fill=255)
    pmask = pmask.filter(ImageFilter.GaussianBlur(6))
    blended = Image.composite(inner_tex, crop, pmask)

    # Upscale gently to crisp 352x76 with clean beveled side trim
    out = blended.resize((352, 76), Image.Resampling.LANCZOS)
    mask = Image.new("L", (352, 76), 255)
    d = ImageDraw.Draw(mask)
    d.rectangle((0, 0, 6, 75), fill=0)
    d.rectangle((345, 0, 351, 75), fill=0)
    mask = mask.filter(ImageFilter.GaussianBlur(0.8))
    rgba = out.convert("RGBA")
    rgba.putalpha(mask)
    rgba.save(OUT_DIR / "title-plaque-bezel.png")
    return rgba


def build_channel_checkboxes(mock: Image.Image) -> tuple[Image.Image, Image.Image]:
    # Extract weathered riveted plate switch bases from Room (off) & Hall (on)
    raw_off = mock.crop((68, 560, 118, 636)).convert("RGB")
    raw_on = mock.crop((152, 560, 202, 636)).convert("RGB")

    def to_square_switch(raw: Image.Image, lit: bool) -> Image.Image:
        sq = raw.resize((48, 48), Image.Resampling.LANCZOS)
        sq = ImageEnhance.Contrast(sq).enhance(1.12)
        rgba = sq.convert("RGBA")
        # Add clean crisp 1px outer bevel
        d = ImageDraw.Draw(rgba)
        d.rounded_rectangle((0, 0, 47, 47), radius=4, outline=(8, 7, 6, 235), width=2)
        d.rounded_rectangle((2, 2, 45, 45), radius=3, outline=(120, 110, 96, 120), width=1)
        # Overlay glowing molten-orange pilot LED at top center when ON, dark unlit lens when OFF
        if lit:
            glow = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
            dg = ImageDraw.Draw(glow)
            dg.ellipse((12, 2, 36, 26), fill=(255, 110, 10, 120))
            glow = glow.filter(ImageFilter.GaussianBlur(4))
            rgba = Image.alpha_composite(rgba, glow)
            d2 = ImageDraw.Draw(rgba)
            d2.ellipse((18, 7, 30, 19), fill=(255, 140, 20, 255), outline=(40, 16, 4, 255), width=1)
            d2.ellipse((21, 9, 27, 15), fill=(255, 240, 190, 255))
        else:
            d2 = ImageDraw.Draw(rgba)
            d2.ellipse((18, 7, 30, 19), fill=(36, 24, 18, 255), outline=(10, 8, 7, 255), width=1)
        return rgba

    cb_off = to_square_switch(raw_off, lit=False)
    cb_on = to_square_switch(raw_on, lit=True)
    cb_off.save(OUT_DIR / "checkbox-off.png")
    cb_on.save(OUT_DIR / "checkbox-on.png")
    return cb_off, cb_on


def main() -> None:
    mock = Image.open(MOCKUP).convert("RGB")
    bezel = build_frame_bezel_9slice()
    plexi = build_plexiglass_cracked_overlay()
    armor = build_armor_steel_seamless()
    furnace = build_furnace_sill_grate()
    vent = build_vent_grate_glow(mock)
    plaque = build_title_plaque_bezel(mock, armor)
    cb_off, cb_on = build_channel_checkboxes(mock)

    # Save visual inspection sheet on dark slate checkerboard so transparency is obvious
    sheet = Image.new("RGBA", (1180, 680), (22, 24, 28, 255))
    d = ImageDraw.Draw(sheet)
    # Subtle grid behind transparent previews
    for y in range(0, 680, 24):
        for x in range(0, 1180, 24):
            if ((x // 24) + (y // 24)) % 2 == 0:
                d.rectangle((x, y, x + 23, y + 23), fill=(32, 35, 42, 255))

    d.text((20, 12), "Foundry v6 Photorealistic PNG Asset Kit", fill=(255, 168, 72, 255))
    d.text((20, 40), "frame-bezel-9slice.png", fill=(220, 224, 232, 255))
    sheet.alpha_composite(bezel.resize((240, 240), Image.Resampling.LANCZOS), (20, 62))

    d.text((290, 40), "plexiglass-cracked-overlay.png", fill=(220, 224, 232, 255))
    # Composite plexi over simulated dark orange waveform backdrop to verify readability
    bg_sim = Image.new("RGBA", (360, 240), (10, 8, 7, 255))
    dbg = ImageDraw.Draw(bg_sim)
    for bx in range(0, 360, 3):
        amp = int(30 + 38 * abs(math.sin(bx * 0.05)))
        dbg.line((bx, 68 - amp // 2, bx, 68 + amp // 2), fill=(255, 115, 24, 255), width=2)
        dbg.line((bx, 172 - amp // 2, bx, 172 + amp // 2), fill=(235, 168, 32, 255), width=2)
    bg_sim.alpha_composite(plexi.resize((360, 240), Image.Resampling.LANCZOS))
    sheet.alpha_composite(bg_sim, (290, 62))

    d.text((680, 40), "armor-steel-seamless.png", fill=(220, 224, 232, 255))
    sheet.paste(armor.resize((240, 240), Image.Resampling.LANCZOS), (680, 62))

    d.text((950, 40), "G/D checkboxes", fill=(220, 224, 232, 255))
    sheet.alpha_composite(cb_off.resize((72, 72), Image.Resampling.NEAREST), (950, 80))
    sheet.alpha_composite(cb_on.resize((72, 72), Image.Resampling.NEAREST), (1040, 80))
    d.text((968, 160), "OFF", fill=(180, 185, 195, 255))
    d.text((1062, 160), "ON", fill=(255, 150, 50, 255))

    d.text((20, 330), "title-plaque-bezel.png (clean interior for live Audio ToolZ text)", fill=(220, 224, 232, 255))
    sheet.alpha_composite(plaque, (20, 354))

    d.text((420, 330), "vent-grate-glow.png", fill=(220, 224, 232, 255))
    sheet.alpha_composite(vent.resize((300, 65), Image.Resampling.LANCZOS), (420, 358))

    d.text((20, 466), "furnace-sill-grate.png (seamless bottom furnace)", fill=(220, 224, 232, 255))
    sheet.alpha_composite(furnace.resize((1120, 122), Image.Resampling.LANCZOS), (20, 492))

    out_sheet = ART_DIR / "foundry_v6_png_assets_sheet.png"
    sheet.convert("RGB").save(out_sheet)
    print(f"OK: built all 8 Foundry v6 PNG assets -> {OUT_DIR}")
    print(f"OK: saved inspection sheet -> {out_sheet}")


if __name__ == "__main__":
    main()
