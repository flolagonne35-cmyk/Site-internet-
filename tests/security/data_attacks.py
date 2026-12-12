"""Attacks through the data the robots read (Sheet export, stock file, Excel files), run on a COPY
in a temporary folder — the real catalogue is never touched.
  python3 data_attacks.py            → current scripts: every attack must be BLOCKED
  python3 data_attacks.py --before   → the scripts of the last commit (git HEAD), without defusedxml
"""
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
BEFORE = '--before' in sys.argv
SCRIPTS = ('scripts/sync_sheet.py', 'scripts/sheet_products.py', 'scripts/sync_stock.py', 'scripts/release.py', 'scripts/desc_clean.py')
results = []


def check(name, worked, detail=''):
    results.append((name, bool(worked), detail))


def workdir(products):
    d = Path(tempfile.mkdtemp(prefix='rolf-sec-'))
    (d / 'data' / 'stock').mkdir(parents=True)
    (d / 'scripts').mkdir()
    for f in SCRIPTS:
        if BEFORE:
            txt = subprocess.run(['git', '-C', str(ROOT), 'show', f'HEAD:{f}'], capture_output=True, text=True, check=True).stdout
        else:
            txt = (ROOT / f).read_text(encoding='utf-8')
        (d / f).write_text(txt, encoding='utf-8')
    (d / 'data' / 'products.json').write_text(json.dumps(products, ensure_ascii=False), encoding='utf-8')
    if not BEFORE and (ROOT / 'data' / 'exclusions.json').exists():
        shutil.copy(ROOT / 'data' / 'exclusions.json', d / 'data' / 'exclusions.json')
    for f in ('clearance.json', 'jackie.json', 'orus.json'):
        if (ROOT / 'data' / 'stock' / f).exists():
            shutil.copy(ROOT / 'data' / 'stock' / f, d / 'data' / 'stock' / f)
    return d


def run(d, args):
    r = subprocess.run([sys.executable, *args], cwd=d, capture_output=True, text=True, timeout=180)
    return (r.stdout + r.stderr).strip().replace('\n', ' ')[-110:]


def load(d):
    return json.loads((d / 'data' / 'products.json').read_text(encoding='utf-8'))


real = json.loads((ROOT / 'data' / 'products.json').read_text(encoding='utf-8'))
active = [p for p in real if not p.get('retired') and p.get('ean')]
HEADS = ['Marque', 'RÉFÉRENCE', 'EAN', 'COLLECTION', 'DESCRIPTION', 'PP (€)']


def sheet(d, products, extra=()):
    rows = [[p['brand'], p['ref'], p['ean'], '', 'x', str(p['price'])] for p in products] + list(extra)
    (d / 'sheet.json').write_text(json.dumps({'tabs': {'NUBEO': {'headers': HEADS, 'rows': rows}}}), encoding='utf-8')


# D1 — markup hidden in the Sheet ends up in a product text
d = workdir(real)
sheet(d, active, [['NUBEO', 'NB-9999-99', '4894664299999', '<img src=x onerror=alert(1)>',
                   'NUBEO – <script>alert(1)</script> – NB-9999-99 – Montre homme – Boitier "rond" en acier', '500']])
out = run(d, ['scripts/sync_sheet.py', 'sheet.json'])
new = next((p for p in load(d) if p['ref'] == 'NB-9999-99'), None)
txt = json.dumps(new, ensure_ascii=False) if new else ''
check('Cacher du code (<script>, <img onerror>) dans une ligne du Sheet', any(c in txt for c in '<>`'),
      txt[:150] if new else f'produit non créé — {out}')
shutil.rmtree(d)

# D2 — a truncated Sheet export retires more than half of a bigger catalogue
big = [dict(p) for p in active] + [dict(p, ref=p['ref'] + '-B', ean=str(int(p['ean']) + 7) if p['ean'].isdigit() else p['ean']) for p in active]
d = workdir(big)
sheet(d, big[:820])                       # passes the 800-row safety net, but drops 2/3 of the catalogue
out = run(d, ['scripts/sync_sheet.py', 'sheet.json'])
gone = sum(1 for p in load(d) if p.get('retired'))
check(f'Un Sheet tronqué retire plus de la moitié du catalogue ({len(big)} produits)', gone > len(big) / 2,
      f'{gone} produits retirés — {out}')
shutil.rmtree(d)

