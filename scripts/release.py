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


HOLD_FILE = 'data/release_dates.json'


def load_holds(root=None):
    """{start of ref: "EN ATTENTE" | "YYYY-MM-DD HH:MM" (Paris)} from data/release_dates.json."""
    import json
    from pathlib import Path
    f = (Path(root) if root else Path(__file__).resolve().parent.parent) / HOLD_FILE
    try:
        return json.loads(f.read_text(encoding='utf-8')).get('refs') or {}
    except (OSError, ValueError):
        return {}


def hold_for(p, holds):
    """The entry of data/release_dates.json for this product: None (not listed), "wait" (« EN ATTENTE » or
    unreadable: hidden) or the release moment (aware datetime, Paris)."""
    from datetime import datetime
    from zoneinfo import ZoneInfo
    ref = str(p.get('ref', '')).upper()
    for start, when in holds.items():
        if not start.startswith('_') and ref.startswith(start.upper()):
            m = re.match(r'(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$', str(when).strip())
            if not m:
                return 'wait'
            y, mo, d, h, mi = (int(x) if x else 0 for x in m.groups())
            try:
                return datetime(y, mo, d, h, mi, tzinfo=ZoneInfo('Europe/Paris'))
            except ValueError:
                return 'wait'
    return None


def held(p, holds, now=None):
    """True while a product of data/release_dates.json must not be seen (no date yet, or before its minute)."""
    from datetime import datetime
    from zoneinfo import ZoneInfo
    h = hold_for(p, holds)
    if h is None:
        return False
    if h == 'wait':
        return True
    return (now or datetime.now(ZoneInfo('Europe/Paris'))) < h


def apply_release_gate(products, today=None, holds=None):
    """Hides limited editions announced for a later month (in stock or not), other products announced for a
    later month that are not in stock yet, and the « EN ATTENTE » products of data/release_dates.json.
    A product with a release MINUTE in data/release_dates.json is built normally: until that minute the
    server hides it (scripts/release_stage.py + worker/gate.js), and its minute wins over the month of the
    Sheet. Returns how many wait."""
    n = 0
    holds = load_holds() if holds is None else holds
    for p in products:
        h = hold_for(p, holds)
        if h == 'wait' or (h is None and is_unreleased(p, today)
                           and (is_limited(p) or (p.get('availability') or 'in') != 'in')):
            p['availability'] = 'out'
            p['restock'] = None
            n += 1
    return n
