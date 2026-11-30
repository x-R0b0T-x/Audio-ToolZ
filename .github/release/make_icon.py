from pathlib import Path
from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
source = Image.open(ROOT / 'src/logo.png').convert('RGBA')
side = max(source.size)
canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
canvas.paste(source, ((side - source.width) // 2, (side - source.height) // 2))
alpha = canvas.getchannel('A')


def opaque(fx, fy):
    return alpha.getpixel((int(fx * (side - 1)), int(fy * (side - 1)))) > 200


tile = opaque(0.1, 0.1) and opaque(0.9, 0.1) and opaque(0.1, 0.9) and opaque(0.9, 0.9)
print('Source', source.size, 'square tile detected:', tile)
if tile:
    px = canvas.convert('RGB').load()
    a = alpha.load()
    xs, ys = [], []
    for y in range(0, side, 2):
        for x in range(0, side, 2):
            if a[x, y] > 200:
                r, g, b = px[x, y]
                if max(r, g, b) - min(r, g, b) > 70 or min(r, g, b) > 225:
                    xs.append(x)
                    ys.append(y)
    if len(xs) > 50:
        cx = (min(xs) + max(xs)) / 2
        cy = (min(ys) + max(ys)) / 2
        radius = max(max(xs) - min(xs), max(ys) - min(ys)) / 2 * 1.04
        print('Logo circle: centre', (cx, cy), 'radius', radius)
        if 0.2 * side < radius <= 0.5 * side:
            size = int(round(radius * 2))
            box = (int(round(cx - radius)), int(round(cy - radius)), int(round(cx - radius)) + size, int(round(cy - radius)) + size)
            crop = canvas.crop(box)
            big = Image.new('L', (size * 4, size * 4), 0)
            ImageDraw.Draw(big).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
            mask = big.resize((size, size), Image.LANCZOS)
            crop.putalpha(ImageChops.multiply(crop.getchannel('A'), mask))
            canvas = crop
            side = size
            print('Icon cropped to the round logo')
        else:
            print('WARNING: unexpected logo size, no crop applied')
    else:
        print('WARNING: logo not found inside the tile, no crop applied')
else:
    corners = [alpha.getpixel(p) for p in ((0, 0), (side - 1, 0), (0, side - 1), (side - 1, side - 1))]
    print('Corner alpha', corners, '- transparent logo kept as is')
sizes = [(s, s) for s in (16, 24, 32, 48, 64, 128, 256)]
canvas.save(ROOT / 'public/icon.ico', format='ICO', sizes=sizes)
canvas.resize((512, 512), Image.LANCZOS).save(ROOT / 'public/icon.png')
print('Icon generated from src/logo.png')
