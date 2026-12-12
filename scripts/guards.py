"""Safety rules run before anything goes online (a rule that fails = nothing is published).

Usage:
  python3 scripts/guards.py catalog [--baseline FILE]   rules 1 and 2 (catalogue and prices)
  python3 scripts/guards.py links [--root DIR]          rule 4 (no broken link between pages)
  python3 scripts/guards.py robots [--root DIR]         rule 5 (once launched, Google may read the pages)

Rule 1 — catalogue: the number of products on sale must not fall by more than 30 % at once
         (a broken Sheet or stock file must not empty the shop). Brands put on pause on purpose
         (data/paused_brands.json) are not counted, on either side.
Rule 2 — prices: no product on sale at 0 € or less, and no price that changes by more than 50 %
         at once. An intended big change: add the reference to data/guard_allow.json
         {"prices": ["REF", …]} for that update.
Rule 4 — links: every link from one page of the site to another must lead to a page that exists.
         Links to pages hidden while a brand is on pause are allowed (the site hides them).

Rule 5 — search engines: once the site is launched (index.html without « noindex »), every page of
         sitemap.xml must be indexable and robots.txt must not block the site.

The baseline is the catalogue currently online (--baseline), else the last committed one.
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAX_DROP = 0.30
MAX_PRICE_CHANGE = 0.50


def on_sale(p):
    """Same rule as the build (retired / no photo / out of stock), without the brand pause."""
    return not p.get('retired') and p.get('img') and (p.get('availability') or 'in') != 'out'


def load_baseline(path):
    if path:
        try:
            return json.loads(Path(path).read_text(encoding='utf-8'))
        except (OSError, ValueError) as e:
            print(f'guards: baseline unreadable ({e}) — rules 1-2 compare nothing this time')
            return None
    try:
        out = subprocess.run(['git', '-C', str(ROOT), 'show', 'HEAD:data/products.json'],
                             capture_output=True, text=True, check=True).stdout
        return json.loads(out)
    except (subprocess.CalledProcessError, ValueError):
        return None


def check_catalog(new, old, allow_prices=()):
    """Returns the list of rule violations (empty = OK)."""
    errors = []
    now = {p['ref']: p for p in new if on_sale(p)}
    for p in now.values():
        try:
            price = float(p.get('price'))
        except (TypeError, ValueError):
            price = 0
        if not price > 0:
            errors.append(f"Règle 2 : « {p.get('name', p['ref'])} » ({p['ref']}) est en vente à {p.get('price')} €.")
    if old is None:
        return errors
    before = {p['ref']: p for p in old if on_sale(p)}
    if before and len(now) < (1 - MAX_DROP) * len(before):
        errors.append(f'Règle 1 : le catalogue passerait de {len(before)} à {len(now)} produits en vente '
                      f'(-{round(100 * (1 - len(now) / len(before)))} %, maximum -{round(100 * MAX_DROP)} %).')
    for ref, p in now.items():
        o = before.get(ref)
        if not o or ref in allow_prices:
            continue
        try:
            a, b = float(o['price']), float(p['price'])
        except (TypeError, ValueError, KeyError):
            continue
        if a > 0 and abs(b - a) / a > MAX_PRICE_CHANGE:
            errors.append(f"Règle 2 : prix de « {p.get('name', ref)} » ({ref}) : {a:g} € → {b:g} € "
                          f"(plus de {round(100 * MAX_PRICE_CHANGE)} % de variation).")
    cut = [p.get('ref') for p in new if on_sale(p)
           and any((p.get(k) or '').rstrip().endswith(('…', '...')) for k in ('desc', 'desc_en', 'desc_de', 'desc_es', 'desc_it', 'desc_nl'))]
    if cut:
        errors.append(f'Règle 2 : {len(cut)} description(s) coupée(s) (« … » à la fin), par exemple {cut[:5]}.')
    return errors


def paused_state(root):
    try:
        s = json.loads((root / 'data' / 'catalog_pause.json').read_text(encoding='utf-8'))
        return set(s.get('brands') or []), set(s.get('pages') or [])
    except (OSError, ValueError):
        return set(), set()


def check_links(root):
    """Broken links between pages of the site (relative or https://maisonrolf.com/…)."""
    base = 'https://maisonrolf.com/'
    brands, hidden = paused_state(root)
    pages = [p for p in root.glob('*.html')] + [p for p in root.glob('*/*.html')
                                                 if p.parts[-2] in ('en', 'de', 'es', 'it', 'nl')]
    broken = {}
    for f in pages:
        s = f.read_text(encoding='utf-8')
        s = re.sub(r'<script(?![^>]*ld\+json).*?</script>', '', s, flags=re.S)
        for url in re.findall(r'<a\s[^>]*?href="([^"]*)"', s):
            if not url or url.startswith(('#', 'mailto:', 'tel:', 'javascript:')):
                continue
            if url.startswith(base):
                rel = url[len(base):]
            elif re.match(r'[a-z]+:|//', url):
                continue          # another site
            else:
                rel = os.path.relpath(os.path.normpath(f.parent / url.split('#')[0].split('?')[0]), root)
            rel = rel.split('#')[0].split('?')[0] or 'index.html'
            if rel.endswith('/'):
                rel += 'index.html'
            if (root / rel).exists():
                continue
            name = rel.split('/')[-1]
            if rel in hidden or any(b in name for b in brands):
                continue          # hidden by the site while the brand is on pause
            broken.setdefault(rel, f.relative_to(root).as_posix())
    return [f'Règle 4 : lien cassé vers « {t} » (par exemple dans {src}).' for t, src in sorted(broken.items())]


def check_orphans(root):
    """Product pages that no other page links to (Google cannot reach them by following links)."""
    try:
        products = json.loads((root / 'data' / 'products.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return []
    keys = {'fr': 'slug', 'en': 'slug_en', 'de': 'slug_de', 'es': 'slug_es', 'it': 'slug_it', 'nl': 'slug_nl'}
    errors = []
    for lang, key in keys.items():
        pre = '' if lang == 'fr' else lang + '/'
        if not (root / pre / 'index.html').exists():
            continue
        seen, todo = set(), [pre + 'index.html']
        while todo:
            rel = todo.pop()
            if rel in seen or not (root / rel).exists():
                continue
            seen.add(rel)
            s = re.sub(r'<script(?![^>]*ld\+json).*?</script>', '', (root / rel).read_text(encoding='utf-8'), flags=re.S)
            for h in re.findall(r'href="([^"#?:]+\.html)', s):
                if not h.startswith(('../', '/')) and pre + h not in seen:
                    todo.append(pre + h)
        pages = {pre + p[key] + '.html' for p in products if on_sale(p) and p.get(key) and (root / pre / (p[key] + '.html')).exists()}
        orphans = sorted(pages - seen)
        if orphans:
            errors.append(f'Règle 4 : {len(orphans)} fiche(s) {lang} sans aucun lien vers elle (Google ne les trouve pas), par exemple {orphans[:3]}.')
    return errors


def check_meta(root):
    """Titles over 60 characters and descriptions over 155 are cut by Google (« … »)."""
    import html as _html
    pages = [p for p in root.glob('*.html')] + [p for p in root.glob('*/*.html') if p.parts[-2] in ('en', 'de', 'es', 'it', 'nl')]
    long_t, long_d = [], []
    for f in pages:
        head = f.read_text(encoding='utf-8', errors='ignore')[:8000]
        if re.search(r'<meta name="robots" content="noindex', head):
            continue
        t = re.search(r'<title[^>]*>(.*?)</title>', head, re.S)
        d = re.search(r'<meta name="description"[^>]*content="([^"]*)"', head)
        title = _html.unescape(t.group(1).strip()) if t else ''
        # a product name alone (nothing left to remove, scripts/build_product_pages.py seo_title) may be longer
        if len(title) > 60 and (' — ' in title or ' | ' in title):
            long_t.append(f.relative_to(root).as_posix())
        if d and len(_html.unescape(d.group(1))) > 155:
            long_d.append(f.relative_to(root).as_posix())
    errors = []
    if long_t:
        errors.append(f'Règle 5 : {len(long_t)} titre(s) de plus de 60 caractères (coupés par Google), par exemple {long_t[:3]}.')
    if long_d:
        errors.append(f'Règle 5 : {len(long_d)} description(s) de plus de 155 caractères (coupées par Google), par exemple {long_d[:3]}.')
    return errors


def check_robots(root):
    import re as _re
    idx = (root / 'index.html').read_text(encoding='utf-8')
    if _re.search(r'<meta name="robots" content="noindex', idx):
        return []          # not launched yet: everything is meant to stay hidden
    errors = []
    robots = (root / 'robots.txt').read_text(encoding='utf-8') if (root / 'robots.txt').exists() else ''
    if _re.search(r'(?im)^disallow:\s*/\s*$', robots):
        errors.append('Règle 5 : robots.txt interdit tout le site à Google (Disallow: /).')
    base = 'https://maisonrolf.com/'
    sm = (root / 'sitemap.xml').read_text(encoding='utf-8') if (root / 'sitemap.xml').exists() else ''
    hidden = []
    for url in sorted(set(_re.findall(r'<loc>([^<]+)</loc>', sm))):
        rel = url[len(base):] if url.startswith(base) else None
        f = root / (rel or 'index.html')
        if rel is not None and f.exists() and _re.search(r'<meta name="robots" content="noindex', f.read_text(encoding='utf-8')[:6000]):
            hidden.append(rel)
    if hidden:
        errors.append(f'Règle 5 : {len(hidden)} page(s) du sitemap cachées à Google (noindex), par exemple {hidden[:3]}.')
    return errors


def main(argv):
    if not argv or argv[0] not in ('catalog', 'links', 'robots'):
        print(__doc__)
        return 2
    if argv[0] == 'catalog':
        base = argv[argv.index('--baseline') + 1] if '--baseline' in argv else None
        new = json.loads((ROOT / 'data' / 'products.json').read_text(encoding='utf-8'))
        allow = ROOT / 'data' / 'guard_allow.json'
        allowed = set(json.loads(allow.read_text(encoding='utf-8')).get('prices') or []) if allow.exists() else set()
        errors = check_catalog(new, load_baseline(base), allowed)
        ok = f'Règles 1-2 OK : {sum(1 for p in new if on_sale(p))} produits en vente, prix cohérents.'
    elif argv[0] == 'robots':
        root = Path(argv[argv.index('--root') + 1]) if '--root' in argv else ROOT
        errors = check_robots(root.resolve()) + check_meta(root.resolve())
        ok = 'Règle 5 OK : Google peut lire les pages du site (ou le site n’est pas encore lancé).'
    else:
        root = Path(argv[argv.index('--root') + 1]) if '--root' in argv else ROOT
        errors = check_links(root.resolve()) + check_orphans(root.resolve())
        ok = 'Règle 4 OK : aucun lien cassé entre les pages, aucune fiche produit orpheline.'
    if errors:
        print('\n'.join(errors[:40]) + (f'\n… et {len(errors) - 40} autres.' if len(errors) > 40 else ''))
        print('\nRIEN N’EST MIS EN LIGNE tant que ce n’est pas corrigé.')
        if os.environ.get('GITHUB_STEP_SUMMARY'):
            with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as fh:
                fh.write('## Mise en ligne bloquée\n\n' + '\n'.join(f'- {e}' for e in errors[:40]) + '\n')
        return 1
    print(ok)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
