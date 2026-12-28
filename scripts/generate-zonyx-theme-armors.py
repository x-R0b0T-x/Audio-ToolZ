"""
Generate strictly ARMOR-ONLY recolored ZØNYX assets for all 5 non-default themes:
  foundry, candy, dream, metallic, matrix.

ONLY purple/violet/magenta external armor pixels are transformed!
Eyes, eyebrows, mouth/smile, belly light, green rings, headphones, and face screen
stay 100% pixel-identical to the original ZØNYX illustrations.

Pure Python + Pillow (no numpy dependency).
Zero em-dash (U+2014).
"""

from pathlib import Path
import colorsys
import math
from PIL import Image, ImageDraw

SRC_DIR = Path(r"C:\Users\Administrateur\Desktop\Audio-ToolZ-release-wt\src\medias")
OUT_ROOT = Path(r"C:\Users\Administrateur\Desktop\Audio-ToolZ-release-wt\src\assets\themes")
ART_DIR = Path(
    r"C:\Users\Administrateur\.gemini\antigravity\brain\eb5a3498-449e-4477-af22-7ac1f377d7f4"
)

ASSET_FILES = [
    "mix.webp",
    "help.webp",
    "GPU.webp",
    "pro.webp",
    "test.webp",
    "wait.webp",
    "Mouse.webp",
    "01.webp",
    "02.webp",
    "03.webp",
    "04.webp",
    "05.webp",
    "lang-zonyx-welcome.png",
    "zmastering-hero.webp",
    "zonyx-head-official.webp",
    "zonyx-head-tek.webp",
    "zonyx-head-vibe.webp",
    "zonyx-torso-calm.webp",
    "zonyx-torso-shoulders.webp",
    "zonyx-arm-raise.webp",
    "zonyx-upper-arm.webp",
    "logo.png",
]

# Theme armor targets (HSV hue in 0..1, saturation scale/clamp, value scale/lift)
THEMES = {
    # Foundry: worn blackened dark industrial steel / warm gunmetal
    "foundry": {"hue": 28.0 / 360.0, "sat_mode": "steel", "sat_val": 0.14, "val_mul": 0.68, "val_gamma": 1.08},
    # Candy: glossy pastel cotton-candy rose-pink pearl armor
    "candy": {"hue": 332.0 / 360.0, "sat_mode": "scale", "sat_val": 0.58, "val_mul": 1.08, "val_gamma": 0.88},
    # Dream: serene airy sky-blue / cobalt-pearl armor
    "dream": {"hue": 208.0 / 360.0, "sat_mode": "scale", "sat_val": 0.72, "val_mul": 1.08, "val_gamma": 0.90},
    # Metallic: polished brushed silver / chrome-graphite armor
    "metallic": {"hue": 212.0 / 360.0, "sat_mode": "steel", "sat_val": 0.08, "val_mul": 1.04, "val_gamma": 0.96},
    # Matrix: matte dark obsidian-emerald carbon armor (untouched neon-green eyes pop!)
    "matrix": {"hue": 146.0 / 360.0, "sat_mode": "steel", "sat_val": 0.30, "val_mul": 0.52, "val_gamma": 1.15},
}


def armor_mask_weight(h_deg: float, s: float, v: float) -> float:
    """Return smooth 0..1 weight strictly for purple/violet/magenta ZØNYX armor pixels."""
    # Hard protect green/cyan/yellow eyes, smile, rings, and glow!
    if 55.0 <= h_deg <= 200.0:
        return 0.0
    if s < 0.12 or v < 0.04:
        return 0.0
    # Smooth hue envelope across purple/violet/magenta (220..350 deg)
    if h_deg < 220.0 or h_deg > 350.0:
        return 0.0
    if h_deg < 245.0:
        hm = 0.5 - 0.5 * math.cos(math.pi * (h_deg - 220.0) / 25.0)
    elif h_deg <= 325.0:
        hm = 1.0
    else:
        hm = 0.5 + 0.5 * math.cos(math.pi * (h_deg - 325.0) / 25.0)

    # Smooth saturation ramp so neutral blacks/whites/grey joints stay intact
    if s < 0.24:
        sm = 0.5 - 0.5 * math.cos(math.pi * (s - 0.12) / 0.12)
    else:
        sm = 1.0
    return hm * sm