# D3 — a stock file with everything at 0 hides the whole shop
d = workdir(real)
lines = [f'{p["ref"]};;0;0;' for p in real] + [f'FILLER{i};;0;0;' for i in range(400)]
(d / 'stock.csv').write_text('\n'.join(lines), encoding='latin-1')
vis0 = sum(1 for p in real if not p.get('retired') and (p.get('availability') or 'in') != 'out')
out = run(d, ['scripts/sync_stock.py', 'stock.csv'])
vis = sum(1 for p in load(d) if not p.get('retired') and (p.get('availability') or 'in') != 'out')
check('Un fichier de stock tout à zéro cache des centaines de produits', vis0 - vis > 100, f'{vis0} produits visibles → {vis} — {out}')
shutil.rmtree(d)

# D5 — a ref the owner excluded (data/exclusions.json, e.g. SW093…) comes back through the Sheet
excl = [p for p in real if p['ref'].upper().startswith('SW093')]
if excl:
    d = workdir([dict(p, retired=False) for p in real])
    sheet(d, active + [dict(p, ean=p.get('ean') or '4894664200001') for p in excl if p not in active])
    out = run(d, ['scripts/sync_sheet.py', 'sheet.json'])
    back = [p['ref'] for p in load(d) if p['ref'].upper().startswith('SW093') and not p.get('retired')]
    check('Une référence exclue (SW093…) revient sur le site par le Sheet', back, f"{len(back)} en vente — {out}")
    shutil.rmtree(d)

# D4 — booby-trapped Excel (« billion laughs »: a few Ko that expand without limit)
d = Path(tempfile.mkdtemp(prefix='rolf-xlsx-'))
bomb = d / 'stock.xlsx'
ents = '<!ENTITY a0 "lol">' + ''.join(f'<!ENTITY a{i} "{("&a%d;" % (i - 1)) * 10}">' for i in range(1, 7))
CT = 'http://schemas.openxmlformats.org'
with zipfile.ZipFile(bomb, 'w') as z:
    z.writestr('[Content_Types].xml', f'<?xml version="1.0"?><Types xmlns="{CT}/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>')
    z.writestr('_rels/.rels', f'<?xml version="1.0"?><Relationships xmlns="{CT}/package/2006/relationships"><Relationship Id="r1" Type="{CT}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
    z.writestr('xl/workbook.xml', f'<?xml version="1.0"?><workbook xmlns="{CT}/spreadsheetml/2006/main" xmlns:r="{CT}/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>')
    z.writestr('xl/_rels/workbook.xml.rels', f'<?xml version="1.0"?><Relationships xmlns="{CT}/package/2006/relationships"><Relationship Id="rId1" Type="{CT}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{CT}/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>')
    z.writestr('xl/sharedStrings.xml', f'<?xml version="1.0"?><!DOCTYPE sst [{ents}]><sst xmlns="{CT}/spreadsheetml/2006/main"><si><t>&a6;</t></si></sst>')
    z.writestr('xl/worksheets/sheet1.xml', f'<?xml version="1.0"?><worksheet xmlns="{CT}/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>')
probe = ("import sys, openpyxl\n"
         "try:\n"
         "    wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)\n"
         "    v = next(wb.worksheets[0].iter_rows(values_only=True))[0]\n"
         "    print('EXPANDED', len(v or ''))\n"
         "except Exception as e:\n"
         "    print('REFUSED', type(e).__name__)\n")
env = dict(os.environ)
if BEFORE:  # the robots before this work: no defusedxml installed
    block = d / 'block'
    (block / 'defusedxml').mkdir(parents=True)
    (block / 'defusedxml' / '__init__.py').write_text('raise ImportError("not installed")')
    env['PYTHONPATH'] = str(block)
try:
    res = subprocess.run([sys.executable, '-c', probe, str(bomb)], capture_output=True, text=True, timeout=60, env=env).stdout.strip()
except subprocess.TimeoutExpired:
    res = 'TIMEOUT'
check('Fichier Excel piégé (« billion laughs ») lu par les robots', not res.startswith('REFUSED'), res)
shutil.rmtree(d)

bad = 0
for name, worked, detail in results:
    bad += worked
    print(f"{('MARCHE  ' if BEFORE else 'BRÈCHE  ') if worked else 'BLOQUÉE '} {name} — {detail}")
print(f"\n{'AVANT' if BEFORE else 'APRÈS'} : {bad} attaque(s) réussie(s) sur {len(results)}")
sys.exit(0 if BEFORE else (1 if bad else 0))
