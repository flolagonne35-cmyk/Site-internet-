"""Make ROLF follow the Google Sheet « pricelist trendy » (the single product base).

Usage:  python3 scripts/sync_sheet.py path/to/pricelist.xlsx   (or the Apps Script export .json)

The workbook has one tab per brand. Each tab has a header row containing a
REFERENCE / RÉFÉRENCE column and a PP (€) column (public price). Rows are
sometimes shifted by one column, so the reference is also looked for in the
neighbouring cells.

What it does to data/products.json:
  * a product whose ref is no longer in the Sheet gets "retired": true
    (hidden everywhere on the site, kept in the file so it can come back);
  * a retired product that reappears in the Sheet is un-retired;
  * the public price follows the Sheet's PP column;
  * a row without a valid EAN does not count: that product stays off ROLF
    (Trendy catalogue can list it, the public shop cannot);
  * refs present in the Sheet but not yet on ROLF are added automatically
    (scripts/sheet_products.py, brands sold on ROLF only); they go online once
    they have a photo and stock. data/sheet_report.json lists what was added
    ("ajoutes"), what to check ("a_relire") and what could not be added.
  * refs listed in data/exclusions.json (exact ref or start of ref, e.g. « SW093 ») are never
    sold on ROLF, even if they are in the Sheet: they are retired and never added again.
Nothing is ever deleted.
"""
import json
import os
import re
import sys
import unicodedata
from pathlib import Path

from openpyxl import load_workbook

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sheet_products import add_new  # noqa: E402
from release import parse_release, apply_release_gate, limited_comment  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PRODUCTS = ROOT / 'data' / 'products.json'
REPORT = ROOT / 'data' / 'sheet_report.json'
CLEARANCE = ROOT / 'data' / 'stock' / 'clearance.json'
EXCLUSIONS = ROOT / 'data' / 'exclusions.json'
# Sheet tabs of the end-of-series brands: no new product is added from them
CLEARANCE_TABS = {'JACQUES DU MANOIR', 'JDM MILITARY'}

REF_RE = re.compile(r'^[A-Z0-9][A-Z0-9.\-]{3,24}$')
# Safety net: if the Sheet suddenly looks almost empty (bad export, renamed tab…),
# do not retire half the catalogue.
MIN_REFS = 800


def load_exclusions():
    """Starts of refs the owner never wants on ROLF (data/exclusions.json)."""
    if not EXCLUSIONS.exists():
        return ()
    refs = json.loads(EXCLUSIONS.read_text(encoding='utf-8')).get('refs', [])
    return tuple(r.strip().upper() for r in refs if isinstance(r, str) and len(r.strip()) >= 3)


def norm(s):
    s = unicodedata.normalize('NFKD', str(s or '')).encode('ascii', 'ignore').decode()
    return re.sub(r'[^A-Z]', '', s.upper())


def to_price(v):
    if v is None or isinstance(v, bool):
        return None
    try:
        # also reads displayed values such as « 1 299,00 € » (thin / no-break spaces)
        n = float(re.sub(r'[\s\u00a0\u202f€]', '', str(v)).replace(',', '.'))
    except ValueError:
        return None
    return round(n, 2) if n > 0 else None


def clean_ean(v):
    if v is None or isinstance(v, bool):
        return None
    s = str(v).strip()
    if re.fullmatch(r'\d+\.0', s):
        s = s[:-2]
    s = s.replace(' ', '')
    return s if re.fullmatch(r'\d{8,14}', s) else None


def gtin_ok(code):
    """EAN/GTIN whose last digit (check digit) is right."""
    if not re.fullmatch(r'\d{8}|\d{12,14}', code or ''):
        return False
    d = [int(c) for c in code][::-1]
    return (10 - sum(x * (3 if i % 2 == 0 else 1) for i, x in enumerate(d[1:])) % 10) % 10 == d[0]


def take_ean(p, row):
    """The Sheet is right about the EAN: a valid code that differs from the site's replaces it."""
    new = (row or {}).get('ean')
    if new and gtin_ok(new) and new != str(p.get('ean') or ''):
        p['ean'] = new
        return 1
    return 0


def clean_ref(v):
    if v is None:
        return None
    r = str(v).strip().upper()
    return r if REF_RE.match(r) and re.search(r'\d', r) else None


