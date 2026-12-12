"""Limited editions announced for a later month stay off ROLF until that month.

The Sheet's « Commentaires » column says e.g. « NOUVEAUTÉ DÉCEMBRE 2026 ÉDITION LIMITÉE » or just
« août ». The Apps Script export (docs/apps-script-rolf.gs) sends only that month (column SORTIE,
never the rest of the comment); scripts/sync_sheet.py stores it as product["release"] = "2026-12".

apply_release_gate() is the last step of sync_sheet.py and sync_stock.py. Stock comes first: a
limited edition already IN STOCK is sold at once, whatever its announced month. One that is not in
stock yet (it would be shown as a pre-order) stays hidden until its release month: "out" (hidden
everywhere, payment refused); from the first day of that month the normal stock rules apply again.
"""
import re
import unicodedata
from datetime import date

MONTHS = ['JANVIER', 'FEVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOUT', 'SEPTEMBRE',
          'OCTOBRE', 'NOVEMBRE', 'DECEMBRE']


def _norm(s):
    s = unicodedata.normalize('NFKD', str(s or '')).encode('ascii', 'ignore').decode().upper()
    return re.sub(r'[^A-Z0-9]+', ' ', s)


def parse_release(text, today=None):
    """« NOUVEAUTE DECEMBRE 2026 … » → "2026-12"; « août » alone → the next August
    (this year, unless that month is more than 6 months ago). None when no month is written."""
    today = today or date.today()
    m = re.search(r'\b(' + '|'.join(MONTHS) + r')\b(?:\s+(20\d\d))?', _norm(text))
    if not m:
        return None
    month = MONTHS.index(m.group(1)) + 1
    if m.group(2):
        year = int(m.group(2))
    else:
        year = today.year + (1 if month - today.month < -6 else 0)
    return f'{year:04d}-{month:02d}'


def is_unreleased(p, today=None):
    rel = p.get('release')
    today = today or date.today()
    return bool(rel) and rel > f'{today.year:04d}-{today.month:02d}'


def apply_release_gate(products, today=None):
    """Hides products announced for a later month that are not in stock yet. Returns how many wait."""
    n = 0
    for p in products:
        if is_unreleased(p, today) and (p.get('availability') or 'in') != 'in':
            p['availability'] = 'out'
            p['restock'] = None
            n += 1
    return n
