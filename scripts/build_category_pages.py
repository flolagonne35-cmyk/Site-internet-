"""Build one real page per category and per language (montres femme, bagues en or, …).

Usage: python3 scripts/build_category_pages.py   (after build_product_pages.py)

Why: collection.html?type=…&public=… is one single address whose products appear only
once the JavaScript has run. Search engines rank addresses, so each category people search
for (« montre femme », « bague or », « Damenuhren », « gold earrings »…) gets its own page:
  * title, description, H1, intro and an explanatory text in the page's language;
  * the first products already written in the HTML (name, photo, price, link), so every
    search engine and every AI crawler sees them even without JavaScript;
  * canonical address, language alternates (fr / en / de), BreadcrumbList + ItemList data;
  * links to the other categories (internal linking).
The page is the language's collection.html, so once loaded it works exactly like the
catalogue: window.ROLF_PRESET pre-selects the filters, the visitor can refine them.
A category with fewer than MIN_PRODUCTS products on sale gets no page (no thin pages);
pages of categories that became too small are removed. sitemap.xml gets the pages.
"""
import html
import json
import re
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PRODUCTS = ROOT / 'data' / 'products.json'
MANIFEST = ROOT / 'data' / 'category_pages.json'
SITEMAP = ROOT / 'sitemap.xml'
BASE = 'https://flolagonne35-cmyk.github.io/Site-internet-/'
MARK = '<!-- page catégorie générée par scripts/build_category_pages.py — ne pas modifier à la main -->'
MIN_PRODUCTS = 4
PAGE_SIZE = 30          # = CATALOG_PAGE_SIZE in js/main.js
LANGS = ('fr', 'en', 'de')
JEWEL = ['bagues', 'boucles', 'bracelets', 'colliers']
AUTO = re.compile(r'\bautomati(c|que|k)\b', re.I)


def esc(s):
    return html.escape(str(s), quote=True)


