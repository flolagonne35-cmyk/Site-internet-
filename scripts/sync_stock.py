"""Apply supplier stock to data/products.json.

Usage: python scripts/sync_stock.py odeis_cat_web_stocks.csv

Sets on each product:
  availability  "in" (shown), "out" (hidden), "preorder" (limited editions out of stock)
                or "order" (Orus out of our stock: still sold, supplier ships in 10-15 days).
                While data/stock/orus.json is valid, Orus ignores the FTP entirely:
                "in" if the spreadsheet has it, else hidden.
                Jacques du Manoir / JDM Military (data/stock/clearance.json, see
                clearance_stock.py): "in" only if listed there with stock, until the
                end date; from the end date on, always "out" (brands discontinued).
  restock       ISO date of the next delivery when known, else null
  sizes_in_stock  Jackie rings only: sizes currently available
  last_one      true when a single piece is left in stock (else absent)
  size_stock    Jackie rings only: {size: pieces left}, shown in the size picker

Jackie Gold comes from data/stock/jackie.json (see jackie_stock.py / jackie_dropbox.py);
a Jackie ref missing from that file falls back to the FTP like every other brand. Every
other brand from the supplier FTP CSV (latin-1, ';', no header):
ref;size;qty;incoming_qty;incoming_date. Quantities are never written out.
"""
import csv
import json
import os
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from release import apply_release_gate  # noqa: E402
PRODUCTS = ROOT / 'data' / 'products.json'
JACKIE = ROOT / 'data' / 'stock' / 'jackie.json'
ORUS = ROOT / 'data' / 'stock' / 'orus.json'
CLEARANCE = ROOT / 'data' / 'stock' / 'clearance.json'
LAST_SYNC = ROOT / 'data' / 'stock' / 'last_sync.json'
MIN_ROWS = 500
JACKIE_SLUG = 'jackie-gold'
ORDER_SLUG = 'orus-bijoux'


# Supplier refs that are misspelt in the FTP file → the clean ref used in the catalogue and the price list
SUPPLIER_ALIASES = {'COD053LACKRH': 'COD053BLACKRH', 'COD026DONYXGREEN': 'COD026ONYXGREEN'}


def to_int(v):
    try:
        return int(float(str(v).replace(',', '.').strip() or 0))
    except ValueError:
        return 0


def to_iso(v):
    v = (v or '').strip()
    for fmt in ('%d/%m/%Y', '%Y-%m-%d', '%d/%m/%y'):
        try:
            return datetime.strptime(v, fmt).date().isoformat()
        except ValueError:
            pass
    return None


def read_csv(path):
    stock = defaultdict(lambda: {'qty': 0, 'restock': None})
    rows = 0
    with open(path, encoding='latin-1', newline='') as f:
        for row in csv.reader(f, delimiter=';'):
            if not row or not row[0].strip():
                continue
            rows += 1
            ref = SUPPLIER_ALIASES.get(row[0].strip().upper(), row[0].strip().upper())
            entry = stock[ref]
            entry['qty'] += to_int(row[2] if len(row) > 2 else 0)
            incoming = to_int(row[3] if len(row) > 3 else 0)
            date = to_iso(row[4] if len(row) > 4 else '')
            if incoming > 0 and date and (entry['restock'] is None or date < entry['restock']):
                entry['restock'] = date
    return rows, stock


def is_limited(p):
    if p.get('release_limited'):      # « ÉDITION LIMITÉE » in the Sheet's comment (scripts/release.py)
        return True
    text = ' '.join([p.get('name', ''), p.get('name_en') or '', p.get('desc') or '', p.get('desc_en') or '',
                     json.dumps(p.get('specs') or {}, ensure_ascii=False)]).lower()
    return 'limit' in text


