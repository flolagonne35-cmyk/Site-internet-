"""Nightly: product photos from the shared Dropbox folder « Photos/images-trendy ».

Usage: DROPBOX_PHOTOS_URL=... python3 scripts/sync_photos.py [--since 2026-12-08] [--dir FOLDER]

The folder's shared link (view only, secret DROPBOX_PHOTOS_URL — never in the code) with
dl=1 returns a zip of the whole folder. Naming rule (the same as Trendy catalogue):
  REF.jpg            = front photo on a white background → catalogue thumbnail
  REF_1.jpg, _2 …    = worn / detail photos → product page and hover
(.jpeg / .png accepted, case ignored, .psd and other files ignored)

Only photos that changed since the last run are processed (their fingerprint is kept in
data/photo_sync.json). For each one:
  - an existing photo is replaced in place: same file name, so the order of the photos
    chosen product by product (« images » in data/products.json) never changes;
  - a new worn photo is added after the existing ones, before the front photo when the
    front photo closes the gallery;
  - a product without a photo gets its front photo (it can then appear on the site).
Safety: a front photo that is not on a white background, or a worn photo that is exactly
another product's front photo, is NOT published — it goes to data/photo_sync_report.json.
A photo removed from the Dropbox is never removed from the site. Any download problem:
nothing changes (exit 0).

--since DATE (first run only): treat photos modified in the Dropbox from that date as
changed, and simply record the fingerprint of the older ones.
--dir FOLDER: read the photos from a local folder instead of the Dropbox (tests).
"""
import hashlib
import io
import json
import os
import re
import shutil
import sys
import tempfile
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
PRODUCTS = ROOT / 'data' / 'products.json'
IMAGES = ROOT / 'images' / 'products'
STATE = ROOT / 'data' / 'photo_sync.json'
REPORT = ROOT / 'data' / 'photo_sync_report.json'
NAME = re.compile(r'^(?P<ref>.+?)(?:_(?P<n>\d{1,2}))?\.(?:jpe?g|png)$', re.I)
FRONT_SIZE = 1000      # same as the photos already on the site
WORN_MAX = 1200
MIN_FILES = 500        # a folder with fewer photos than that is not the right one


def skip(msg):
    print(f'Photos Dropbox : {msg} — aucune photo modifiée.')
    sys.exit(0)


def download(url, dest):
    url = re.sub(r'([?&])dl=0', r'\1dl=1', url)
    if 'dl=1' not in url:
        url += ('&' if '?' in url else '?') + 'dl=1'
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (rolf-photo-sync)'})
    with urllib.request.urlopen(req, timeout=600) as r, open(dest, 'wb') as f:
        shutil.copyfileobj(r, f, 1 << 20)


def sources_from_zip(path):
    """{lower file name: (display name, date, read())}. The shared link may point at
    « Photos/images-trendy » or at the « images-trendy » folder inside it: any depth is read,
    and when the same name appears twice the most recent file wins."""
    zf = zipfile.ZipFile(path)
    out = {}
    for info in zf.infolist():
        if info.is_dir():
            continue
        name = [p for p in info.filename.split('/') if p][-1]
        if name.startswith(('.', '~')) or not NAME.match(name):
            continue
        date = datetime(*info.date_time)
        key = name.lower()
        if key in out and out[key][3] >= date:
            continue
        out[key] = (name, date.date().isoformat(), (lambda i=info: zf.read(i)), date)
    return {k: v[:3] for k, v in out.items()}


def sources_from_dir(folder):
    out = {}
    for f in Path(folder).iterdir():
        if f.is_file() and NAME.match(f.name) and not f.name.startswith('.'):
            date = datetime.fromtimestamp(f.stat().st_mtime, timezone.utc).date().isoformat()
            out[f.name.lower()] = (f.name, date, f.read_bytes)
    return out


def open_rgb(data):
    im = Image.open(io.BytesIO(data))
    im = ImageOps.exif_transpose(im)
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA')
        bg = Image.new('RGB', im.size, 'white')
        bg.paste(im, mask=im.split()[-1])
        return bg
    return im.convert('RGB')


def white_background(im):
    """True when the outer band of the photo (6 % on each side) is mostly white: a packshot,
    not a worn photo. Mostly, not entirely: on a tight packshot the product or the chain of a
    necklace touches the edges (lowest score among the 1 342 photos on the site: 0.73)."""
    small = im.resize((100, 100))
    px = small.load()
    band = [px[x, y] for x in range(100) for y in range(100) if x < 6 or x > 93 or y < 6 or y > 93]
    return sum(1 for r, g, b in band if min(r, g, b) >= 225) / len(band) >= 0.6