# ---------------------------------------------------------------- categories
# f: filters understood by the catalogue (type, public, brand, material, color) + min/max price;
# test: extra condition only the generator knows (then the page passes the exact refs).
# Texts per language: slug, h1, lead (under the title), body (explanatory paragraph).
CATS = [
    dict(key='montres', group='watches', f={'type': ['montres']},
         fr=('montres', 'Montres', "Montres homme, femme et enfant : automatiques, connectées, classiques ou sportives.",
             "Des montres d'aviateur AVI-8 aux montres de plongée Spinnaker, des montres Earnshaw héritières des chronomètres de marine aux montres connectées Smarty : toutes nos montres viennent directement des marques ou de leur distributeur officiel en France."),
         en=('watches', 'Watches', "Men's, women's and kids' watches: automatic, smart, classic or sporty.",
             "From AVI-8 pilot watches to Spinnaker dive watches, from Earnshaw watches rooted in marine chronometry to Smarty smartwatches: every watch comes straight from the brand or its official French distributor."),
         de=('uhren', 'Uhren', 'Herren-, Damen- und Kinderuhren: Automatik, Smartwatch, klassisch oder sportlich.',
             'Von AVI-8-Fliegeruhren über Spinnaker-Taucheruhren und Earnshaw-Uhren in der Tradition der Marinechronometer bis zu Smarty-Smartwatches: Jede Uhr stammt direkt von der Marke oder ihrem offiziellen Vertrieb in Frankreich.')),
    dict(key='montres-femme', group='watches', f={'type': ['montres'], 'public': ['femme']},
         fr=('montres-femme', 'Montres femme', 'Montres pour femme élégantes, dorées, argentées ou connectées.',
             "Cadran fin, bracelet milanais, cuir ou acier, boîtier doré, argenté ou rose : nos montres femme signées Trendy Kiss, Lee Cooper, Jacques du Manoir ou Smarty accompagnent aussi bien le quotidien que les grandes occasions. Une idée cadeau sûre pour un anniversaire ou Noël."),
         en=('womens-watches', "Women's watches", "Elegant women's watches in gold, silver, rose tones or smart.",
             "Slim dials, mesh, leather or steel bracelets, gold, silver or rose-tone cases: our women's watches by Trendy Kiss, Lee Cooper, Jacques du Manoir and Smarty suit every day as well as special occasions. A safe gift idea for a birthday or Christmas."),
         de=('damenuhren', 'Damenuhren', 'Elegante Damenuhren in Gold, Silber, Roségold oder als Smartwatch.',
             'Schlanke Zifferblätter, Milanaise-, Leder- oder Stahlarmbänder, gold-, silber- oder roséfarbene Gehäuse: Unsere Damenuhren von Trendy Kiss, Lee Cooper, Jacques du Manoir und Smarty passen zum Alltag wie zu besonderen Anlässen. Eine sichere Geschenkidee zum Geburtstag oder zu Weihnachten.')),
    dict(key='montres-homme', group='watches', f={'type': ['montres'], 'public': ['homme']},
         fr=('montres-homme', 'Montres homme', "Montres pour homme : automatiques, d'aviateur, de plongée, chronographes et connectées.",
             "Montres automatiques à mouvement japonais ou suisse, montres d'aviateur AVI-8, montres de plongée Spinnaker, montres Earnshaw ou montres militaires : chaque modèle est choisi pour sa robustesse, sa lisibilité et son caractère."),
         en=('mens-watches', "Men's watches", "Men's watches: automatic, pilot, dive, chronograph and smart.",
             'Automatic watches with Japanese or Swiss movements, AVI-8 pilot watches, Spinnaker dive watches, Earnshaw watches and military watches: each model is chosen for its sturdiness, legibility and character.'),
         de=('herrenuhren', 'Herrenuhren', 'Herrenuhren: Automatik, Fliegeruhren, Taucheruhren, Chronographen und Smartwatches.',
             'Automatikuhren mit japanischem oder Schweizer Werk, AVI-8-Fliegeruhren, Spinnaker-Taucheruhren, Earnshaw-Uhren und Militäruhren: Jedes Modell wird nach Robustheit, Ablesbarkeit und Charakter ausgewählt.')),
    dict(key='montres-enfant', group='watches', f={'type': ['montres'], 'public': ['enfant']},
         fr=('montres-enfant', 'Montres enfant', 'Montres pour enfant, colorées et faciles à lire.',
             "Une première montre pour apprendre à lire l'heure ou une montre connectée pour enfant : des modèles légers, résistants et faciles à porter, pensés pour les plus jeunes."),
         en=('kids-watches', "Kids' watches", "Colourful, easy-to-read watches for children.",
             'A first watch to learn to tell the time or a smartwatch for kids: light, sturdy models that are easy to wear, designed for younger wrists.'),
         de=('kinderuhren', 'Kinderuhren', 'Bunte, gut ablesbare Uhren für Kinder.',
             'Eine erste Uhr zum Uhrzeitlernen oder eine Smartwatch für Kinder: leichte, robuste Modelle, die sich leicht tragen lassen – gemacht für kleine Handgelenke.')),
    dict(key='montres-automatiques', group='watches', f={'type': ['montres']}, test=lambda p: bool(AUTO.search((p.get('desc_en') or '') + ' ' + p['name'])),
         fr=('montres-automatiques', 'Montres automatiques', 'Montres à mouvement automatique : elles se remontent avec les mouvements du poignet, sans pile.',
             "Une montre automatique fonctionne sans pile : le rotor se remonte avec les mouvements du poignet. Nos montres automatiques AVI-8, Earnshaw, Spinnaker, Nubeo et Lee Cooper embarquent des mouvements japonais ou suisses réputés pour leur fiabilité. Portée tous les jours, elle reste à l'heure ; un remontoir est utile si vous la portez rarement."),
         en=('automatic-watches', 'Automatic watches', 'Self-winding watches: powered by the movement of your wrist, no battery.',
             "An automatic watch needs no battery: its rotor winds as your wrist moves. Our automatic watches by AVI-8, Earnshaw, Spinnaker, Nubeo and Lee Cooper use Japanese or Swiss movements known for their reliability. Worn daily it keeps running; a watch winder helps if you wear it only now and then."),
         de=('automatikuhren', 'Automatikuhren', 'Uhren mit Automatikwerk: Sie ziehen sich durch die Bewegung des Handgelenks auf – ganz ohne Batterie.',
             'Eine Automatikuhr braucht keine Batterie: Der Rotor zieht sich durch die Bewegung des Handgelenks auf. Unsere Automatikuhren von AVI-8, Earnshaw, Spinnaker, Nubeo und Lee Cooper haben japanische oder Schweizer Werke, die für ihre Zuverlässigkeit bekannt sind. Täglich getragen läuft sie weiter; ein Uhrenbeweger hilft, wenn Sie sie nur selten tragen.')),
    dict(key='montres-connectees', group='watches', f={'type': ['montres'], 'brand': ['smarty']},
         fr=('montres-connectees', 'Montres connectées', 'Montres connectées Smarty : notifications, suivi santé et sport, appels.',
             "Les montres connectées Smarty affichent vos notifications, suivent votre activité, votre sommeil et votre fréquence cardiaque, et certaines permettent de passer des appels ou d'utiliser le GPS."),
         en=('smartwatches', 'Smartwatches', 'Smarty smartwatches: notifications, health and sports tracking, calls.',
             'Smarty smartwatches show your notifications and track your activity, sleep and heart rate; some models also take calls or use GPS.'),
         de=('smartwatches', 'Smartwatches', 'Smarty-Smartwatches: Benachrichtigungen, Gesundheits- und Sporttracking, Anrufe.',
             'Smarty-Smartwatches zeigen Ihre Benachrichtigungen an und erfassen Aktivität, Schlaf und Herzfrequenz; manche Modelle ermöglichen auch Anrufe oder GPS.')),
    dict(key='montres-dorees', group='watches', f={'type': ['montres'], 'color': ['or']},
         fr=('montres-dorees', 'Montres dorées', 'Montres dorées pour femme et homme, du classique au vintage.',
             "Boîtier et bracelet dorés, cadran blanc, noir ou champagne : la montre dorée est un classique qui illumine le poignet et se marie aussi bien avec les bijoux en or qu'avec une tenue de tous les jours."),
         en=('gold-watches', 'Gold-tone watches', "Gold-tone watches for women and men, from classic to vintage.",
             'Gold-tone case and bracelet, white, black or champagne dial: a gold watch is a classic that lights up the wrist and pairs as well with gold jewellery as with everyday outfits.'),
         de=('goldene-uhren', 'Goldene Uhren', 'Goldfarbene Uhren für Damen und Herren, von klassisch bis vintage.',
             'Goldfarbenes Gehäuse und Armband, weißes, schwarzes oder champagnerfarbenes Zifferblatt: Die goldene Uhr ist ein Klassiker, der das Handgelenk zum Strahlen bringt und zu Goldschmuck ebenso passt wie zum Alltagsoutfit.')),
    dict(key='montres-femme-moins-100', group='watches', f={'type': ['montres'], 'public': ['femme'], 'max': 99.99},
         fr=('montres-femme-moins-de-100-euros', 'Montres femme à moins de 100 €', 'Des montres femme de marque à moins de 100 euros.',
             "Pas besoin de se ruiner pour porter une belle montre : ces montres femme de marque coûtent moins de 100 €, avec la même garantie de 2 ans et la livraison offerte en France dès 80 €."),
         en=('womens-watches-under-100', "Women's watches under €100", "Branded women's watches for less than €100.",
             "No need to overspend on a beautiful watch: these branded women's watches cost less than €100, with the same 2-year warranty."),
         de=('damenuhren-unter-100-euro', 'Damenuhren unter 100 €', 'Markenuhren für Damen für weniger als 100 Euro.',
             'Eine schöne Uhr muss nicht teuer sein: Diese Marken-Damenuhren kosten weniger als 100 € – mit derselben 2-Jahres-Garantie.')),
    dict(key='montres-homme-moins-100', group='watches', f={'type': ['montres'], 'public': ['homme'], 'max': 99.99},
         fr=('montres-homme-moins-de-100-euros', 'Montres homme à moins de 100 €', 'Des montres homme de marque à moins de 100 euros.',
             "Une montre homme fiable et élégante à petit prix : ces modèles de marque coûtent moins de 100 €, avec la même garantie de 2 ans et la livraison offerte en France dès 80 €."),
         en=('mens-watches-under-100', "Men's watches under €100", "Branded men's watches for less than €100.",
             "A reliable, stylish men's watch at a small price: these branded models cost less than €100, with the same 2-year warranty."),
         de=('herrenuhren-unter-100-euro', 'Herrenuhren unter 100 €', 'Markenuhren für Herren für weniger als 100 Euro.',
             'Eine zuverlässige, elegante Herrenuhr zum kleinen Preis: Diese Markenmodelle kosten weniger als 100 € – mit derselben 2-Jahres-Garantie.')),

    dict(key='bijoux', group='jewellery', f={'type': JEWEL},
         fr=('bijoux', 'Bijoux', "Bagues, boucles d'oreilles, bracelets et colliers en or 14 carats et en argent 925.",
             "Nos bijoux sont en or massif 14 carats (585/1000) chez Jackie Gold et en argent 925 chez Orus Bijoux, souvent ornés de pierres naturelles : topazes, saphirs, perles d'eau douce, tourmalines ou onyx."),
         en=('jewellery', 'Jewellery', 'Rings, earrings, bracelets and necklaces in 14-carat gold and 925 sterling silver.',
             "Our jewellery is made of solid 14-carat gold (585) by Jackie Gold and 925 sterling silver by Orus Bijoux, often set with natural stones: topaz, sapphire, freshwater pearls, tourmaline or onyx."),
         de=('schmuck', 'Schmuck', 'Ringe, Ohrringe, Armbänder und Halsketten aus 14-karätigem Gold und 925er Silber.',
             'Unser Schmuck besteht aus massivem 14-karätigem Gold (585) von Jackie Gold und 925er Sterlingsilber von Orus Bijoux, oft mit Natursteinen besetzt: Topas, Saphir, Süßwasserperlen, Turmalin oder Onyx.')),
    dict(key='bijoux-or', group='jewellery', f={'type': JEWEL, 'material': ['or']},
         fr=('bijoux-or', 'Bijoux en or 14 carats', "Bijoux en or massif 14 carats (585/1000) Jackie Gold.",
             "L'or 14 carats contient 58,5 % d'or pur : plus résistant aux rayures que l'or 18 carats, il est idéal pour des bijoux portés tous les jours. Les créations Jackie Gold sont en or jaune ou blanc massif, souvent serties de pierres naturelles."),
         en=('gold-jewellery', '14k gold jewellery', 'Solid 14-carat gold (585) jewellery by Jackie Gold.',
             "14-carat gold contains 58.5% pure gold: more scratch-resistant than 18k, it is ideal for jewellery worn every day. Jackie Gold designs are made of solid yellow or white gold, often set with natural stones."),
         de=('goldschmuck', 'Goldschmuck 585 (14 Karat)', 'Schmuck aus massivem 14-karätigem Gold (585) von Jackie Gold.',
             '14-karätiges Gold enthält 58,5 % Feingold: Es ist kratzfester als 18 Karat und daher ideal für Schmuck, der täglich getragen wird. Die Stücke von Jackie Gold sind aus massivem Gelb- oder Weißgold und oft mit Natursteinen besetzt.')),
    dict(key='bijoux-argent', group='jewellery', f={'type': JEWEL, 'material': ['argent']},
         fr=('bijoux-argent', 'Bijoux en argent 925', "Bijoux en argent 925 Orus Bijoux, rhodié ou doré.",
             "L'argent 925 (ou argent sterling) contient 92,5 % d'argent pur. Les bijoux Orus sont rhodiés pour garder leur éclat ou dorés, et souvent ornés de pierres naturelles : spinelle, onyx vert, amazonite, tourmaline, perles d'eau douce."),
         en=('silver-jewellery', '925 silver jewellery', 'Orus Bijoux jewellery in 925 sterling silver, rhodium- or gold-plated.',
             'Sterling silver (925) contains 92.5% pure silver. Orus pieces are rhodium-plated to keep their shine or gold-plated, and often set with natural stones: spinel, green onyx, amazonite, tourmaline, freshwater pearls.'),
         de=('silberschmuck', 'Silberschmuck 925', 'Schmuck aus 925er Sterlingsilber von Orus Bijoux, rhodiniert oder vergoldet.',
             '925er Silber (Sterlingsilber) enthält 92,5 % Feinsilber. Die Stücke von Orus sind rhodiniert, damit sie ihren Glanz behalten, oder vergoldet und oft mit Natursteinen besetzt: Spinell, grüner Onyx, Amazonit, Turmalin, Süßwasserperlen.')),
    dict(key='bagues', group='jewellery', f={'type': ['bagues']},
         fr=('bagues', 'Bagues', 'Bagues femme en or 14 carats, fines, torsadées ou serties de pierres.',
             "Bague fine à porter seule ou à accumuler, bague torsadée, bague sertie de topaze ou de saphir : nos bagues existent en plusieurs tailles. Pour connaître votre taille, mesurez le diamètre intérieur d'une bague que vous portez déjà."),
         en=('rings', 'Rings', "Women's rings in 14-carat gold: delicate, twisted or set with stones.",
             'A fine ring to wear alone or stack, a twisted band, a ring set with topaz or sapphire: our rings come in several sizes. To find yours, measure the inner diameter of a ring you already wear.'),
         de=('ringe', 'Ringe', 'Damenringe aus 14-karätigem Gold: fein, gedreht oder mit Steinen besetzt.',
             'Ein feiner Ring für sich allein oder zum Kombinieren, ein gedrehter Ring, ein Ring mit Topas oder Saphir: Unsere Ringe gibt es in mehreren Größen. Messen Sie den Innendurchmesser eines Rings, den Sie bereits tragen, um Ihre Größe zu finden.')),
    dict(key='boucles', group='jewellery', f={'type': ['boucles']},
         fr=("boucles-d-oreilles", "Boucles d'oreilles", "Boucles d'oreilles femme : créoles, puces, pendantes, en or ou en argent.",
             "Créoles fines, puces discrètes, boucles pendantes ou ear cuffs : nos boucles d'oreilles en or 14 carats et en argent 925 se portent au quotidien comme en soirée, et font un cadeau qui plaît à coup sûr."),
         en=('earrings', 'Earrings', "Women's earrings: hoops, studs and drops in gold or silver.",
             'Fine hoops, discreet studs, drop earrings or ear cuffs: our earrings in 14-carat gold and 925 silver are made for every day as well as evenings out, and make a gift that always pleases.'),
         de=('ohrringe', 'Ohrringe', 'Damenohrringe: Creolen, Ohrstecker und Hänger aus Gold oder Silber.',
             'Feine Creolen, dezente Ohrstecker, Hängeohrringe oder Ear Cuffs: Unsere Ohrringe aus 14-karätigem Gold und 925er Silber passen zum Alltag wie zum Abend – und sind ein Geschenk, das immer gefällt.')),
    dict(key='bracelets', group='jewellery', f={'type': ['bracelets']},
         fr=('bracelets', 'Bracelets', 'Bracelets femme en or 14 carats et en argent 925, chaînes fines et pierres naturelles.',
             "Bracelet chaîne fine, jonc, bracelet perlé ou serti de pierres naturelles : nos bracelets en or et en argent s'accumulent facilement avec une montre et se règlent souvent grâce à une chaînette d'extension."),
         en=('bracelets', 'Bracelets', "Women's bracelets in 14-carat gold and 925 silver: fine chains and natural stones.",
             'Fine chain bracelets, bangles, beaded bracelets or pieces set with natural stones: our gold and silver bracelets stack easily with a watch and often adjust with an extension chain.'),
         de=('armbaender', 'Armbänder', 'Damenarmbänder aus 14-karätigem Gold und 925er Silber: feine Ketten und Natursteine.',
             'Feine Kettenarmbänder, Armreifen, Perlenarmbänder oder Stücke mit Natursteinen: Unsere Gold- und Silberarmbänder lassen sich leicht mit einer Uhr kombinieren und oft mit einer Verlängerungskette anpassen.')),
    dict(key='colliers', group='jewellery', f={'type': ['colliers']},
         fr=('colliers', 'Colliers', 'Colliers femme en or 14 carats et en argent 925 : chaînes, pendentifs, perles.',
             "Chaîne fine, collier à pendentif, sautoir ou collier de perles d'eau douce : nos colliers en or et en argent se portent seuls ou superposés. Beaucoup ont une chaînette d'extension pour ajuster la longueur."),
         en=('necklaces', 'Necklaces', "Women's necklaces in 14-carat gold and 925 silver: chains, pendants, pearls.",
             'Fine chains, pendant necklaces, long lariats or freshwater pearl necklaces: our gold and silver necklaces look good alone or layered. Many have an extension chain to adjust the length.'),
         de=('halsketten', 'Halsketten', 'Damenhalsketten aus 14-karätigem Gold und 925er Silber: Ketten, Anhänger, Perlen.',
             'Feine Ketten, Ketten mit Anhänger, lange Lariats oder Süßwasserperlenketten: Unsere Gold- und Silberketten wirken allein oder im Layering. Viele haben eine Verlängerungskette, um die Länge anzupassen.')),
]
# gold / silver per jewellery type
for t, fr_w, en_w, de_w in (('bagues', ('bagues', 'Bagues'), ('rings', 'rings'), ('ringe', 'ringe')),
                            ('boucles', ("boucles-d-oreilles", "Boucles d'oreilles"), ('earrings', 'earrings'), ('ohrringe', 'ohrringe')),
                            ('bracelets', ('bracelets', 'Bracelets'), ('bracelets', 'bracelets'), ('armbaender', 'armbänder')),
                            ('colliers', ('colliers', 'Colliers'), ('necklaces', 'necklaces'), ('ketten', 'ketten'))):
    for mat in ('or', 'argent'):
        gold = mat == 'or'
        fr_slug = f"{fr_w[0]}-{'or' if gold else 'argent'}"
        fr_h1 = f"{fr_w[1]} en {'or 14 carats' if gold else 'argent 925'}"
        en_h1 = f"{'14k gold' if gold else 'Sterling silver'} {en_w[1]}"
        de_word = ('Gold' if gold else 'Silber') + de_w[1]
        CATS.append(dict(
            key=f'{t}-{mat}', group='jewellery', f={'type': [t], 'material': [mat]},
            fr=(fr_slug, fr_h1,
                f"{fr_w[1]} en {'or massif 14 carats (585/1000) Jackie Gold' if gold else 'argent 925 Orus Bijoux, rhodié ou doré'}.",
                ("Or jaune ou or blanc massif, souvent serti de topazes, de saphirs ou de perles : des bijoux en or 14 carats conçus pour être portés tous les jours, plus résistants que l'or 18 carats."
                 if gold else
                 "Argent sterling 925 rhodié pour garder son éclat ou doré, orné de pierres naturelles : des bijoux en argent élégants à prix doux.")),
            en=(f"{'gold' if gold else 'silver'}-{en_w[0]}", en_h1[0].upper() + en_h1[1:],
                f"{'Solid 14-carat gold (585) by Jackie Gold' if gold else '925 sterling silver by Orus Bijoux, rhodium- or gold-plated'}.",
                ('Solid yellow or white gold, often set with topaz, sapphire or pearls: 14k gold jewellery made to be worn every day, more durable than 18k.'
                 if gold else
                 'Sterling silver, rhodium-plated to keep its shine or gold-plated and set with natural stones: elegant silver jewellery at gentle prices.')),
            de=(f"{('gold' if gold else 'silber')}{de_w[0]}", de_word,
                f"{'Aus massivem 14-karätigem Gold (585) von Jackie Gold' if gold else 'Aus 925er Sterlingsilber von Orus Bijoux, rhodiniert oder vergoldet'}.",
                ('Massives Gelb- oder Weißgold, oft mit Topas, Saphir oder Perlen besetzt: 14-Karat-Goldschmuck für jeden Tag, widerstandsfähiger als 18 Karat.'
                 if gold else
                 'Sterlingsilber, rhodiniert für bleibenden Glanz oder vergoldet und mit Natursteinen besetzt: eleganter Silberschmuck zu fairen Preisen.'))))

