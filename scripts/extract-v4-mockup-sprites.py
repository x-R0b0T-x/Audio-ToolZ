"""
Extract photorealistic 3D console fader caps, Foundry worn cast-iron knobs,
and Foundry bottom molten furnace glow directly from the approved v4 mock-ups.

Pure Python + Pillow (no numpy dependency).
Zero em-dash (U+2014).
"""

from pathlib import Path
import math
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

ART_DIR = Path(
    r"C:\Users\Administrateur\.gemini\antigravity\brain\eb5a3498-449e-4477-af22-7ac1f377d7f4"
)
FOUNDRY_SRC = ART_DIR / ".user_uploaded" / "media_1798241048054_d397aec0.jpg"
METALLIC_SRC = ART_DIR / "audio_toolz_metallic_ui_1798239704006.jpg"

OUT_ROOT = Path(r"C:\Users\Administrateur\Desktop\Audio-ToolZ-release-wt\src\assets\themes")

CAP_W, CAP_H = 96, 176
CORNER_RADIUS = 7


def make_bevel_mask(w: int, h: int, radius: int) -> Image.Image:
    """Anti-aliased rounded rectangle mask rendered at 4x supersampling."""
    ss = 4
    big = Image.new("L", (w * ss, h * ss), 0)
    d = ImageDraw.Draw(big)
    d.rounded_rectangle(
        (0, 0, w * ss - 1, h * ss - 1),
        radius=radius * ss,
        fill=255,
    )
    mask = big.resize((w, h), Image.Resampling.LANCZOS)
    return mask.filter(ImageFilter.GaussianBlur(0.5))


def patch_top_slot_notch(cap: Image.Image) -> Image.Image:
    """Remove the narrow vertical slot notch at the very top center of the Foundry mock-up cap."""
    out = cap.copy()
    w, h = out.size
    px = out.load()
    # In the cropped Foundry left cap (1018, 282, 1051, 359), the slot notch occupies roughly top 6 rows in center x=10..23
    for y in range(min(7, h)):
        # Sample left and right clean metal shoulders on the same row
        left_samples = [px[x, y] for x in range(max(2, 4), max(3, 9))]
        right_samples = [px[x, y] for x in range(min(w - 9, 24), min(w - 2, 29))]
        if not left_samples or not right_samples:
            continue
        lr = sum(c[0] for c in left_samples) / len(left_samples)
        lg = sum(c[1] for c in left_samples) / len(left_samples)
        lb = sum(c[2] for c in left_samples) / len(left_samples)
        rr = sum(c[0] for c in right_samples) / len(right_samples)
        rg = sum(c[1] for c in right_samples) / len(right_samples)
        rb = sum(c[2] for c in right_samples) / len(right_samples)
        for x in range(9, w - 9):
            t = (x - 9) / max(1, (w - 18))
            # Blend slight deterministic micro-variation from left/right outer shoulder texture
            sr = lr * (1 - t) + rr * t
            sg = lg * (1 - t) + rg * t
            sb = lb * (1 - t) + rb * t
            # Preserve subtle pixel grain where it's already bright metal
            cr, cg, cb = px[x, y]
            lum = 0.299 * cr + 0.587 * cg + 0.114 * cb
            slum = 0.299 * sr + 0.587 * sg + 0.114 * sb
            if lum < slum * 0.85:
                # Tiny dark ridge grain so patched area feels like forged steel
                grain = ((x * 37 + y * 17) % 11) - 5
                px[x, y] = (
                    max(0, min(255, int(sr + grain))),
                    max(0, min(255, int(sg + grain))),
                    max(0, min(255, int(sb + grain))),
                )
    return out


def neutralize_bottom_glow(img: Image.Image, start_frac: float = 0.80) -> Image.Image:
    """For idle Foundry cap: remove orange bounce on the lower drop-skirt so idle reads as dark steel."""
    out = img.copy().convert("RGBA")
    w, h = out.size
    px = out.load()
    y_start = int(h * start_frac)
    for y in range(y_start, h):
        t = (y - y_start) / max(1, (h - 1 - y_start))
        blend = min(1.0, t * 1.15)
        for x in range(w):
            r, g, b, a = px[x, y]
            # Convert to neutral dark gunmetal steel keeping dark shadow depth
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            target = lum * 0.62
            nr = int(r * (1 - blend) + target * blend)
            ng = int(g * (1 - blend) + (target * 0.99) * blend)
            nb = int(b * (1 - blend) + (target * 0.97) * blend)
            px[x, y] = (max(0, min(255, nr)), max(0, min(255, ng)), max(0, min(255, nb)), a)
    return out


