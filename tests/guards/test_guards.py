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

print('=== Règle 5 : pages ouvertes à Google après le lancement ===')
with tempfile.TemporaryDirectory() as d:
    root = Path(d)
    NOI = '<meta name="robots" content="noindex, nofollow" />'
    sm = lambda *pages: '<urlset>' + ''.join(f'<url><loc>https://maisonrolf.com/{p}</loc></url>' for p in pages) + '</urlset>'
    (root / 'index.html').write_text(f'<head>{NOI}</head>')
    (root / 'montre-x.html').write_text(f'<head>{NOI}</head>')
    (root / 'sitemap.xml').write_text(sm('index.html', 'montre-x.html'))
    check('Avant le lancement : tout caché, c’est voulu (doit passer)', False, lambda: G.check_robots(root))
    (root / 'index.html').write_text('<head></head>')
    (root / 'robots.txt').write_text('User-agent: *\nAllow: /\n')
    check('Après le lancement, une fiche produit redevenue « noindex »', True, lambda: G.check_robots(root))
    (root / 'montre-x.html').write_text('<head></head>')
    check('Après le lancement, tout ouvert (doit passer)', False, lambda: G.check_robots(root))
    (root / 'robots.txt').write_text('User-agent: *\nDisallow: /\n')
    check('Après le lancement, robots.txt bloque tout le site', True, lambda: G.check_robots(root))

print('=== Éditions limitées : pas avant leur mois de sortie (scripts/release.py) ===')
from datetime import date as _d
try:
    spec2 = importlib.util.spec_from_file_location('release', ROOT / 'scripts' / 'release.py')
    R = importlib.util.module_from_spec(spec2); spec2.loader.exec_module(R)
except (FileNotFoundError, OSError):
    R = None
def shown_now(comment, today, stock='preorder', name='AVI-8 Hawker Hunter'):
    p = {'ref': 'AV-X', 'availability': stock, 'name': name}
    if R:
        rel = R.parse_release(comment, today)
        if rel:
            p['release'] = rel
        if hasattr(R, 'limited_comment') and R.limited_comment(comment):
            p['release_limited'] = True
        R.apply_release_gate([p], today)
    return p['availability'] != 'out'
may = _d(2026, 5, 10)
for comment, today, must_hide in [
        ('NOUVEAUTÉ DÉCEMBRE 2026 ÉDITION LIMITÉE', may, True),
        ('AOUT', may, True),
        ('AOUT', _d(2026, 8, 1), False),
        ('NOUVEAUTE SEPTEMBRE 2026', _d(2026, 12, 12), False),
        ('JANVIER', _d(2026, 12, 12), True),
        ('', may, False)]:
    label = f'« {comment or "(pas de commentaire)"} » le {today:%d/%m/%Y}'
    if must_hide:
        check(f'Édition limitée affichée avant sa sortie : {label}', True, lambda c=comment, d=today: not shown_now(c, d) if R else False)
    else:
        check(f'Montre sortie ou sans date, visible (doit passer) : {label}', False, lambda c=comment, d=today: not shown_now(c, d))
check('Modèle normal annoncé pour août mais DÉJÀ EN STOCK en mai : publié (doit passer)', False, lambda: not shown_now('AOUT', may, 'in'))
LTD = 'Spinnaker Dumas GMT Automatic INK DIAL Limited Edition'
check('Édition limitée annoncée pour novembre, EN STOCK en août : affichée avant sa sortie', True,
      lambda: not shown_now('NOUVEAUTE NOVEMBRE 2026 EDITION LIMITEE', _d(2026, 8, 10), 'in', LTD) if R else False)
check('Édition limitée en stock, à partir du 1er novembre : en vente (doit passer)', False,
      lambda: not shown_now('NOUVEAUTE NOVEMBRE 2026 EDITION LIMITEE', _d(2026, 11, 1), 'in', LTD))
check('Édition limitée annoncée SEULEMENT dans le commentaire (nom sans « Limited »), en stock avant son mois : affichée', True,
      lambda: not shown_now('NOUVEAUTE JANVIER 2027 EDITION LIMITEE', _d(2026, 12, 12), 'in', 'Lee Cooper Jake') if R else False)
check('Export de l\'Apps Script « JANVIER 2027 EDITION LIMITEE », en stock en décembre : affichée', True,
      lambda: not shown_now('JANVIER 2027 EDITION LIMITEE', _d(2026, 12, 12), 'in', 'Lee Cooper Jake') if R else False)
check('Lee Cooper normal « NOUVEAUTÉ JANVIER », pas en stock en décembre : caché par le stock (doit rester caché)', True,
      lambda: not shown_now('NOUVEAUTE JANVIER', _d(2026, 12, 12), 'out', 'Lee Cooper Jake') if R else False)

print('=== Sorties à l\'heure près (data/release_dates.json) ===')
from datetime import datetime as _dt
from zoneinfo import ZoneInfo as _Z
_paris = _Z('Europe/Paris')
def _held(when, now):
    return bool(R and hasattr(R, 'held') and R.held({'ref': 'AV-4163-02'}, {'AV-4163': when}, now))
