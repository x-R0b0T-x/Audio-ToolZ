from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
source = Image.open(ROOT / 'src/medias/logo.png').convert('RGBA')
side = max(source.size)
canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
canvas.paste(source, ((side - source.width) // 2, (side - source.height) // 2))
sizes = [(s, s) for s in (16, 24, 32, 48, 64, 128, 256)]
canvas.save(ROOT / 'public/icon.ico', format='ICO', sizes=sizes)
canvas.resize((512, 512), Image.LANCZOS).save(ROOT / 'public/icon.png')
print('Icon generated from src/medias/logo.png')
