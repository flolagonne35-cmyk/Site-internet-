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
import sys
import urllib.parse
import html
import json
import re
import unicodedata
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from pause import is_paused, write_state, open_if_launched, is_private_url  # noqa: E402
import sitemap_tools as ST  # noqa: E402
import warranty  # noqa: E402
from seo_fit import fit_desc, fit_title  # noqa: E402
PRODUCTS = ROOT / 'data' / 'products.json'
MANIFEST = ROOT / 'data' / 'product_pages.json'
SITEMAP = ROOT / 'sitemap.xml'
BASE = 'https://maisonrolf.com/'
MARK = '<!-- page produit générée par scripts/build_product_pages.py — ne pas modifier à la main -->'
AVAIL = {'out': 'OutOfStock', 'preorder': 'PreOrder', 'order': 'BackOrder'}
REVIEWS_FILE = ROOT / 'data' / 'reviews.json'   # written by scripts/fetch_reviews.py
REVIEWS = json.loads(REVIEWS_FILE.read_text(encoding='utf-8')) if REVIEWS_FILE.exists() else {}
REVIEW_T = {   # « 4,5 · 3 avis » next to the price, and the month of each review
    'fr': ('avis', 'avis', 'fr', ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']),
    'en': ('review', 'reviews', 'en', ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']),
    'de': ('Bewertung', 'Bewertungen', 'de', ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']),
    'es': ('opinión', 'opiniones', 'es', ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']),
    'it': ('recensione', 'recensioni', 'it', ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']),
    'nl': ('review', 'reviews', 'nl', ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']),
}

# Per language: address word per type, type label, audience word (watches), title & description patterns
LANGS = {
    'fr': {
        'slug': {'montres': 'montre', 'bagues': 'bague', 'bracelets': 'bracelet', 'colliers': 'collier', 'boucles': 'boucles-d-oreilles', 'ecouteurs': 'ecouteurs'},
        'label': {'montres': 'Montre', 'bagues': 'Bague', 'bracelets': 'Bracelet', 'colliers': 'Collier', 'boucles': "Boucles d'oreilles", 'ecouteurs': 'Écouteurs'},
        'who': {'homme': 'homme', 'femme': 'femme', 'mixte': 'mixte', 'enfant': 'enfant'},
        'title': '{name} — {label}{who_after} {brand} | ROLF',
        'desc': '{name} ({ref}) — {label_low} {brand} à {price} €. Distributeur officiel, garantie {war}, livraison offerte en France dès 70 €.',
    },
    'en': {
        'slug': {'montres': 'watch', 'bagues': 'ring', 'bracelets': 'bracelet', 'colliers': 'necklace', 'boucles': 'earrings', 'ecouteurs': 'earbuds'},
        'label': {'montres': 'Watch', 'bagues': 'Ring', 'bracelets': 'Bracelet', 'colliers': 'Necklace', 'boucles': 'Earrings', 'ecouteurs': 'Earbuds'},
        'who': {'homme': "men's", 'femme': "women's", 'mixte': 'unisex', 'enfant': "kids'"},
        'title': '{name} — {who_before}{label_maybe_low} by {brand} | ROLF',
        'desc': '{name} ({ref}) — {brand} {label_low}, €{price}. Official retailer, {war} warranty, delivery across Europe.',
    },
    'de': {
        'slug': {'montres': 'uhr', 'bagues': 'ring', 'bracelets': 'armband', 'colliers': 'halskette', 'boucles': 'ohrringe', 'ecouteurs': 'kopfhoerer'},
        'label': {'montres': 'Uhr', 'bagues': 'Ring', 'bracelets': 'Armband', 'colliers': 'Halskette', 'boucles': 'Ohrringe', 'ecouteurs': 'Kopfhörer'},
        'watch_who': {'homme': 'Herrenuhr', 'femme': 'Damenuhr', 'mixte': 'Unisex-Uhr', 'enfant': 'Kinderuhr'},
        'title': '{name} — {de_label} von {brand} | ROLF',
        'desc': '{name} ({ref}) — {de_label} von {brand} für {price} €. Offizieller Händler, {war} Garantie, Versand in ganz Europa.',
    },
    'es': {
        'slug': {'montres': 'reloj', 'bagues': 'anillo', 'bracelets': 'pulsera', 'colliers': 'collar', 'boucles': 'pendientes', 'ecouteurs': 'auriculares'},
        'label': {'montres': 'Reloj', 'bagues': 'Anillo', 'bracelets': 'Pulsera', 'colliers': 'Collar', 'boucles': 'Pendientes', 'ecouteurs': 'Auriculares'},
        'watch_who': {'homme': 'Reloj de hombre', 'femme': 'Reloj de mujer', 'mixte': 'Reloj unisex', 'enfant': 'Reloj infantil'},
        'title': '{name} — {de_label} {brand} | ROLF',
        'desc': '{name} ({ref}) — {de_label} {brand} por {price} €. Distribuidor oficial, {war} de garantía, envío a toda Europa.',
    },
    'it': {
        'slug': {'montres': 'orologio', 'bagues': 'anello', 'bracelets': 'bracciale', 'colliers': 'collana', 'boucles': 'orecchini', 'ecouteurs': 'auricolari'},
        'label': {'montres': 'Orologio', 'bagues': 'Anello', 'bracelets': 'Bracciale', 'colliers': 'Collana', 'boucles': 'Orecchini', 'ecouteurs': 'Auricolari'},
        'watch_who': {'homme': 'Orologio da uomo', 'femme': 'Orologio da donna', 'mixte': 'Orologio unisex', 'enfant': 'Orologio per bambini'},
        'title': '{name} — {de_label} {brand} | ROLF',
        'desc': '{name} ({ref}) — {de_label} {brand} a {price} €. Rivenditore ufficiale, garanzia {war}, spedizione in tutta Europa.',
    },
    'nl': {
        'slug': {'montres': 'horloge', 'bagues': 'ring', 'bracelets': 'armband', 'colliers': 'ketting', 'boucles': 'oorbellen', 'ecouteurs': 'oordopjes'},
        'label': {'montres': 'Horloge', 'bagues': 'Ring', 'bracelets': 'Armband', 'colliers': 'Ketting', 'boucles': 'Oorbellen', 'ecouteurs': 'Oordopjes'},
        'watch_who': {'homme': 'Herenhorloge', 'femme': 'Dameshorloge', 'mixte': 'Unisex horloge', 'enfant': 'Kinderhorloge'},
        'title': '{name} — {de_label} van {brand} | ROLF',
        'desc': '{name} ({ref}) — {de_label} van {brand} voor € {price}. Officiële dealer, {war} garantie, verzending naar heel Europa.',
    },
}


# Warranty per kind of product: watches 2 years, jewellery 1 year (same as the FAQ and the page script)
WAR = {'fr': ('2 ans', '1 an'), 'en': ('2-year', '1-year'), 'de': ('2 Jahre', '1 Jahr'),
       'es': ('2 años', '1 año'), 'it': ('2 anni', '1 anno'), 'nl': ('2 jaar', '1 jaar')}
WAR_BADGE = {'fr': ('Garantie 2 ans', 'Garantie 1 an'), 'en': ('2-year warranty', '1-year warranty'),
             'de': ('2 Jahre Garantie', '1 Jahr Garantie'), 'es': ('2 años de garantía', '1 año de garantía'),
             'it': ('Garanzia 2 anni', 'Garanzia 1 anno'), 'nl': ('2 jaar garantie', '1 jaar garantie')}


def war_of(p, lang, table=WAR):
    return table[lang][0 if p['type'] == 'montres' else 1]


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
            and not is_paused(p)   # brand on pause (data/paused_brands.json)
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
                L['desc'].format(name=name, ref=p['ref'], label_low=label.lower(), brand=p['brand'], price=price.replace('.', ','), war=war_of(p, lang)))
    if lang == 'en':
        who = L['who'].get(p.get('public'), '')
        watch = who and p['type'] == 'montres'
        return (L['title'].format(name=name, who_before=(who + ' ') if watch else '', label_maybe_low=label.lower() if watch else label, brand=p['brand']),
                L['desc'].format(name=name, ref=p['ref'], brand=p['brand'], label_low=label.lower(), price=price, war=war_of(p, lang)))
    if lang in ('de', 'es', 'it', 'nl'):
        de_label = L['watch_who'].get(p.get('public')) if p['type'] == 'montres' else None
        de_label = de_label or label
        return (L['title'].format(name=name, de_label=de_label, brand=p['brand']),
                L['desc'].format(name=name, ref=p['ref'], de_label=de_label, brand=p['brand'], price=price.replace('.', ','), war=war_of(p, lang)))
    raise ValueError(lang)


# Shipping zones — keep in line with SHIPPING in js/main.js and supabase/functions/create-checkout
# (Ocarat grid, final prices): (cost, free from, countries)
SHIP_ZONES = [(7.90, 70, ['FR', 'MC']), (6.90, None, ['BE']),
              (15.00, None, ['AT', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE']),
              (18.00, None, ['CH', 'LI']), (18.00, None, ['GB', 'NO', 'IS', 'TR', 'RS', 'SM', 'AD', 'ME', 'AL', 'MK', 'BA']),
              (25.08, None, ['GP', 'MQ', 'GF', 'RE', 'YT', 'PF', 'PM', 'BL', 'MF']),
              (35.00, None, ['CA', 'MX', 'BR', 'AR', 'CL', 'CO', 'PE', 'UY']),
              (35.00, None, ['CN', 'JP', 'IN', 'SG', 'AE', 'SA', 'HK', 'KR', 'TW', 'TH', 'MY', 'QA', 'KW', 'BH', 'OM']),
              (49.00, None, ['NC', 'AU', 'NZ', 'PH', 'WF'])]
EU_COUNTRIES = SHIP_ZONES[1][2] + SHIP_ZONES[2][2]


def ship_cost(price, zone):
    cost, free, _ = zone
    return 0 if free is not None and price >= free else cost


def offer_extras(price):
    def rate(value, countries):
        return {'@type': 'OfferShippingDetails',
                'shippingRate': {'@type': 'MonetaryAmount', 'value': value, 'currency': 'EUR'},
                'shippingDestination': [{'@type': 'DefinedRegion', 'addressCountry': c} for c in countries]}
    return {
        'shippingDetails': [rate(ship_cost(price, z), z[2]) for z in SHIP_ZONES],
        'hasMerchantReturnPolicy': {
            '@type': 'MerchantReturnPolicy', 'applicableCountry': ['FR'] + EU_COUNTRIES,
            'returnPolicyCategory': 'https://schema.org/MerchantReturnFiniteReturnWindow',
            'merchantReturnDays': 30, 'returnMethod': 'https://schema.org/ReturnByMail',
            'returnFees': 'https://schema.org/ReturnFeesCustomerResponsibility'},
    }


def gtin_ok(code):
    """True for an EAN/GTIN of 8, 12, 13 or 14 digits whose last digit (check digit) is right."""
    if not re.fullmatch(r'\d{8}|\d{12,14}', code or ''):
        return False
    d = [int(c) for c in code][::-1]
    return (10 - sum(x * (3 if i % 2 == 0 else 1) for i, x in enumerate(d[1:])) % 10) % 10 == d[0]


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
    rv = REVIEWS.get(p['ref'])
    if rv and rv['n']:
        # Real customer reviews only (Supabase, posted from customer accounts): never invented
        ld['aggregateRating'] = {'@type': 'AggregateRating', 'ratingValue': f"{rv['avg']:.1f}", 'reviewCount': rv['n'], 'bestRating': 5, 'worstRating': 1}
        ld['review'] = [{'@type': 'Review', 'reviewRating': {'@type': 'Rating', 'ratingValue': r['r'], 'bestRating': 5, 'worstRating': 1},
                         'author': {'@type': 'Person', 'name': r['a']}, 'datePublished': r['d'], 'reviewBody': r['b']} for r in rv['items']]
    ean = str(p.get('ean') or '').strip()
    if not gtin_ok(ean):
        ean = ''   # a wrong code (bad check digit) gets the product refused by Google Shopping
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
    # Chain: the next 2 products of the same brand (by reference) always come first, so that every
    # product page is linked from at least 2 others (no « orphan » page Google cannot reach)
    # (all the brand's products, grouped by type: a lone product, e.g. earbuds, is chained to the brand's watches)
    chain = sorted([c for c in products if c['brand_slug'] == p['brand_slug'] and listed(c)],
                   key=lambda c: (c['type'], c['ref']))
    refs = [c['ref'] for c in chain]
    nxt = []
    if p['ref'] in refs and len(chain) > 1:
        i = refs.index(p['ref'])
        nxt = [chain[(i + k) % len(chain)] for k in (1, 2) if chain[(i + k) % len(chain)]['ref'] != p['ref']]
    out, names = [], {p['name']}
    for c in nxt:
        if c not in out:
            out.append(c)
            names.add(c['name'])
    for c in sorted(pool, key=score, reverse=True):
        if c in out:
            continue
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
                     f'<img src="{root}images/thumbs/{esc(re.sub(r"[.](jpe?g|png)$", ".webp", c["img"], flags=re.I))}" data-full="{root}images/products/{esc(c["img"])}" alt="{cn}" loading="lazy" '
                     f'onerror="if(this.dataset.full){{this.src=this.dataset.full;this.dataset.full=\'\'}}" /></a></div>'
                     f'<div class="product-info"><div class="product-cat">{esc(c["brand"])}</div><a href="{href}" class="product-name">{cn}</a>'
                     f'<div class="product-footer"><div class="product-price"><span class="price-now">{price}</span></div></div></div></div>')
    s = s.replace('<div id="crossSellGrid" class="cross-sell-grid"></div>', f'<div id="crossSellGrid" class="cross-sell-grid">{"".join(cards)}</div>', 1)
    # Reviews written in the page (what the structured data describes must be visible)
    rv = REVIEWS.get(p['ref'])
    if rv and rv['n']:
        one, many, _, months = REVIEW_T[lang]
        avg = f"{rv['avg']:.1f}".replace('.', ',') if lang != 'en' else f"{rv['avg']:.1f}"
        s = re.sub(r'(<button type="button" class="product-stars review-link" id="reviewLink"[^>]*>).*?(</button>)',
                   lambda m: m.group(1) + f"★ {avg} · {rv['n']} {one if rv['n'] == 1 else many}" + m.group(2), s, count=1, flags=re.S)
        cards = ''.join(
            f'<div class="testi-card reveal visible"><div class="testi-stars">{"★" * r["r"]}{"☆" * (5 - r["r"])}</div>'
            f'<p class="testi-text">« {esc(r["b"])} »</p><div class="testi-author"><div class="testi-avatar">{esc(r["a"][:1].upper())}</div>'
            f'<div><div class="testi-name">{esc(r["a"])}</div><div class="testi-loc">{months[int(r["d"][5:7]) - 1]} {r["d"][:4]}</div></div></div></div>'
            for r in rv['items'])
        s = s.replace('<div class="testimonials-grid" id="reviewsGrid"></div>', f'<div class="testimonials-grid" id="reviewsGrid" data-avg="{rv["avg"]}" data-n="{rv["n"]}">{cards}</div>', 1)
        s = s.replace('<section class="testimonials-section" id="reviewsSection" style="display:none">', '<section class="testimonials-section" id="reviewsSection">', 1)
    return s


def _atm(wr):
    """Water resistance in ATM from '5 ATM', '50 m', 'IP68 (5 ATM)'; None if unknown (IP68 alone)."""
    m = re.search(r'(\d+)\s*ATM', wr or '', re.I)
    if m:
        return int(m.group(1))
    m = re.search(r'(\d+)\s*m\b', wr or '')
    return int(m.group(1)) / 10 if m else None


FAQ_T = {
    'fr': dict(title='Questions fréquentes', ship_q='Quand vais-je recevoir ma commande ?',
               ship_in='En stock : expédition sous {lead} ouvrés. Livraison en France 7,90 €, offerte dès 70 € ; Union européenne 15 € ; autres pays selon la destination. Un lien de suivi vous est envoyé dès l\'expédition.',
               ship_pre='Précommande : disponible à partir du {date}, puis expédition sous quelques jours ouvrés.',
               ship_pre_nodate='Précommande : la date de disponibilité sera bientôt communiquée ; nous vous prévenons dès l\'expédition.',
               ret_q='Puis-je retourner cet article ?',
               ret_a='Oui, vous disposez de 30 jours après réception pour le retourner, non porté et dans son emballage d\'origine (délai légal de 14 jours étendu par ROLF). Les frais de retour sont à votre charge, sauf article défectueux.',
               war_q='Quelle est la garantie ?', war_a='{type} par une garantie de {years} contre les défauts de fabrication, en plus des garanties légales.',
               auth_q='Est-ce un produit authentique ?', auth_a='Oui. ROLF est distributeur officiel : ce produit {brand} provient directement de la marque ou de son distributeur officiel en France.',
               wr_q='Cette montre est-elle étanche ?',
               wr={3: 'Étanche 3 ATM ({wr}) : résiste aux éclaboussures et à la pluie, mais pas à la douche ni à la baignade.',
                   5: 'Étanche 5 ATM ({wr}) : résiste aux éclaboussures et à une douche occasionnelle ; évitez la baignade.',
                   10: 'Étanche {wr} : convient à la natation.', 20: 'Étanche {wr} : convient à la natation et à la plongée avec masque et tuba ; montre pensée pour l\'eau.'},
               wr_ip='Indice {wr} : protection contre la poussière et l\'eau. Pour la baignade, référez-vous aux indications de la marque.',
               size_q='Comment choisir ma taille ?', size_a='Tailles disponibles : {sizes}. Mesurez le diamètre intérieur d\'une bague que vous portez déjà, ou faites mesurer votre doigt chez un bijoutier. Un échange de taille est possible sous 30 jours.',
               gold_q='Est-ce de l\'or massif ?', gold_a='Oui : or 14 carats (585/1000), plus résistant aux rayures que l\'or 18 carats, idéal pour être porté tous les jours.',
               silver_q='En quelle matière est ce bijou ?', silver_a='Argent 925 (argent sterling, 92,5 % d\'argent pur){plating}.',
               plated=', doré', rhodium=', rhodié',
               years={'w': '2 ans', 'j': '1 an'}, type={'montres': 'Cette montre est couverte', 'bagues': 'Cette bague est couverte', 'bracelets': 'Ce bracelet est couvert', 'colliers': 'Ce collier est couvert', 'boucles': 'Cette paire de boucles d\'oreilles est couverte', 'ecouteurs': 'Ce produit est couvert'},
               lead={'w': '2 à 4 jours', 'orus': '10 jours', 'jackie': '15 jours'}),
    'en': dict(title='Frequently asked questions', ship_q='When will I receive it?',
               ship_in='In stock: ships within {lead} business days. Delivery in France €7.90, free from €70; European Union €15; other countries depending on the destination. A tracking link is sent as soon as it ships.',
               ship_pre='Pre-order: available from {date}, then ships within a few business days.',
               ship_pre_nodate='Pre-order: the availability date will be announced soon; you will be notified as soon as it ships.',
               ret_q='Can I return this item?',
               ret_a='Yes, you have 30 days after receipt to return it, unworn and in its original packaging (the 14-day legal period, extended by ROLF). Return shipping is at your expense, unless the item is faulty.',
               war_q='What warranty applies?', war_a='{type} is covered by a {years} warranty against manufacturing defects, on top of your statutory rights.',
               auth_q='Is it genuine?', auth_a='Yes. ROLF is an official retailer: this {brand} product comes straight from the brand or its official distributor in France.',
               wr_q='Is this watch water-resistant?',
               wr={3: 'Water-resistant to 3 ATM ({wr}): withstands splashes and rain, but not showering or swimming.',
                   5: 'Water-resistant to 5 ATM ({wr}): withstands splashes and an occasional shower; avoid swimming.',
                   10: 'Water-resistant to {wr}: suitable for swimming.', 20: 'Water-resistant to {wr}: suitable for swimming and snorkelling; a watch made for the water.'},
               wr_ip='{wr} rating: protected against dust and water. For swimming, follow the brand\'s guidance.',
               size_q='How do I choose my size?', size_a='Available sizes: {sizes}. Measure the inner diameter of a ring you already wear, or have your finger measured by a jeweller. Size exchanges are possible within 30 days.',
               gold_q='Is it solid gold?', gold_a='Yes: 14-carat gold (585), more scratch-resistant than 18k, ideal for everyday wear.',
               silver_q='What is this piece made of?', silver_a='925 sterling silver (92.5% pure silver){plating}.',
               plated=', gold-plated', rhodium=', rhodium-plated',
               years={'w': '2-year', 'j': '1-year'}, type={'montres': 'This watch', 'bagues': 'This ring', 'bracelets': 'This bracelet', 'colliers': 'This necklace', 'boucles': 'This pair of earrings', 'ecouteurs': 'This product'},
               lead={'w': '2–4', 'orus': '10', 'jackie': '15'}),
    'de': dict(title='Häufige Fragen', ship_q='Wann kommt meine Bestellung an?',
               ship_in='Auf Lager: Versand innerhalb von {lead} Werktagen. Lieferung in die EU für 15 €, andere Länder je nach Ziel (Frankreich: 7,90 €, ab 70 € kostenlos). Sobald das Paket unterwegs ist, erhalten Sie einen Link zur Sendungsverfolgung.',
               ship_pre='Vorbestellung: verfügbar ab {date}, danach Versand innerhalb weniger Werktage.',
               ship_pre_nodate='Vorbestellung: Das Verfügbarkeitsdatum wird bald bekannt gegeben; Sie werden beim Versand benachrichtigt.',
               ret_q='Kann ich den Artikel zurückgeben?',
               ret_a='Ja, Sie haben 30 Tage ab Erhalt Zeit, ihn ungetragen und in der Originalverpackung zurückzusenden (gesetzliche Frist von 14 Tagen, von ROLF verlängert). Die Rücksendekosten trägt der Kunde, außer bei defekten Artikeln.',
               war_q='Welche Garantie gilt?', war_a='{type} hat {years} Garantie auf Herstellungsfehler, zusätzlich zu Ihren gesetzlichen Rechten.',
               auth_q='Ist das Produkt echt?', auth_a='Ja. ROLF ist offizieller Händler: Dieses Produkt von {brand} stammt direkt von der Marke oder ihrem offiziellen Vertrieb in Frankreich.',
               wr_q='Ist diese Uhr wasserdicht?',
               wr={3: 'Wasserdicht bis 3 ATM ({wr}): spritzwassergeschützt und regenfest, aber nicht zum Duschen oder Schwimmen.',
                   5: 'Wasserdicht bis 5 ATM ({wr}): spritzwassergeschützt und für gelegentliches Duschen geeignet; nicht zum Schwimmen.',
                   10: 'Wasserdicht bis {wr}: zum Schwimmen geeignet.', 20: 'Wasserdicht bis {wr}: zum Schwimmen und Schnorcheln geeignet – eine Uhr fürs Wasser.'},
               wr_ip='Schutzklasse {wr}: geschützt gegen Staub und Wasser. Zum Schwimmen beachten Sie bitte die Angaben der Marke.',
               size_q='Wie wähle ich meine Größe?', size_a='Verfügbare Größen: {sizes}. Messen Sie den Innendurchmesser eines Rings, den Sie bereits tragen, oder lassen Sie Ihren Finger beim Juwelier messen. Ein Größenumtausch ist innerhalb von 30 Tagen möglich.',
               gold_q='Ist das massives Gold?', gold_a='Ja: 14 Karat Gold (585), kratzfester als 18 Karat, ideal für jeden Tag.',
               silver_q='Aus welchem Material ist das Schmuckstück?', silver_a='925er Sterlingsilber (92,5 % Feinsilber){plating}.',
               plated=', vergoldet', rhodium=', rhodiniert',
               years={'w': '2 Jahre', 'j': '1 Jahr'}, type={'montres': 'Diese Uhr', 'bagues': 'Dieser Ring', 'bracelets': 'Dieses Armband', 'colliers': 'Diese Halskette', 'boucles': 'Dieses Paar Ohrringe', 'ecouteurs': 'Dieses Produkt'},
               lead={'w': '2–4', 'orus': '10', 'jackie': '15'}),
}
FAQ_T['es'] = dict(title='Preguntas frecuentes', ship_q='¿Cuándo recibiré mi pedido?',
               ship_in='En stock: envío en {lead} días laborables. Entrega en la UE por 15 €, otros países según el destino (Francia: 7,90 €, gratis desde 70 €). Recibirás un enlace de seguimiento en cuanto se envíe.',
               ship_pre='Reserva: disponible a partir del {date}; después, envío en pocos días laborables.',
               ship_pre_nodate='Reserva: la fecha de disponibilidad se anunciará pronto; te avisaremos en cuanto se envíe.',
               ret_q='¿Puedo devolver este artículo?',
               ret_a='Sí, tienes 30 días desde la recepción para devolverlo sin usar y en su embalaje original (plazo legal de 14 días ampliado por ROLF). Los gastos de devolución corren a tu cargo, salvo si el artículo es defectuoso.',
               war_q='¿Qué garantía tiene?', war_a='{type} tiene una garantía de {years} contra defectos de fabricación, además de tus derechos legales.',
               auth_q='¿Es un producto original?', auth_a='Sí. ROLF es distribuidor oficial: este producto de {brand} procede directamente de la marca o de su distribuidor oficial en Francia.',
               wr_q='¿Es resistente al agua este reloj?',
               wr={3: 'Resistente al agua 3 ATM ({wr}): soporta salpicaduras y lluvia, pero no la ducha ni el baño.',
                   5: 'Resistente al agua 5 ATM ({wr}): soporta salpicaduras y alguna ducha ocasional; evita bañarte con él.',
                   10: 'Resistente al agua {wr}: apto para nadar.', 20: 'Resistente al agua {wr}: apto para nadar y para snorkel; un reloj pensado para el agua.'},
               wr_ip='Protección {wr}: resistente al polvo y al agua. Para bañarte, sigue las indicaciones de la marca.',
               size_q='¿Cómo elijo mi talla?', size_a='Tallas disponibles: {sizes}. Mide el diámetro interior de un anillo que ya lleves o pide que te midan el dedo en una joyería. Puedes cambiar la talla en un plazo de 30 días.',
               gold_q='¿Es oro macizo?', gold_a='Sí: oro de 14 quilates (585), más resistente a los arañazos que el de 18 quilates, ideal para llevar a diario.',
               silver_q='¿De qué material es esta joya?', silver_a='Plata de ley 925 (92,5 % de plata pura){plating}.',
               plated=', dorada', rhodium=', rodiada',
               years={'w': '2 años', 'j': '1 año'}, type={'montres': 'Este reloj', 'bagues': 'Este anillo', 'bracelets': 'Esta pulsera', 'colliers': 'Este collar', 'boucles': 'Este par de pendientes', 'ecouteurs': 'Este producto'},
               lead={'w': '2–4', 'orus': '10', 'jackie': '15'})
FAQ_T['it'] = dict(title='Domande frequenti', ship_q='Quando riceverò il mio ordine?',
               ship_in='Disponibile: spedizione in {lead} giorni lavorativi. Consegna nell’UE a 15 €, altri paesi secondo la destinazione (Francia: 7,90 €, gratuita da 70 €). Riceverai un link di tracciamento appena l’ordine parte.',
               ship_pre='Preordine: disponibile dal {date}, poi spedizione in pochi giorni lavorativi.',
               ship_pre_nodate='Preordine: la data di disponibilità sarà comunicata a breve; ti avviseremo alla spedizione.',
               ret_q='Posso restituire questo articolo?',
               ret_a='Sì, hai 30 giorni dal ricevimento per restituirlo non indossato e nella confezione originale (termine legale di 14 giorni esteso da ROLF). Le spese di reso sono a tuo carico, salvo articolo difettoso.',
               war_q='Quale garanzia è prevista?', war_a='{type} ha una garanzia di {years} contro i difetti di fabbricazione, oltre ai tuoi diritti di legge.',
               auth_q='È un prodotto originale?', auth_a='Sì. ROLF è rivenditore ufficiale: questo prodotto {brand} arriva direttamente dal marchio o dal suo distributore ufficiale in Francia.',
               wr_q='Questo orologio è impermeabile?',
               wr={3: 'Impermeabile 3 ATM ({wr}): resiste a schizzi e pioggia, ma non alla doccia né al bagno.',
                   5: 'Impermeabile 5 ATM ({wr}): resiste a schizzi e a una doccia occasionale; evita di nuotarci.',
                   10: 'Impermeabile {wr}: adatto al nuoto.', 20: 'Impermeabile {wr}: adatto al nuoto e allo snorkeling; un orologio pensato per l’acqua.'},
               wr_ip='Protezione {wr}: resistente a polvere e acqua. Per il bagno segui le indicazioni del marchio.',
               size_q='Come scelgo la mia misura?', size_a='Misure disponibili: {sizes}. Misura il diametro interno di un anello che porti già o fatti misurare il dito da un gioielliere. Puoi cambiare misura entro 30 giorni.',
               gold_q='È oro massiccio?', gold_a='Sì: oro 14 carati (585), più resistente ai graffi dell’oro 18 carati, ideale da indossare ogni giorno.',
               silver_q='Di che materiale è questo gioiello?', silver_a='Argento sterling 925 (92,5 % di argento puro){plating}.',
               plated=', dorato', rhodium=', rodiato',
               years={'w': '2 anni', 'j': '1 anno'}, type={'montres': 'Questo orologio', 'bagues': 'Questo anello', 'bracelets': 'Questo bracciale', 'colliers': 'Questa collana', 'boucles': 'Questo paio di orecchini', 'ecouteurs': 'Questo prodotto'},
               lead={'w': '2–4', 'orus': '10', 'jackie': '15'})
FAQ_T['nl'] = dict(title='Veelgestelde vragen', ship_q='Wanneer ontvang ik mijn bestelling?',
               ship_in='Op voorraad: verzonden binnen {lead} werkdagen. Levering in de EU voor € 15, andere landen afhankelijk van de bestemming (Frankrijk: € 7,90, gratis vanaf € 70). Je krijgt een trackinglink zodra je bestelling vertrekt.',
               ship_pre='Pre-order: beschikbaar vanaf {date}, daarna verzonden binnen enkele werkdagen.',
               ship_pre_nodate='Pre-order: de leverdatum volgt binnenkort; we laten het je weten zodra het verzonden wordt.',
               ret_q='Kan ik dit artikel terugsturen?',
               ret_a='Ja, je hebt 30 dagen na ontvangst om het ongedragen en in de originele verpakking terug te sturen (wettelijke termijn van 14 dagen, door ROLF verlengd). De retourkosten zijn voor jouw rekening, behalve bij een defect artikel.',
               war_q='Welke garantie geldt er?', war_a='{type} heeft {years} garantie tegen fabricagefouten, naast je wettelijke rechten.',
               auth_q='Is dit een origineel product?', auth_a='Ja. ROLF is officiële dealer: dit product van {brand} komt rechtstreeks van het merk of van de officiële distributeur in Frankrijk.',
               wr_q='Is dit horloge waterdicht?',
               wr={3: 'Waterdicht 3 ATM ({wr}): bestand tegen spatten en regen, maar niet tegen douchen of zwemmen.',
                   5: 'Waterdicht 5 ATM ({wr}): bestand tegen spatten en af en toe een douche; niet mee zwemmen.',
                   10: 'Waterdicht {wr}: geschikt om mee te zwemmen.', 20: 'Waterdicht {wr}: geschikt voor zwemmen en snorkelen; een horloge gemaakt voor het water.'},
               wr_ip='Bescherming {wr}: bestand tegen stof en water. Volg voor zwemmen de aanwijzingen van het merk.',
               size_q='Hoe kies ik mijn maat?', size_a='Beschikbare maten: {sizes}. Meet de binnendiameter van een ring die je al draagt of laat je vinger opmeten bij een juwelier. Je kunt binnen 30 dagen van maat ruilen.',
               gold_q='Is het massief goud?', gold_a='Ja: 14 karaat goud (585), krasbestendiger dan 18 karaat, ideaal om elke dag te dragen.',
               silver_q='Van welk materiaal is dit sieraad?', silver_a='925 sterling zilver (92,5 % puur zilver){plating}.',
               plated=', verguld', rhodium=', gerhodineerd',
               years={'w': '2 jaar', 'j': '1 jaar'}, type={'montres': 'Dit horloge', 'bagues': 'Deze ring', 'bracelets': 'Deze armband', 'colliers': 'Deze ketting', 'boucles': 'Dit paar oorbellen', 'ecouteurs': 'Dit product'},
               lead={'w': '2–4', 'orus': '10', 'jackie': '15'})
DATE_FMT = {'nl': lambda d: f"{d.day} {['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december'][d.month-1]} {d.year}",
            'fr': lambda d: f"{d.day} {['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'][d.month-1]} {d.year}",
            'en': lambda d: f"{d.day} {['January','February','March','April','May','June','July','August','September','October','November','December'][d.month-1]} {d.year}",
            'de': lambda d: f"{d.day}. {['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'][d.month-1]} {d.year}",
            'it': lambda d: f"{d.day} {['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'][d.month-1]} {d.year}",
            'es': lambda d: f"{d.day} de {['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'][d.month-1]} de {d.year}"}


def faq_html(p, lang):
    T = FAQ_T.get(lang)
    if not T:
        return ''
    qa = []
    av = p.get('availability') or 'in'
    if av == 'preorder':
        r = str(p.get('restock') or '')
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}', r):
            qa.append((T['ship_q'], T['ship_pre'].format(date=DATE_FMT[lang](date.fromisoformat(r)))))
        else:
            qa.append((T['ship_q'], T['ship_pre_nodate']))
    else:
        lead = T['lead']['jackie' if p['brand_slug'] == 'jackie-gold' else 'orus' if p['brand_slug'] == 'orus-bijoux' else 'w']
        qa.append((T['ship_q'], T['ship_in'].format(lead=lead)))
    specs = p.get('specs') or {}
    if p['type'] == 'montres' and specs.get('water_resistance'):
        wr = str(specs['water_resistance'])
        atm = _atm(wr)
        if atm is None:
            qa.append((T['wr_q'], T['wr_ip'].format(wr=wr)))
        else:
            level = 20 if atm >= 15 else 10 if atm >= 10 else 5 if atm >= 5 else 3
            ans = re.sub(r'(\d+ ATM) \(\1\)', r'\1', T['wr'][level].format(wr=wr))   # « 3 ATM (3 ATM) » → « 3 ATM »
            qa.append((T['wr_q'], ans))
    if p['type'] == 'bagues':
        sizes = p.get('sizes_in_stock') or [x for x in re.split(r'[,;]\s*', str(specs.get('size') or '')) if x]
        if sizes:
            qa.append((T['size_q'], T['size_a'].format(sizes=', '.join(sizes))))
    if p.get('material') == 'or' and p['brand_slug'] == 'jackie-gold':
        qa.append((T['gold_q'], T['gold_a']))
    elif p.get('material') == 'argent':
        plating = T['plated'] if p.get('color') == 'or' else ''
        qa.append((T['silver_q'], T['silver_a'].format(plating=plating)))
    qa.append((T['ret_q'], T['ret_a']))
    kind = 'w' if p['type'] == 'montres' else 'j'
    qa.append((T['war_q'], T['war_a'].format(type=T['type'].get(p['type'], T['type']['ecouteurs']), years=T['years'][kind])))
    qa.append((T['auth_q'], T['auth_a'].format(brand=p['brand'].replace(' 14K', ''))))
    items = ''.join(f'<details class="pp-faq-item"><summary>{esc(q)}</summary><p>{esc(a)}</p></details>' for q, a in qa)
    return f'<section class="pp-faq container"><h2>{esc(T["title"])}</h2>{items}</section>\n\n'


# Names shared by several products of the same language (colour variants of one model):
# their page titles get the reference so that every title is unique (set in main()).
SHARED_NAMES = set()


def seo_title(title, p, lang):
    """Unique, short page title: the brand is not repeated when the name already has it,
    variants get their reference, and the title is shortened to fit Google (60 characters, seo_fit.py)."""
    name = pname(p, lang)
    head, sep, tail = title.partition(' — ')
    brand = p['brand']
    if sep and brand.lower() in name.lower():
        tail = re.sub(r'\s*(?:by |von |van )?' + re.escape(brand) + r'(?= \| ROLF$)', '', tail)
    if (lang, name) in SHARED_NAMES:
        head = f"{head} {p['ref']}"
    t = f'{head}{sep}{tail}'
    bare = t[:-len(' | ROLF')] if t.endswith(' | ROLF') else t
    # Google cuts titles after ~60 characters: drop « | ROLF », then the label, rather than be cut
    return fit_title([t, bare, f'{head} | ROLF', head])


def _specs():
    """{lang: {ref: [[label, value]]}} computed by the site's own code; {} if node is missing (the page
    script still draws the table)."""
    import subprocess
    try:
        out = subprocess.run(['node', str(ROOT / 'scripts' / 'product_specs.js'), 'fr', 'en', 'de', 'es', 'it', 'nl'],
                             cwd=ROOT, capture_output=True, text=True, check=True, timeout=300).stdout
        return json.loads(out)
    except Exception as e:      # noqa: BLE001
        print('product specs: not written in the HTML:', e)
        return {}


SPECS = _specs()
PRODUCT_TEXTS = json.loads((ROOT / 'data' / 'product_texts.json').read_text(encoding='utf-8'))


def page(template, p, lang, langs, products=()):
    url = url_of(p, lang)
    title, desc = title_desc(p, lang)
    desc = fit_desc(desc)   # ≤ 155 characters for Google, never cut mid-sentence (scripts/seo_fit.py)
    title = seo_title(title, p, lang)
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
    s = re.sub(r'(<span id="productWarrantyBadge">)[^<]*(</span>)', lambda m: m.group(1) + war_of(p, lang, WAR_BADGE) + m.group(2), s, count=1)
    # Main photo in the HTML (same address js/main.js gives it): it starts loading at once instead of
    # after the catalogue — the slowest step of the page on phones (Lighthouse LCP)
    root = '' if lang == 'fr' else '../'
    main_src = root + 'images/products/' + urllib.parse.quote(p['img'], safe="-_.!~*'()")
    s = s.replace('<img id="productMainImg" src="" alt="" />',
                  f'<img id="productMainImg" src="{esc(main_src)}" alt="{esc(pname(p, lang))}" fetchpriority="high" />', 1)
    # Name, price and description written in the HTML too (the page script then writes the same
    # values): robots that do not run JavaScript (Bing, AI assistants) see a complete product page
    def eur(v):
        v = round(float(v), 2)
        return (f'{int(v)} €' if v == int(v) else f'{v:.2f}'.replace('.', ',') + ' €')
    s = s.replace('<h1 class="product-detail-name" id="productName"></h1>',
                  f'<h1 class="product-detail-name" id="productName">{esc(pname(p, lang))}</h1>', 1)
    price_html = f'<span>{eur(p["price"])}</span>'
    if p.get('was'):
        price_html += (f'<span class="price-was" style="font-size:1rem">{eur(p["was"])}</span>'
                       f'<span class="product-badge badge-promo" style="position:static">-{round((1 - p["price"] / p["was"]) * 100)}%</span>')
    s = s.replace('<div class="product-detail-price" id="productPrice"></div>',
                  f'<div class="product-detail-price" id="productPrice">{price_html}</div>', 1)
    d = (pdesc(p, lang) or '').strip()
    if d:
        s = s.replace('<p class="product-detail-desc" id="productDesc"></p>',
                      f'<p class="product-detail-desc" id="productDesc">{esc(d)}</p>', 1)
    # « L'avis ROLF »: our own text for the model (data/product_texts.json), above the supplier's description
    avis = PRODUCT_TEXTS['models'].get(p['name'], {}).get(lang)
    if avis:
        s = s.replace('<p class="product-detail-desc" id="productDesc">',
                      f'<div class="rolf-avis"><p class="rolf-avis-title">{esc(PRODUCT_TEXTS["heading"][lang])}</p><p>{esc(avis)}</p></div>\n        '
                      '<p class="product-detail-desc" id="productDesc">', 1)
    # Specifications table written in the HTML (same rows as the page script, scripts/product_specs.js)
    rows = SPECS.get(lang, {}).get(p['ref'])
    if rows:
        s = s.replace('<dl class="specs-table" id="productSpecs"></dl>',
                      '<dl class="specs-table" id="productSpecs">' + ''.join(f'<dt>{esc(str(k))}</dt><dd>{esc(str(v))}</dd>' for k, v in rows) + '</dl>', 1)
    s = static_parts(s, p, lang, langs, products)
    s = s.replace('<section class="cross-sell-section" id="crossSellSection">', faq_html(p, lang) + '<section class="cross-sell-section" id="crossSellSection">', 1)
    s = warranty.product_page(s, p, lang)   # 5 years for some brands (scripts/warranty.py)
    s = open_if_launched(s)   # product.html (the template) stays private; its generated pages do not
    return s.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + MARK, 1)


def sitemap(entries):
    old = SITEMAP.read_text(encoding='utf-8') if SITEMAP.exists() else ''
    olds = ST.old_dates(old)
    keep = [b for b in re.findall(r'  <url>.*?</url>\n', old, flags=re.S) if '<!-- product' not in b and not is_private_url(b)]
    out = []
    for p, langs in entries:
        alts = ''.join(f'    <xhtml:link rel="alternate" hreflang="{l}" href="{url_of(p, l)}" />\n' for l in langs)
        alts += f'    <xhtml:link rel="alternate" hreflang="x-default" href="{url_of(p, "en")}" />\n'
        imgs = [p['img']] + [f for f in (p.get('images') or []) if f != p['img']]
        pics = ST.image_tags(BASE + 'images/products/' + urllib.parse.quote(f, safe="-_.!~*'()") for f in imgs[:6])
        for l in langs:
            loc = url_of(p, l)
            h = ST.fingerprint(pname(p, l), pdesc(p, l), p['price'], p.get('was'), p.get('availability'), imgs, langs)
            out.append(f'  <url><!-- product h={h} -->\n    <loc>{loc}</loc>\n{alts}{pics}    <lastmod>{ST.lastmod(loc, h, olds)}</lastmod>\n  </url>\n')
    SITEMAP.write_text(ST.HEAD + ''.join(keep) + ''.join(out) + '</urlset>\n', encoding='utf-8')


def main():
    pause = write_state()   # data/catalog_pause.json, read by the site and the payment function
    if pause['brands']:
        print(f"Brands on pause until {pause['until']}: {', '.join(pause['brands'])}")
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
    from collections import Counter
    names = Counter((l, pname(x, l)) for x in products if listed(x) for l in LANGS)
    SHARED_NAMES.update(k for k, n in names.items() if n > 1)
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