BRANDS = {  # slug: (name, kind)
    'lee-cooper': ('Lee Cooper', 'w'), 'trendy-kiss': ('Trendy Kiss', 'w'), 'smarty': ('Smarty', 'w'),
    'earnshaw': ('Earnshaw', 'w'), 'avi-8': ('AVI-8', 'w'), 'jacques-du-manoir': ('Jacques du Manoir', 'w'),
    'spinnaker': ('Spinnaker', 'w'), 'nubeo': ('Nubeo', 'w'), 'jdm-military': ('JDM Military', 'w'),
    'jackie-gold': ('Jackie Gold', 'j'), 'orus-bijoux': ('Orus Bijoux', 'j'),
}
for slug, (name, kind) in BRANDS.items():
    w = kind == 'w'
    bare = slug.replace('-bijoux', '')
    CATS.append(dict(
        key='brand-' + slug, group='brands', f={'type': ['montres'] if w else JEWEL, 'brand': [slug]},
        fr=((f'montres-{slug}' if w else f'bijoux-{bare}'), (f'Montres {name}' if w else (name if 'Bijoux' in name else f'Bijoux {name}')),
            f"{'Toutes les montres' if w else 'Tous les bijoux'} {name}, chez ROLF, distributeur officiel.", None),
        en=((f'{slug}-watches' if w else f'{bare}-jewellery'), (f'{name} watches' if w else f'{name} jewellery'.replace('Bijoux jewellery', 'jewellery')),
            f"Every {name} {'watch' if w else 'piece'} at ROLF, official retailer.", None),
        de=((f'{slug}-uhren' if w else f'{bare}-schmuck'), (f'{name} Uhren' if w else f'{name} Schmuck'.replace('Bijoux Schmuck', 'Schmuck')),
            f"Alle {'Uhren' if w else 'Schmuckstücke'} von {name} bei ROLF, offizieller Händler.", None)))

