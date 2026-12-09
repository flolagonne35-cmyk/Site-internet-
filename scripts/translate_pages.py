"""Build the pages of a language from the English pages and a translation map.

Usage: python3 scripts/translate_pages.py            (every language in data/i18n/pages/)

For each data/i18n/pages/<lang>/<page>.json ({english text: translation}):
  * reads en/<page>, replaces each text exactly where it appears as page text or as an
    attribute value (content, title, alt, placeholder, aria-label), longest first;
  * sets <html lang>, og:locale, canonical, JSON-LD addresses and inLanguage;
  * loads js/i18n-<lang>.js before js/layout.js;
  * writes <lang>/<page>.
Then every fr / en / translated page gets the full list of hreflang alternates for the
languages it exists in (+ x-default = English).
Prints the English texts of the page that have no translation yet.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = 'https://flolagonne35-cmyk.github.io/Site-internet-/'
LOCALE = {'fr': 'fr_FR', 'en': 'en_GB', 'de': 'de_DE', 'es': 'es_ES', 'it': 'it_IT', 'nl': 'nl_NL'}
INLANG = {'fr': 'fr-FR', 'en': 'en-GB', 'de': 'de-DE', 'es': 'es-ES', 'it': 'it-IT', 'nl': 'nl-NL'}
sys.path.insert(0, str(ROOT / 'scripts'))


def visible_texts(s):
    s2 = re.sub(r'<script(?![^>]*ld\+json)[^>]*>.*?</script>|<style.*?</style>|<svg.*?</svg>', ' ', s, flags=re.S)
    out = []
    for t in re.findall(r'>([^<>]+)<', s2) + re.findall(r'(?:content|title|placeholder|alt|aria-label)="([^"]{4,})"', s2):
        t = t.strip()
        if re.search(r'[A-Za-z]{3}', t) and not t.startswith(('http', '{', 'width=', '#')) and t not in out:
            out.append(t)
    return out


def translate(lang, page, mapping):
    src = (ROOT / 'en' / page).read_text(encoding='utf-8')
    # links to category pages are added per language by build_category_pages.py
    src = re.sub(r'\n?<!-- guide-links -->.*?<!-- /guide-links -->', '', src, flags=re.S)
    s = src
    for en, tr in sorted(mapping.items(), key=lambda kv: -len(kv[0])):
        if en.startswith('js:'):          # raw replacement (texts inside the page's scripts)
            s = s.replace(en[3:], tr)
            continue
        esc = re.escape(en)
        s = re.sub(r'(>\s*)' + esc + r'(\s*<)', lambda m: m.group(1) + tr + m.group(2), s)
        s = re.sub(r'((?:content|title|placeholder|alt|aria-label)=")' + esc + '"', lambda m: m.group(1) + tr.replace('"', '&quot;') + '"', s)
    s = s.replace('<html lang="en">', f'<html lang="{lang}">', 1)
    s = s.replace('content="en_GB"', f'content="{LOCALE[lang]}"').replace('"inLanguage":"en-GB"', f'"inLanguage":"{INLANG[lang]}"')
    s = s.replace(BASE + 'en/', BASE + lang + '/')
    for en_slug, tr_slug in category_slugs(lang).items():   # links to the category pages
        s = s.replace(f'href="{en_slug}.html"', f'href="{tr_slug}.html"')
    for en_slug, tr_slug in product_slugs(lang).items():    # links to product pages
        s = s.replace(f'href="{en_slug}.html"', f'href="{tr_slug}.html"')
    s = re.sub(r'(<script src="\.\./js/layout\.js[^"]*"></script>)',
               lambda m: f'<script src="../js/i18n-{lang}.js"></script>\n' + m.group(1), s, count=1)
    (ROOT / lang).mkdir(exist_ok=True)
    (ROOT / lang / page).write_text(s, encoding='utf-8')
    missing = [t for t in visible_texts(s) if t in visible_texts(src) and t not in mapping and 'js:' + t not in mapping
               and not re.fullmatch(r'[A-Z0-9][\w\s&.\-]*', t) and t not in ('noindex, nofollow', 'website', 'summary')]
    return missing


def category_slugs(lang):
    """English → <lang> address of every category page (scripts/build_category_pages.py)."""
    import build_category_pages as cats
    return {c['en'][0]: c[lang][0] for c in cats.CATS if lang in c}


def product_slugs(lang):
    """English → <lang> address of every product (data/products.json, scripts/build_product_pages.py)."""
    products = json.loads((ROOT / 'data' / 'products.json').read_text(encoding='utf-8'))
    # a product has a page in this language only with a full description there (build_product_pages.py)
    return {p['slug_en']: (p['slug_' + lang] if p.get('desc_' + lang) else 'product.html?ref=' + p['ref'])
            for p in products if p.get('slug_en') and p.get('slug_' + lang)}


def set_alternates(path, page, langs):
    s = path.read_text(encoding='utf-8')
    lang = path.parent.name if path.parent != ROOT else 'fr'
    s = re.sub(r'\s*<link rel="alternate" hreflang="[a-z-]+" href="[^"]*" />', '', s)
    rel = lambda l: BASE + ('' if l == 'fr' else l + '/') + page   # absolute, as Google asks
    links = ''.join(f'\n  <link rel="alternate" hreflang="{l}" href="{rel(l)}" />' for l in langs)
    links += f'\n  <link rel="alternate" hreflang="x-default" href="{rel("en")}" />'
    s = re.sub(r'(\n\s*<link rel="canonical")', links + r'\1', s, count=1)
    path.write_text(s, encoding='utf-8')


def main():
    pages_by_lang = {}
    for d in sorted((ROOT / 'data' / 'i18n' / 'pages').iterdir()):
        for f in sorted(d.glob('*.json')):
            page = f.name[:-5]
            missing = translate(d.name, page, json.loads(f.read_text(encoding='utf-8')))
            pages_by_lang.setdefault(page, []).append(d.name)
            print(f'{d.name}/{page}' + (f' — not translated yet: {missing}' if missing else ' ✓'))
    for page, extra in pages_by_lang.items():
        langs = ['fr', 'en'] + sorted(extra)
        for l in langs:
            p = ROOT / page if l == 'fr' else ROOT / l / page
            if p.exists():
                set_alternates(p, page, langs)
    import build_home_selection   # the home pages' product cards (de/index.html was just rebuilt from en/)
    build_home_selection.main()


if __name__ == '__main__':
    main()
