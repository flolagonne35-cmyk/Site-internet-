"""Montres / Bijoux menus of the header (big menu on computer, accordion on phone), in the 6 languages.

Every link goes to a real category page (scripts/build_category_pages.py): a category without
enough products has no page, so it is left out of the menu by itself.

Run by build_category_pages.py (so the menu follows the catalogue). It rewrites the menus in
js/layout.js (French and English) then regenerates js/i18n-<lang>.js (build_i18n.py), whose
menus come from here too.
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LAYOUT = ROOT / 'js' / 'layout.js'
LANGS = ['fr', 'en', 'de', 'es', 'it', 'nl']

# column titles
COL = {
    'who':   dict(fr='Pour qui', en='For whom', de='Für wen', es='Para quién', it='Per chi', nl='Voor wie'),
    'type':  dict(fr='Type', en='Type', de='Art', es='Tipo', it='Tipo', nl='Soort'),
    'price': dict(fr='Prix', en='Price', de='Preis', es='Precio', it='Prezzo', nl='Prijs'),
    'brand': dict(fr='Marques', en='Brands', de='Marken', es='Marcas', it='Marchi', nl='Merken'),
    'stone': dict(fr='Pierres & motifs', en='Stones & motifs', de='Steine & Motive', es='Piedras y motivos', it='Pietre e motivi', nl='Stenen & motieven'),
    'mat':   dict(fr='Matière', en='Material', de='Material', es='Material', it='Materiale', nl='Materiaal'),
}
# short labels of the links (the page itself keeps its full name)
LBL = {
    'montres-femme': dict(fr='Femme', en='Women', de='Damen', es='Mujer', it='Donna', nl='Dames'),
    'montres-homme': dict(fr='Homme', en='Men', de='Herren', es='Hombre', it='Uomo', nl='Heren'),
    'montres-enfant': dict(fr='Enfant', en='Kids', de='Kinder', es='Niños', it='Bambini', nl='Kinderen'),
    'montres-automatiques': dict(fr='Automatiques', en='Automatic', de='Automatik', es='Automáticos', it='Automatici', nl='Automatisch'),
    'montres-connectees': dict(fr='Connectées', en='Smartwatches', de='Smartwatches', es='Smartwatches', it='Smartwatch', nl='Smartwatches'),
    'montres-chrono': dict(fr='Chronographes', en='Chronographs', de='Chronographen', es='Cronógrafos', it='Cronografi', nl='Chronografen'),
    'montres-squelette': dict(fr='Squelette', en='Skeleton', de='Skelett', es='Esqueleto', it='Scheletro', nl='Skelet'),
    'montres-suisses': dict(fr='Suisses', en='Swiss made', de='Schweizer', es='Suizos', it='Svizzeri', nl='Zwitsers'),
    'montres-dorees': dict(fr='Dorées', en='Gold-tone', de='Goldfarben', es='Dorados', it='Dorati', nl='Goudkleurig'),
    'montres-cuir': dict(fr='Bracelet cuir', en='Leather strap', de='Lederarmband', es='Correa de piel', it='Cinturino in pelle', nl='Leren band'),
    'montres-milanais': dict(fr='Bracelet milanais', en='Mesh strap', de='Milanaise-Armband', es='Malla milanesa', it='Maglia milanese', nl='Milanese band'),
    'montres-carrees': dict(fr='Carrées', en='Square', de='Eckig', es='Cuadrados', it='Quadrati', nl='Vierkant'),
    'montres-limitees': dict(fr='Éditions limitées', en='Limited editions', de='Limitierte Editionen', es='Ediciones limitadas', it='Edizioni limitate', nl='Gelimiteerde edities'),
    'montres-femme-moins-100': dict(fr='Femme à moins de 100 €', en='Women under €100', de='Damen unter 100 €', es='Mujer por menos de 100 €', it='Donna sotto 100 €', nl='Dames onder € 100'),
    'montres-homme-moins-100': dict(fr='Homme à moins de 100 €', en='Men under €100', de='Herren unter 100 €', es='Hombre por menos de 100 €', it='Uomo sotto 100 €', nl='Heren onder € 100'),
    'montres-quartz': dict(fr='Quartz', en='Quartz', de='Quarz', es='Cuarzo', it='Quarzo', nl='Quartz'),
    'montres-acier': dict(fr='Bracelet acier', en='Steel bracelet', de='Edelstahlarmband', es='Brazalete de acero', it='Bracciale in acciaio', nl='Stalen band'),
    'montres-etanches': dict(fr='Étanches 100 m', en='Water-resistant 100 m', de='Wasserdicht 100 m', es='Sumergibles 100 m', it='Impermeabili 100 m', nl='Waterdicht 100 m'),
    'montres-japonaises': dict(fr='Mouvement japonais', en='Japanese movement', de='Japanisches Uhrwerk', es='Movimiento japonés', it='Movimento giapponese', nl='Japans uurwerk'),
    'bijoux-spinelle': dict(fr='Spinelle', en='Spinel', de='Spinell', es='Espinela', it='Spinello', nl='Spinel'),
    'bijoux-saphir': dict(fr='Saphir', en='Sapphire', de='Saphir', es='Zafiro', it='Zaffiro', nl='Saffier'),
    'bijoux-rubis': dict(fr='Rubis', en='Ruby', de='Rubin', es='Rubí', it='Rubino', nl='Robijn'),
    'bijoux-tourmaline': dict(fr='Tourmaline', en='Tourmaline', de='Turmalin', es='Turmalina', it='Tormalina', nl='Toermalijn'),
    'topaze': dict(fr='Topaze', en='Topaz', de='Topas', es='Topacio', it='Topazio', nl='Topaas'),
    'bijoux-etoile': dict(fr='Motif étoile', en='Star motif', de='Sternmotiv', es='Motivo estrella', it='Motivo stella', nl='Stermotief'),
    'bijoux-fleur': dict(fr='Motif fleur', en='Flower motif', de='Blumenmotiv', es='Motivo flor', it='Motivo fiore', nl='Bloemmotief'),
    'coeur': dict(fr='Motif cœur', en='Heart motif', de='Herzmotiv', es='Motivo corazón', it='Motivo cuore', nl='Hartmotief'),
    'montres-moins-200': dict(fr='Moins de 200 €', en='Under €200', de='Unter 200 €', es='Menos de 200 €', it='Sotto 200 €', nl='Onder € 200'),
    'bagues': dict(fr='Bagues', en='Rings', de='Ringe', es='Anillos', it='Anelli', nl='Ringen'),
    'colliers': dict(fr='Colliers', en='Necklaces', de='Halsketten', es='Collares', it='Collane', nl='Kettingen'),
    'pendentifs': dict(fr='Pendentifs', en='Pendants', de='Anhänger', es='Colgantes', it='Pendenti', nl='Hangers'),
    'bracelets': dict(fr='Bracelets', en='Bracelets', de='Armbänder', es='Pulseras', it='Bracciali', nl='Armbanden'),
    'boucles': dict(fr="Boucles d'oreilles", en='Earrings', de='Ohrringe', es='Pendientes', it='Orecchini', nl='Oorbellen'),
    'creoles': dict(fr='Créoles', en='Hoops', de='Creolen', es='Aros', it='Cerchi', nl='Creolen'),
    'puces': dict(fr="Puces d'oreilles", en='Studs', de='Ohrstecker', es='Pendientes de botón', it='Orecchini a lobo', nl='Oorknopjes'),
    'bijoux-argent': dict(fr='Argent 925', en='925 silver', de='925er Silber', es='Plata 925', it='Argento 925', nl='925 zilver'),
    'bijoux-or': dict(fr='Or 14 carats', en='14k gold', de='14 Karat Gold', es='Oro de 14 quilates', it='Oro 14 carati', nl='14 karaat goud'),
    'perles': dict(fr='Perles', en='Pearls', de='Perlen', es='Perlas', it='Perle', nl='Parels'),
    'bijoux': dict(fr='Femme', en='Women', de='Damen', es='Mujer', it='Donna', nl='Dames'),
    'cadeaux-femme-100': dict(fr='Cadeau à moins de 100 €', en='Gifts under €100', de='Geschenke unter 100 €', es='Regalos por menos de 100 €', it='Regali sotto 100 €', nl='Cadeaus onder € 100'),
}
BRANDS = [('brand-lee-cooper', 'Lee Cooper'), ('brand-trendy-kiss', 'Trendy Kiss'), ('brand-smarty', 'Smarty'),
          ('brand-earnshaw', 'Earnshaw'), ('brand-avi-8', 'AVI-8'), ('brand-jacques-du-manoir', 'Jacques du Manoir'),
          ('brand-spinnaker', 'Spinnaker'), ('brand-nubeo', 'Nubeo'), ('brand-jdm-military', 'JDM Military')]
JEWEL_BRANDS = [('brand-jackie-gold', 'Jackie Gold'), ('brand-orus-bijoux', 'Orus Bijoux')]
MENUS = {
    'montres': dict(
        top=dict(fr='Montres', en='Watches', de='Uhren', es='Relojes', it='Orologi', nl='Horloges'),
        all=dict(fr='Toutes les montres →', en='All watches →', de='Alle Uhren →', es='Todos los relojes →',
                 it='Tutti gli orologi →', nl='Alle horloges →'),
        cols=[('brand', [k for k, _ in BRANDS]),
              ('who', ['montres-femme', 'montres-homme', 'montres-enfant']),
              ('type', ['montres-automatiques', 'montres-connectees', 'montres-chrono', 'montres-squelette',
                        'montres-suisses', 'montres-japonaises', 'montres-quartz', 'montres-limitees', 'montres-dorees',
                        'montres-cuir', 'montres-milanais', 'montres-acier', 'montres-etanches']),
              ('price', ['montres-femme-moins-100', 'montres-homme-moins-100', 'montres-moins-200'])]),
    'bijoux': dict(
        top=dict(fr='Bijoux', en='Jewellery', de='Schmuck', es='Joyas', it='Gioielli', nl='Sieraden'),
        all=dict(fr='Tous les bijoux →', en='All jewellery →', de='Alle Schmuckstücke →', es='Todas las joyas →',
                 it='Tutti i gioielli →', nl='Alle sieraden →'),
        cols=[('brand', [k for k, _ in JEWEL_BRANDS]),
              ('type', ['bagues', 'colliers', 'pendentifs', 'bracelets', 'boucles', 'creoles', 'puces']),
              ('mat', ['bijoux-argent', 'bijoux-or', 'perles']),
              ('stone', ['topaze', 'bijoux-spinelle', 'bijoux-saphir', 'bijoux-rubis', 'bijoux-tourmaline', 'bijoux-etoile', 'bijoux-fleur', 'coeur']),
              ('who', ['bijoux', 'cadeaux-femme-100'])]),
}
MIN_LINKS = 1   # a column with no existing page is left out


def esc(s):
    return html.escape(s, quote=True)


def resolve(pages):
    """key → category (for a page dropped because it had the same products as another, that other page)."""
    import build_category_pages as b
    by_key = {c['key']: c for c, _ in pages}
    refs = {frozenset(p['ref'] for p in its): c for c, its in pages}
    products = [p for p in json.loads(b.PRODUCTS.read_text(encoding='utf-8')) if b.listed(p)]
    out = dict(by_key)
    for cat in b.CATS:
        if cat['key'] not in out:
            same = refs.get(frozenset(p['ref'] for p in products if b.matches(p, cat)))
            if same is not None:
                out[cat['key']] = same
    return out


def label(key, lang):
    for k, name in BRANDS + JEWEL_BRANDS:
        if k == key:
            return name
    return LBL[key][lang]


def menus(pages, lang):
    """{'montres': (desktop html, mobile html), 'bijoux': (…)} for one language."""
    cats = resolve(pages)
    out = {}
    for name, m in MENUS.items():
        top = cats.get(name)
        if top is None:   # no page for this menu (e.g. every jewellery brand on pause): menu left out, markers kept
            out[name] = (f'<!--nav-{name}--><!--/nav-{name}-->', f'<!--mnav-{name}--><!--/mnav-{name}-->')
            continue
        href_top = f'{top[lang][0]}.html' if top else 'collection.html'
        cols = []
        for col, keys in m['cols']:
            links, seen = [], set()
            for k in keys:
                c = cats.get(k)
                if c is None or c[lang][0] in seen or c is top and k != 'bijoux':
                    continue
                seen.add(c[lang][0])
                links.append(f'<a href="{esc(c[lang][0])}.html">{esc(label(k, lang))}</a>')
            if len(links) >= MIN_LINKS:
                cols.append((COL[col][lang], links, col))
        all_ = f'<a href="{href_top}" class="nav-dropdown-all">{esc(m["all"][lang])}</a>'
        desk = (f'<!--nav-{name}--><div class="nav-item nav-mega-item"> <a href="{href_top}">{esc(m["top"][lang])} '
                f'<span class="nav-caret" data-icon="chevron"></span></a> <div class="nav-dropdown nav-mega"> '
                + ''.join(f'<div class="mega-col"><p class="mega-title">{esc(t)}</p>{" ".join(ls)}</div> ' for t, ls, _ in cols)
                + f'{all_} </div> </div><!--/nav-{name}-->')
        mob = (f'<!--mnav-{name}--><div class="mobile-nav-group"> <button type="button" class="mobile-nav-trigger" '
               f'onclick="rolfToggleNavGroup(this)">{esc(m["top"][lang])} <span class="mobile-nav-caret" data-icon="chevron"></span>'
               f'</button> <div class="mobile-nav-sub"> '
               # phone menu kept short: brands first, then « for whom »; the other columns stay in the
               # computer menu and in the filters of the category pages
               + ''.join(f'<p class="mobile-nav-title">{esc(t)}</p> {" ".join(ls)} '
                         for t, ls, _ in sorted((c for c in cols if c[2] in ('brand', 'who')), key=lambda c: c[2] != 'brand'))
               + f'{all_} </div> </div><!--/mnav-{name}-->')
        out[name] = (desk, mob)
    return out


def put(html_, lang, pages, top_hrefs):
    """Replace both menus in a header html (marked blocks, or the old plain ones the first time)."""
    for name, (desk, mob) in menus(pages, lang).items():
        marked = re.compile(rf'<!--nav-{name}-->.*?<!--/nav-{name}-->', re.S)
        if marked.search(html_):
            html_ = marked.sub(lambda _: desk, html_, count=1)
        else:
            old = re.compile(rf'<div class="nav-item"> <a href="{re.escape(top_hrefs[name])}">.*?</div> </div>', re.S)
            html_, n = old.subn(lambda _: desk, html_, count=1)
            assert n == 1, (lang, name, 'desktop menu not found')
        marked = re.compile(rf'<!--mnav-{name}-->.*?<!--/mnav-{name}-->', re.S)
        if marked.search(html_):
            html_ = marked.sub(lambda _: mob, html_, count=1)
        else:
            old = re.compile(rf'<div class="mobile-nav-group"> <button[^>]*>{re.escape(MENUS[name]["top"][lang])} .*?</div> </div>', re.S)
            html_, n = old.subn(lambda _: mob, html_, count=1)
            assert n == 1, (lang, name, 'mobile menu not found')
    return html_


def top_hrefs(pages, lang):
    cats = resolve(pages)
    return {n: f'{cats[n][lang][0]}.html' for n in MENUS if n in cats}


def apply(layout, lang, pages=None):
    """Used by build_i18n.py on the layout of one language."""
    if pages is None:
        import build_category_pages as b
        pages = b.category_pages()
    th = top_hrefs(pages, lang)
    layout['top'] = put(layout['top'], lang, pages, th)
    return layout


def main(pages=None):
    import sys
    sys.path.insert(0, str(ROOT / 'scripts'))
    import build_category_pages as b
    if pages is None:
        pages = b.category_pages()
    s = LAYOUT.read_text(encoding='utf-8')
    head = '(en ? '
    i = s.index(head) + len(head)
    dec = json.JSONDecoder()
    en_obj, j = dec.raw_decode(s[i:])
    sep = ' : '
    k = i + j
    assert s[k:k + len(sep)] == sep, 'layout.js: unexpected shape'
    fr_obj, j2 = dec.raw_decode(s[k + len(sep):])
    end = k + len(sep) + j2
    apply(en_obj, 'en', pages)
    apply(fr_obj, 'fr', pages)
    new = s[:i] + json.dumps(en_obj, ensure_ascii=False) + sep + json.dumps(fr_obj, ensure_ascii=False) + s[end:]
    if new != s:
        LAYOUT.write_text(new, encoding='utf-8')
    import build_i18n
    for p in sorted((ROOT / 'data' / 'i18n').glob('*.json')):
        if isinstance(json.loads(p.read_text(encoding='utf-8')), dict):
            build_i18n.build(p, pages)
    print('Menus Montres / Bijoux updated (6 languages).')


if __name__ == '__main__':
    import sys
    sys.path.insert(0, str(ROOT / 'scripts'))
    main()
