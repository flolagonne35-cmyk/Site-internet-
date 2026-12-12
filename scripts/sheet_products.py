"""New refs of the Google Sheet « pricelist trendy » → new ROLF products, automatically.

Called by sync_sheet.py. A ref that appears in the Sheet (with an EAN, in a tab of a brand
sold on ROLF) and is not yet in data/products.json is added with what the Sheet says:
name, type, audience, material, colour, description, specifications, public price.

It goes online only like every other product, once it has
  * a photo   — the nightly Dropbox photo sync (sync_photos.py) brings REF.jpg / REF_1.jpg…;
  * stock     — the stock sync decides (supplier FTP, Jackie and Orus files);
until then it is in the file but invisible. Texts in other languages come from the tables
already used for the catalogue (descriptions phrase by phrase, names word by word): a text
that cannot be translated completely is left out rather than half-translated, and the
product is listed in data/sheet_report.json (« a_relire ») for a check.
"""
import json
import re
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Sheet tab → brand on ROLF. Only these brands are ever added (FILA, HIPP+… never).
BRANDS = {
    'JACKIE': ('Jackie Gold 14K', 'jackie-gold'), 'JACKIE2': ('Jackie Gold 14K', 'jackie-gold'),
    'ORUS': ('Orus Bijoux', 'orus-bijoux'), 'ORUS2': ('Orus Bijoux', 'orus-bijoux'),
    'AVI': ('AVI-8', 'avi-8'), 'EARNSHAW': ('Earnshaw', 'earnshaw'), 'LEECOOPER': ('Lee Cooper', 'lee-cooper'),
    'NUBEO': ('Nubeo', 'nubeo'), 'SMARTY': ('Smarty', 'smarty'), 'SPINNAKER': ('Spinnaker', 'spinnaker'),
    'TRENDYKISS': ('Trendy Kiss', 'trendy-kiss'),
}
SPLIT = re.compile(r',\s*(?![^()]*\))')
DASH = re.compile(r'\s+[–—-]\s+|\s*[–—]\s*')

TYPE_WORDS = [  # first match in the description wins
    ('ecouteurs', r'[ée]couteur'), ('montres', r'\bmontre'), ('boucles', r"boucles?\b|cr[ée]oles?|puces? d|ear ?cuff"),
    ('bagues', r'\bbagues?\b'), ('bracelets', r'\bbracelets?\b|\bjoncs?\b'), ('colliers', r'\bcolliers?\b|pendentif|cha[îi]ne|sautoir'),
]
ORUS_PREFIX = {'BO': 'boucles', 'CA': 'boucles', 'BR': 'bracelets', 'CO': 'colliers', 'CON': 'colliers', 'BRN': 'bracelets'}
SHORT_FR = {'boucles': 'Boucles', 'bagues': 'Bague', 'bracelets': 'Bracelet', 'colliers': 'Collier', 'montres': 'Montre', 'ecouteurs': 'Écouteurs'}
SHORT_EN = {'boucles': 'Earrings', 'bagues': 'Ring', 'bracelets': 'Bracelet', 'colliers': 'Necklace', 'montres': 'Watch', 'ecouteurs': 'Earbuds'}


def norm(s):
    s = unicodedata.normalize('NFKD', str(s or '')).encode('ascii', 'ignore').decode()
    return re.sub(r'[^A-Z0-9]', '', s.upper())


def brand_of(tab):
    n = norm(tab)
    for k, v in BRANDS.items():
        if n == k or (n.startswith(k) and not n.startswith('JACKIEGOLD')):
            return v
    return None


