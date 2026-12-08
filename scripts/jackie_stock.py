"""Convert a Jackie Gold stock Excel into data/stock/jackie.json.

Usage: python scripts/jackie_stock.py JACKIE_STOCKS_dd-mm-yyyy.xls[x]

Same reading rules as the Trendy catalogue import (app.js, « Import stock JACKIE »):
  * column A = reference, B = size, C = stock, D = restock date; row 1 = header;
  * merged cells: the reference is written once for several sizes → carried down;
  * only references starting with JK + a letter (supplier codes 101.xxxx are ignored);
  * a row without size = item without size (earrings, necklaces…); stock per size for
    rings, total = sum of the sizes;
  * restock dates are read as real Excel dates (never as text: the text form is
    American, « 12/7/26 » = 7 December) and kept as YYYY-MM-DD; only future dates count.
Only availability, restock dates and in-stock sizes are written — never the full
quantities, since the repository is public (1 = last piece, per-size counts for rings).
Needs xlrd (.xls) or openpyxl (.xlsx).
"""
import json
import re
import sys
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'data' / 'stock' / 'jackie.json'
JK_RE = re.compile(r'^JK[A-Z]', re.I)
MIN_REFS = 20


def size_label(raw):
    raw = str(raw if raw is not None else '').strip()
    if not raw or raw.upper() == 'STUKS':
        return None
    try:
        f = float(raw.replace(',', '.'))
        return str(int(f)) if f.is_integer() else str(f)
    except ValueError:
        return raw


def to_int(v):
    try:
        return int(float(str(v).replace(',', '.')))
    except (TypeError, ValueError):
        return None


def read_rows(path):
    """Rows as [ref, size, stock, restock(date|None)] — dates kept as real dates."""
    path = Path(path)
    rows = []
    if path.suffix.lower() == '.xls':
        import xlrd
        book = xlrd.open_workbook(str(path))
        sh = book.sheet_by_index(0)
        for r in range(1, sh.nrows):
            cells = sh.row(r) + [None] * 4
            d = None
            c = cells[3]
            if c is not None and c.ctype in (xlrd.XL_CELL_NUMBER, xlrd.XL_CELL_DATE) and c.value:
                d = xlrd.xldate_as_datetime(c.value, book.datemode).date()
            rows.append([cells[0].value if cells[0] else '', cells[1].value if cells[1] else '',
                         cells[2].value if cells[2] else '', d])
    else:
        from openpyxl import load_workbook
        ws = load_workbook(str(path), read_only=True, data_only=True).worksheets[0]
        for i, row in enumerate(ws.iter_rows(values_only=True)):
            if i == 0:
                continue
            row = list(row) + [None] * 4
            d = row[3]
            d = d.date() if isinstance(d, datetime) else d if isinstance(d, date) else None
            rows.append([row[0], row[1], row[2], d])
    return rows


def parse(path):
    """→ (refs dict for jackie.json, number of restock dates)."""
    today = date.today()
    total = defaultdict(int)
    sizes = defaultdict(dict)
    restock = {}
    last_ref = ''
    for ref, size, qty, d in read_rows(path):
        ref = str(ref or '').strip() or last_ref   # merged cells: carry the reference down
        if ref:
            last_ref = ref
        qty = to_int(qty)
        if not ref or qty is None or not JK_RE.match(ref):
            continue
        ref = ref.upper()
        s = size_label(size)
        if s:
            sizes[ref][s] = qty
        elif '_' not in sizes[ref]:
            sizes[ref]['_'] = qty
        if d and d > today and ref not in restock:
            restock[ref] = d.isoformat()

    refs = {}
    for ref in sorted(sizes):
        per = sizes[ref]
        q = sum(max(0, v) for v in per.values())
        entry = {'a': 'in' if q > 0 else 'out', 'restock': None if q > 0 else restock.get(ref)}
        if q == 1:
            entry['last'] = True
        real = {k: v for k, v in per.items() if k != '_' and v > 0}
        if real:
            order = sorted(real, key=lambda s: float(s) if re.fullmatch(r'[\d.]+', s) else 0)
            entry['sizes'] = order
            entry['size_qty'] = {s: real[s] for s in order}
        refs[ref] = entry
    return refs, len(restock)


def date_from_name(name):
    m = re.search(r'(\d{2})[-_.](\d{2})[-_.](\d{4})', name)
    return f'{m.group(3)}-{m.group(2)}-{m.group(1)}' if m else None


def write(refs, source_date, source):
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({'source_date': source_date, 'source': source, 'refs': refs},
                              ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def main(path):
    refs, n_restock = parse(path)
    if len(refs) < MIN_REFS:
        sys.exit(f'Only {len(refs)} Jackie references read; refusing to write {OUT.name}.')
    source_date = date_from_name(Path(path).name) or date.today().isoformat()
    write(refs, source_date, 'manuel')
    n_in = sum(1 for e in refs.values() if e['a'] == 'in')
    print(f'{OUT.name}: {len(refs)} refs, {n_in} in stock, {len(refs) - n_in} out, {n_restock} restock dates (source {source_date})')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
