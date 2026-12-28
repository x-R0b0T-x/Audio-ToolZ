from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
src = ROOT / 'src' / 'medias' / 'logo.webp'
if not src.is_file():
    src = ROOT / 'src' / 'medias' / 'logo.png'
if not src.is_file():
    raise SystemExit('Missing logo asset in src/medias/')
image = Image.open(src)
print(src.name, 'mode:', image.mode, 'size:', image.size)
image = image.convert('RGBA')
width, height = image.size
corners = [image.getpixel(p)[3] for p in ((0, 0), (width - 1, 0), (0, height - 1), (width - 1, height - 1))]
print(src.name, 'corner alpha:', corners)
ico = ROOT / 'src-tauri' / 'icons' / 'icon.ico'
if not ico.is_file():
    raise SystemExit('Missing ' + str(ico))
result = Image.open(ico)
sizes = sorted(result.info.get('sizes', []))
b = ico.read_bytes()
cnt = int.from_bytes(b[4:6], 'little')
print('Executable icon verified:', ico.name, f'{len(b)/1024:.1f}K', cnt, 'frames, sizes:', sizes)
if cnt > len(sizes):
    raise SystemExit(f'Duplicate frames detected in icon.ico: {cnt} frames for {len(sizes)} unique sizes')