# ---------------------------------------------------------------- texts around the products
UI = {
    'fr': dict(home='Accueil', coll='Collection', more='Voir aussi',
               groups={'watches': 'Montres', 'jewellery': 'Bijoux', 'brands': 'Marques'},
               facts="Notre sélection compte {n} modèles{brands}, de {min} à {max}. Livraison offerte en France dès 80 €, retours sous 30 jours, garantie {war}.",
               war={'w': '2 ans', 'j': '1 an', 'x': '2 ans sur les montres et 1 an sur les bijoux'},
               brands_prefix=' signés ', title='{h1} — {n} modèles | ROLF',
               desc='{h1} : {n} modèles{brands} de {min} à {max}. Distributeur officiel, livraison offerte en France dès 80 €, retours 30 jours.',
               price=lambda v: f"{v:,.0f} €".replace(',', ' ') if v == int(v) else f"{v:,.2f} €".replace(',', ' ').replace('.', ','),
               see='Voir', items='articles'),
    'en': dict(home='Home', coll='Collection', more='See also',
               groups={'watches': 'Watches', 'jewellery': 'Jewellery', 'brands': 'Brands'},
               facts="Our selection features {n} pieces{brands}, priced from {min} to {max}. Delivery across the EU, 30-day returns, {war} warranty.",
               war={'w': '2-year', 'j': '1-year', 'x': '2-year (watches) or 1-year (jewellery)'},
               brands_prefix=' by ', title='{h1} — {n} models | ROLF',
               desc='{h1}: {n} models{brands} from {min} to {max}. Official retailer, delivery across the EU, 30-day returns.',
               price=lambda v: f"€{v:,.0f}" if v == int(v) else f"€{v:,.2f}",
               see='See', items='items'),
    'de': dict(home='Startseite', coll='Kollektion', more='Siehe auch',
               groups={'watches': 'Uhren', 'jewellery': 'Schmuck', 'brands': 'Marken'},
               facts="Unsere Auswahl umfasst {n} Modelle{brands}, von {min} bis {max}. Versand in die ganze EU, 30 Tage Rückgabe, {war} Garantie.",
               war={'w': '2 Jahre', 'j': '1 Jahr', 'x': '2 Jahre (Uhren) bzw. 1 Jahr (Schmuck)'},
               brands_prefix=' von ', title='{h1} — {n} Modelle | ROLF',
               desc='{h1}: {n} Modelle{brands} von {min} bis {max}. Offizieller Händler, Versand in die ganze EU, 30 Tage Rückgabe.',
               price=lambda v: f"{v:,.0f} €".replace(',', '.') if v == int(v) else f"{v:,.2f} €".replace(',', 'X').replace('.', ',').replace('X', '.'),
               see='Ansehen', items='Artikel'),
}
TEMPLATE = {'fr': ROOT / 'collection.html', 'en': ROOT / 'en' / 'collection.html', 'de': ROOT / 'de' / 'collection.html'}