def main(csv_path):
    rows, stock = read_csv(csv_path)
    if rows < MIN_ROWS:
        sys.exit(f'Stock file has only {rows} rows (< {MIN_ROWS}); refusing to update the catalogue.')
    jackie = json.loads(JACKIE.read_text(encoding='utf-8'))['refs'] if JACKIE.exists() else {}
    jackie = {k.upper(): v for k, v in jackie.items()}
    orus = None  # None = no supplier list in force: every Orus item is sold on order
    if ORUS.exists():
        o = json.loads(ORUS.read_text(encoding='utf-8'))
        if datetime.now(timezone.utc).date().isoformat() < o['valid_until']:
            orus = {k.upper(): v for k, v in o['refs'].items()}

    clearance = json.loads(CLEARANCE.read_text(encoding='utf-8')) if CLEARANCE.exists() else None
    clear_open = bool(clearance) and datetime.now(timezone.utc).date().isoformat() < clearance['end_date']
    clear_refs = {k.upper(): v for k, v in clearance['refs'].items()} if clearance else {}

    products = json.loads(PRODUCTS.read_text(encoding='utf-8'))
    before = json.dumps(products, ensure_ascii=False, separators=(',', ':'))
    summary = defaultdict(lambda: defaultdict(int))
    ftp_ruled = []                       # products whose stock comes from the supplier file
    for p in products:
        ref = p['ref'].strip().upper()
        sizes = None
        size_qty = None
        last = False
        if clearance and p.get('brand_slug') in clearance['brands']:
            in_stock, restock = clear_open and bool(clear_refs.get(ref)), None
            last = clear_refs.get(ref) == 1
        elif p.get('brand_slug') == ORDER_SLUG and orus is not None:
            in_stock, restock = bool(orus.get(ref)), None
            last = orus.get(ref) == 1
        elif p.get('brand_slug') == JACKIE_SLUG and ref in jackie:
            # the Jackie file wins over the FTP (which has a few wrong JK lines at 1-2 pieces);
            # a JK ref absent from the Jackie file keeps the FTP stock (else branch)
            j = jackie.get(ref)
            in_stock = bool(j and j['a'] == 'in')
            restock = j.get('restock') if j else None
            sizes = j.get('sizes') if j else None
            last = bool(j and j.get('last'))
            size_qty = j.get('size_qty') if j else None
        else:
            s = stock.get(ref)
            ftp_ruled.append(p)
            in_stock = bool(s and s['qty'] > 0)
            restock = s['restock'] if s else None
            last = bool(s and s['qty'] == 1)
        if in_stock:
            state, restock = 'in', None
        else:
            if clearance and p.get('brand_slug') in clearance['brands']:
                state = 'out'
            elif is_limited(p):
                state = 'preorder'
            elif p.get('brand_slug') == ORDER_SLUG and orus is None:
                state, restock = 'order', None
            else:
                state = 'out'
        p['availability'] = state
        p['restock'] = restock
        if last and state == 'in':
            p['last_one'] = True
        else:
            p.pop('last_one', None)
        if sizes and state == 'in':
            p['sizes_in_stock'] = sizes
        else:
            p.pop('sizes_in_stock', None)
        if size_qty and state == 'in' and p.get('type') == 'bagues':
            p['size_stock'] = size_qty
        else:
            p.pop('size_stock', None)
        summary[p['brand']][state] += 1

    apply_release_gate(products)   # limited editions announced for a later month stay hidden (scripts/release.py)
    after = json.dumps(products, ensure_ascii=False, separators=(',', ':'))
    # Safety net: a broken or truncated stock file must not empty the shop. If this run would hide
    # more than half of the products visible now, nothing is written (yesterday's stock stays).
    # A deliberate big change can be forced with ROLF_ALLOW_BIG_CHANGE=1.
    vis_before = sum(1 for p in json.loads(before) if not p.get('retired') and (p.get('availability') or 'in') != 'out')
    vis_after = sum(1 for p in products if not p.get('retired') and (p.get('availability') or 'in') != 'out')
    # Same rule for the part of the catalogue ruled by the supplier file alone (a file « all at 0 »).
    old = {p['ref']: p for p in json.loads(before)}
    ftp_before = sum(1 for p in ftp_ruled if not p.get('retired') and (old[p['ref']].get('availability') or 'in') != 'out')
    ftp_after = sum(1 for p in ftp_ruled if not p.get('retired') and p['availability'] != 'out')
    if os.environ.get('ROLF_ALLOW_BIG_CHANGE') != '1':
        if vis_before >= 100 and vis_after < vis_before / 2:
            sys.exit(f'Refused: this stock file would hide {vis_before - vis_after} of {vis_before} visible products '
                     f'(more than half). Catalogue unchanged.')
        if ftp_before >= 100 and ftp_after < ftp_before / 2:
            sys.exit(f'Refused: the supplier file would hide {ftp_before - ftp_after} of its {ftp_before} visible products '
                     f'(more than half — broken file?). Catalogue unchanged.')
    if after != before:
        PRODUCTS.write_text(after, encoding='utf-8')
    LAST_SYNC.write_text(json.dumps({'at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'rows': rows}), encoding='utf-8')

    print(f'Stock rows read: {rows}. Catalogue {"updated" if after != before else "unchanged"}.')
    totals = defaultdict(int)
    for brand in sorted(summary):
        counts = summary[brand]
        for k, v in counts.items():
            totals[k] += v
        print(f'  {brand:<22} in={counts["in"]:<4} out={counts["out"]:<4} preorder={counts["preorder"]:<4} order={counts["order"]}')
    print(f'  {"TOTAL":<22} in={totals["in"]:<4} out={totals["out"]:<4} preorder={totals["preorder"]:<4} order={totals["order"]}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
