"""Light thumbnails for the product cards: images/thumbs/<name>.webp (520 px, WebP).

Usage: python3 scripts/make_thumbs.py   (after a photo change; run by the photo sync)

Cards show photos about 300 px wide: the 1000–1200 px originals (≈ 90 KB) are only needed on
the product page and for the zoom. A 520 px WebP is ≈ 15 KB, so a catalogue page of 30
products loads ≈ 0.5 MB of photos instead of ≈ 3 MB — faster pages, better Google ranking.
Only missing or outdated thumbnails are made; thumbnails of removed photos are deleted.
The cards fall back to the original photo if a thumbnail is ever missing.
"""
import sys
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'images' / 'products'
OUT = ROOT / 'images' / 'thumbs'
SIZE = 520
QUALITY = 78


def main():
    OUT.mkdir(exist_ok=True)
    wanted, made = set(), 0
    for f in sorted(SRC.iterdir()):
        if f.suffix.lower() not in ('.jpg', '.jpeg', '.png'):
            continue
        t = OUT / (f.stem + '.webp')
        wanted.add(t.name)
        if t.exists() and t.stat().st_mtime >= f.stat().st_mtime:
            continue
        im = ImageOps.exif_transpose(Image.open(f))
        if im.mode in ('RGBA', 'LA', 'P'):
            im = im.convert('RGBA')
            bg = Image.new('RGB', im.size, 'white')
            bg.paste(im, mask=im.split()[-1])
            im = bg
        im = im.convert('RGB')
        im.thumbnail((SIZE, SIZE), Image.LANCZOS)
        im.save(t, 'WEBP', quality=QUALITY, method=6)
        made += 1
    removed = 0
    for t in OUT.glob('*.webp'):
        if t.name not in wanted:
            t.unlink()
            removed += 1
    print(f'Thumbnails: {len(wanted)} photos, {made} made, {removed} removed.')


if __name__ == '__main__':
    sys.exit(main())
