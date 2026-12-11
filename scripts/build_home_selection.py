"""Write the « Sélection du moment » product cards of the home pages (fr, en, de) in the HTML.

Usage: python3 scripts/build_home_selection.py   (after build_product_pages.py; translate_pages.py calls it)

The wished products are listed in data/home_selection.json (in order of preference). Only the
ones still on sale with a page are shown; missing places are filled with products in stock of
brands not shown yet, so the home page never shows a product that can't be bought, and every
card links to the product's own page (readable by search engines without JavaScript).
"""
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import build_product_pages as B  # noqa: E402

CONFIG = ROOT / 'data' / 'home_selection.json'
COUNT = 8
ATC = {"fr": ["Ajouter", "Choisir"], "en": ["Add", "Choose"], "de": ["Hinzufügen", "Auswählen"], "es": ["Añadir", "Elegir"], "it": ["Aggiungi", "Scegli"], "nl": ["Toevoegen", "Kiezen"]}  # card button: (add to cart, choose a ring size)
CART_SVG = '<svg viewBox="0 0 20 20" fill="none"><path d="M5 7h10l-.8 9.2a1 1 0 01-1 .8H6.8a1 1 0 01-1-.8L5 7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7.5 7V5.5a2.5 2.5 0 015 0V7" stroke="currentColor" stroke-width="1.6"/></svg>'

LABELS = {
    'fr': ({'homme': 'Homme', 'femme': 'Femme', 'mixte': 'Mixte', 'enfant': 'Enfant'},
           {'montres': 'Montre', 'bagues': 'Bague', 'bracelets': 'Bracelet', 'colliers': 'Collier', 'boucles': "Boucles d'oreilles", 'ecouteurs': 'Oreillettes Bluetooth'}),
    'en': ({'homme': 'Men', 'femme': 'Women', 'mixte': 'Unisex', 'enfant': 'Kids'},
           {'montres': 'Watch', 'bagues': 'Ring', 'bracelets': 'Bracelet', 'colliers': 'Necklace', 'boucles': 'Earrings', 'ecouteurs': 'Bluetooth earbuds'}),
    'de': ({'homme': 'Herren', 'femme': 'Damen', 'mixte': 'Unisex', 'enfant': 'Kinder'},
           {'montres': 'Uhr', 'bagues': 'Ring', 'bracelets': 'Armband', 'colliers': 'Halskette', 'boucles': 'Ohrringe', 'ecouteurs': 'Bluetooth-Kopfhörer'}),
}
LABELS['es'] = ({'homme': 'Hombre', 'femme': 'Mujer', 'mixte': 'Unisex', 'enfant': 'Niños'},
                {'montres': 'Reloj', 'bagues': 'Anillo', 'bracelets': 'Pulsera', 'colliers': 'Collar', 'boucles': 'Pendientes', 'ecouteurs': 'Auriculares Bluetooth'})
LABELS['it'] = ({'homme': 'Uomo', 'femme': 'Donna', 'mixte': 'Unisex', 'enfant': 'Bambino'},
                {'montres': 'Orologio', 'bagues': 'Anello', 'bracelets': 'Bracciale', 'colliers': 'Collana', 'boucles': 'Orecchini', 'ecouteurs': 'Auricolari Bluetooth'})
LABELS['nl'] = ({'homme': 'Heren', 'femme': 'Dames', 'mixte': 'Unisex', 'enfant': 'Kinderen'},
                {'montres': 'Horloge', 'bagues': 'Ring', 'bracelets': 'Armband', 'colliers': 'Ketting', 'boucles': 'Oorbellen', 'ecouteurs': 'Bluetooth-oordopjes'})
FILES = {l: ROOT / ('index.html' if l == 'fr' else f'{l}/index.html') for l in LABELS}


def stars(p, lang):
    r = p.get('rating')
    if not r:
        return ''
    v = f'{r[0]:.1f}' if lang == 'en' else f'{r[0]:.1f}'.replace('.', ',')
    return f'<div class="card-stars" title="{r[0]} / 5">★ {v} <span>({r[1]})</span></div>'


def esc(s):
    return html.escape(str(s), quote=True)


def js(s):
    return str(s).replace('\\', '\\\\').replace("'", "\\'")


def short(text, n=70):
    text = re.sub(r'\s+', ' ', text or '').strip()
    if len(text) <= n:
        return text
    return text[:n].rsplit(' ', 1)[0].rstrip(',;') + '…'