def subtle_dark_border(rgba: Image.Image) -> Image.Image:
    """Add a crisp 1px dark machined rim inside the rounded silhouette for tactile separation."""
    w, h = rgba.size
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    d.rounded_rectangle(
        (0, 0, w - 1, h - 1),
        radius=CORNER_RADIUS,
        outline=(8, 8, 10, 145),
        width=2,
    )
    out = Image.alpha_composite(rgba, overlay)
    out.putalpha(rgba.getchannel("A"))
    return out


def colorize_from_luminance(gray: Image.Image, stops: list[tuple[float, tuple[int, int, int]]]) -> Image.Image:
    """Map grayscale 0..255 luminance smoothly across RGB gradient stops."""
    lut_r, lut_g, lut_b = [], [], []
    for i in range(256):
        v = i / 255.0
        for s0, s1 in zip(stops, stops[1:]):
            if v <= s1[0]:
                t = (v - s0[0]) / max(1e-6, (s1[0] - s0[0]))
                r = int(s0[1][0] + (s1[1][0] - s0[1][0]) * t)
                g = int(s0[1][1] + (s1[1][1] - s0[1][1]) * t)
                b = int(s0[1][2] + (s1[1][2] - s0[1][2]) * t)
                lut_r.append(max(0, min(255, r)))
                lut_g.append(max(0, min(255, g)))
                lut_b.append(max(0, min(255, b)))
                break
        else:
            r, g, b = stops[-1][1]
            lut_r.append(r)
            lut_g.append(g)
            lut_b.append(b)
    r_ch = gray.point(lut_r)
    g_ch = gray.point(lut_g)
    b_ch = gray.point(lut_b)
    return Image.merge("RGB", (r_ch, g_ch, b_ch))


def save_cap_pair(theme: str, v_idle: Image.Image, v_hot: Image.Image) -> None:
    tdir = OUT_ROOT / theme
    tdir.mkdir(parents=True, exist_ok=True)
    v_idle.save(tdir / "fader-v-idle.png")
    v_hot.save(tdir / "fader-v-hot.png")
    h_idle = v_idle.transpose(Image.Transpose.ROTATE_90)
    h_hot = v_hot.transpose(Image.Transpose.ROTATE_90)
    h_idle.save(tdir / "fader-h-idle.png")
    h_hot.save(tdir / "fader-h-hot.png")


def extract_foundry_knobs(fd: Image.Image) -> list[Image.Image]:
    """Extract real un-pointed worn cast-iron DRIVE knob cleanly inside its tick ring."""
    # Exact center of the DRIVE knob body (slightly tight inside the outer tick ring)
    cx, cy, r = 654, 540, 25
    crop = fd.crop((cx - r, cy - r, cx + r, cy + r))
    size = 256
    up = crop.resize((size, size), Image.Resampling.LANCZOS)
    up = up.filter(ImageFilter.UnsharpMask(radius=1.2, percent=108, threshold=2))

    # Smooth circular alpha mask tightly inside the iron rim
    ss = 2
    mask_big = Image.new("L", (size * ss, size * ss), 0)
    d = ImageDraw.Draw(mask_big)
    pad = int(5 * ss)
    d.ellipse((pad, pad, size * ss - pad - 1, size * ss - pad - 1), fill=255)
    mask = mask_big.resize((size, size), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))

    # Crisp subtle cast-iron outer bevel shadow
    bevel = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    db = ImageDraw.Draw(bevel)
    db.ellipse((5, 5, size - 6, size - 6), outline=(10, 9, 8, 210), width=6)

    # Keep consistent top lighting across all 4 variants (flip/micro-patina instead of 90/180 deg)
    variants = []
    specs = [
        (False, 0, 1.00, 1.04),
        (True,  4, 0.96, 1.08),
        (False, -6, 1.04, 1.00),
        (True,  -3, 0.98, 1.06),
    ]
    out_dir = OUT_ROOT / "foundry"
    out_dir.mkdir(parents=True, exist_ok=True)
    for idx, (flip_x, angle, bright, contrast) in enumerate(specs, start=1):
        img = up.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if flip_x else up.copy()
        if angle:
            img = img.rotate(angle, resample=Image.Resampling.BICUBIC)
        img = ImageEnhance.Brightness(img).enhance(bright)
        img = ImageEnhance.Contrast(img).enhance(contrast)
        rgba = img.convert("RGBA")
        rgba = Image.alpha_composite(rgba, bevel)
        rgba.putalpha(mask)
        rgba.save(out_dir / f"knob-{idx}.png")
        variants.append(rgba)
    return variants