def prefix(lang):
    return '' if lang == 'fr' else lang + '/'


def url(cat, lang):
    return BASE + prefix(lang) + cat[lang][0] + '.html'


def listed(p):
    return (not p.get('retired') and p.get('img') and (p.get('availability') or 'in') != 'out'
            and (ROOT / 'images' / 'products' / p['img']).exists())


def matches(p, cat):
    f = cat['f']
    for g in ('type', 'public', 'brand', 'material', 'color'):
        if g in f:
            v = p.get('brand_slug' if g == 'brand' else g)
            if g == 'public':   # « mixte » shows for both men and women, like rolfPublicMatches
                if not (v in f[g] or (v == 'mixte' and set(f[g]) & {'homme', 'femme'})):
                    return False
            elif v not in f[g]:
                return False
    if 'min' in f and p['price'] < f['min']:
        return False
    if 'max' in f and p['price'] > f['max']:
        return False
    return cat.get('test', lambda p: True)(p)


def order(items, cat):
    """Same default order as the catalogue (Spinnaker first for watches, Orus Spiral for jewellery)."""
    if cat['f'].get('brand'):
        return items
    if 'montres' in cat['f'].get('type', []):
        lead = lambda p: p['brand_slug'] == 'spinnaker'
    else:
        lead = lambda p: bool(re.search('spiral', p['name'] + ' ' + (p.get('name_en') or ''), re.I))
    return [p for p in items if lead(p)] + [p for p in items if not lead(p)]