def price(v):
    return (f'{v:.0f}' if v == int(v) else f'{v:.2f}'.replace('.', ',')) + ' €'


def card(p, lang):
    pub, typ = LABELS[lang]
    root = '' if lang == 'fr' else '../'
    has_page = lang in ('fr', 'en') or bool(B.pdesc(p, lang))   # other languages: page only with a full description
    href = esc(p[B.slug_key(lang)] + '.html' if has_page else 'product.html?ref=' + p['ref'])
    name = B.pname(p, lang)
    cat = 'bijoux' if p['type'] != 'montres' else ('femme' if p['public'] == 'femme' else 'homme')
    return f'''
        <div class="product-card reveal" data-cat="{cat}" data-type="{p['type']}" data-public="{p['public']}" data-brand="{p['brand_slug']}" data-ref="{esc(p['ref'])}">
          <a href="{href}" class="product-img-wrap">
            <img class="is-pack" src="{root}images/thumbs/{esc(re.sub(r'[.](jpe?g|png)$', '.webp', p['img'], flags=re.I))}" data-full="{root}images/products/{esc(p['img'])}" alt="{esc(name)}" loading="lazy" onerror="if(this.dataset.full){{this.src=this.dataset.full;this.dataset.full=''}}" />
          </a>
          <div class="product-quick-actions"><button class="qa-btn" onclick="rolfToggleWish('{js(p['ref'])}', this)"><span data-icon="heart"></span></button><a class="qa-btn" href="{href}"><span data-icon="eye"></span></a></div>
          <div class="product-info">
            <div class="product-cat">{esc(pub.get(p['public'], p['public']))} — {esc(typ.get(p['type'], p['type']))} — {esc(p['brand'])}</div>
            <a href="{href}" class="product-name" style="display:block">{esc(name)}</a>
            {stars(p, lang)}
            <div class="product-stars" style="font-size:0.72rem;color:var(--text-muted);letter-spacing:0;font-style:italic">{esc(short(B.pdesc(p, lang) or B.pdesc(p, 'en')))}</div>
            <div class="product-footer">
              <div class="product-price"><span class="price-now">{price(p['price'])}</span></div>
              <button class="atc-btn" title="{esc(ATC[lang][1 if p['type'] == 'bagues' else 0])}" onclick="{f"location.href='{href}'" if p['type'] == 'bagues' else f"addToCart('{esc(js(name))}', {p['price']:g}, this, '{js(p['img'])}', '{js(p['ref'])}', '', 1, {1 if p.get('last_one') else 0})"}"><span data-icon="cart">{CART_SVG}</span><span class="atc-label">{esc(ATC[lang][1 if p['type'] == 'bagues' else 0])}</span></button>
            </div>
          </div>
        </div>
'''


def pick(products):
    wanted = json.loads(CONFIG.read_text(encoding='utf-8'))['refs']
    by_ref = {p['ref']: p for p in products}
    ok = lambda p: B.listed(p) and (p.get('availability') or 'in') == 'in' and all(B.pdesc(p, l) for l in ('fr', 'en', 'de'))
    chosen = [by_ref[r] for r in wanted if r in by_ref and ok(by_ref[r])][:COUNT]
    brands = {p['brand_slug'] for p in chosen}
    for p in products:                      # fill: one product per brand not shown yet
        if len(chosen) >= COUNT:
            break
        if ok(p) and p['brand_slug'] not in brands and p['type'] == 'montres':
            chosen.append(p)
            brands.add(p['brand_slug'])
    for p in products:
        if len(chosen) >= COUNT:
            break
        if ok(p) and p not in chosen:
            chosen.append(p)
    return chosen


def main():
    products = json.loads(B.PRODUCTS.read_text(encoding='utf-8'))
    chosen = pick(products)
    for lang, f in FILES.items():
        if not f.exists():
            continue
        s = f.read_text(encoding='utf-8')
        new = re.sub(r'(<div class="products-grid" id="bestsellersGrid">).*?\n\s*(</div><!-- /products-grid -->)',
                     lambda m: m.group(1) + '\n' + ''.join(card(p, lang) for p in chosen) + '\n    ' + m.group(2), s, count=1, flags=re.S)
        assert new.count('data-ref=') == len(chosen), f
        if new != s:
            f.write_text(new, encoding='utf-8')
    print('Home selection:', ', '.join(p['ref'] for p in chosen))


if __name__ == '__main__':
    main()
