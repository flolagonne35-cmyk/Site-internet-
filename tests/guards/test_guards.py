"""Proof that the safety rules (scripts/guards.py) block what they must, and only that.

Run: python3 tests/guards/test_guards.py   (exit 1 if one problem would go online)
Each « attack » is a broken update that must be BLOCKED; each « doit passer » must go through.
Before the rules existed, nothing was checked: every attack below went online.
"""
import importlib.util
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('guards', ROOT / 'scripts' / 'guards.py')
try:
    G = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(G)
except (FileNotFoundError, OSError):
    G = None          # before the rules: nothing blocks anything

results = []


def check(name, blocked_expected, run):
    try:
        blocked = bool(run()) if G else False
    except Exception as e:     # a crash would also let things through
        blocked = False
        name += f' (erreur : {e})'
    ok = blocked == blocked_expected
    results.append(ok)
    tag = ('BLOQUÉE ' if blocked else 'BRÈCHE  ') if blocked_expected else ('OK      ' if not blocked else 'ÉCHEC   ')
    print(f'{tag} {name}')


def cat(n, price=100, **over):
    items = [{'ref': f'R{i}', 'name': f'Montre {i}', 'price': price, 'img': 'x.jpg', 'availability': 'in'} for i in range(n)]
    for ref, p in over.items():
        items[int(ref[1:])].update(p)
    return items


base = cat(100)
print('=== Règles 1-2 : catalogue et prix ===')
check('Fichier de stock cassé : 60 % des produits passent en rupture', True,
      lambda: G.check_catalog(cat(100, **{f'R{i}': {'availability': 'out'} for i in range(60)}), base))
check('Google Sheet vidée : plus que 10 produits', True, lambda: G.check_catalog(cat(10), base))
check('Un produit en vente à 0 €', True, lambda: G.check_catalog(cat(100, R5={'price': 0}), base))
check('Un prix vide (« », colonne décalée)', True, lambda: G.check_catalog(cat(100, R5={'price': ''}), base))
check('Un prix qui passe de 100 € à 10 €', True, lambda: G.check_catalog(cat(100, R7={'price': 10}), base))
check('Un prix qui passe de 100 € à 1 000 €', True, lambda: G.check_catalog(cat(100, R7={'price': 1000}), base))
check('Normal : 20 ruptures sur 100 (doit passer)', False,
      lambda: G.check_catalog(cat(100, **{f'R{i}': {'availability': 'out'} for i in range(20)}), base))
check('Normal : prix +20 % (doit passer)', False, lambda: G.check_catalog(cat(100, R3={'price': 120}), base))
check('Grosse baisse voulue, autorisée dans guard_allow.json (doit passer)', False,
      lambda: G.check_catalog(cat(100, R3={'price': 30}), base, {'R3'}))
check('Nouveaux produits, pas d’historique (doit passer)', False, lambda: G.check_catalog(cat(130), base))

print('=== Règle 4 : liens entre les pages ===')
with tempfile.TemporaryDirectory() as d:
    root = Path(d)
    (root / 'data').mkdir()
    (root / 'en').mkdir()
    (root / 'index.html').write_text('<a href="montres.html">ok</a> <a href="#top">ancre</a> <a href="https://exemple.org/">ext</a>')
    (root / 'montres.html').write_text('<a href="en/watches.html">en</a>')
    (root / 'en' / 'watches.html').write_text('<a href="../index.html">fr</a>')
    check('Site sain (doit passer)', False, lambda: G.check_links(root))
    (root / 'contact.html').write_text('<a href="page-supprimee.html">x</a>')
    check('Lien vers une page qui n’existe pas', True, lambda: G.check_links(root))
    (root / 'contact.html').write_text('<a href="https://maisonrolf.com/de/fehlt.html">x</a>')
    check('Lien absolu vers une page manquante', True, lambda: G.check_links(root))
    (root / 'contact.html').write_text('<a href="bague-jackie-gold-x.html">x</a> <a href="bagues.html">b</a>')
    (root / 'data' / 'catalog_pause.json').write_text(json.dumps({'brands': ['jackie-gold'], 'pages': ['bagues.html']}))
    check('Liens vers des bijoux en pause, cachés par le site (doit passer)', False, lambda: G.check_links(root))

bad = results.count(False)
print(f'\nRÈGLES : {bad} problème(s) sur {len(results)}')
sys.exit(1 if bad else 0)