def read_sheet(path):
    wb = load_workbook(path, read_only=True, data_only=True)
    refs = {}
    for ws in wb.worksheets:
        ref_col = pp_col = ean_col = com_col = None
        for row in ws.iter_rows(values_only=True):
            if ref_col is None:
                heads = [norm(v) for v in row]
                if 'REFERENCE' in heads:
                    ref_col = heads.index('REFERENCE')
                    pp_col = next((i for i, h in enumerate(heads) if h == 'PP'), None)
                    ean_col = next((i for i, h in enumerate(heads) if h == 'EAN'), None)
                    com_col = next((i for i, h in enumerate(heads) if h in ('COMMENTAIRES', 'COMMENTAIRE')), None)
                continue
            # the reference, or the same row shifted by one column
            for shift in (0, 1, -1):
                i = ref_col + shift
                ref = clean_ref(row[i]) if 0 <= i < len(row) else None
                if ref:
                    break
            if not ref:
                continue
            # No EAN → not sold on ROLF
            j = (ean_col + shift) if ean_col is not None else None
            ean = clean_ean(row[j]) if j is not None and 0 <= j < len(row) else None
            if not ean:
                continue
            pp = None
            if pp_col is not None:
                j = pp_col + shift
                pp = to_price(row[j]) if 0 <= j < len(row) else None
            j = (com_col + shift) if com_col is not None else None
            sortie = str(row[j] or '') if j is not None and 0 <= j < len(row) else ''
            refs.setdefault(ref, {'tab': ws.title, 'pp': pp, 'ean': ean, 'sortie': sortie})
    return refs


def read_export(path):
    """JSON served by the Apps Script of the Sheet (docs/apps-script-rolf.gs), public columns only
    (never the PA, the comments or the quantities):
      current  {"tabs": {"TAB": {"headers": [...], "rows": [[...], ...]}}}  — the whole row,
               so that new refs can be added to ROLF with their description;
      older    {"tabs": {"TAB": [[ref, ean, pp], ...]}}."""
    data = json.loads(Path(path).read_text(encoding='utf-8'))
    refs = {}
    for tab, content in data['tabs'].items():
        if isinstance(content, dict):
            heads = [norm(h) for h in content.get('headers', [])]
            if 'REFERENCE' not in heads:
                continue
            ri, ei = heads.index('REFERENCE'), (heads.index('EAN') if 'EAN' in heads else None)
            pi = heads.index('PP') if 'PP' in heads else None
            for row in content.get('rows', []):
                row = [str(v if v is not None else '').strip() for v in row]
                for shift in (0, 1, -1):          # rows sometimes shifted by one column
                    ref = clean_ref(row[ri + shift]) if 0 <= ri + shift < len(row) else None
                    if ref:
                        break
                if not ref:
                    continue
                cell = lambda i: row[i + shift] if i is not None and 0 <= i + shift < len(row) else None  # noqa: E731
                ean = clean_ean(cell(ei))
                if not ean:
                    continue
                fields = {h: cell(i) or '' for i, h in enumerate(heads) if h}
                if ref not in refs:
                    refs[ref] = {'tab': tab, 'pp': to_price(cell(pi)), 'ean': ean, 'row': fields, 'sizes': [],
                                 'sortie': fields.get('SORTIE', '')}   # release month only (never the comment)
                elif not refs[ref].get('pp'):
                    refs[ref]['pp'] = to_price(cell(pi))
                size = fields.get('TAILLE', '').strip()
                if size and size not in refs[ref].setdefault('sizes', []):
                    refs[ref]['sizes'].append(size)     # rings: one row per size (tab JACKIE 2)
            continue
        for row in content:
            ref = clean_ref(row[0] if row else None)
            ean = clean_ean(row[1] if len(row) > 1 else None)
            if ref and ean:
                refs.setdefault(ref, {'tab': tab, 'pp': to_price(row[2] if len(row) > 2 else None), 'ean': ean})
    return refs


