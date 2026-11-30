from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
png = ROOT / 'src' / 'medias' / 'logo.png'
if not png.is_file():
    raise SystemExit('Missing ' + str(png))
image = Image.open(png)
print('logo.png mode:', image.mode, 'size:', image.size)
image = image.convert('RGBA')
width, height = image.size
corners = [image.getpixel(p)[3] for p in ((0, 0), (width - 1, 0), (0, height - 1), (width - 1, height - 1))]
print('logo.png corner alpha:', corners)
side = max(width, height)
canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
canvas.paste(image, ((side - width) // 2, (side - height) // 2))
target = ROOT / 'src-tauri' / 'icons'
target.mkdir(parents=True, exist_ok=True)
sizes = [(s, s) for s in (16, 24, 32, 48, 64, 128, 256)]
canvas.save(target / 'icon.ico', format='ICO', sizes=sizes)
result = Image.open(target / 'icon.ico')
print('Executable icon built only from logo.png, sizes:', sorted(result.info.get('sizes', [])))
