from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'src' / 'medias' / 'logo.png'
if not SOURCE.is_file():
    raise SystemExit('Missing ' + str(SOURCE))
source = Image.open(SOURCE).convert('RGBA')
side = max(source.size)
canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
canvas.paste(source, ((side - source.width) // 2, (side - source.height) // 2))
alpha = canvas.getchannel('A')
corners = [alpha.getpixel(p) for p in ((0, 0), (side - 1, 0), (0, side - 1), (side - 1, side - 1))]
print('Icon source:', SOURCE.relative_to(ROOT), source.size, 'corner alpha', corners)
sizes = [(s, s) for s in (16, 24, 32, 48, 64, 128, 256)]
canvas.save(ROOT / 'public/icon.ico', format='ICO', sizes=sizes)
canvas.resize((512, 512), Image.LANCZOS).save(ROOT / 'public/icon.png')
print('Icon generated, transparency preserved, no crop and no mask applied')
