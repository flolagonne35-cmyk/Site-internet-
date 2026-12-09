"""Build one real page per product, for search engines (FR at the root, EN in en/).

Usage: python3 scripts/build_product_pages.py

  * gives every product a stable, readable address, written in data/products.json:
      slug     montre-avi-8-hawker-hurricane-av-4011-0b      → /montre-avi-8-…-av-4011-0b.html
      slug_en  watch-avi-8-hawker-hurricane-av-4011-0b       → /en/watch-avi-8-…-av-4011-0b.html
  * writes the page of every product on sale from product.html / en/product.html, with the
    title, description, canonical address, language alternates and Product data (price,
    stock, EAN, brand) already in the HTML — readable by every search engine, even without
    JavaScript. The page then works exactly like product.html?ref=… (same script);
  * removes the pages of products no longer on sale (they fall back to product.html?ref=…);
  * rewrites sitemap.xml: the site pages + every product page with its alternates.
Pages keep the template's robots meta: while the site is « noindex » (before launch), so
are they. Run after every catalogue change (the sync workflows do it).
"""
import html
import json
import re
import unicodedata
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PRODUCTS = ROOT / 'data' / 'products.json'
MANIFEST = ROOT / 'data' / 'product_pages.json'
SITEMAP = ROOT / 'sitemap.xml'
BASE = 'https://flolagonne35-cmyk.github.io/Site-internet-/'
MARK = '<!-- page produit générée par scripts/build_product_pages.py — ne pas modifier à la main -->'

TYPE_FR = {'montres': 'montre', 'bagues': 'bague', 'bracelets': 'bracelet', 'colliers': 'collier',
           'boucles': 'boucles-d-oreilles', 'ecouteurs': 'ecouteurs'}
TYPE_EN = {'montres': 'watch', 'bagues': 'ring', 'bracelets': 'bracelet', 'colliers': 'necklace',
           'boucles': 'earrings', 'ecouteurs': 'earbuds'}
TYPE_LABEL_FR = {'montres': 'Montre', 'bagues': 'Bague', 'bracelets': 'Bracelet', 'colliers': 'Collier',
                 'boucles': "Boucles d'oreilles", 'ecouteurs': 'Écouteurs'}
TYPE_LABEL_EN = {'montres': 'Watch', 'bagues': 'Ring', 'bracelets': 'Bracelet', 'colliers': 'Necklace',
                 'boucles': 'Earrings', 'ecouteurs': 'Earbuds'}
PUBLIC_FR = {'homme': 'homme', 'femme': 'femme', 'mixte': 'mixte', 'enfant': 'enfant'}
PUBLIC_EN = {'homme': "men's", 'femme': "women's", 'mixte': 'unisex', 'enfant': "kids'"}
AVAIL = {'out': 'OutOfStock', 'preorder': 'PreOrder', 'order': 'BackOrder'}


def slugify(s):
    s = unicodedata.normalize('NFKD', str(s)).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')


def name_part(p, name):
    """The model name without the brand already in the address (« JDM Emily II » → « emily-ii »)."""
    words = slugify(name).split('-')
    brand_words = set(slugify(p['brand']).split('-')) | {'jdm'}
    while words and words[0] in brand_words:
        words.pop(0)
    ref = slugify(p['ref'])
    s = '-'.join(words)
    if s.endswith(ref):
        s = s[: -len(ref)].strip('-')
    return s


def make_slug(p, lang):
    kind = (TYPE_FR if lang == 'fr' else TYPE_EN).get(p['type'], slugify(p['type']))
    name = p['name'] if lang == 'fr' else (p.get('name_en') or p['name'])
    parts = [kind, p['brand_slug'], name_part(p, name), slugify(p['ref'])]
    return '-'.join(x for x in parts if x)[:120].strip('-')


def listed(p, root):
    return (not p.get('retired') and p.get('img') and (p.get('availability') or 'in') != 'out'
            and (root / 'images' / 'products' / p['img']).exists())


def esc(s):
    return html.escape(str(s), quote=True)


def product_ld(p, lang, url):
    name = p['name'] if lang == 'fr' else (p.get('name_en') or p['name'])
    desc = (p.get('desc') if lang == 'fr' else p.get('desc_en') or p.get('desc')) or ''
    imgs = [p['img']] + [f for f in (p.get('images') or []) if f != p['img']]
    ld = {
        '@context': 'https://schema.org', '@type': 'Product',
        'name': name, 'sku': p['ref'], 'mpn': p['ref'],
        'image': [BASE + 'images/products/' + f for f in imgs[:6]],
        'description': re.sub(r'\s+', ' ', desc).strip()[:5000] or name,
        'brand': {'@type': 'Brand', 'name': p['brand']},
        'offers': {
            '@type': 'Offer', 'url': url, 'priceCurrency': 'EUR', 'price': p['price'],
            'availability': 'https://schema.org/' + AVAIL.get(p.get('availability') or 'in', 'InStock'),
            'itemCondition': 'https://schema.org/NewCondition',
        },
    }
    ean = str(p.get('ean') or '')
    if re.fullmatch(r'\d{13}', ean):
        ld['gtin13'] = ean
    elif re.fullmatch(r'\d{8}|\d{12}|\d{14}', ean):
        ld['gtin'] = ean
    return json.dumps(ld, ensure_ascii=False).replace('</', '<\\/')