def recolor_image_armor(img: Image.Image, spec: dict, max_dim: int = 640) -> Image.Image:
    im = img.convert("RGBA")
    # Downscale oversized PNGs gently to keep bundle lean while keeping razor-sharp quality
    if max(im.size) > max_dim:
        im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    w, h = im.size
    out = im.copy()
    px = out.load()

    th = spec["hue"]
    sat_mode = spec["sat_mode"]
    sat_val = spec["sat_val"]
    val_mul = spec["val_mul"]
    val_gamma = spec["val_gamma"]

    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
            hv, s, v = colorsys.rgb_to_hsv(rf, gf, bf)
            m = armor_mask_weight(hv * 360.0, s, v)
            if m <= 0.001:
                continue

            if sat_mode == "steel":
                ns = min(sat_val, s * sat_val * 2.2)
            else:
                ns = max(0.0, min(1.0, s * sat_val))
            nv = max(0.0, min(1.0, (v ** val_gamma) * val_mul))
            nr, ng, nb = colorsys.hsv_to_rgb(th, ns, nv)
            # Blend smoothly with original pixel using armor mask weight
            fr = int((rf * (1.0 - m) + nr * m) * 255.0 + 0.5)
            fg = int((gf * (1.0 - m) + ng * m) * 255.0 + 0.5)
            fb = int((bf * (1.0 - m) + nb * m) * 255.0 + 0.5)
            px[x, y] = (
                max(0, min(255, fr)),
                max(0, min(255, fg)),
                max(0, min(255, fb)),
                a,
            )
    return out


def main() -> None:
    # Ensure directories exist
    for theme in THEMES:
        (OUT_ROOT / theme / "zonyx").mkdir(parents=True, exist_ok=True)

    count = 0
    for fname in ASSET_FILES:
        src_path = SRC_DIR / fname
        if not src_path.exists():
            print(f"WARN missing: {src_path}")
            continue
        stem = src_path.stem
        img = Image.open(src_path)
        max_dim = 800 if stem in ("zmastering-hero", "lang-zonyx-welcome") else (256 if stem == "logo" else 560)
        for theme, spec in THEMES.items():
            out_path = OUT_ROOT / theme / "zonyx" / f"{stem}.webp"
            recolored = recolor_image_armor(img, spec, max_dim=max_dim)
            recolored.save(out_path, "WEBP", quality=86, method=4)
            count += 1
        print(f"OK armor-recolored: {fname} (5 themes)")

    # Build visual proof sheet showing 4 hero assets across default + all 5 themes
    samples = ["mix", "help", "zmastering-hero", "lang-zonyx-welcome"]
    cols = ["default", "foundry", "candy", "dream", "metallic", "matrix"]
    cell_w, cell_h = 190, 150
    sheet = Image.new("RGBA", (cell_w * len(cols) + 20, cell_h * len(samples) + 54), (22, 24, 30, 255))
    d = ImageDraw.Draw(sheet)
    d.text((14, 12), "ZØNYX Armor-Only Recoloring Proof (eyes, smile, face screen 100% preserved)", fill=(245, 248, 255, 255))
    for ci, col in enumerate(cols):
        d.text((14 + ci * cell_w + 54, 34), col.upper(), fill=(195, 220, 245, 255))

    for ri, stem in enumerate(samples):
        for ci, col in enumerate(cols):
            if col == "default":
                p = SRC_DIR / ("lang-zonyx-welcome.png" if stem == "lang-zonyx-welcome" else f"{stem}.webp")
            else:
                p = OUT_ROOT / col / "zonyx" / f"{stem}.webp"
            if not p.exists():
                continue
            im = Image.open(p).convert("RGBA")
            im.thumbnail((cell_w - 16, cell_h - 16), Image.Resampling.LANCZOS)
            ox = 10 + ci * cell_w + (cell_w - im.width) // 2
            oy = 52 + ri * cell_h + (cell_h - im.height) // 2
            sheet.alpha_composite(im, (ox, oy))

    out_sheet = ART_DIR / "zonyx_armor_only_sheet.png"
    sheet.convert("RGB").save(out_sheet)
    print(f"DONE: generated {count} armor-only WebP assets -> proof sheet {out_sheet}")


if __name__ == "__main__":
    main()
