"""Copy the public files of the site into _site/ — what Cloudflare serves (wrangler.jsonc).

Usage: python3 scripts/build_site_dir.py
Only what visitors need goes online: pages, styles, scripts, photos, feeds, the catalogue
(data/products.json). Never the robots' scripts, the Supabase functions, the docs, the stock
files or the reports.
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / '_site'
DIRS = ['css', 'js', 'images', 'feeds', 'en', 'de', 'es', 'it', 'nl']
FILES = ['data/products.json', 'CNAME', '_redirects', '_headers']
ROOT_EXT = {'.html', '.png', '.svg', '.ico', '.txt', '.webmanifest', '.xml'}
LIMIT = 20000          # Cloudflare free plan: files per version


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    for d in DIRS:
        if (ROOT / d).is_dir():
            shutil.copytree(ROOT / d, OUT / d, copy_function=link)
    for f in FILES:
        if (ROOT / f).is_file():
            (OUT / f).parent.mkdir(parents=True, exist_ok=True)
            link(ROOT / f, OUT / f)
    for f in ROOT.iterdir():
        if f.is_file() and f.suffix in ROOT_EXT and f.name not in ('README.md',):
            link(f, OUT / f.name)
    n = sum(1 for p in OUT.rglob('*') if p.is_file())
    print(f'_site: {n} files (Cloudflare limit {LIMIT})')
    if n > LIMIT * 0.95:
        sys.exit(f'Too many files for Cloudflare: {n}')


def link(src, dst):
    try:
        Path(dst).hardlink_to(src)
    except OSError:
        shutil.copy2(src, dst)
    return dst


if __name__ == '__main__':
    main()