def front_jpeg(im):
    w, h = im.size
    side = max(w, h)
    canvas = Image.new('RGB', (side, side), 'white')
    canvas.paste(im, ((side - w) // 2, (side - h) // 2))
    canvas = canvas.resize((FRONT_SIZE, FRONT_SIZE), Image.LANCZOS)
    buf = io.BytesIO()
    canvas.save(buf, 'JPEG', quality=85, optimize=True, progressive=True)
    return buf.getvalue()


def worn_jpeg(im):
    im = im.copy()
    im.thumbnail((WORN_MAX, WORN_MAX), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=85, optimize=True, progressive=True)
    return buf.getvalue()


def main():
    args = sys.argv[1:]
    since = args[args.index('--since') + 1] if '--since' in args else None
    folder = args[args.index('--dir') + 1] if '--dir' in args else None

    tmp = tempfile.TemporaryDirectory()
    if folder:
        sources = sources_from_dir(folder)
    else:
        url = os.environ.get('DROPBOX_PHOTOS_URL', '').strip()
        if not url:
            skip('secret DROPBOX_PHOTOS_URL absent')
        try:
            zpath = Path(tmp.name) / 'photos.zip'
            download(url, zpath)
            sources = sources_from_zip(zpath)
        except Exception as e:  # noqa: BLE001 — network / format problem: keep the current photos
            skip(f'Dropbox injoignable ou réponse illisible ({type(e).__name__})')
    if len(sources) < MIN_FILES and not folder:
        skip(f'seulement {len(sources)} photos dans le dossier partagé')

    state = json.loads(STATE.read_text(encoding='utf-8')) if STATE.exists() else {}
    if not state and not since and not folder:
        skip('premier passage : indiquer --since AAAA-MM-JJ')
    products = json.loads(PRODUCTS.read_text(encoding='utf-8'))
    by_ref = {p['ref'].lower(): p for p in products}

    # fingerprints of every source, and which ones changed
    hashes, changed = {}, []
    for key, (name, date, read) in sources.items():
        m = NAME.match(name)
        if m.group('ref').lower() not in by_ref:
            continue                       # not a ROLF product (Trendy catalogue only, typo…)
        data = read()
        h = hashlib.sha1(data).hexdigest()
        hashes[key] = h
        p = by_ref[m.group('ref').lower()]
        no_photo_yet = not p.get('img') or not (IMAGES / p['img']).exists()
        if key in state:
            if state[key] != h or no_photo_yet:
                changed.append((key, name, data))
        elif not since or date >= since or no_photo_yet:
            # a product added from the Sheet takes the photos already in the Dropbox, whatever their date
            changed.append((key, name, data))
    front_hashes = {h: k for k, h in hashes.items() if NAME.match(k).group('n') is None}

    report = {'date': datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC'), 'refused': [], 'updated': [], 'added': []}
    new_state = dict(state)
    for key, name, data in sorted(changed):
        m = NAME.match(name)
        p = by_ref[m.group('ref').lower()]
        ref, n = p['ref'], m.group('n')
        h = hashes[key]
        try:
            im = open_rgb(data)
        except Exception as e:  # noqa: BLE001
            report['refused'].append({'file': name, 'why': f'photo illisible ({type(e).__name__})'})
            continue
        if n is None:
            if not white_background(im):
                report['refused'].append({'file': name, 'why': "la photo de face n'est pas sur fond blanc (photo portée mal nommée ?)"})
                continue
            out = f'{ref}.jpg'
            (IMAGES / out).write_bytes(front_jpeg(im))
            if p.get('img') != out:
                old = p.get('img')
                p['img'] = out
                imgs = p.get('images') or []          # no « images »: the site shows worn photos + front
                if imgs:
                    p['images'] = [out if f == old else f for f in imgs]
                    if out not in p['images']:
                        p['images'].append(out)
                if old and old != out and (IMAGES / old).exists():
                    (IMAGES / old).unlink()           # e.g. an old small .png replaced by the .jpg
                report['added'].append(out)
            else:
                report['updated'].append(out)
        else:
            twin = front_hashes.get(h)
            if twin:                       # a worn photo that is in fact a front photo
                report['refused'].append({'file': name, 'why': f'identique à la photo de face {sources[twin][0]}'})
                continue
            out = f'{ref}_{int(n)}.jpg'
            (IMAGES / out).write_bytes(worn_jpeg(im))
            extra = p.setdefault('extra_images', [])
            if out in extra:
                report['updated'].append(out)
            else:
                extra.append(out)
                extra.sort(key=lambda f: int(NAME.match(f).group('n') or 0))
                imgs = p.get('images') or []          # no « images »: the default order already includes it
                if imgs:
                    front = p.get('img')
                    if imgs[-1] == front:
                        imgs.insert(len(imgs) - 1, out)
                    else:
                        imgs.append(out)
                report['added'].append(out)
        new_state[key] = h
    # first run: photos older than --since are already on the site → only record them.
    # A refused photo is not recorded, so it is checked again every night until it is fixed.
    changed_keys = {k for k, _, _ in changed}
    for key, h in hashes.items():
        if key not in new_state and key not in changed_keys:
            new_state[key] = h

    PRODUCTS.write_text(json.dumps(products, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    STATE.write_text(json.dumps(dict(sorted(new_state.items())), ensure_ascii=False, indent=0), encoding='utf-8')
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f"Photos Dropbox : {len(sources)} fichiers lus, {len(changed)} modifiés → "
          f"{len(report['updated'])} remplacées, {len(report['added'])} ajoutées, {len(report['refused'])} refusées.")
    for r in report['refused']:
        print(f"  refusée : {r['file']} — {r['why']}")
    tmp.cleanup()


if __name__ == '__main__':
    main()