check('Capcom « EN ATTENTE » (pas encore de date) : en vente quand même', True, lambda: _held('EN ATTENTE', _dt(2026, 12, 12, 17, tzinfo=_paris)))
check('Sortie le 18/12 à 17h : en vente le 18/12 à 16h59', True, lambda: _held('2026-12-18 17:00', _dt(2026, 12, 18, 16, 59, tzinfo=_paris)))
check('Sortie le 18/12 à 17h : en vente à 17h00 pile (doit passer)', False, lambda: _held('2026-12-18 17:00', _dt(2026, 12, 18, 17, 0, tzinfo=_paris)))
check('Une autre référence n\'est pas bloquée par la liste (doit passer)', False,
      lambda: bool(R and hasattr(R, 'held') and R.held({'ref': 'AV-4159-01'}, {'AV-4163': 'EN ATTENTE'})))

print('=== Sorties à la minute : rien de visible avant (scripts/release_stage.py + worker/gate.js) ===')
try:
    sys.path.insert(0, str(ROOT / 'scripts'))
    import release_stage as RS
except Exception:
    RS = None
_utc = _Z('UTC')
def _visible_before(when, now, stock='in'):
    """True if a Capcom in stock can be seen at `now`: not hidden when the site is built, and not
    hidden by the server either."""
    p = {'ref': 'AV-4163-01', 'availability': stock, 'name': 'AVI-8 Capcom', 'release': '2026-12', 'release_limited': True}
    holds = {'AV-4163': when}
    R.apply_release_gate([p], _d(2026, 12, 12), holds)
    if p['availability'] == 'out':
        return False
    if RS is None:
        return True
    return not any('AV-4163-01' in refs for refs in RS.pending([p], holds, now).values())
_t = _dt(2026, 12, 18, 16, 59, tzinfo=_paris)
check('Capcom « EN ATTENTE », en stock : visible', True, lambda: not _visible_before('EN ATTENTE', _t))
check('Capcom sortie le 18/12 à 17h, en stock : visible à 16h59', True, lambda: not _visible_before('2026-12-18 17:00', _t))
check('Capcom sortie le 18/12 à 17h : visible à 17h00 (doit passer)', False,
      lambda: not _visible_before('2026-12-18 17:00', _dt(2026, 12, 18, 17, 0, tzinfo=_paris)))
check('Date illisible « 2026-13-45 » : visible (doit rester cachée)', True, lambda: not _visible_before('2026-13-45 10:00', _t))

print('=== Marques en pause : aucun lien publié vers leurs pages (scripts/paused_links.py) ===')
try:
    import paused_links as PLK
except Exception:
    PLK = None
_html = ('<ul><li><a href="montres.html">Montres</a></li><li><a href="bagues.html">Bagues</a></li></ul>'
         '<a class="feature reveal" href="colliers.html"><h4>Colliers</h4></a>'
         '<p>Voir nos <a href="../bijoux-or.html">bijoux en or</a> et la <a href="bague-jackie-gold-impala-jkr26-682.html">bague Impala</a>.</p>')
def _left(html, d=''):
    if PLK is None:
        return 3
    out, _ = PLK.strip(html, d, {'bagues.html', 'colliers.html', 'bijoux-or.html', 'en/rings.html'}, ['jackie-gold'])
    return sum(1 for m in PLK.HREF.finditer(out)
               if PLK.paused_target(m.group(1), d, {'bagues.html', 'colliers.html', 'bijoux-or.html', 'en/rings.html'}, ['jackie-gold']))
check('Pause : liens vers les bijoux en pause laissés dans le HTML (menu, tuile, phrase, fiche)', True, lambda: _left(_html, 'en') == 0 and _left(_html.replace('../', '')) == 0)
check('Pause : le lien vers les montres est gardé (doit passer)', False,
      lambda: not (PLK and 'href="montres.html"' in PLK.strip(_html, '', {'bagues.html'}, ['jackie-gold'])[0]))

print('=== Noms de produits sans majuscules parasites (scripts/sheet_products.py fix_caps) ===')
try:
    from sheet_products import fix_caps as _fc
except Exception:
    _fc = None
for raw, good in [('Earnshaw CITY OF London Moorgate', 'Earnshaw City of London Moorgate'), ('Lee Cooper JAKE', 'Lee Cooper Jake'),
                  ("AVI-8 Spitfire St. Patrick's DAY Limited Edition", "AVI-8 Spitfire St. Patrick's Day Limited Edition")]:
    check(f'Nom affiché « {raw} » tel quel', True, lambda r=raw, g=good: bool(_fc) and _fc(r) == g)
for keep in ['JDM Emily II', 'Smarty GPS Pro', 'Spinnaker Dumas GMT Automatic', 'AVI-8 Hawker Hurricane 1924US']:
    check(f'Sigle gardé : « {keep} » (doit passer)', False, lambda k=keep: not (_fc and _fc(k) == k))

print('=== Éditions limitées sans stock : en pré-commande à partir de leur mois (scripts/sync_stock.py) ===')
try:
    spec3 = importlib.util.spec_from_file_location('sync_stock', ROOT / 'scripts' / 'sync_stock.py')
    SS = importlib.util.module_from_spec(spec3); spec3.loader.exec_module(SS)
except Exception:
    SS = None
check('Édition limitée annoncée seulement dans le commentaire, sans stock : cachée au lieu de pré-commande', True,
      lambda: SS.is_limited({'name': 'Lee Cooper Jake', 'release_limited': True}) if SS else False)
check('Modèle normal sans stock : pas en pré-commande (doit passer)', False,
      lambda: SS.is_limited({'name': 'Lee Cooper Jake'}) if SS else False)

bad = results.count(False)
print(f'\nRÈGLES : {bad} problème(s) sur {len(results)}')
sys.exit(1 if bad else 0)