def extract_foundry_furnace(fd: Image.Image) -> Image.Image:
    """Extract pure glowing molten furnace opening (avoiding dark support gap), tile seamlessly."""
    # Pure glowing embers band along the left furnace opening (x=210..560, y=724..756)
    strip = fd.crop((210, 724, 560, 756)).convert("RGB")
    w, h = strip.size
    shifted = ImageChops.offset(strip, w // 2, 0)
    mask = Image.new("L", (w, h))
    mpx = mask.load()
    for x in range(w):
        u = x / max(1, w - 1)
        val = int(255 * (math.sin(math.pi * u) ** 2))
        for y in range(h):
            mpx[x, y] = val
    seamless = Image.composite(shifted, strip, mask)
    out_w, out_h = 768, 96
    resized = seamless.resize((out_w, out_h), Image.Resampling.LANCZOS)
    rgba = resized.convert("RGBA")
    apx = rgba.load()
    for y in range(out_h):
        if y < 22:
            a = 0
        elif y < 70:
            t = (y - 22) / 48.0
            a = int(255 * (t ** 1.65))
        else:
            a = 255
        for x in range(out_w):
            r, g, b, _ = apx[x, y]
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            ea = int(a * min(1.0, (lum / 100.0) ** 0.65))
            apx[x, y] = (r, g, b, max(0, min(255, ea)))
    out_path = OUT_ROOT / "foundry" / "furnace-embers.png"
    rgba.save(out_path)
    return rgba


def main() -> None:
    fd = Image.open(FOUNDRY_SRC).convert("RGB")
    mt = Image.open(METALLIC_SRC).convert("RGB")
    mask = make_bevel_mask(CAP_W, CAP_H, CORNER_RADIUS)

    # 1. Foundry cap directly from left fader (1018, 282, 1051, 359)
    fd_raw = fd.crop((1018, 282, 1051, 359))
    fd_clean = patch_top_slot_notch(fd_raw)
    fd_up = fd_clean.resize((CAP_W, CAP_H), Image.Resampling.LANCZOS)
    fd_up = fd_up.filter(ImageFilter.UnsharpMask(radius=1.1, percent=115, threshold=2))
    fd_hot = fd_up.convert("RGBA")
    fd_hot.putalpha(mask)
    fd_hot = subtle_dark_border(fd_hot)
    # Idle version neutralizes lower skirt bounce so idle is pure dark forged steel
    fd_idle = neutralize_bottom_glow(fd_hot, start_frac=0.80)
    fd_idle.putalpha(mask)
    save_cap_pair("foundry", fd_idle, fd_hot)

    # 2. Metallic pure-silver cap directly from right fader (1129, 424, 1157, 486)
    mt_raw = mt.crop((1129, 424, 1157, 486))
    mt_up = mt_raw.resize((CAP_W, CAP_H), Image.Resampling.LANCZOS)
    mt_up = mt_up.filter(ImageFilter.UnsharpMask(radius=1.0, percent=110, threshold=2))
    mt_neutral = ImageEnhance.Color(mt_up).enhance(0.18)
    mt_idle = mt_neutral.convert("RGBA")
    mt_idle.putalpha(mask)
    mt_idle = subtle_dark_border(mt_idle)
    mt_hot_rgb = ImageEnhance.Contrast(mt_neutral).enhance(1.06)
    mt_hot = mt_hot_rgb.convert("RGBA")
    mt_hot.putalpha(mask)
    mt_hot = subtle_dark_border(mt_hot)
    save_cap_pair("metallic", mt_idle, mt_hot)

    # Base 3D luminance map from the real Metallic console cap (authentic 4-ridge two-slope lighting!)
    base_lum = mt_neutral.convert("L")
    base_lum = ImageEnhance.Contrast(base_lum).enhance(1.12)

    # 3. Dream: frosted pearl-porcelain (cool slate-blue valley -> glacier blue -> pearl white)
    dr_stops = [
        (0.00, (16, 36, 62)),
        (0.18, (28, 56, 88)),
        (0.48, (132, 174, 214)),
        (0.76, (214, 234, 250)),
        (1.00, (248, 252, 255)),
    ]
    dr_idle = colorize_from_luminance(base_lum, dr_stops).convert("RGBA")
    dr_idle.putalpha(mask)
    dr_idle = subtle_dark_border(dr_idle)
    dr_hot = colorize_from_luminance(ImageEnhance.Contrast(base_lum).enhance(1.06), dr_stops).convert("RGBA")
    dr_hot.putalpha(mask)
    dr_hot = subtle_dark_border(dr_hot)
    save_cap_pair("dream", dr_idle, dr_hot)

    # 4. Candy: glossy pastel milky-rose pearl (plum valley -> lilac-pink -> creamy pearl blush)
    cd_stops = [
        (0.00, (44, 18, 44)),
        (0.18, (76, 38, 72)),
        (0.48, (224, 172, 210)),
        (0.78, (250, 224, 242)),
        (1.00, (255, 248, 253)),
    ]
    cd_idle = colorize_from_luminance(base_lum, cd_stops).convert("RGBA")
    cd_idle.putalpha(mask)
    cd_idle = subtle_dark_border(cd_idle)
    cd_hot = colorize_from_luminance(ImageEnhance.Contrast(base_lum).enhance(1.06), cd_stops).convert("RGBA")
    cd_hot.putalpha(mask)
    cd_hot = subtle_dark_border(cd_hot)
    save_cap_pair("candy", cd_idle, cd_hot)

    # 5. Matrix: matte dark gunmetal/obsidian carbon (pitch-black valley -> charcoal -> satin graphite)
    mx_stops = [
        (0.00, (2, 5, 3)),
        (0.22, (12, 18, 14)),
        (0.55, (34, 46, 38)),
        (0.82, (72, 92, 78)),
        (1.00, (118, 142, 126)),
    ]
    mx_idle = colorize_from_luminance(base_lum, mx_stops).convert("RGBA")
    mx_idle.putalpha(mask)
    mx_idle = subtle_dark_border(mx_idle)
    mx_hot = colorize_from_luminance(ImageEnhance.Contrast(base_lum).enhance(1.08), mx_stops).convert("RGBA")
    mx_hot.putalpha(mask)
    mx_hot = subtle_dark_border(mx_hot)
    save_cap_pair("matrix", mx_idle, mx_hot)

    # 6. Foundry real cast-iron rotary knobs + molten bottom furnace strip
    knobs = extract_foundry_knobs(fd)
    furnace = extract_foundry_furnace(fd)

    # 7. Save visual comparison sheet
    sheet = Image.new("RGBA", (1180, 620), (18, 19, 22, 255))
    d = ImageDraw.Draw(sheet)
    d.text((20, 14), "V4 Extracted 3D Console Fader Caps (Vertical & Horizontal) + Foundry Cast-Iron Knobs", fill=(245, 225, 195, 255))

    # Reference raw crop from Foundry mock-up
    ref = fd_raw.resize((CAP_W, CAP_H), Image.Resampling.NEAREST)
    d.text((24, 48), "REF FD", fill=(255, 158, 72, 255))
    sheet.paste(ref, (24, 70))

    items = [
        ("FD idle", fd_idle),
        ("FD hot", fd_hot),
        ("MT idle", mt_idle),
        ("DR idle", dr_idle),
        ("CD idle", cd_idle),
        ("MX idle", mx_idle),
    ]
    for i, (label, cap) in enumerate(items):
        x = 156 + i * 165
        d.text((x, 48), label, fill=(225, 232, 240, 255))
        sheet.alpha_composite(cap, (x, 70))
        hcap = cap.transpose(Image.Transpose.ROTATE_90).resize((132, 72), Image.Resampling.LANCZOS)
        sheet.alpha_composite(hcap, (x - 10, 268))

    d.text((24, 376), "Foundry extracted DRIVE cast-iron knobs (knob-1..4):", fill=(255, 158, 72, 255))
    for i, k in enumerate(knobs):
        ks = k.resize((128, 128), Image.Resampling.LANCZOS)
        sheet.alpha_composite(ks, (24 + i * 150, 404))

    d.text((640, 376), "Foundry extracted furnace strip (furnace-embers.png):", fill=(255, 158, 72, 255))
    sheet.alpha_composite(furnace.resize((500, 96), Image.Resampling.LANCZOS), (640, 420))

    out_sheet = ART_DIR / "v4_extracted_sprites_check.png"
    sheet.convert("RGB").save(out_sheet)
    print(f"OK: extracted all 5 themes fader caps, 4 Foundry knobs, furnace strip -> {out_sheet}")


if __name__ == "__main__":
    main()
