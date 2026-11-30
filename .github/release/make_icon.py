from pathlib import Path
from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
source = Image.open(ROOT / 'src/logo.png').convert('RGBA')
side = max(source.size)
canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
canvas.paste(source, ((side - source.width) // 2, (side - source.height) // 2))
alpha = canvas.getchannel('A')
corners = [alpha.getpixel(p) for p in ((0, 0), (side - 1, 0), (0, side - 1), (side - 1, side - 1))]
print('Source', source.size, 'corner alpha', corners)
if min(corners) > 8:
    print('WARNING: logo.png has opaque corners; a circular mask is applied so the icon stays round')
    big = Image.new('L', (side * 4, side * 4), 0)
    ImageDraw.Draw(big).ellipse((0, 0, side * 4 - 1, side * 4 - 1), fill=255)
    mask = big.resize((side, side), Image.LANCZOS)
    canvas.putalpha(ImageChops.multiply(alpha, mask))
sizes = [(s, s) for s in (16, 24, 32, 48, 64, 128, 256)]
canvas.save(ROOT / 'public/icon.ico', format='ICO', sizes=sizes)
canvas.resize((512, 512), Image.LANCZOS).save(ROOT / 'public/icon.png')
print('Icon generated from src/logo.png')
