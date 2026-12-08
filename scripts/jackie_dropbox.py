"""Daily: update the Jackie stock from the shared Dropbox folder « STOCKS_JACKIE ».

Usage: DROPBOX_JACKIE_URL=... python scripts/jackie_dropbox.py

Chloé drops a new stock Excel in the folder; this script downloads the folder (the
shared link with dl=1 returns a zip), takes the most recent Excel (date written in
the name, e.g. _30-11-2026, else the file date) and rewrites data/stock/jackie.json
with the same rules as the manual import (jackie_stock.py).

Never fails and never breaks anything: missing secret, Dropbox unreachable,
unreadable file or fewer than 20 references → nothing changes (exit 0). A manual
import more recent than the Dropbox file wins. The link is a secret (it gives
write access to the folder): it is never printed.
"""
import io
import json
import os
import re
import sys
import tempfile
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import jackie_stock  # noqa: E402

EXCEL = re.compile(r'\.(xlsx|xls)$', re.I)


def skip(msg):
    print(f'Jackie Dropbox: {msg} — stock Jackie inchangé.')
    sys.exit(0)


def download(url):
    url = re.sub(r'([?&])dl=0', r'\1dl=1', url)
    if 'dl=1' not in url:
        url += ('&' if '?' in url else '?') + 'dl=1'
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (rolf-stock-sync)'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def pick_latest(zf):
    best = None
    for info in zf.infolist():
        name = Path(info.filename).name
        if info.is_dir() or not EXCEL.search(name) or name.startswith(('~$', '.')):
            continue
        d = jackie_stock.date_from_name(name)
        key = (d or datetime(*info.date_time).date().isoformat(), datetime(*info.date_time).isoformat())
        if best is None or key > best[0]:
            best = (key, info, d or key[0])
    return best


def main():
    url = os.environ.get('DROPBOX_JACKIE_URL', '').strip()
    if not url:
        skip('secret DROPBOX_JACKIE_URL absent')
    try:
        data = download(url)
        zf = zipfile.ZipFile(io.BytesIO(data))
    except Exception as e:  # noqa: BLE001 — any network / format problem: keep the current stock
        skip(f'Dropbox injoignable ou réponse illisible ({type(e).__name__})')
    best = pick_latest(zf)
    if not best:
        skip('aucun fichier Excel dans le dossier')
    _, info, file_date = best
    name = Path(info.filename).name

    current = {}
    if jackie_stock.OUT.exists():
        try:
            current = json.loads(jackie_stock.OUT.read_text(encoding='utf-8'))
        except ValueError:
            current = {}
    cur_date = current.get('source_date') or ''
    if cur_date and cur_date > file_date:
        skip(f'import du {cur_date} plus récent que {name} ({file_date})')
    if cur_date == file_date and current.get('source') == 'dropbox' and current.get('file') == name:
        skip(f'{name} déjà importé')

    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / name
        path.write_bytes(zf.read(info))
        try:
            refs, n_restock = jackie_stock.parse(path)
        except Exception as e:  # noqa: BLE001
            skip(f'{name} illisible ({type(e).__name__})')
    if len(refs) < jackie_stock.MIN_REFS:
        skip(f'seulement {len(refs)} références lues dans {name}')

    jackie_stock.write(refs, file_date, 'dropbox')
    out = json.loads(jackie_stock.OUT.read_text(encoding='utf-8'))
    out['file'] = name
    jackie_stock.OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    n_in = sum(1 for e in refs.values() if e['a'] == 'in')
    print(f'Jackie Dropbox: {name} ({file_date}) → {len(refs)} réf., {n_in} en stock, {n_restock} réassorts.')


if __name__ == '__main__':
    main()
