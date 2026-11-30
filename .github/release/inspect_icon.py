from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
png = ROOT / 'src' / 'medias' / 'logo.png'
ico = ROOT / 'src' / 'medias' / 'logo.ico'
for path in (png, ico):
    if not path.is_file():
        raise SystemExit('Missing ' + str(path))
image = Image.open(png)
print('logo.png mode:', image.mode, 'size:', image.size)
if image.mode != 'RGBA':
    raise SystemExit('logo.png must be RGBA to be used as the application icon')
width, height = image.size
corners = [image.getpixel(p)[3] for p in ((0, 0), (width - 1, 0), (0, height - 1), (width - 1, height - 1))]
print('logo.png corner alpha:', corners)
icon = Image.open(ico)
print('logo.ico sizes:', sorted(icon.info.get('sizes', [])))