def pname(p, lang):
    return p['name'] if lang == 'fr' else (p.get('name_' + lang) or p.get('name_en') or p['name'])


def phref(p, lang):
    key = 'slug' if lang == 'fr' else 'slug_' + lang
    if p.get(key) and (lang in ('fr', 'en') or p.get('desc_' + lang)):
        return p[key] + '.html'
    return 'product.html?ref=' + p['ref']


def card(p, lang):
    L = UI[lang]
    root = '' if lang == 'fr' else '../'
    href = esc(phref(p, lang))
    name = esc(pname(p, lang))
    return (f'<div class="product-card"><div class="product-img-wrap"><a href="{href}" class="card-track">'
            f'<img src="{root}images/products/{esc(p["img"])}" alt="{name}" loading="lazy" /></a></div>'
            f'<div class="product-info"><div class="product-cat">{esc(p["brand"])}</div>'
            f'<a href="{href}" class="product-name">{name}</a>'
            f'<div class="product-footer"><div class="product-price"><span class="price-now">{L["price"](p["price"])}</span></div></div></div></div>')


def brand_list(items, lang):
    names = []
    for p in items:
        b = p['brand'].replace(' 14K', '')
        if b not in names:
            names.append(b)
    if len(names) > 4:
        return ''
    sep = {'fr': ' et ', 'en': ' and ', 'de': ' und '}[lang]
    return UI[lang]['brands_prefix'] + (', '.join(names[:-1]) + sep + names[-1] if len(names) > 1 else names[0])