# Words written in capitals that must stay so (brands, acronyms, roman numerals); any other word in
# capitals inside a product name is a Sheet habit (« Earnshaw CITY OF London », « Lee Cooper JAKE »).
KEEP_CAPS = {'JDM', 'AVI', 'GPS', 'NASA', 'GMT', 'UTC', 'USB', 'LED', 'NFC', 'RAF', 'USAF', 'WWII', 'WW2', 'US', 'UK', 'USA',
             'ATM', 'DLC', 'PVD', 'NATO', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII', 'HMS', 'RN', 'MKII', 'MK', 'PVC'}
SMALL = {'of', 'the', 'and', 'de', 'du', 'des', 'la', 'le', 'et', 'van', 'von', 'by'}


def fix_caps(name):
    """« Earnshaw CITY OF London » → « Earnshaw City of London »; mixed or proper words are left alone."""
    if not name:
        return name
    out = []
    for i, w in enumerate(str(name).split(' ')):
        core = re.sub(r"[^A-Za-z']", '', w)
        if len(core) >= 2 and core.isupper() and not re.search(r'\d', w) and core.replace("'", '') not in KEEP_CAPS:
            low = w.lower()
            w = low if (i > 0 and low in SMALL) else re.sub(r"[a-z]", lambda m: m.group(0).upper(), low, count=1)
            if core.upper().startswith('MC') and len(core) > 2:
                w = 'Mc' + w[2:3].upper() + w[3:]
        w = re.sub(r'^(\d+)(ST|ND|RD|TH)$', lambda m: m.group(1) + m.group(2).lower(), w)   # « 110TH » → « 110th »
        out.append(w)
    return ' '.join(out)


def title(s):
    s = (s or '').strip()
    if s.isupper() or s.islower():
        # numbers and roman numerals stay as they are (« Emily II », not « Emily Ii »)
        return ' '.join(w if re.search(r'\d', w) else w.upper() if re.fullmatch(r'(I{1,3}|IV|VI{0,3}|IX|X)', w, re.I)
                        else w.capitalize() for w in s.split())
    return s


def unit(v, u):
    v = (v or '').strip()
    if not v:
        return None
    v = re.sub(r'\s*[x×]\s*', ' × ', v)
    v = re.sub(r'\s*(mm|cm)\b', r' \1', v, flags=re.I).replace(' mm ×', ' ×').replace(' cm ×', ' ×')
    if re.fullmatch(r'[\d,.]+', v):
        v += ' ' + u
    return re.sub(r'\s*gr?\b', ' g', v) if u == 'g' else v


def water(v):
    v = (v or '').strip()
    if not v:
        return None
    if re.fullmatch(r'\d+', v):
        return v + ' m'
    return re.sub(r'(\d)\s*ATM', r'\1 ATM', v, flags=re.I)


class Tables:
    """FR → EN, learnt from the products already translated on ROLF."""

    def __init__(self, products):
        ph, nm = {}, {}
        for p in products:
            a = [s.strip() for s in SPLIT.split(p.get('desc') or '') if s.strip()]
            b = [s.strip() for s in SPLIT.split(p.get('desc_en') or '') if s.strip()]
            if a and len(a) == len(b):
                for u, v in zip(a, b):
                    ph.setdefault(u, Counter())[v] += 1
            if p.get('name_en') and p['name'].startswith(p['brand'].split()[0]):
                fr = p['name'].split(' ', len(p['brand'].split()) if p['brand'] != 'Jackie Gold 14K' else 2)[-1]
                en = p['name_en'].split(' ', len(p['brand'].split()) if p['brand'] != 'Jackie Gold 14K' else 2)[-1]
                nm.setdefault(fr, Counter())[en] += 1
        self.phrase = {k: v.most_common(1)[0][0] for k, v in ph.items()}
        self.name = {k: v.most_common(1)[0][0] for k, v in nm.items()}

    def desc_en(self, desc):
        parts = [s.strip().replace('’', "'").replace('”', '"') for s in SPLIT.split(desc or '') if s.strip()]
        return ', '.join(self.phrase[x] for x in parts) if parts and all(x in self.phrase for x in parts) else None

    def name_en(self, typ, rest):
        rest = rest.replace('’', "'")
        if rest in self.name:
            return self.name[rest], True
        words = rest.split(' ', 1)
        if words[0] in SHORT_FR.values():
            tail = words[1] if len(words) > 1 else ''
            return (SHORT_EN[typ] + (' ' + self.name.get(tail, tail) if tail else '')).strip(), tail in self.name or not tail
        return rest, False


def kind(text, ref, brand_slug):
    low = text.lower()
    if brand_slug == 'orus-bijoux':
        for pre in ('BRN', 'CON', 'BO', 'BR', 'CO', 'CA'):
            if ref.startswith(pre):
                return ORUS_PREFIX[pre]
    for t, rx in TYPE_WORDS:
        if re.search(rx, low):
            return t
    return None


def audience(low, typ):
    for word, who in (('enfant', 'enfant'), ('fille', 'enfant'), ('garçon', 'enfant'), ('mixte', 'mixte'), ('unisexe', 'mixte'),
                      ('homme', 'homme'), ('femme', 'femme')):
        if re.search(r'\b' + word + r'\b', low):
            return who
    return 'femme' if typ != 'montres' else 'mixte'


def colour(low):
    for rx, c in ((r'or rose|dor[ée] rose|rose gold|ros[ée]', 'rose'), (r'dor[ée]|\bor\b|jaune', 'or'), (r'noir|gun|black', 'noir'),
                  (r'bleu', 'bleu'), (r'blanc', 'blanc'), (r'vert', 'vert'), (r'rouge', 'rouge'),
                  (r'argent|acier|rhodi|silver', 'argent')):
        if re.search(rx, low):
            return c
    return 'argent'


def clean(v):
    """Text from outside (the Sheet): never markup. < > ` become look-alikes, quotes become typographic."""
    if not isinstance(v, str):
        return v
    return (v.replace('<', '‹').replace('>', '›').replace('`', 'ʼ').replace('"', '”').replace("'", '’')
            .replace('\x00', '').strip())


def build(ref, row, sizes, tables):
    """One new product from its Sheet row ({normalised header: value}), or None (not sellable as is)."""
    row = {k: clean(v) for k, v in row.items()}
    sizes = [clean(x) for x in sizes]
    brand = brand_of(row['_tab'])
    if not brand:
        return None
    bname, bslug = brand
    desc_raw = (row.get('DESCRIPTION') or '').strip()
    collection = title(row.get('COLLECTION') or row.get('RANGE') or (row.get('GAMME') if bslug == 'orus-bijoux' else '') or '')
    typ = kind(desc_raw + ' ' + (row.get('GAMME') or ''), ref, bslug)
    if not typ or not desc_raw:
        return None
    low = desc_raw.lower()
    specs = {}
    p = {'ref': ref, 'ean': row['_ean'], 'brand': bname, 'brand_slug': bslug, 'type': typ, 'price': row['_pp'],
         'was': None, 'availability': 'out', 'restock': None, 'added_from_sheet': date.today().isoformat()}

    if typ in ('montres', 'ecouteurs'):
        parts = [x.strip() for x in DASH.split(desc_raw) if x.strip()]
        skip = {norm(bname), norm(row['_brandcell']), norm(ref), norm(collection), 'LEECOOPER'}
        rest = [x for x in parts if norm(x) not in skip and not re.fullmatch(r'bracelet \d+x\d+', x, re.I)]
        model = collection
        if not model and bslug == 'lee-cooper' and len(parts) > 1 and norm(parts[1]) not in skip:
            model = title(parts[1])
            rest = [x for x in rest if x != parts[1]]
        if model and norm(model).startswith(norm(bname)):   # collection « Smarty Kids »: not « Smarty Smarty Kids »
            model = model[len(bname):].strip()
        p['name'] = f'{bname} {model}'.strip() if model else f'{bname} {ref}'
        p['name_en'] = p['name']
        p['desc'] = ', '.join(rest)
        case = next((x.lower() for x in rest if x.lower().startswith('boitier') or x.lower().startswith('boîtier')), low)
        p['material'] = 'acier' if 'acier' in case else 'plastique' if 'plastique' in case else 'metal'
        p['color'] = colour(case)
        p['public'] = audience(low, typ)
        p['style'] = 'sportif' if re.search(r'chrono|plong|diver|pilot|sport', low) else ('classique' if p['public'] == 'femme' else 'moderne')
        if collection:
            specs['collection'] = collection
        for keys, k, f in ((('DIAMETREBOITIERMM', 'CASEDIAMETERMM', 'CASEDIAMETER'), 'diameter', lambda v: unit(v, 'mm')),
                           (('ETANCHEITEM', 'WATERRESISTM', 'WATERRESIST'), 'water_resistance', water),
                           (('EPAISSEURBOITIERMM',), 'case_thickness', lambda v: unit(v, 'mm')),
                           (('LARGEURBRACELETMM',), 'strap_width', lambda v: unit(v, 'mm')),
                           (('APPLICATION',), 'app', lambda v: (v or '').strip() or None),
                           (('NOMDELAPPAREILENBLUETOOTH',), 'bluetooth_name', lambda v: (v or '').strip() or None)):
            v = next((f(row[x]) for x in keys if row.get(x)), None)
            if v:
                specs[k] = v
    elif bslug == 'jackie-gold':
        parts = [x.strip() for x in DASH.split(desc_raw) if x.strip()]
        if parts and norm(parts[0]).startswith('JACKIE'):
            parts = parts[1:]
        model = parts[0] if parts else ref
        p['name'] = f'Jackie Gold {model}'
        p['desc'] = ', '.join(parts[1:])
        p['material'] = 'or'
        p['color'] = 'rose' if re.search(r'or rose', low) else 'or'
        p['public'] = audience(low, typ)
        p['style'] = 'romantique' if re.search(r'perle|c(œ|oe)ur', low) else 'classique'
        for h, k, u in (('LONGUEUR', 'length', 'mm'), ('LARGEUR', 'width', 'mm'), ('EPAISSEUR', 'thickness', 'mm'),
                        ('HAUTEUR', 'height', 'mm'), ('POIDS', 'weight', 'g')):
            if row.get(h):
                specs[k] = unit(row[h], u)
        if sizes:
            specs['size'] = ', '.join(sorted(sizes, key=lambda s: float(s.replace(',', '.')) if re.fullmatch(r'[\d,.]+', s) else 0))
        specs['metal'] = 'Or 14 carats (585 ‰)'
        en, ok = tables.name_en(typ, model)
        p['name_en'] = f'Jackie Gold {en}'
        p['_name_ok'] = ok
    else:  # Orus
        first = re.split(r'(?<=[.!?])\s+', desc_raw.replace('\n', ' '))[0].strip()
        stone = title(row.get('TYPEDEPIERRE') or '')
        stone = stone[0].upper() + stone[1:].lower() if stone else ''
        model = f'{SHORT_FR[typ]} {stone}'.strip() if stone else f'{SHORT_FR[typ]} {collection.replace("Collection ", "")}'.strip()
        p['name'] = f'Orus {model}'
        p['desc'] = first
        p['material'] = 'argent'
        metal = (row.get('COULEURDUMETAL') or '').lower()
        p['color'] = 'rose' if 'rose' in metal else 'or' if 'dor' in metal else 'argent'
        p['public'] = audience(low, typ)
        p['style'] = 'romantique' if re.search(r'perle|c(œ|oe)ur|fleur|floral', low) else 'classique'
        if collection:
            specs['collection'] = collection
        for h, k, f in (('LONGUEUR', 'length', lambda v: unit(v, 'cm')), ('POIDSNET', 'weight', lambda v: unit(v, 'g')),
                        ('COULEURDUMETAL', 'metal_color', str.strip), ('COULEURDELAPIERRE', 'stone_color', str.strip),
                        ('TYPEDEPIERRE', 'stone_type', str.strip), ('TYPEDEFERMOIR', 'clasp', str.strip)):
            if (row.get(h) or '').strip():
                specs[k] = f(row[h])
        en, ok = tables.name_en(typ, model)
        p['name_en'] = f'Orus {en}'
        p['_name_ok'] = ok

    p['specs'] = specs
    if p.get('desc'):
        en = tables.desc_en(p['desc'])
        if en:
            p['desc_en'] = en
    return p


def add_new(sheet, products, skip_tabs):
    """Adds the Sheet refs missing from products (in place). Returns (added, to_check, not_added)."""
    tables = Tables(products)
    on_site = {p['ref'].strip().upper() for p in products}
    added, check, refused = [], [], []
    for ref, info in sorted(sheet.items()):
        if ref in on_site or info['tab'] in skip_tabs or not info.get('row'):
            continue
        if not brand_of(info['tab']):
            continue                                    # brand not sold on ROLF
        if not info.get('pp'):
            refused.append({'ref': ref, 'onglet': info['tab'], 'pourquoi': 'pas de prix public (PP)'})
            continue
        row = dict(info['row'], _tab=info['tab'], _ean=info['ean'], _pp=info['pp'], _brandcell=info['row'].get('MARQUE', ''))
        p = build(ref, row, info.get('sizes') or [], tables)
        if not p:
            refused.append({'ref': ref, 'onglet': info['tab'], 'pourquoi': 'description vide ou type de produit introuvable'})
            continue
        name_ok = p.pop('_name_ok', True)
        products.append(p)
        added.append(ref)
        missing = [w for w, ok in (('nom anglais', name_ok), ('description anglaise', bool(p.get('desc_en')) or not p.get('desc'))) if not ok]
        if missing:
            check.append({'ref': ref, 'nom': p['name'], 'a_completer': missing})
    return added, check, refused
