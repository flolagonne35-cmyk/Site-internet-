"""Limited editions announced for a later month stay off ROLF until that month.

The Sheet's « Commentaires » column says e.g. « NOUVEAUTÉ DÉCEMBRE 2026 ÉDITION LIMITÉE » or just
« août ». The Apps Script export (docs/apps-script-rolf.gs) sends only that month (column SORTIE,
never the rest of the comment); scripts/sync_sheet.py stores it as product["release"] = "2026-12".

apply_release_gate() is the last step of sync_sheet.py and sync_stock.py. Florian's rule (12/12/2026):
  * a LIMITED EDITION announced for a later month must not be on ROLF before that month, even when
    it is already in stock (the brand forbids it): "out" (hidden everywhere, payment refused);
  * a normal model with a later month: the date does not matter, stock decides as usual (not in stock
    → hidden by the stock rules anyway; in stock → sold).
From the first day of the month the normal stock rules apply again. « Limited » = the Sheet's comment
says « ÉDITION LIMITÉE » (release_limited), or the product name says « Limited Edition » / « Édition
limitée », or its specs say edition: limited.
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


def limited_comment(text):
    """True when the Sheet's comment (or the SORTIE column of the export) announces a limited edition."""
    return 'LIMITE' in _norm(text)


def is_limited(p):
    name = _norm(p.get('name')) + ' ' + _norm(p.get('name_en'))
    return (bool(p.get('release_limited')) or 'LIMITED EDITION' in name or 'EDITION LIMITEE' in name
            or str((p.get('specs') or {}).get('edition', '')).lower() == 'limited')


def apply_release_gate(products, today=None):
    """Hides limited editions announced for a later month (in stock or not), and other products announced
    for a later month that are not in stock yet. Returns how many wait."""
    n = 0
    for p in products:
        if is_unreleased(p, today) and (is_limited(p) or (p.get('availability') or 'in') != 'in'):
            p['availability'] = 'out'
            p['restock'] = None
            n += 1
    return n