def page(template, p, lang):
    fr_url = BASE + p['slug'] + '.html'
    en_url = BASE + 'en/' + p['slug_en'] + '.html'
    url = fr_url if lang == 'fr' else en_url
    name = p['name'] if lang == 'fr' else (p.get('name_en') or p['name'])
    if lang == 'fr':
        kind = TYPE_LABEL_FR.get(p['type'], p['type'])
        who = PUBLIC_FR.get(p.get('public'), '')
        title = f"{name} — {kind}{' ' + who if who and p['type'] == 'montres' else ''} {p['brand']} | ROLF"
        desc = (f"{name} ({p['ref']}) — {kind.lower()} {p['brand']} à {p['price']:.2f} €. "
                "Distributeur officiel, garantie 2 ans, livraison offerte en France dès 80 €.").replace('.00 €', ' €')
    else:
        kind = TYPE_LABEL_EN.get(p['type'], p['type'])
        who = PUBLIC_EN.get(p.get('public'), '')
        title = f"{name} — {who + ' ' if who and p['type'] == 'montres' else ''}{kind.lower() if who and p['type'] == 'montres' else kind} by {p['brand']} | ROLF"
        desc = (f"{name} ({p['ref']}) — {p['brand']} {kind.lower()}, €{p['price']:.2f}. "
                "Official retailer, 2-year warranty, delivery across Europe.").replace('.00.', '.')
    s = template
    s = s.replace("new URLSearchParams(location.search).get('ref') || 'ES-8326-01'", json.dumps(p['ref']))
    s = re.sub(r'<title id="pageTitle">.*?</title>', f'<title id="pageTitle" data-static="1">{esc(title)}</title>', s, count=1)
    s = re.sub(r'(<meta name="description" id="pageMetaDesc" content=")[^"]*(")', lambda m: m.group(1) + esc(desc) + m.group(2), s, count=1)
    s = re.sub(r'<link rel="alternate" hreflang="fr" href="[^"]*" />', f'<link rel="alternate" hreflang="fr" href="{fr_url}" />', s, count=1)
    s = re.sub(r'<link rel="alternate" hreflang="en" href="[^"]*" />',
               f'<link rel="alternate" hreflang="en" href="{en_url}" />\n  <link rel="alternate" hreflang="x-default" href="{en_url}" />', s, count=1)
    s = re.sub(r'<link rel="canonical" href="[^"]*" />', f'<link rel="canonical" href="{url}" />', s, count=1)
    s = re.sub(r'<meta property="og:url" content="[^"]*" />', f'<meta property="og:url" content="{url}" />', s, count=1)
    for tag in ('property="og:title"', 'name="twitter:title"'):
        s = re.sub(rf'<meta {tag} content="[^"]*" />', f'<meta {tag} content="{esc(title)}" />', s, count=1)
    for tag in ('property="og:description"', 'name="twitter:description"'):
        s = re.sub(rf'<meta {tag} content="[^"]*" />', f'<meta {tag} content="{esc(desc)}" />', s, count=1)
    s = s.replace('</head>', f'  <meta property="og:image" content="{BASE}images/products/{esc(p["img"])}" />\n'
                             f'  <script type="application/ld+json" id="productLd">{product_ld(p, lang, url)}</script>\n</head>', 1)
    return s.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + MARK, 1)


def sitemap(products):
    today = date.today().isoformat()
    old = SITEMAP.read_text(encoding='utf-8') if SITEMAP.exists() else ''
    keep = [b for b in re.findall(r'  <url>.*?</url>\n', old, flags=re.S) if '<!-- product -->' not in b]
    out = []
    for p in products:
        fr, en = BASE + p['slug'] + '.html', BASE + 'en/' + p['slug_en'] + '.html'
        for loc in (fr, en):
            out.append(f'  <url><!-- product -->\n    <loc>{loc}</loc>\n'
                       f'    <xhtml:link rel="alternate" hreflang="fr" href="{fr}" />\n'
                       f'    <xhtml:link rel="alternate" hreflang="en" href="{en}" />\n'
                       f'    <xhtml:link rel="alternate" hreflang="x-default" href="{en}" />\n'
                       f'    <lastmod>{today}</lastmod>\n  </url>\n')
    SITEMAP.write_text('<?xml version="1.0" encoding="UTF-8"?>\n'
                       '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n'
                       '        xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' + ''.join(keep) + ''.join(out) + '</urlset>\n',
                       encoding='utf-8')


def main():
    products = json.loads(PRODUCTS.read_text(encoding='utf-8'))
    seen = {}
    for p in products:
        for key, lang in (('slug', 'fr'), ('slug_en', 'en')):
            s = make_slug(p, lang)
            if (key, s) in seen and seen[(key, s)] != p['ref']:
                s = f"{s}-{slugify(p['ref'])}"
            seen[(key, s)] = p['ref']
            p[key] = s
    PRODUCTS.write_text(json.dumps(products, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

    tpl = {'fr': (ROOT / 'product.html').read_text(encoding='utf-8'),
           'en': (ROOT / 'en' / 'product.html').read_text(encoding='utf-8')}
    on_sale = [p for p in products if listed(p, ROOT)]
    wanted = set()
    for p in on_sale:
        for lang, rel in (('fr', p['slug'] + '.html'), ('en', 'en/' + p['slug_en'] + '.html')):
            wanted.add(rel)
            path = ROOT / rel
            new = page(tpl[lang], p, lang)
            if not path.exists() or path.read_text(encoding='utf-8') != new:
                path.write_text(new, encoding='utf-8')

    previous = set(json.loads(MANIFEST.read_text(encoding='utf-8'))) if MANIFEST.exists() else set()
    removed = 0
    for rel in previous - wanted:
        path = ROOT / rel
        if path.exists() and MARK in path.read_text(encoding='utf-8')[:400]:
            path.unlink()
            removed += 1
    MANIFEST.write_text(json.dumps(sorted(wanted), ensure_ascii=False, indent=0), encoding='utf-8')
    sitemap(on_sale)
    print(f'Product pages: {len(on_sale)} products on sale → {len(wanted)} pages (FR + EN), {removed} removed.')


if __name__ == '__main__':
    main()