def kind(items):
    ks = {'w' if p['type'] == 'montres' else 'j' for p in items}
    return ks.pop() if len(ks) == 1 else 'x'


_STORIES = {}


def brand_story(slug, lang):
    """The brand's story (BRAND_STORIES of js/main.js for fr/en, data/i18n/<lang>.json otherwise), as paragraphs."""
    if lang not in _STORIES:
        stories = {}
        if lang in ('fr', 'en'):
            import subprocess
            js = (ROOT / 'js' / 'main.js').read_text(encoding='utf-8')
            i = js.index('const BRAND_STORIES = ')
            j = js.index('{', i)
            depth, k = 0, j
            for k in range(j, len(js)):
                depth += {'{': 1, '}': -1}.get(js[k], 0)
                if depth == 0:
                    break
            code = f"const BASE_LANG={json.dumps(lang)};process.stdout.write(JSON.stringify({js[j:k + 1]}))"
            try:
                stories = json.loads(subprocess.run(['node', '-e', code], capture_output=True, text=True, check=True).stdout)
            except Exception:
                stories = {}
        else:
            f = ROOT / 'data' / 'i18n' / f'{lang}.json'
            stories = json.loads(f.read_text(encoding='utf-8')).get('BRAND_STORIES', {}) if f.exists() else {}
        _STORIES[lang] = stories
    st = _STORIES[lang].get(slug)
    return st['paragraphs'] if st else []


