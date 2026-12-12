"""Product feeds for Google Merchant Center (free listings in Google Shopping) — one per language.

Usage: python3 scripts/build_feeds.py   (after build_product_pages.py)

Writes feeds/google-<lang>.xml (RSS 2.0 + g: namespace, Google's product data specification):
id, title, description, link, images, price, availability (+ date for pre-orders), brand, GTIN,
MPN, condition, Google category, product type, gender, age group, colour, material and the
shipping cost of every country the shop delivers (same zones as SHIPPING in js/main.js,
Ocarat grid: France 7,90 € / free from 70 €, Belgium 6,90 €, EU 15 €, …).
In Merchant Center: Products → Add products from a file → scheduled fetch of the feed address,
target country = the country / language of the feed (fr → FR, BE…; de → DE, AT…; en → IE, MT…).
Only products on sale with a page in that language are listed.
"""
import html
import re
import sys
from pathlib import Path
from datetime import date

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import build_product_pages as B  # noqa: E402

OUT = ROOT / 'feeds'
# Google product taxonomy ids
GCAT = {'montres': '201', 'bagues': '200', 'boucles': '194', 'bracelets': '191', 'colliers': '196', 'ecouteurs': '543626'}
GENDER = {'homme': 'male', 'femme': 'female', 'mixte': 'unisex', 'enfant': 'unisex'}
AVAIL = {'in': 'in_stock', 'out': 'out_of_stock', 'preorder': 'preorder', 'order': 'backorder'}
TYPE_PATH = {
    'fr': {'montres': 'Montres', 'bagues': 'Bijoux > Bagues', 'boucles': "Bijoux > Boucles d'oreilles", 'bracelets': 'Bijoux > Bracelets', 'colliers': 'Bijoux > Colliers', 'ecouteurs': 'Accessoires > Écouteurs'},
    'en': {'montres': 'Watches', 'bagues': 'Jewellery > Rings', 'boucles': 'Jewellery > Earrings', 'bracelets': 'Jewellery > Bracelets', 'colliers': 'Jewellery > Necklaces', 'ecouteurs': 'Accessories > Earbuds'},
    'it': {'montres': 'Orologi', 'bagues': 'Gioielli > Anelli', 'boucles': 'Gioielli > Orecchini', 'bracelets': 'Gioielli > Bracciali', 'colliers': 'Gioielli > Collane', 'ecouteurs': 'Accessori > Auricolari'},
    'es': {'montres': 'Relojes', 'bagues': 'Joyas > Anillos', 'boucles': 'Joyas > Pendientes', 'bracelets': 'Joyas > Pulseras', 'colliers': 'Joyas > Collares', 'ecouteurs': 'Accesorios > Auriculares'},
    'nl': {'montres': 'Horloges', 'bagues': 'Sieraden > Ringen', 'boucles': 'Sieraden > Oorbellen', 'bracelets': 'Sieraden > Armbanden', 'colliers': 'Sieraden > Kettingen', 'ecouteurs': 'Accessoires > Oordopjes'},
    'de': {'montres': 'Uhren', 'bagues': 'Schmuck > Ringe', 'boucles': 'Schmuck > Ohrringe', 'bracelets': 'Schmuck > Armbänder', 'colliers': 'Schmuck > Halsketten', 'ecouteurs': 'Zubehör > Kopfhörer'},
}
MATERIAL = {
    'fr': {'or': 'Or 14 carats', 'argent': 'Argent 925', 'acier': 'Acier inoxydable', 'metal': 'Métal', 'plastique': 'Plastique', 'silicone': 'Silicone'},
    'en': {'or': '14k gold', 'argent': '925 silver', 'acier': 'Stainless steel', 'metal': 'Metal', 'plastique': 'Plastic', 'silicone': 'Silicone'},
    'it': {'or': 'Oro 14 carati', 'argent': 'Argento 925', 'acier': 'Acciaio inossidabile', 'metal': 'Metallo', 'plastique': 'Plastica', 'silicone': 'Silicone'},
    'es': {'or': 'Oro de 14 quilates', 'argent': 'Plata 925', 'acier': 'Acero inoxidable', 'metal': 'Metal', 'plastique': 'Plástico', 'silicone': 'Silicona'},
    'nl': {'or': '14 karaat goud', 'argent': '925 zilver', 'acier': 'Roestvrij staal', 'metal': 'Metaal', 'plastique': 'Kunststof', 'silicone': 'Siliconen'},
    'de': {'or': '14 Karat Gold', 'argent': '925 Silber', 'acier': 'Edelstahl', 'metal': 'Metall', 'plastique': 'Kunststoff', 'silicone': 'Silikon'},
}
COLOR = {
    'fr': {'or': 'Doré', 'argent': 'Argenté', 'noir': 'Noir', 'rose': 'Rose', 'bleu': 'Bleu', 'multicolore': 'Multicolore', 'blanc': 'Blanc', 'rouge': 'Rouge'},
    'en': {'or': 'Gold', 'argent': 'Silver', 'noir': 'Black', 'rose': 'Pink', 'bleu': 'Blue', 'multicolore': 'Multicolour', 'blanc': 'White', 'rouge': 'Red'},
    'it': {'or': 'Dorato', 'argent': 'Argentato', 'noir': 'Nero', 'rose': 'Rosa', 'bleu': 'Blu', 'multicolore': 'Multicolore', 'blanc': 'Bianco', 'rouge': 'Rosso'},
    'es': {'or': 'Dorado', 'argent': 'Plateado', 'noir': 'Negro', 'rose': 'Rosa', 'bleu': 'Azul', 'multicolore': 'Multicolor', 'blanc': 'Blanco', 'rouge': 'Rojo'},
    'nl': {'or': 'Goud', 'argent': 'Zilver', 'noir': 'Zwart', 'rose': 'Roze', 'bleu': 'Blauw', 'multicolore': 'Meerkleurig', 'blanc': 'Wit', 'rouge': 'Rood'},
    'de': {'or': 'Gold', 'argent': 'Silber', 'noir': 'Schwarz', 'rose': 'Rosa', 'bleu': 'Blau', 'multicolore': 'Mehrfarbig', 'blanc': 'Weiß', 'rouge': 'Rot'},
}
TITLE = {l: '{brand} {name} — {label} ({ref})' for l in ('fr', 'en', 'de', 'es', 'it', 'nl')}


