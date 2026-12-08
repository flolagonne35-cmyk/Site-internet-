"""Turn the « STOCK JDM-MILIT » spreadsheet into data/stock/clearance.json.

Usage: python scripts/clearance_stock.py STOCK.xlsx YYYY-MM-DD END-DATE

Jacques du Manoir and JDM Military are sold until END-DATE only (end of the
distribution), and only the pieces listed in this file:
  * before END-DATE: a product of these brands is on ROLF only if its ref is in the
    file with a quantity > 0 (and it has an EAN, a photo and a page on ROLF);
  * from END-DATE on: both brands disappear from ROLF.
Column A = reference, column B = quantity (header on row 1). Quantities are
capped at 2 (1 = last piece). Needs openpyxl.
"""
import json
import sys
from datetime import date
from pathlib import Path

import openpyxl

OUT = Path(__file__).resolve().parent.parent / 'data' / 'stock' / 'clearance.json'
BRANDS = ['jacques-du-manoir', 'jdm-military']


def main(path, stock_date, end_date):
    date.fromisoformat(stock_date), date.fromisoformat(end_date)
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True).worksheets[0]
    refs = {}
    for row in list(ws.iter_rows(values_only=True))[1:]:
        if not row or not row[0]:
            continue
        ref = str(row[0]).strip().upper()
        try:
            qty = int(float(row[1] or 0))
        except (TypeError, ValueError):
            qty = 0
        refs[ref] = min(2, refs.get(ref, 0) + max(0, qty))
    if len(refs) < 10:
        sys.exit(f'Only {len(refs)} references read; refusing to write {OUT.name}.')
    OUT.write_text(json.dumps({'source_date': stock_date, 'end_date': end_date, 'brands': BRANDS,
                               'refs': dict(sorted(refs.items()))}, ensure_ascii=False, separators=(',', ':')),
                   encoding='utf-8')
    print(f'{OUT.name}: {len(refs)} refs, {sum(1 for v in refs.values() if v == 1)} last pieces, sold until {end_date}.')


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