def build_page(cat, lang, items, pages):
    L = UI[lang]
    slug, h1, lead, body = cat[lang]
    n = len(items)
    prices = [p['price'] for p in items]
    vals = dict(h1=h1, n=n, min=L['price'](min(prices)), max=L['price'](max(prices)), brands=brand_list(items, lang))
    title = L['title'].format(**vals)
    desc = L['desc'].format(**vals)
    facts = L['facts'].format(**vals, war=L['war'][kind(items)])
    me = url(cat, lang)
    s = TEMPLATE[lang].read_text(encoding='utf-8')
    s = s.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + MARK, 1)
    s = re.sub(r'<title>.*?</title>', f'<title>{esc(title)}</title>', s, count=1)
    s = re.sub(r'<meta name="description" content="[^"]*" />', f'<meta name="description" content="{esc(desc)}" />', s, count=1)
    for tag in ('property="og:title"', 'name="twitter:title"'):
        s = re.sub(rf'<meta {tag} content="[^"]*" />', f'<meta {tag} content="{esc(title)}" />', s, count=1)
    for tag in ('property="og:description"', 'name="twitter:description"'):
        s = re.sub(rf'<meta {tag} content="[^"]*" />', f'<meta {tag} content="{esc(desc)}" />', s, count=1)
    s = re.sub(r'<meta property="og:url" content="[^"]*" />', f'<meta property="og:url" content="{me}" />', s, count=1)
    s = re.sub(r'<link rel="canonical" href="[^"]*" />', f'<link rel="canonical" href="{me}" />', s, count=1)
    s = re.sub(r'\s*<link rel="alternate" hreflang="[a-zA-Z-]+" href="[^"]*" />', '', s)
    alts = ''.join(f'\n  <link rel="alternate" hreflang="{l}" href="{url(cat, l)}" />' for l in LANGS)
    alts += f'\n  <link rel="alternate" hreflang="x-default" href="{url(cat, "en")}" />'
    s = re.sub(r'(\n\s*<link rel="canonical")', alts + r'\1', s, count=1)
    s = s.replace('</head>', f'  <meta property="og:image" content="{BASE}images/products/{esc(items[0]["img"])}" />\n</head>', 1)
    # structured data: breadcrumb + list of the first products
    home = BASE + prefix(lang) + 'index.html'
    bc = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': 1, 'name': L['home'], 'item': home},
        {'@type': 'ListItem', 'position': 2, 'name': h1, 'item': me}]}
    il = {'@context': 'https://schema.org', '@type': 'CollectionPage', 'name': h1, 'description': desc, 'url': me,
          'mainEntity': {'@type': 'ItemList', 'numberOfItems': n, 'itemListElement': [
              {'@type': 'ListItem', 'position': i + 1, 'url': BASE + prefix(lang) + phref(p, lang)}
              for i, p in enumerate(items[:PAGE_SIZE])]}}
    s = re.sub(r'<script type="application/ld\+json">\{"@context": "https://schema.org", "@type": "BreadcrumbList".*?</script>',
               lambda m: f'<script type="application/ld+json">{json.dumps(bc, ensure_ascii=False)}</script>\n'
                         f'  <script type="application/ld+json">{json.dumps(il, ensure_ascii=False)}</script>', s, count=1, flags=re.S)
    # hero
    s = re.sub(r'(<div class="page-hero">\s*<div class="container">\s*)<div class="breadcrumb">.*?</div>\s*<h1>.*?</h1>\s*<p>.*?</p>',
               lambda m: m.group(1) + f'<div class="breadcrumb"><a href="index.html">{esc(L["home"])}</a> / <a href="collection.html">{esc(L["coll"])}</a> / {esc(h1)}</div>\n'
                                      f'    <h1>{esc(h1)}</h1>\n    <p>{esc(lead)}</p>', s, count=1, flags=re.S)
    # static products + count
    grid = ''.join(card(p, lang) for p in items[:PAGE_SIZE])
    s = s.replace('<div class="collection-grid" id="productsGrid"></div>', f'<div class="collection-grid" id="productsGrid">{grid}</div>', 1)
    s = s.replace('<span id="resultCount">…</span>', f'<span id="resultCount">{n}</span>', 1)
    # text + links to the other categories, after the products
    groups = {}
    for c, l_ in pages:
        if c is not cat:
            groups.setdefault(c['group'], []).append(f'<a href="{esc(c[lang][0])}.html">{esc(c[lang][1])}</a>')
    links = ''.join(f'<p class="cat-links-group"><strong>{esc(L["groups"][g])}</strong> {" · ".join(v)}</p>'
                    for g, v in groups.items())
    story = brand_story(cat['f']['brand'][0], lang) if len(cat['f'].get('brand', [])) == 1 and not body else []
    paras = ''.join(f'<p>{esc(x)}</p>' for x in ([body] if body else story) + [facts] if x)
    seo = (f'\n<section class="cat-seo container">\n  <h2>{esc(h1)}</h2>\n  {paras}\n'
           f'  <nav class="cat-links" aria-label="{esc(L["more"])}"><h3>{esc(L["more"])}</h3>{links}</nav>\n</section>\n')
    s = s.replace('\n<section class="newsletter-section"', seo + '\n<section class="newsletter-section"', 1)
    # the catalogue script pre-selects the same filters
    preset = {'filters': {g: v for g, v in cat['f'].items() if g in ('type', 'public', 'brand', 'material', 'color')}}
    if 'min' in cat['f']:
        preset['min'] = cat['f']['min']
    if 'max' in cat['f']:
        preset['max'] = cat['f']['max']
    if 'test' in cat:
        preset['refs'] = [p['ref'] for p in items]
    root = '' if lang == 'fr' else '../'
    s = re.sub(r'(\n<script src="' + re.escape(root) + r'js/main\.js)', lambda m: f'\n<script>window.ROLF_PRESET = {json.dumps(preset, ensure_ascii=False)};</script>' + m.group(1), s, count=1)
    assert 'ROLF_PRESET' in s and f'<h1>{esc(h1)}</h1>' in s and 'cat-seo' in s, (cat['key'], lang)
    return s


def sitemap(pages):
    today = date.today().isoformat()
    old = SITEMAP.read_text(encoding='utf-8')
    keep = [b for b in re.findall(r'  <url>.*?</url>\n', old, flags=re.S) if '<!-- category -->' not in b]
    out = []
    for cat, _ in pages:
        alts = ''.join(f'    <xhtml:link rel="alternate" hreflang="{l}" href="{url(cat, l)}" />\n' for l in LANGS)
        alts += f'    <xhtml:link rel="alternate" hreflang="x-default" href="{url(cat, "en")}" />\n'
        for l in LANGS:
            out.append(f'  <url><!-- category -->\n    <loc>{url(cat, l)}</loc>\n{alts}    <lastmod>{today}</lastmod>\n  </url>\n')
    head, _, _ = old.partition('  <url>')
    SITEMAP.write_text(head + ''.join(keep) + ''.join(out) + '</urlset>\n', encoding='utf-8')


def main():
    products = [p for p in json.loads(PRODUCTS.read_text(encoding='utf-8')) if listed(p)]
    pages, seen = [], set()
    for cat in CATS:
        items = order([p for p in products if matches(p, cat)], cat)
        refs = frozenset(p['ref'] for p in items)
        if len(items) >= MIN_PRODUCTS and refs not in seen:   # same products as an earlier page → no duplicate
            seen.add(refs)
            pages.append((cat, items))
    slugs = [prefix(l) + c[l][0] for c, _ in pages for l in LANGS]
    assert len(slugs) == len(set(slugs)), 'two categories share an address'
    wanted = set()
    for cat, items in pages:
        for lang in LANGS:
            rel = prefix(lang) + cat[lang][0] + '.html'
            path = ROOT / rel
            if path.exists() and MARK not in path.read_text(encoding='utf-8')[:400]:
                raise SystemExit(f'{rel} exists and is not a generated category page')
            wanted.add(rel)
            new = build_page(cat, lang, items, pages)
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
    sitemap(pages)
    print(f'Category pages: {len(pages)} categories → {len(wanted)} pages, {removed} removed.')
    for cat, items in pages:
        print(f'  {cat["fr"][0]:40} {len(items)}')


if __name__ == '__main__':
    main()
