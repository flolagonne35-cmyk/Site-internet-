"""While a brand is on pause (scripts/pause.py → data/catalog_pause.json), the published pages must
not link to its pages: they are « not found ». The visitor's browser already hides those links
(rolfHidePausedLinks in js/main.js), but search engines read the HTML: they followed hundreds of links
to missing pages (found by scripts/seo_report.py). scripts/build_site_dir.py calls strip() on every
published page — same rule as the browser: a list item or a tile disappears, a link inside a sentence
becomes plain text.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOX = ('feature', 'cat-card', 'guide-card', 'product-card', 'tier-card', 'btn')


def load(root=ROOT):
    try:
        d = json.loads((Path(root) / 'data' / 'catalog_pause.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return set(), []
    return set(d.get('pages') or []), list(d.get('brands') or [])


def paused_target(href, page_dir, pages, brands):
    """The site path (« bagues.html », « en/rings.html ») when href leads to a paused page, else None."""
    if not href or re.match(r'^(?:[a-z]+:|//|#)', href):
        return None
    path = href.split('#')[0].split('?')[0]
    if not path.endswith('.html'):
        return None
    parts = [] if path.startswith('/') else [x for x in page_dir.split('/') if x]
    for x in path.lstrip('/').split('/'):
        if x == '..':
            parts = parts[:-1]
        elif x not in ('', '.'):
            parts.append(x)
    rel = '/'.join(parts)
    file = parts[-1] if parts else ''
    return rel if rel in pages or any(b in file for b in brands) else None


A = re.compile(r'<a\b([^>]*)>(.*?)</a>', re.S)
HREF = re.compile(r'\bhref="([^"]*)"')


def strip(html, page_dir, pages, brands):
    """Returns (html without links to paused pages, number removed)."""
    if not pages and not brands:
        return html, 0
    n = 0

    def bad(attrs):
        m = HREF.search(attrs)
        return bool(m and paused_target(m.group(1), page_dir, pages, brands))

    # 1. list items whose link leads to a paused page
    def li(m):
        nonlocal n
        inner = m.group(0)
        a = A.search(inner)
        if a and bad(a.group(1)) and len(A.findall(inner)) == 1:
            n += 1
            return ''
        return inner
    html = re.sub(r'<li\b[^>]*>(?:(?!<li\b|</li>).)*?</li>', li, html, flags=re.S)

    # 2. tiles (the link is the tile) and links inside sentences
    def link(m):
        nonlocal n
        attrs, inner = m.group(1), m.group(2)
        if not bad(attrs):
            return m.group(0)
        n += 1
        cls = re.search(r'\bclass="([^"]*)"', attrs)
        if cls and any(c in cls.group(1).split() for c in BOX):
            return ''
        return '<span>' + inner + '</span>'
    html = A.sub(link, html)
    return html, n