def esc(s):
    return html.escape(str(s), quote=False)


def label(p, lang):
    L = B.LANGS[lang]
    base = L['label'].get(p['type'], p['type'])
    if p['type'] != 'montres':
        return base
    if lang == 'fr':
        who = L['who'].get(p.get('public'), '')
        return f'{base} {who}'.strip()
    if lang == 'en':
        who = L['who'].get(p.get('public'), '')
        return f'{who} watch'.strip().capitalize() if who else base
    return L.get('watch_who', {}).get(p.get('public')) or base


def clean_name(p, lang):
    """The model name without the brand words in front (« Orus Collier Emeraude » → « Collier Emeraude »)."""
    words = B.pname(p, lang).split()
    brand_words = {w.lower() for w in p['brand'].split()} | {'jdm'}
    while len(words) > 1 and words[0].lower() in brand_words:
        words.pop(0)
    return ' '.join(words)


def item(p, lang):
    brand = p['brand'].replace(' 14K', '')
    title = TITLE[lang].format(brand=brand, name=clean_name(p, lang), label=label(p, lang), ref=p['ref'])[:150]
    desc = re.sub(r'\s+', ' ', B.pdesc(p, lang) or '').strip() or title
    imgs = [p['img']] + [f for f in (p.get('images') or []) if f != p['img']]
    avail = AVAIL.get(p.get('availability') or 'in', 'in_stock')
    price = p['price']
    x = ['    <item>',
         f'      <g:id>{esc(p["ref"])}</g:id>',
         f'      <g:title>{esc(title)}</g:title>',
         f'      <g:description>{esc(desc[:5000])}</g:description>',
         f'      <g:link>{esc(B.url_of(p, lang))}</g:link>',
         f'      <g:image_link>{esc(B.BASE + "images/products/" + imgs[0])}</g:image_link>']
    x += [f'      <g:additional_image_link>{esc(B.BASE + "images/products/" + f)}</g:additional_image_link>' for f in imgs[1:10]]
    x += [f'      <g:availability>{avail}</g:availability>']
    if avail in ('preorder', 'backorder') and re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(p.get('restock') or '')):
        x.append(f'      <g:availability_date>{p["restock"]}T00:00+01:00</g:availability_date>')
    x += [f'      <g:price>{price:.2f} EUR</g:price>',
          f'      <g:brand>{esc(brand)}</g:brand>',
          f'      <g:mpn>{esc(p["ref"])}</g:mpn>',
          '      <g:condition>new</g:condition>',
          f'      <g:google_product_category>{GCAT.get(p["type"], "188")}</g:google_product_category>',
          f'      <g:product_type>{esc(TYPE_PATH[lang].get(p["type"], p["type"]))} &gt; {esc(brand)}</g:product_type>']
    ean = str(p.get('ean') or '')
    if B.gtin_ok(ean):   # a wrong check digit gets the product refused: then sent with its reference only
        x.append(f'      <g:gtin>{ean}</g:gtin>')
    if p.get('public') in GENDER:
        x.append(f'      <g:gender>{GENDER[p["public"]]}</g:gender>')
        x.append(f'      <g:age_group>{"kids" if p["public"] == "enfant" else "adult"}</g:age_group>')
    if p.get('color') in COLOR[lang]:
        x.append(f'      <g:color>{COLOR[lang][p["color"]]}</g:color>')
    if p.get('material') in MATERIAL[lang]:
        x.append(f'      <g:material>{MATERIAL[lang][p["material"]]}</g:material>')
    for z in B.SHIP_ZONES:
        for c in z[2]:
            x.append(f'      <g:shipping><g:country>{c}</g:country><g:price>{B.ship_cost(price, z):.2f} EUR</g:price></g:shipping>')
    x.append('    </item>')
    return '\n'.join(x)


def main():
    import json
    products = json.loads(B.PRODUCTS.read_text(encoding='utf-8'))
    OUT.mkdir(exist_ok=True)
    for lang in [l for l in B.LANGS if l in TYPE_PATH]:
        items = [p for p in products if B.listed(p) and (lang in ('fr', 'en') or B.pdesc(p, lang)) and p.get(B.slug_key(lang))]
        xml = ('<?xml version="1.0" encoding="UTF-8"?>\n'
               '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n'
               f'    <title>ROLF — {lang}</title>\n    <link>{B.BASE}</link>\n'
               f'    <description>ROLF product feed ({lang}), {date.today().isoformat()}</description>\n'
               + '\n'.join(item(p, lang) for p in items) + '\n  </channel>\n</rss>\n')
        (OUT / f'google-{lang}.xml').write_text(xml, encoding='utf-8')
        print(f'feeds/google-{lang}.xml: {len(items)} products')


if __name__ == '__main__':
    main()
