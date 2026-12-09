"""Build one real page per product and per language, for search engines.

Usage: python3 scripts/build_product_pages.py

  * gives every product a stable, readable address per language, written in data/products.json:
      slug     montre-avi-8-hawker-hurricane-av-4011-0b  → /montre-avi-8-…-av-4011-0b.html
      slug_en  watch-avi-8-hawker-hurricane-av-4011-0b   → /en/watch-…html
      slug_de  uhr-avi-8-hawker-hurricane-av-4011-0b     → /de/uhr-…html   (same for es, it, nl)
  * writes the page of every product on sale from the language's product.html, with the
    title, description, canonical address, language alternates and Product data (price,
    stock, EAN, brand) already in the HTML — readable by every search engine, even without
    JavaScript. The page then works exactly like product.html?ref=… (same script);
  * French and English pages exist for every product on sale; another language's page exists
    only when that language's product.html exists AND the product has a full description in
    that language (desc_<lang>) — never a page half in English;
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
AVAIL = {'out': 'OutOfStock', 'preorder': 'PreOrder', 'order': 'BackOrder'}

# Per language: address word per type, type label, audience word (watches), title & description patterns
LANGS = {
    'fr': {
        'slug': {'montres': 'montre', 'bagues': 'bague', 'bracelets': 'bracelet', 'colliers': 'collier', 'boucles': 'boucles-d-oreilles', 'ecouteurs': 'ecouteurs'},
        'label': {'montres': 'Montre', 'bagues': 'Bague', 'bracelets': 'Bracelet', 'colliers': 'Collier', 'boucles': "Boucles d'oreilles", 'ecouteurs': 'Écouteurs'},
        'who': {'homme': 'homme', 'femme': 'femme', 'mixte': 'mixte', 'enfant': 'enfant'},
        'title': '{name} — {label}{who_after} {brand} | ROLF',
        'desc': '{name} ({ref}) — {label_low} {brand} à {price} €. Distributeur officiel, garantie 2 ans, livraison offerte en France dès 80 €.',
    },
    'en': {
        'slug': {'montres': 'watch', 'bagues': 'ring', 'bracelets': 'bracelet', 'colliers': 'necklace', 'boucles': 'earrings', 'ecouteurs': 'earbuds'},
        'label': {'montres': 'Watch', 'bagues': 'Ring', 'bracelets': 'Bracelet', 'colliers': 'Necklace', 'boucles': 'Earrings', 'ecouteurs': 'Earbuds'},
        'who': {'homme': "men's", 'femme': "women's", 'mixte': 'unisex', 'enfant': "kids'"},
        'title': '{name} — {who_before}{label_maybe_low} by {brand} | ROLF',
        'desc': '{name} ({ref}) — {brand} {label_low}, €{price}. Official retailer, 2-year warranty, delivery across Europe.',
    },
    'de': {
        'slug': {'montres': 'uhr', 'bagues': 'ring', 'bracelets': 'armband', 'colliers': 'halskette', 'boucles': 'ohrringe', 'ecouteurs': 'kopfhoerer'},
        'label': {'montres': 'Uhr', 'bagues': 'Ring', 'bracelets': 'Armband', 'colliers': 'Halskette', 'boucles': 'Ohrringe', 'ecouteurs': 'Kopfhörer'},
        'watch_who': {'homme': 'Herrenuhr', 'femme': 'Damenuhr', 'mixte': 'Unisex-Uhr', 'enfant': 'Kinderuhr'},
        'title': '{name} — {de_label} von {brand} | ROLF',
        'desc': '{name} ({ref}) — {de_label} von {brand} für {price} €. Offizieller Händler, 2 Jahre Garantie, Versand in ganz Europa.',
    },
}


def slugify(s):
    s = unicodedata.normalize('NFKD', str(s)).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')


def pname(p, lang):
    return (p.get('name_' + lang) if lang != 'fr' else None) or (p.get('name_en') if lang != 'fr' else None) or p['name']


def pdesc(p, lang):
    return p.get('desc') if lang == 'fr' else p.get('desc_' + lang)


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


def slug_key(lang):
    return 'slug' if lang == 'fr' else 'slug_' + lang


def make_slug(p, lang):
    kind = LANGS[lang]['slug'].get(p['type'], slugify(p['type']))
    name = name_part(p, pname(p, lang))
    if name == kind or name.startswith(kind + '-'):   # « bague-jackie-gold-bague-amalia » → « bague-jackie-gold-amalia »
        name = name[len(kind):].strip('-')
    parts = [kind, p['brand_slug'], name, slugify(p['ref'])]
    return '-'.join(x for x in parts if x)[:120].strip('-')


def listed(p):
    return (not p.get('retired') and p.get('img') and (p.get('availability') or 'in') != 'out'
            and (ROOT / 'images' / 'products' / p['img']).exists())


def esc(s):
    return html.escape(str(s), quote=True)


def url_of(p, lang):
    return BASE + ('' if lang == 'fr' else lang + '/') + p[slug_key(lang)] + '.html'


def price_txt(price):
    return (f'{price:.2f}'.replace('.00', ''))


def title_desc(p, lang):
    L = LANGS[lang]
    name = pname(p, lang)
    label = L['label'].get(p['type'], p['type'])
    price = price_txt(p['price'])
    if lang == 'fr':
        who = L['who'].get(p.get('public'), '')
        wa = ' ' + who if who and p['type'] == 'montres' else ''
        return (L['title'].format(name=name, label=label, who_after=wa, brand=p['brand']),
                L['desc'].format(name=name, ref=p['ref'], label_low=label.lower(), brand=p['brand'], price=price.replace('.', ',')))
    if lang == 'en':
        who = L['who'].get(p.get('public'), '')
        watch = who and p['type'] == 'montres'
        return (L['title'].format(name=name, who_before=(who + ' ') if watch else '', label_maybe_low=label.lower() if watch else label, brand=p['brand']),
                L['desc'].format(name=name, ref=p['ref'], brand=p['brand'], label_low=label.lower(), price=price))
    if lang == 'de':
        de_label = L['watch_who'].get(p.get('public')) if p['type'] == 'montres' else None
        de_label = de_label or label
        return (L['title'].format(name=name, de_label=de_label, brand=p['brand']),
                L['desc'].format(name=name, ref=p['ref'], de_label=de_label, brand=p['brand'], price=price.replace('.', ',')))
    raise ValueError(lang)


EU_COUNTRIES = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE']
SHIP_FR, SHIP_FR_FREE, SHIP_EU = 4.90, 80, 14.90   # keep in line with SHIPPING in js/main.js


def offer_extras(price):
    def rate(value, countries):
        return {'@type': 'OfferShippingDetails',
                'shippingRate': {'@type': 'MonetaryAmount', 'value': value, 'currency': 'EUR'},
                'shippingDestination': [{'@type': 'DefinedRegion', 'addressCountry': c} for c in countries]}
    return {
        'shippingDetails': [rate(0 if price >= SHIP_FR_FREE else SHIP_FR, ['FR']), rate(SHIP_EU, EU_COUNTRIES)],
        'hasMerchantReturnPolicy': {
            '@type': 'MerchantReturnPolicy', 'applicableCountry': ['FR'] + EU_COUNTRIES,
            'returnPolicyCategory': 'https://schema.org/MerchantReturnFiniteReturnWindow',
            'merchantReturnDays': 30, 'returnMethod': 'https://schema.org/ReturnByMail',
            'returnFees': 'https://schema.org/ReturnFeesCustomerResponsibility'},
    }


def product_ld(p, lang, url):
    name = pname(p, lang)
    desc = pdesc(p, lang) or ''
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
            **offer_extras(p['price']),
        },
    }
    ean = str(p.get('ean') or '')
    if re.fullmatch(r'\d{13}', ean):
        ld['gtin13'] = ean
    elif re.fullmatch(r'\d{8}|\d{12}|\d{14}', ean):
        ld['gtin'] = ean
    return json.dumps(ld, ensure_ascii=False).replace('</', '<\\/')


HOME_WORD = {'fr': 'Accueil', 'en': 'Home', 'de': 'Startseite', 'es': 'Inicio', 'it': 'Home', 'nl': 'Home'}
_CAT = {}


def category_links(p, lang):
    """[(name, file)] of the category page then the brand page of a product, when they exist."""
    if lang not in _CAT:
        import build_category_pages as C
        pages = set(json.loads((ROOT / 'data' / 'category_pages.json').read_text(encoding='utf-8'))) \
            if (ROOT / 'data' / 'category_pages.json').exists() else set()
        _CAT[lang] = (C, pages)
    C, pages = _CAT[lang]
    out = []
    prefix = '' if lang == 'fr' else lang + '/'

    def find(match):
        for c in C.CATS:
            if lang in c and match(c) and prefix + c[lang][0] + '.html' in pages and C.matches(p, c):
                return (c[lang][1], c[lang][0] + '.html')
        return None
    if p['type'] == 'montres':
        first = find(lambda c: c['f'] == {'type': ['montres'], 'public': [p['public']]}) or find(lambda c: c['key'] == 'montres')
    else:
        first = (find(lambda c: c['f'] == {'type': [p['type']], 'material': [p['material']]})
                 or find(lambda c: c['f'] == {'type': [p['type']]}))
    brand = find(lambda c: c['key'] == 'brand-' + p['brand_slug'])
    for x in (first, brand):
        if x and x not in out:
            out.append(x)
    return out


def related(p, products, n=6):
    """Similar products on sale: same type first, then same brand, audience, material, close price."""
    def score(c):
        return ((c['brand_slug'] == p['brand_slug']) * 3 + (c.get('public') == p.get('public')) * 2
                + (c.get('material') == p.get('material')) - abs(c['price'] - p['price']) / max(p['price'], 1))
    pool = [c for c in products if c['ref'] != p['ref'] and c['type'] == p['type'] and listed(c)]
    out, names = [], {p['name']}
    for c in sorted(pool, key=score, reverse=True):
        if c['name'] not in names:
            names.add(c['name'])
            out.append(c)
        if len(out) >= n:
            break
    return out


def static_parts(s, p, lang, langs, products):
    """Breadcrumb (category / brand pages) and similar products, written in the HTML."""
    url = url_of(p, lang)
    crumbs = category_links(p, lang)
    name = pname(p, lang)
    bc = f'<a href="index.html">{HOME_WORD[lang]}</a> / ' + ''.join(f'<a href="{esc(f)}">{esc(t)}</a> / ' for t, f in crumbs) + f'<span id="bcName">{esc(name)}</span>'
    s = re.sub(r'<div class="container breadcrumb-row" id="breadcrumbRow">.*?</div>',
               f'<div class="container breadcrumb-row" id="breadcrumbRow" data-static="1">\n  {bc}\n</div>', s, count=1, flags=re.S)
    base = BASE + ('' if lang == 'fr' else lang + '/')
    items = [{'@type': 'ListItem', 'position': 1, 'name': HOME_WORD[lang], 'item': base + 'index.html'}]
    items += [{'@type': 'ListItem', 'position': i + 2, 'name': t, 'item': base + f} for i, (t, f) in enumerate(crumbs)]
    items.append({'@type': 'ListItem', 'position': len(items) + 1, 'name': name, 'item': url})
    ld = json.dumps({'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': items}, ensure_ascii=False)
    s = s.replace('</head>', f'  <script type="application/ld+json" id="breadcrumbLd">{ld}</script>\n</head>', 1)
    root = '' if lang == 'fr' else '../'
    cards = []
    for c in related(p, products):
        if lang not in ('fr', 'en') and not pdesc(c, lang):
            continue
        href = esc(c[slug_key(lang)] + '.html')
        cn = esc(pname(c, lang))
        price = (f"{c['price']:.0f}" if c['price'] == int(c['price']) else f"{c['price']:.2f}".replace('.', ',')) + ' €'
        cards.append(f'<div class="product-card" data-static="1"><div class="product-img-wrap"><a href="{href}" class="card-track">'
                     f'<img src="{root}images/products/{esc(c["img"])}" alt="{cn}" loading="lazy" /></a></div>'
                     f'<div class="product-info"><div class="product-cat">{esc(c["brand"])}</div><a href="{href}" class="product-name">{cn}</a>'
                     f'<div class="product-footer"><div class="product-price"><span class="price-now">{price}</span></div></div></div></div>')
    s = s.replace('<div id="crossSellGrid" class="cross-sell-grid"></div>', f'<div id="crossSellGrid" class="cross-sell-grid">{"".join(cards)}</div>', 1)
    return s


def page(template, p, lang, langs, products=()):
    url = url_of(p, lang)
    title, desc = title_desc(p, lang)
    s = template
    s = s.replace("new URLSearchParams(location.search).get('ref') || 'ES-8326-01'", json.dumps(p['ref']))
    s = re.sub(r'<title id="pageTitle"[^>]*>.*?</title>', f'<title id="pageTitle" data-static="1">{esc(title)}</title>', s, count=1)
    s = re.sub(r'(<meta name="description" id="pageMetaDesc" content=")[^"]*(")', lambda m: m.group(1) + esc(desc) + m.group(2), s, count=1)
    s = re.sub(r'\s*<link rel="alternate" hreflang="[a-zA-Z-]+" href="[^"]*" />', '', s)
    alts = ''.join(f'\n  <link rel="alternate" hreflang="{l}" href="{url_of(p, l)}" />' for l in langs)
    alts += f'\n  <link rel="alternate" hreflang="x-default" href="{url_of(p, "en")}" />'
    s = re.sub(r'(\n\s*<link rel="canonical")', alts + r'\1', s, count=1)
    s = re.sub(r'<link rel="canonical" href="[^"]*" />', f'<link rel="canonical" href="{url}" />', s, count=1)
    s = re.sub(r'<meta property="og:url" content="[^"]*" />', f'<meta property="og:url" content="{url}" />', s, count=1)
    for tag in ('property="og:title"', 'name="twitter:title"'):
        s = re.sub(rf'<meta {tag} content="[^"]*" />', f'<meta {tag} content="{esc(title)}" />', s, count=1)
    for tag in ('property="og:description"', 'name="twitter:description"'):
        s = re.sub(rf'<meta {tag} content="[^"]*" />', f'<meta {tag} content="{esc(desc)}" />', s, count=1)
    s = s.replace('</head>', f'  <meta property="og:image" content="{BASE}images/products/{esc(p["img"])}" />\n'
                             f'  <script type="application/ld+json" id="productLd">{product_ld(p, lang, url)}</script>\n</head>', 1)
    s = static_parts(s, p, lang, langs, products)
    return s.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + MARK, 1)


def sitemap(entries):
    today = date.today().isoformat()
    old = SITEMAP.read_text(encoding='utf-8') if SITEMAP.exists() else ''
    keep = [b for b in re.findall(r'  <url>.*?</url>\n', old, flags=re.S) if '<!-- product -->' not in b]
    out = []
    for p, langs in entries:
        alts = ''.join(f'    <xhtml:link rel="alternate" hreflang="{l}" href="{url_of(p, l)}" />\n' for l in langs)
        alts += f'    <xhtml:link rel="alternate" hreflang="x-default" href="{url_of(p, "en")}" />\n'
        for l in langs:
            out.append(f'  <url><!-- product -->\n    <loc>{url_of(p, l)}</loc>\n{alts}    <lastmod>{today}</lastmod>\n  </url>\n')
    SITEMAP.write_text('<?xml version="1.0" encoding="UTF-8"?>\n'
                       '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n'
                       '        xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' + ''.join(keep) + ''.join(out) + '</urlset>\n',
                       encoding='utf-8')


def main():
    products = json.loads(PRODUCTS.read_text(encoding='utf-8'))
    seen = {}
    for p in products:
        for lang in LANGS:
            key, s = slug_key(lang), make_slug(p, lang)
            if (key, s) in seen and seen[(key, s)] != p['ref']:
                s = f"{s}-{slugify(p['ref'])}"
            seen[(key, s)] = p['ref']
            p[key] = s
    PRODUCTS.write_text(json.dumps(products, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

    tpl = {l: (ROOT / ('product.html' if l == 'fr' else f'{l}/product.html')) for l in LANGS}
    tpl = {l: f.read_text(encoding='utf-8') for l, f in tpl.items() if f.exists()}
    wanted, entries = set(), []
    for p in (x for x in products if listed(x)):
        langs = [l for l in LANGS if l in tpl and (l in ('fr', 'en') or pdesc(p, l))]
        entries.append((p, langs))
        for lang in langs:
            rel = ('' if lang == 'fr' else lang + '/') + p[slug_key(lang)] + '.html'
            wanted.add(rel)
            path = ROOT / rel
            new = page(tpl[lang], p, lang, langs, products)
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
    sitemap(entries)
    per = {l: sum(1 for r in wanted if (r.startswith(l + '/') if l != 'fr' else '/' not in r)) for l in LANGS}
    print(f'Product pages: {len(entries)} products on sale → {len(wanted)} pages {per}, {removed} removed.')


if __name__ == '__main__':
    main()