def main(source):
    sheet = read_export(source) if str(source).endswith('.json') else read_sheet(source)
    if len(sheet) < MIN_REFS:
        sys.exit(f'Only {len(sheet)} refs read from the Sheet — refusing to update (expected > {MIN_REFS}).')

    # Refs the owner refuses: as if they were not in the Sheet (retired, never re-added)
    excluded = load_exclusions()
    if excluded:
        sheet = {r: v for r, v in sheet.items() if not r.startswith(excluded)}

    # Brands in end-of-series (Jacques du Manoir, JDM Military): their own stock list
    # decides which refs exist, not the Sheet (see clearance_stock.py).
    clearance = json.loads(CLEARANCE.read_text(encoding='utf-8')) if CLEARANCE.exists() else None
    clear_brands = set(clearance['brands']) if clearance else set()
    clear_refs = {k.upper() for k, v in clearance['refs'].items() if v} if clearance else set()

    products = json.loads(PRODUCTS.read_text(encoding='utf-8'))
    on_site = set()
    retired = revived = repriced = new_ean = 0
    for p in products:
        ref = p['ref'].strip().upper()
        on_site.add(ref)
        if excluded and ref.startswith(excluded):
            if not p.get('retired'):
                p['retired'] = True
                retired += 1
            continue
        row = sheet.get(ref)
        if p.get('brand_slug') in clear_brands:
            listed = ref in clear_refs and (row is not None or clean_ean(p.get('ean')))
            if listed:
                if p.pop('retired', None):
                    revived += 1
            elif not p.get('retired'):
                p['retired'] = True
                retired += 1
            if listed and row and row['pp'] and abs(row['pp'] - float(p.get('price') or 0)) >= 0.01:
                p['price'] = row['pp']
                repriced += 1
            if listed:
                new_ean += take_ean(p, row)
            continue
        if row is None:
            if not p.get('retired'):
                p['retired'] = True
                retired += 1
            continue
        if p.pop('retired', None):
            revived += 1
        if row['pp'] and abs(row['pp'] - float(p.get('price') or 0)) >= 0.01:
            p['price'] = row['pp']
            repriced += 1
        new_ean += take_ean(p, row)
        rel = parse_release(row.get('sortie'))
        if rel:
            p['release'] = rel
        else:
            p.pop('release', None)
        if limited_comment(row.get('sortie')):
            p['release_limited'] = True      # « ÉDITION LIMITÉE » in the Sheet's comment (scripts/release.py)
        else:
            p.pop('release_limited', None)

    # Safety net: never retire more than half of the active catalogue in one run (bad export,
    # renamed tabs…). A deliberate big change can be forced with ROLF_ALLOW_BIG_CHANGE=1.
    active_after = sum(1 for p in products if not p.get('retired'))
    active_before = active_after + retired - revived
    if active_before >= 100 and active_after < active_before / 2 and os.environ.get('ROLF_ALLOW_BIG_CHANGE') != '1':
        sys.exit(f'Refused: the Sheet would remove {active_before - active_after} of {active_before} products '
                 f'(more than half). Catalogue unchanged.')

    # New refs of the Sheet become ROLF products (online once they have a photo and stock)
    added, to_check, not_added = add_new(sheet, products, CLEARANCE_TABS)

    waiting = apply_release_gate(products)   # limited editions announced for a later month
    if waiting:
        print(f'{waiting} limited editions wait for their release month.')
    from desc_clean import clean_products   # never a cut supplier text (« …inoxydable… ») on the site
    clean_products(products)
    from sheet_products import fix_caps   # « Earnshaw CITY OF London » → « Earnshaw City of London » (address unchanged)
    for p in products:
        for k in [k for k in p if k == 'name' or k.startswith('name_')]:
            if isinstance(p[k], str):
                p[k] = fix_caps(p[k])
    PRODUCTS.write_text(json.dumps(products, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    old = json.loads(REPORT.read_text(encoding='utf-8')) if REPORT.exists() else {}
    report = {
        'sheet_refs': len(sheet),
        'retired_total': sum(1 for p in products if p.get('retired')),
        'ajoutes': sorted(set(old.get('ajoutes', [])) | set(added)),
        'a_relire': sorted({x['ref']: x for x in old.get('a_relire', []) + to_check}.values(), key=lambda x: x['ref']),
        'non_ajoutes': sorted(not_added, key=lambda x: (x['onglet'], x['ref'])),
        'nouveautes': sorted(({'ref': r, 'onglet': v['tab'], 'pp': v['pp']} for r, v in sheet.items()
                              if r not in on_site and r not in added and v['tab'] not in CLEARANCE_TABS),
                             key=lambda x: (x['onglet'], x['ref'])),
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f"Sheet: {len(sheet)} refs | retired now: {retired} | back: {revived} | price changes: {repriced} | EAN fixed: {new_ean} | "
          f"added: {len(added)} (to check: {len(to_check)}) | not added: {len(not_added)} | other new refs: {len(report['nouveautes'])}")


if __name__ == '__main__':
    main(sys.argv[1])
