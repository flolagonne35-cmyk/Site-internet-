"""Copy the public files of the site into _site/ — what Cloudflare serves (wrangler.jsonc).

Usage: python3 scripts/build_site_dir.py
Only what visitors need goes online: pages, styles, scripts, photos, feeds, the catalogue
(data/products.json). Never the robots' scripts, the Supabase functions, the docs, the stock
files or the reports.
"""
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / '_site'
DIRS = ['css', 'js', 'images', 'fonts', 'feeds', 'en', 'de', 'es', 'it', 'nl']
FILES = ['data/products.json', 'data/catalog_pause.json', 'CNAME', '_redirects', '_headers']
ROOT_EXT = {'.html', '.png', '.svg', '.ico', '.txt', '.webmanifest', '.xml'}
LIMIT = 20000          # Cloudflare free plan: files per version
REDIRECT_LIMIT = 2000  # Cloudflare: static rules in _redirects
LANG_DIRS = ['', 'en/', 'de/', 'es/', 'it/', 'nl/']


def check_published_data():
    """Rule: every data file the site's scripts or pages fetch must be published (else the live
    site silently runs without it — e.g. a brand on pause shown again)."""
    import re
    wanted = set()
    for f in list((ROOT / 'js').glob('*.js')) + [ROOT / '404.html']:
        wanted |= set(re.findall(r"data/[a-z_]+\.json", f.read_text(encoding='utf-8')))
    missing = sorted(w for w in wanted if w not in FILES)
    if missing:
        raise SystemExit(f'build_site_dir: data used by the site but not published: {missing} — add them to FILES')


def main():
    check_published_data()
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    variant = os.environ.get('ROLF_STAGE') == 'variant'   # scripts/release_stage.py: the site before a minute
    for d in DIRS:
        if variant and d in ('css', 'js', 'images', 'fonts'):
            continue
        if (ROOT / d).is_dir():
            shutil.copytree(ROOT / d, OUT / d, copy_function=link)
    for f in FILES:
        if (ROOT / f).is_file():
            (OUT / f).parent.mkdir(parents=True, exist_ok=True)
            link(ROOT / f, OUT / f)
    for f in ROOT.iterdir():
        if f.is_file() and f.suffix in ROOT_EXT and f.name not in ('README.md',):
            link(f, OUT / f.name)
    write_static_layout()
    write_paused_links()
    write_redirects()
    n = sum(1 for p in OUT.rglob('*') if p.is_file())
    print(f'_site: {n} files (Cloudflare limit {LIMIT})')
    if n > LIMIT * 0.95:
        sys.exit(f'Too many files for Cloudflare: {n}')
    if not variant:
        sys.path.insert(0, str(ROOT / 'scripts'))
        import release_stage
        w = release_stage.build(OUT)
        print(f'_site: {w} product(s) waiting for their minute (published configuration: wrangler.gen.jsonc)')


def write_static_layout():
    """Header and footer written in every published page (scripts/static_layout.py), for Google.
    The files of _site are hard links to the repository: a changed page is written as a new file."""
    import re
    sys.path.insert(0, str(ROOT / 'scripts'))
    import static_layout
    n = 0
    for d in LANG_DIRS:
        lang = d.rstrip('/') or 'fr'
        for f in sorted((OUT / d).glob('*.html') if d else OUT.glob('*.html')):
            s = f.read_text(encoding='utf-8')
            new = static_layout.apply(s, lang, f.name)
            if new != s:
                f.unlink()
                f.write_text(new, encoding='utf-8')
                n += 1
    # Rule: every published page that uses the shared layout has its header once, and no footer left to the script
    bad = []
    for d in LANG_DIRS:
        for f in (OUT / d).glob('*.html') if d else OUT.glob('*.html'):
            s = f.read_text(encoding='utf-8')
            if re.search(r'<script src="(?:\.\./)?js/layout\.js[^"]*"></script>', s) and (s.count('id="header"') != 1 or '<script>rolfFooter' in s):
                bad.append(f.relative_to(OUT).as_posix())
    if bad:
        raise SystemExit(f'build_site_dir: header/footer not written once in {len(bad)} page(s), e.g. {bad[:3]}')
    print(f'_site: header and footer written in {n} pages')


def write_paused_links():
    """While a brand is on pause, no published page links to its pages (scripts/paused_links.py):
    search engines do not run the script that hides those links for visitors."""
    sys.path.insert(0, str(ROOT / 'scripts'))
    import paused_links
    pages, brands = paused_links.load(ROOT)
    if not pages and not brands:
        return
    n = files = 0
    for d in LANG_DIRS:
        for f in sorted((OUT / d).glob('*.html') if d else OUT.glob('*.html')):
            s = f.read_text(encoding='utf-8')
            new, k = paused_links.strip(s, d.rstrip('/'), pages, brands)
            if k:
                f.unlink()
                f.write_text(new, encoding='utf-8')
                n, files = n + k, files + 1
    # Rule: no published page still links to a paused page
    left = []
    for d in LANG_DIRS:
        for f in (OUT / d).glob('*.html') if d else OUT.glob('*.html'):
            for m in paused_links.HREF.finditer(f.read_text(encoding='utf-8')):
                if paused_links.paused_target(m.group(1), d.rstrip('/'), pages, brands):
                    left.append(f'{f.relative_to(OUT).as_posix()} → {m.group(1)}')
    if left:
        raise SystemExit(f'build_site_dir: {len(left)} link(s) to paused pages left, e.g. {left[:3]}')
    print(f'_site: {n} link(s) to brands on pause removed from {files} pages')


def write_redirects():
    """_site/_redirects = the hand-written rules + « address without .html » → page, for every page that
    is not a product page (maisonrolf.com/contact → /contact.html). Written as a new file: the root
    _redirects is hard-linked, it must not be changed."""
    import json
    rules = (ROOT / '_redirects').read_text(encoding='utf-8').splitlines() if (ROOT / '_redirects').is_file() else []
    taken = {r.split()[0] for r in rules if r.strip() and not r.startswith('#')}
    products = json.loads((ROOT / 'data' / 'products.json').read_text(encoding='utf-8'))
    product_slugs = {p[k] for p in products for k in p if k.startswith('slug') and p.get(k)}
    auto = []
    for d in LANG_DIRS:
        for f in sorted((ROOT / d).glob('*.html') if d else ROOT.glob('*.html')):
            name = f.stem
            if name in product_slugs or name == 'index':
                continue
            for src in (f'/{d}{name}', f'/{d}{name}/'):
                if src not in taken:
                    auto.append(f'{src} /{d}{name}.html 301')
                    taken.add(src)
    allr = [r for r in rules if r.strip()] + ['# Addresses typed without .html (scripts/build_site_dir.py)'] + auto
    if sum(1 for r in allr if r.strip() and not r.startswith('#')) > REDIRECT_LIMIT:
        sys.exit(f'Too many redirect rules for Cloudflare: {len(allr)}')
    out = OUT / '_redirects'
    if out.exists():
        out.unlink()
    out.write_text('\n'.join(allr) + '\n', encoding='utf-8')


def link(src, dst):
    try:
        Path(dst).hardlink_to(src)
    except OSError:
        shutil.copy2(src, dst)
    return dst


if __name__ == '__main__':
    main()
