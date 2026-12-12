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
import sys
import html
import json
import re
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from pause import is_paused, write_state, open_if_launched  # noqa: E402
import sitemap_tools as ST  # noqa: E402
import warranty  # noqa: E402
from seo_fit import fit_desc, fit_title  # noqa: E402
PRODUCTS = ROOT / 'data' / 'products.json'
MANIFEST = ROOT / 'data' / 'category_pages.json'
SITEMAP = ROOT / 'sitemap.xml'
BASE = 'https://maisonrolf.com/'
MARK = '<!-- page catégorie générée par scripts/build_category_pages.py — ne pas modifier à la main -->'
MIN_PRODUCTS = 4
PAGE_SIZE = 30          # = CATALOG_PAGE_SIZE in js/main.js
ALL_LANGS = ('fr', 'en', 'de', 'es', 'it', 'nl')
LANGS = tuple(l for l in ALL_LANGS if (ROOT / ('collection.html' if l == 'fr' else f'{l}/collection.html')).exists())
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
             "Pas besoin de se ruiner pour porter une belle montre : ces montres femme de marque coûtent moins de 100 €, avec la même garantie de 2 ans et la livraison offerte en France dès 70 €."),
         en=('womens-watches-under-100', "Women's watches under €100", "Branded women's watches for less than €100.",
             "No need to overspend on a beautiful watch: these branded women's watches cost less than €100, with the same 2-year warranty."),
         de=('damenuhren-unter-100-euro', 'Damenuhren unter 100 €', 'Markenuhren für Damen für weniger als 100 Euro.',
             'Eine schöne Uhr muss nicht teuer sein: Diese Marken-Damenuhren kosten weniger als 100 € – mit derselben 2-Jahres-Garantie.')),
    dict(key='montres-homme-moins-100', group='watches', f={'type': ['montres'], 'public': ['homme'], 'max': 99.99},
         fr=('montres-homme-moins-de-100-euros', 'Montres homme à moins de 100 €', 'Des montres homme de marque à moins de 100 euros.',
             "Une montre homme fiable et élégante à petit prix : ces modèles de marque coûtent moins de 100 €, avec la même garantie de 2 ans et la livraison offerte en France dès 70 €."),
         en=('mens-watches-under-100', "Men's watches under €100", "Branded men's watches for less than €100.",
             "A reliable, stylish men's watch at a small price: these branded models cost less than €100, with the same 2-year warranty."),
         de=('herrenuhren-unter-100-euro', 'Herrenuhren unter 100 €', 'Markenuhren für Herren für weniger als 100 Euro.',
             'Eine zuverlässige, elegante Herrenuhr zum kleinen Preis: Diese Markenmodelle kosten weniger als 100 € – mit derselben 2-Jahres-Garantie.')),

    dict(key='montres-moins-200', group='watches', f={'type': ['montres'], 'max': 199.99},
         fr=('montres-moins-de-200-euros', 'Montres à moins de 200 €', 'Des montres de marque pour homme, femme et enfant à moins de 200 euros.',
             "Automatiques, connectées, d'aviateur ou habillées : ces montres de marque coûtent moins de 200 €, avec la garantie fabricant de 2 ans et la livraison offerte en France dès 70 €."),
         en=('watches-under-200', 'Watches under €200', "Branded men's, women's and kids' watches for less than €200.",
             "Automatic, smart, pilot or dress watches: these branded models cost less than €200, with the manufacturer's 2-year warranty."),
         de=('uhren-unter-200-euro', 'Uhren unter 200 €', 'Markenuhren für Damen, Herren und Kinder für weniger als 200 Euro.',
             'Automatik-, Smart-, Flieger- oder elegante Uhren: Diese Markenmodelle kosten weniger als 200 € – mit 2 Jahren Herstellergarantie.')),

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

def _txt(p):
    return (p.get('name_en') or p['name']) + ' | ' + (p.get('desc_en') or '')


def _atm(p):
    w = str((p.get('specs') or {}).get('water_resistance', ''))
    a = re.search(r'(\d+)\s*atm', w, re.I)
    m = re.search(r'(\d+)\s*m\b', w, re.I)
    return int(a.group(1)) if a else (int(m.group(1)) // 10 if m else 0)


def _rx(pattern, types=None):
    rx = re.compile(pattern, re.I)
    return lambda p: (types is None or p['type'] in types) and bool(rx.search(_txt(p)))


W = ['montres']
CATS += [
    dict(key='montres-homme-auto', group='watches', f={'type': W, 'public': ['homme']}, test=_rx(r'automati'),
         fr=('montres-homme-automatiques', 'Montres automatiques homme', "Montres automatiques pour homme : sans pile, remontées par le mouvement du poignet.",
             "Mouvement automatique japonais ou suisse, fond transparent ou cadran squelette sur certains modèles : une montre automatique homme se transmet et se garde des années. AVI-8, Earnshaw, Spinnaker, Nubeo et Lee Cooper en proposent pour tous les styles, de l'aviateur au plongeur."),
         en=('mens-automatic-watches', "Men's automatic watches", "Men's automatic watches: no battery, wound by the motion of your wrist.",
             "Japanese or Swiss automatic movements, exhibition casebacks or skeleton dials on some models: a men's automatic watch is made to last for years. AVI-8, Earnshaw, Spinnaker, Nubeo and Lee Cooper offer one for every style, from pilot to diver."),
         de=('herren-automatikuhren', 'Herren-Automatikuhren', 'Automatikuhren für Herren: ohne Batterie, aufgezogen durch die Bewegung des Handgelenks.',
             'Japanisches oder Schweizer Automatikwerk, bei manchen Modellen mit Glasboden oder Skelettzifferblatt: Eine Herren-Automatikuhr begleitet Sie viele Jahre. AVI-8, Earnshaw, Spinnaker, Nubeo und Lee Cooper bieten sie für jeden Stil – vom Flieger bis zum Taucher.')),
    dict(key='montres-femme-dorees', group='watches', f={'type': W, 'public': ['femme'], 'color': ['or']},
         fr=('montres-femme-dorees', 'Montres dorées femme', 'Montres femme dorées : boîtier et bracelet couleur or, du classique au bijou.',
             "Une montre dorée pour femme s'accorde avec les bijoux en or et illumine le poignet. Bracelet milanais, maillons ou cuir, cadran nacré ou serti : un accessoire élégant pour tous les jours comme pour les grandes occasions."),
         en=('womens-gold-watches', "Women's gold-tone watches", "Women's gold-tone watches: gold-coloured case and bracelet, from classic to jewellery-style.",
             'A gold-tone watch pairs naturally with gold jewellery and lights up the wrist. Mesh, link or leather straps, mother-of-pearl or stone-set dials: an elegant accessory for every day and special occasions alike.'),
         de=('goldene-damenuhren', 'Goldene Damenuhren', 'Goldfarbene Damenuhren: Gehäuse und Armband in Gold, von klassisch bis schmuckvoll.',
             'Eine goldene Damenuhr passt perfekt zu Goldschmuck und bringt das Handgelenk zum Strahlen. Milanaise-, Glieder- oder Lederarmband, Perlmutt- oder Steinbesatz-Zifferblatt: ein elegantes Accessoire für jeden Tag und besondere Anlässe.')),
    dict(key='montres-chrono', group='watches', f={'type': W}, test=_rx(r'chrono'),
         fr=('montres-chronographe', 'Montres chronographe', 'Montres chronographe : mesurez les temps courts grâce aux compteurs du cadran.',
             "Un chronographe ajoute à l'heure une fonction chronomètre, lancée et arrêtée par les poussoirs de la boîte, avec ses compteurs sur le cadran. Un style sportif hérité de l'aviation et de la course automobile."),
         en=('chronograph-watches', 'Chronograph watches', 'Chronograph watches: time short intervals with the sub-dials.',
             'A chronograph adds a stopwatch to the time, started and stopped with the pushers on the case, with its sub-dials on the face. A sporty style inherited from aviation and motor racing.'),
         de=('chronographen', 'Chronographen', 'Chronographen: kurze Zeiten messen mit den Hilfszifferblättern.',
             'Ein Chronograph ergänzt die Uhrzeit um eine Stoppfunktion, die mit den Drückern am Gehäuse gestartet und gestoppt wird. Ein sportlicher Stil aus Luftfahrt und Motorsport.')),
    dict(key='montres-squelette', group='watches', f={'type': W}, test=_rx(r'skeleton'),
         fr=('montres-squelette', 'Montres squelette', "Montres squelette : le cadran ajouré laisse voir le mouvement.",
             "Sur une montre squelette, le cadran est ajouré pour dévoiler les rouages et le balancier en mouvement. Un spectacle mécanique au poignet, le plus souvent associé à un mouvement automatique."),
         en=('skeleton-watches', 'Skeleton watches', 'Skeleton watches: an open-worked dial that reveals the movement.',
             'On a skeleton watch the dial is cut away to reveal the gears and the beating balance wheel. Mechanical theatre on the wrist, usually paired with an automatic movement.'),
         de=('skelettuhren', 'Skelettuhren', 'Skelettuhren: Das durchbrochene Zifferblatt zeigt das Uhrwerk.',
             'Bei einer Skelettuhr ist das Zifferblatt durchbrochen und gibt den Blick auf Räderwerk und Unruh frei. Mechanik zum Zuschauen, meist mit Automatikwerk.')),
    dict(key='montres-cuir', group='watches', f={'type': W}, test=_rx(r'leather (strap|band)'),
         fr=('montres-bracelet-cuir', 'Montres bracelet cuir', 'Montres à bracelet en cuir, pour homme et femme.',
             "Le bracelet cuir donne à la montre un style chaleureux et habillé, qui se patine avec le temps. Évitez de le mouiller souvent et laissez-le respirer : il vous accompagnera longtemps."),
         en=('leather-strap-watches', 'Leather strap watches', "Men's and women's watches on leather straps.",
             'A leather strap gives a watch a warm, dressy look that develops a patina over time. Keep it away from frequent water and let it breathe, and it will last for years.'),
         de=('uhren-mit-lederarmband', 'Uhren mit Lederarmband', 'Uhren mit Lederarmband für Damen und Herren.',
             'Ein Lederarmband verleiht der Uhr einen warmen, eleganten Look, der mit der Zeit Patina ansetzt. Vor häufigem Wasserkontakt schützen und atmen lassen – dann hält es lange.')),
    dict(key='montres-milanais', group='watches', f={'type': W}, test=_rx(r'mesh|milanese'),
         fr=('montres-bracelet-milanais', 'Montres bracelet milanais', 'Montres à bracelet milanais (maille acier tressée), fines et élégantes.',
             "Le bracelet milanais est une maille d'acier finement tressée, souple et confortable, qui se règle souvent sans outil grâce à son fermoir coulissant. Un grand classique des montres femme et des montres fines."),
         en=('mesh-strap-watches', 'Mesh strap watches', 'Watches on Milanese mesh straps: slim and elegant.',
             'A Milanese strap is finely woven steel mesh, supple and comfortable, often adjustable without tools thanks to its sliding clasp. A classic for women\'s watches and slim dress watches.'),
         de=('uhren-mit-milanaise-armband', 'Uhren mit Milanaise-Armband', 'Uhren mit Milanaise-Armband: schlank und elegant.',
             'Das Milanaise-Armband ist ein fein geflochtenes Stahlgeflecht, weich und bequem, oft dank Schiebeverschluss ohne Werkzeug verstellbar. Ein Klassiker bei Damenuhren und flachen Uhren.')),
    dict(key='montres-suisses', group='watches', f={'type': W}, test=_rx(r'swiss'),
         fr=('montres-mouvement-suisse', 'Montres à mouvement suisse', 'Montres équipées d\'un mouvement suisse, quartz ou automatique.',
             "Les mouvements suisses, comme ceux de Ronda, sont réputés pour leur précision et leur fiabilité. Vous les retrouvez dans les montres Jacques du Manoir et JDM Military, conçues en Suisse."),
         en=('swiss-movement-watches', 'Swiss movement watches', 'Watches powered by a Swiss quartz or automatic movement.',
             'Swiss movements, such as those by Ronda, are known for their precision and reliability. You will find them in Jacques du Manoir and JDM Military watches, designed in Switzerland.'),
         de=('uhren-mit-schweizer-uhrwerk', 'Uhren mit Schweizer Uhrwerk', 'Uhren mit Schweizer Quarz- oder Automatikwerk.',
             'Schweizer Uhrwerke wie die von Ronda sind für Präzision und Zuverlässigkeit bekannt. Sie finden sie in den in der Schweiz entworfenen Uhren von Jacques du Manoir und JDM Military.')),
    dict(key='montres-limitees', group='watches', f={'type': W}, test=_rx(r'limited edition'),
         fr=('montres-edition-limitee', 'Montres en édition limitée', 'Montres en édition limitée, produites en nombre restreint.',
             "Produites en série limitée et souvent numérotées, ces montres rendent hommage à un avion, un explorateur, une mission spatiale ou une licence. Une fois la série épuisée, elle n'est plus fabriquée."),
         en=('limited-edition-watches', 'Limited edition watches', 'Limited edition watches, made in restricted numbers.',
             'Made in limited, often numbered runs, these watches pay tribute to an aircraft, an explorer, a space mission or a licence. Once the run is sold out, it is not made again.'),
         de=('limitierte-uhren', 'Limitierte Uhren', 'Uhren in limitierter Auflage, in begrenzter Stückzahl gefertigt.',
             'In limitierter, oft nummerierter Auflage gefertigt, ehren diese Uhren ein Flugzeug, einen Entdecker, eine Weltraummission oder eine Lizenz. Ist die Serie ausverkauft, wird sie nicht mehr produziert.')),
    dict(key='montres-carrees', group='watches', f={'type': W}, test=_rx(r'(square|rectangular) case'),
         fr=('montres-carrees-rectangulaires', 'Montres carrées et rectangulaires', 'Montres à boîtier carré ou rectangulaire, au style affirmé.',
             "Le boîtier carré ou rectangulaire, héritier des montres Art déco, se distingue des montres rondes par son allure graphique. Il convient aux petits comme aux grands poignets selon sa taille."),
         en=('square-watches', 'Square and rectangular watches', 'Watches with a square or rectangular case and a distinctive look.',
             'Heir to Art Deco watches, the square or rectangular case stands out from round watches with its graphic look. Depending on its size it suits small and large wrists alike.'),
         de=('eckige-uhren', 'Eckige und rechteckige Uhren', 'Uhren mit quadratischem oder rechteckigem Gehäuse und markantem Stil.',
             'Das quadratische oder rechteckige Gehäuse, ein Erbe der Art-déco-Uhren, hebt sich mit seiner grafischen Form von runden Uhren ab. Je nach Größe passt es zu schmalen wie kräftigen Handgelenken.')),
    dict(key='montres-homme-noires', group='watches', f={'type': W, 'public': ['homme'], 'color': ['noir']},
         fr=('montres-homme-noires', 'Montres noires homme', 'Montres homme noires : boîtier, cadran ou bracelet noir.',
             "La montre noire est sobre, moderne et facile à porter : elle se marie avec une tenue décontractée comme avec un costume. Acier noir, silicone ou cuir, il y en a pour tous les styles."),
         en=('mens-black-watches', "Men's black watches", "Men's black watches: black case, dial or strap.",
             'A black watch is understated, modern and easy to wear: it works with casual clothes and a suit alike. Black steel, silicone or leather, there is one for every style.'),
         de=('schwarze-herrenuhren', 'Schwarze Herrenuhren', 'Schwarze Herrenuhren: schwarzes Gehäuse, Zifferblatt oder Armband.',
             'Eine schwarze Uhr ist schlicht, modern und leicht zu kombinieren – zur Freizeitkleidung wie zum Anzug. Schwarzer Stahl, Silikon oder Leder: Für jeden Stil ist etwas dabei.')),
    dict(key='connectees-femme', group='watches', f={'type': W, 'brand': ['smarty'], 'public': ['femme']},
         fr=('montres-connectees-femme', 'Montres connectées femme', 'Montres connectées pour femme : élégantes, avec notifications et suivi santé.',
             "Format fin, bracelet acier ou silicone, cadran personnalisable : les montres connectées Smarty pour femme affichent vos notifications et suivent votre activité et votre sommeil, avec l'allure d'une vraie montre."),
         en=('womens-smartwatches', "Women's smartwatches", "Women's smartwatches: elegant, with notifications and health tracking.",
             "Slim cases, steel or silicone straps, customisable faces: Smarty women's smartwatches show your notifications and track your activity and sleep, while looking like a real watch."),
         de=('damen-smartwatches', 'Damen-Smartwatches', 'Smartwatches für Damen: elegant, mit Benachrichtigungen und Gesundheitstracking.',
             'Schlankes Gehäuse, Stahl- oder Silikonarmband, anpassbares Zifferblatt: Die Smarty-Smartwatches für Damen zeigen Benachrichtigungen an und erfassen Aktivität und Schlaf – mit dem Look einer echten Uhr.')),
    dict(key='creoles', group='jewellery', f={'type': ['boucles']}, test=_rx(r'\bhoop'),
         fr=('creoles', 'Créoles', "Boucles d'oreilles créoles en or 14 carats et en argent 925 : fines, torsadées, serties.",
             "La créole est l'anneau d'oreille par excellence : petite et discrète au quotidien, plus grande pour le soir. Torsadée, martelée, sertie de topazes ou ornée de perles, elle existe aussi à l'unité pour composer vos propres associations."),
         en=('hoop-earrings', 'Hoop earrings', 'Hoop earrings in 14k gold and 925 silver: fine, twisted, stone-set.',
             'The hoop is the ultimate earring: small and discreet for every day, larger for evenings. Twisted, hammered, set with topaz or hung with pearls, it also comes as a single hoop so you can build your own ear stack.'),
         de=('creolen', 'Creolen', 'Creolen aus 14 Karat Gold und 925er Silber: fein, gedreht, mit Steinen besetzt.',
             'Die Creole ist der Ohrring schlechthin: klein und dezent im Alltag, größer für den Abend. Gedreht, gehämmert, mit Topas besetzt oder mit Perlen – auch einzeln erhältlich für Ihren eigenen Ohr-Look.')),
    dict(key='puces', group='jewellery', f={'type': ['boucles']}, test=_rx(r'\bstud'),
         fr=("puces-d-oreilles", "Puces d'oreilles", "Puces d'oreilles en or et en argent : discrètes, élégantes, à porter tous les jours.",
             "La puce d'oreille se porte collée au lobe, seule ou en accumulation avec des créoles. Pierre, perle, cœur ou étoile : un bijou discret qui se garde du matin au soir."),
         en=('stud-earrings', 'Stud earrings', 'Gold and silver stud earrings: discreet, elegant and made for everyday wear.',
             'Studs sit close to the lobe, worn alone or stacked with hoops. Stone, pearl, heart or star: a discreet piece you can wear from morning to night.'),
         de=('ohrstecker', 'Ohrstecker', 'Ohrstecker aus Gold und Silber: dezent, elegant, für jeden Tag.',
             'Ohrstecker sitzen direkt am Ohrläppchen – allein oder kombiniert mit Creolen. Stein, Perle, Herz oder Stern: ein dezentes Schmuckstück vom Morgen bis zum Abend.')),
    dict(key='perles', group='jewellery', f={'type': JEWEL}, test=_rx(r'pearl'),
         fr=('bijoux-perles', 'Bijoux en perles', "Bijoux en perles d'eau douce : colliers, bracelets, boucles d'oreilles et bagues.",
             "Les perles d'eau douce, cultivées en rivière ou en lac, ont chacune une forme et un orient uniques. Montées sur or 14 carats ou argent 925, elles apportent une touche lumineuse et intemporelle."),
         en=('pearl-jewellery', 'Pearl jewellery', 'Freshwater pearl jewellery: necklaces, bracelets, earrings and rings.',
             'Freshwater pearls, cultured in rivers and lakes, each have a unique shape and lustre. Set in 14k gold or 925 silver, they add a luminous, timeless touch.'),
         de=('perlenschmuck', 'Perlenschmuck', 'Schmuck mit Süßwasserperlen: Halsketten, Armbänder, Ohrringe und Ringe.',
             'Süßwasserperlen werden in Flüssen und Seen gezüchtet – jede hat ihre eigene Form und ihren eigenen Glanz. In 14 Karat Gold oder 925er Silber gefasst, wirken sie leuchtend und zeitlos.')),
    dict(key='topaze', group='jewellery', f={'type': JEWEL}, test=_rx(r'topaz'),
         fr=('bijoux-topaze', 'Bijoux topaze', "Bijoux sertis de topazes : blanche, bleue London ou Sky, en or 14 carats ou argent 925.",
             "La topaze est une pierre fine dure et brillante. Blanche, elle rappelle l'éclat du diamant ; bleu London, elle est profonde et intense ; bleu Sky, plus claire et lumineuse. Elle est montée ici sur or 14 carats ou argent 925."),
         en=('topaz-jewellery', 'Topaz jewellery', 'Topaz jewellery: white, London blue or sky blue, in 14k gold or 925 silver.',
             'Topaz is a hard, brilliant gemstone. White topaz recalls the sparkle of diamond; London blue is deep and intense; sky blue is lighter and luminous. Here it is set in 14k gold or 925 silver.'),
         de=('topasschmuck', 'Topasschmuck', 'Schmuck mit Topas: weiß, London Blue oder Sky Blue, in 14 Karat Gold oder 925er Silber.',
             'Der Topas ist ein harter, brillanter Edelstein. Weißer Topas erinnert an das Funkeln eines Diamanten, London Blue ist tief und intensiv, Sky Blue heller und leuchtend. Hier in 14 Karat Gold oder 925er Silber gefasst.')),
    dict(key='coeur', group='jewellery', f={'type': JEWEL}, test=_rx(r'\bhearts?\b'),
         fr=('bijoux-coeur', 'Bijoux cœur', "Bijoux cœur en or et en argent : colliers, bracelets, boucles d'oreilles.",
             "Le cœur est le symbole cadeau par excellence : pour la Saint-Valentin, un anniversaire ou une naissance. Pendentif, maillons ou puces, en or 14 carats ou en argent 925."),
         en=('heart-jewellery', 'Heart jewellery', 'Gold and silver heart jewellery: necklaces, bracelets, earrings.',
             "The heart is the ultimate gift symbol: for Valentine's Day, a birthday or a birth. Pendants, links or studs, in 14k gold or 925 silver."),
         de=('herzschmuck', 'Herzschmuck', 'Herzschmuck aus Gold und Silber: Halsketten, Armbänder, Ohrringe.',
             'Das Herz ist das Geschenk-Symbol schlechthin: zum Valentinstag, Geburtstag oder zur Geburt. Anhänger, Glieder oder Ohrstecker, in 14 Karat Gold oder 925er Silber.')),
    dict(key='pendentifs', group='jewellery', f={'type': ['colliers']}, test=_rx(r'pendant'),
         fr=('colliers-pendentif', 'Colliers pendentif', 'Colliers à pendentif en or 14 carats et en argent 925.',
             "Pierre, cœur, initiale ou médaille : le pendentif personnalise le collier et attire le regard. Porté seul sur une chaîne fine ou superposé à d'autres colliers."),
         en=('pendant-necklaces', 'Pendant necklaces', 'Pendant necklaces in 14k gold and 925 silver.',
             'Stone, heart, initial or medallion: the pendant personalises a necklace and catches the eye. Wear it alone on a fine chain or layered with other necklaces.'),
         de=('ketten-mit-anhaenger', 'Ketten mit Anhänger', 'Halsketten mit Anhänger aus 14 Karat Gold und 925er Silber.',
             'Stein, Herz, Initiale oder Medaillon: Der Anhänger macht die Kette persönlich und zieht die Blicke auf sich. Allein an einer feinen Kette oder im Layering getragen.')),
    dict(key='cadeaux-femme-100', group='jewellery', f={'public': ['femme'], 'max': 99.99},
         fr=('idees-cadeaux-femme-moins-de-100-euros', 'Idées cadeaux femme à moins de 100 €', 'Montres et bijoux à offrir à une femme pour moins de 100 €.',
             "Une montre de marque, une paire de boucles d'oreilles en argent 925 ou un bracelet en pierres naturelles : des cadeaux qui font plaisir sans dépasser 100 €, pour un anniversaire, Noël ou la fête des mères."),
         en=('gifts-for-her-under-100', 'Gifts for her under €100', 'Watches and jewellery to give a woman for under €100.',
             "A branded watch, a pair of 925 silver earrings or a natural-stone bracelet: gifts that please without going over €100, for a birthday, Christmas or Mother's Day."),
         de=('geschenke-fuer-sie-unter-100-euro', 'Geschenke für Sie unter 100 €', 'Uhren und Schmuck als Geschenk für Frauen unter 100 €.',
             'Eine Markenuhr, Ohrringe aus 925er Silber oder ein Armband mit Natursteinen: Geschenke, die Freude machen und unter 100 € bleiben – zum Geburtstag, zu Weihnachten oder zum Muttertag.')),
    # ---- added 11/12/2026 (inspired by Ocarat): only categories with enough products
    dict(key='montres-japonaises', group='watches', f={'type': ['montres']}, test=_rx(r'japan|miyota|seiko'),
         fr=('montres-mouvement-japonais', 'Montres à mouvement japonais', 'Montres à mouvement japonais : la fiabilité des calibres Miyota et Seiko.',
             "Les mouvements japonais, automatiques ou à quartz, sont réputés pour leur fiabilité et leur précision au quotidien. On les retrouve dans nos montres AVI-8, Spinnaker, Earnshaw, Nubeo et Lee Cooper."),
         en=('japanese-movement-watches', 'Japanese movement watches', 'Japanese movement watches: the reliability of Miyota and Seiko calibres.',
             'Japanese movements, automatic or quartz, are known for their everyday reliability and precision. You will find them in our AVI-8, Spinnaker, Earnshaw, Nubeo and Lee Cooper watches.'),
         de=('uhren-japanisches-uhrwerk', 'Uhren mit japanischem Uhrwerk', 'Uhren mit japanischem Uhrwerk: die Zuverlässigkeit von Miyota und Seiko.',
             'Japanische Uhrwerke, ob Automatik oder Quarz, sind für ihre Zuverlässigkeit und Präzision im Alltag bekannt. Sie stecken in unseren Uhren von AVI-8, Spinnaker, Earnshaw, Nubeo und Lee Cooper.')),
    dict(key='montres-quartz', group='watches', f={'type': ['montres']}, test=lambda p: bool(re.search(r'quartz|ronda', _txt(p), re.I)) and not re.search(r'meca-?quartz', _txt(p), re.I),
         fr=('montres-quartz', 'Montres à quartz', 'Montres à quartz : précises, légères et sans entretien.',
             "Une montre à quartz fonctionne avec une pile : elle est très précise, légère et ne demande aucun remontage. Le choix idéal pour une montre de tous les jours."),
         en=('quartz-watches', 'Quartz watches', 'Quartz watches: accurate, light and maintenance-free.',
             'A quartz watch runs on a battery: it is very accurate, light and never needs winding. The ideal choice for an everyday watch.'),
         de=('quarzuhren', 'Quarzuhren', 'Quarzuhren: präzise, leicht und wartungsfrei.',
             'Eine Quarzuhr läuft mit einer Batterie: Sie ist sehr genau, leicht und muss nie aufgezogen werden. Die ideale Uhr für jeden Tag.')),
    dict(key='montres-acier', group='watches', f={'type': ['montres']}, test=_rx(r'(steel|stainless)[^,|]{0,25}(bracelet|strap)|(bracelet|strap)[^,|]{0,30}steel'),
         fr=('montres-bracelet-acier', 'Montres bracelet acier', "Montres à bracelet en acier inoxydable : solides et faciles à porter.",
             "Le bracelet en acier inoxydable résiste à l'eau, à la transpiration et au temps. Il donne une allure habillée comme sportive et se règle facilement au poignet."),
         en=('steel-bracelet-watches', 'Steel bracelet watches', 'Watches with a stainless steel bracelet: sturdy and easy to wear.',
             'A stainless steel bracelet withstands water, sweat and time. It looks smart or sporty and is easy to adjust to your wrist.'),
         de=('uhren-edelstahlarmband', 'Uhren mit Edelstahlarmband', 'Uhren mit Edelstahlarmband: robust und angenehm zu tragen.',
             'Ein Edelstahlarmband trotzt Wasser, Schweiß und der Zeit. Es wirkt elegant wie sportlich und lässt sich leicht anpassen.')),
    dict(key='montres-etanches', group='watches', f={'type': ['montres']}, test=lambda p: _atm(p) >= 10,
         fr=('montres-etanches-100m', 'Montres étanches 100 m', "Montres étanches à 10 ATM (100 m) et plus : pour nager et aller à la mer.",
             "Une étanchéité de 10 ATM permet de nager et de se baigner avec sa montre. Nos montres de plongée vont encore plus loin."),
         en=('water-resistant-watches-100m', 'Water-resistant watches 100 m', 'Watches water-resistant to 10 ATM (100 m) and more: for swimming and the sea.',
             'A water resistance of 10 ATM lets you swim and bathe with your watch. Our dive watches go even further.'),
         de=('wasserdichte-uhren-100m', 'Wasserdichte Uhren 100 m', 'Uhren wasserdicht bis 10 ATM (100 m) und mehr: zum Schwimmen und für das Meer.',
             'Mit 10 ATM Wasserdichtigkeit können Sie mit Ihrer Uhr schwimmen und baden. Unsere Taucheruhren gehen sogar noch weiter.')),
    dict(key='montres-tonneau', group='watches', f={'type': ['montres']}, test=_rx(r'tonneau'),
         fr=('montres-tonneau', 'Montres tonneau', 'Montres à boîtier tonneau : une forme bombée au caractère affirmé.',
             "Le boîtier tonneau, aux côtés arrondis comme un petit tonneau, est une forme classique de l'horlogerie. Il se distingue au poignet sans perdre en confort."),
         en=('tonneau-watches', 'Tonneau watches', 'Tonneau case watches: a curved shape with character.',
             'The tonneau case, with sides rounded like a small barrel, is a classic watchmaking shape. It stands out on the wrist without losing comfort.'),
         de=('tonneau-uhren', 'Tonneau-Uhren', 'Uhren mit Tonneau-Gehäuse: eine gewölbte Form mit Charakter.',
             'Das Tonneau-Gehäuse mit seinen wie ein kleines Fass gerundeten Seiten ist eine klassische Form der Uhrmacherei. Es fällt am Handgelenk auf und bleibt bequem.')),
    dict(key='montres-octogonales', group='watches', f={'type': ['montres']}, test=_rx(r'octagon'),
         fr=('montres-octogonales', 'Montres octogonales', 'Montres à boîtier ou lunette octogonale : un design architectural.',
             "La forme octogonale donne à la montre un style graphique et moderne, inspiré des grandes montres sport-chic. Un choix original pour se démarquer."),
         en=('octagonal-watches', 'Octagonal watches', 'Watches with an octagonal case or bezel: an architectural design.',
             'The octagonal shape gives a watch a graphic, modern style inspired by the great sport-chic watches. An original choice to stand out.'),
         de=('achteckige-uhren', 'Achteckige Uhren', 'Uhren mit achteckigem Gehäuse oder Lünette: ein architektonisches Design.',
             'Die achteckige Form verleiht der Uhr einen grafischen, modernen Stil im Geist der großen Sport-Chic-Uhren. Eine originelle Wahl.')),
    dict(key='bijoux-spinelle', group='jewellery', f={'type': JEWEL}, test=_rx('spinel'),
         fr=('bijoux-spinelle', 'Bijoux spinelle', 'Bijoux sertis de spinelle, en or 14 carats et en argent 925.', "La spinelle est une pierre fine brillante et résistante, souvent noire ou rouge. Elle apporte une touche intense et élégante aux bagues, colliers et boucles d'oreilles."),
         en=('spinel-jewellery', 'Spinel jewellery', 'Spinel jewellery in 14k gold and 925 silver.', 'Spinel is a bright, durable gemstone, often black or red. It adds an intense, elegant touch to rings, necklaces and earrings.'),
         de=('spinell-schmuck', 'Spinell-Schmuck', 'Schmuck mit Spinell in 14 Karat Gold und 925er Silber.', 'Der Spinell ist ein glänzender, widerstandsfähiger Edelstein, oft schwarz oder rot. Er verleiht Ringen, Ketten und Ohrringen eine intensive, elegante Note.')),
    dict(key='bijoux-saphir', group='jewellery', f={'type': JEWEL}, test=_rx('sapphire'),
         fr=('bijoux-saphir', 'Bijoux saphir', 'Bijoux sertis de saphirs, en or 14 carats.', "Le saphir est l'une des pierres précieuses les plus dures et les plus appréciées. Son bleu profond se marie parfaitement avec l'or."),
         en=('sapphire-jewellery', 'Sapphire jewellery', 'Sapphire jewellery in 14k gold.', 'Sapphire is one of the hardest and most prized precious stones. Its deep blue pairs perfectly with gold.'),
         de=('saphir-schmuck', 'Saphirschmuck', 'Schmuck mit Saphiren in 14 Karat Gold.', 'Der Saphir ist einer der härtesten und begehrtesten Edelsteine. Sein tiefes Blau passt perfekt zu Gold.')),
    dict(key='bijoux-tourmaline', group='jewellery', f={'type': JEWEL}, test=_rx('tourmaline'),
         fr=('bijoux-tourmaline', 'Bijoux tourmaline', 'Bijoux sertis de tourmaline, en or 14 carats et argent 925.', 'La tourmaline se décline en de nombreuses couleurs, du rose au vert. Une pierre fine pleine de nuances pour des bijoux qui ne ressemblent à aucun autre.'),
         en=('tourmaline-jewellery', 'Tourmaline jewellery', 'Tourmaline jewellery in 14k gold and 925 silver.', 'Tourmaline comes in many colours, from pink to green. A gemstone full of nuance for jewellery like no other.'),
         de=('turmalin-schmuck', 'Turmalinschmuck', 'Schmuck mit Turmalin in 14 Karat Gold und 925er Silber.', 'Der Turmalin kommt in vielen Farben vor, von Rosa bis Grün. Ein facettenreicher Edelstein für einzigartigen Schmuck.')),
    dict(key='bijoux-rubis', group='jewellery', f={'type': JEWEL}, test=_rx('\\brub(y|ies)\\b'),
         fr=('bijoux-rubis', 'Bijoux rubis', 'Bijoux sertis de rubis, en or 14 carats.', "Le rubis, rouge intense, est la pierre de la passion. Il illumine bagues, colliers et boucles d'oreilles en or."),
         en=('ruby-jewellery', 'Ruby jewellery', 'Ruby jewellery in 14k gold.', 'The intense red ruby is the stone of passion. It lights up gold rings, necklaces and earrings.'),
         de=('rubin-schmuck', 'Rubinschmuck', 'Schmuck mit Rubinen in 14 Karat Gold.', 'Der tiefrote Rubin ist der Stein der Leidenschaft. Er bringt goldene Ringe, Ketten und Ohrringe zum Leuchten.')),
    dict(key='bijoux-onyx', group='jewellery', f={'type': JEWEL}, test=_rx('onyx'),
         fr=('bijoux-onyx', 'Bijoux onyx', 'Bijoux en onyx, en argent 925 et en or 14 carats.', "L'onyx, noir ou vert, est une pierre au poli profond et graphique. Il s'accorde aussi bien avec l'argent qu'avec l'or."),
         en=('onyx-jewellery', 'Onyx jewellery', 'Onyx jewellery in 925 silver and 14k gold.', 'Onyx, black or green, has a deep, graphic polish. It pairs as well with silver as with gold.'),
         de=('onyx-schmuck', 'Onyx-Schmuck', 'Schmuck mit Onyx in 925er Silber und 14 Karat Gold.', 'Onyx, schwarz oder grün, hat einen tiefen, grafischen Glanz. Er passt zu Silber wie zu Gold.')),
    dict(key='bijoux-amazonite', group='jewellery', f={'type': JEWEL}, test=_rx('amazonite'),
         fr=('bijoux-amazonite', 'Bijoux amazonite', 'Bijoux en amazonite, la pierre bleu-vert.', "L'amazonite, d'un bleu-vert doux et apaisant, apporte une touche de couleur naturelle aux bracelets, colliers et boucles d'oreilles."),
         en=('amazonite-jewellery', 'Amazonite jewellery', 'Amazonite jewellery, the blue-green stone.', 'Amazonite, a soft, soothing blue-green, adds a natural touch of colour to bracelets, necklaces and earrings.'),
         de=('amazonit-schmuck', 'Amazonit-Schmuck', 'Schmuck mit Amazonit, dem blaugrünen Stein.', 'Amazonit in sanftem Blaugrün verleiht Armbändern, Ketten und Ohrringen einen natürlichen Farbakzent.')),
    dict(key='bijoux-etoile', group='jewellery', f={'type': JEWEL}, test=_rx('\\bstars?\\b'),
         fr=('bijoux-etoile', 'Bijoux étoile', "Bijoux étoile en or et en argent : colliers, boucles d'oreilles, bracelets.", "L'étoile est un motif porte-bonheur, délicat et lumineux. À porter seule ou à accumuler, pour un cadeau qui fait briller."),
         en=('star-jewellery', 'Star jewellery', 'Gold and silver star jewellery: necklaces, earrings, bracelets.', 'The star is a delicate, luminous lucky charm. Wear it alone or stacked, for a gift that shines.'),
         de=('stern-schmuck', 'Sternschmuck', 'Sternschmuck aus Gold und Silber: Ketten, Ohrringe, Armbänder.', 'Der Stern ist ein zartes, leuchtendes Glücksmotiv. Allein oder kombiniert getragen – ein Geschenk, das strahlt.')),
    dict(key='bijoux-fleur', group='jewellery', f={'type': JEWEL}, test=_rx('flower'),
         fr=('bijoux-fleur', 'Bijoux fleur', "Bijoux fleur en or et en argent : colliers, bracelets, boucles d'oreilles.", 'La fleur est un motif tendre et féminin, souvent sertie de pierres de couleur. Un bijou plein de fraîcheur pour tous les jours.'),
         en=('flower-jewellery', 'Flower jewellery', 'Gold and silver flower jewellery: necklaces, bracelets, earrings.', 'The flower is a tender, feminine motif, often set with coloured stones. A fresh piece for every day.'),
         de=('blumen-schmuck', 'Blumenschmuck', 'Blumenschmuck aus Gold und Silber: Ketten, Armbänder, Ohrringe.', 'Die Blume ist ein zartes, feminines Motiv, oft mit farbigen Steinen besetzt. Ein frisches Schmuckstück für jeden Tag.')),
]


# Texts of the other languages: data/i18n/categories/<lang>.json ({key: [slug, h1, lead, body]});
# gold / silver per type and brand pages are written from patterns.
EXTRA = {
    'es': dict(types={'bagues': ('anillos', 'Anillos'), 'boucles': ('pendientes', 'Pendientes'), 'bracelets': ('pulseras', 'Pulseras'), 'colliers': ('collares', 'Collares')},
               gold=('{s}-oro', '{h} de oro de 14 quilates', '{h} de oro macizo de 14 quilates (585) de Jackie Gold.',
                     'Oro amarillo o blanco macizo, a menudo con topacios, zafiros o perlas: joyas de oro de 14 quilates hechas para llevarse a diario, más resistentes que el oro de 18 quilates.'),
               silver=('{s}-plata', '{h} de plata 925', '{h} de plata de ley 925 de Orus Bijoux, rodiada o dorada.',
                       'Plata de ley 925 rodiada para conservar su brillo o dorada, con piedras naturales: joyas de plata elegantes a precios suaves.'),
               watch_brand=('relojes-{slug}', 'Relojes {name}', 'Todos los relojes {name} en ROLF, distribuidor oficial.'),
               jewel_brand=('joyas-{bare}', 'Joyas {name}', 'Todas las joyas {name} en ROLF, distribuidor oficial.')),
}
EXTRA['it'] = dict(types={'bagues': ('anelli', 'Anelli'), 'boucles': ('orecchini', 'Orecchini'), 'bracelets': ('bracciali', 'Bracciali'), 'colliers': ('collane', 'Collane')},
                   gold=('{s}-oro', '{h} in oro 14 carati', '{h} in oro massiccio 14 carati (585) di Jackie Gold.',
                         'Oro giallo o bianco massiccio, spesso con topazi, zaffiri o perle: gioielli in oro 14 carati da indossare ogni giorno, più resistenti dell’oro 18 carati.'),
                   silver=('{s}-argento', '{h} in argento 925', '{h} in argento sterling 925 di Orus Bijoux, rodiato o dorato.',
                           'Argento sterling 925 rodiato per mantenere la lucentezza o dorato, con pietre naturali: gioielli in argento eleganti a prezzi contenuti.'),
                   watch_brand=('orologi-{slug}', 'Orologi {name}', 'Tutti gli orologi {name} da ROLF, rivenditore ufficiale.'),
                   jewel_brand=('gioielli-{bare}', 'Gioielli {name}', 'Tutti i gioielli {name} da ROLF, rivenditore ufficiale.'))
EXTRA['nl'] = dict(types={'bagues': ('ringen', 'Ringen'), 'boucles': ('oorbellen', 'Oorbellen'), 'bracelets': ('armbanden', 'Armbanden'), 'colliers': ('kettingen', 'Kettingen')},
                   gold=('gouden-{s}', 'Gouden {hl}', '{h} van massief 14 karaat goud (585) van Jackie Gold.',
                         'Massief geel of wit goud, vaak met topaas, saffier of parels: sieraden in 14 karaat goud om elke dag te dragen, sterker dan 18 karaat.'),
                   silver=('zilveren-{s}', 'Zilveren {hl}', '{h} van 925 sterling zilver van Orus Bijoux, gerhodineerd of verguld.',
                           'Sterling zilver, gerhodineerd voor blijvende glans of verguld, met natuurstenen: elegante zilveren sieraden voor een zachte prijs.'),
                   watch_brand=('{slug}-horloges', '{name} horloges', 'Alle horloges van {name} bij ROLF, officiële dealer.'),
                   jewel_brand=('{bare}-sieraden', '{name} sieraden', 'Alle sieraden van {name} bij ROLF, officiële dealer.'))
for _lang in ALL_LANGS[3:]:
    _f = ROOT / 'data' / 'i18n' / 'categories' / f'{_lang}.json'
    if not _f.exists():
        continue
    _t = json.loads(_f.read_text(encoding='utf-8'))
    _x = EXTRA.get(_lang)
    for c in CATS:
        if c['key'] in _t:
            c[_lang] = tuple(_t[c['key']])
        elif _x and c['key'].startswith('brand-'):
            slug = c['key'][6:]
            name, kind = BRANDS[slug]
            pat = _x['watch_brand'] if kind == 'w' else _x['jewel_brand']
            c[_lang] = (pat[0].format(slug=slug, bare=slug.replace('-bijoux', '')), pat[1].format(name=name).replace('Joyas Orus Bijoux', 'Joyas Orus').replace('Gioielli Orus Bijoux', 'Gioielli Orus').replace('Orus Bijoux sieraden', 'Orus sieraden'), pat[2].format(name=name), None)
        elif _x and re.fullmatch(r'(bagues|boucles|bracelets|colliers)-(or|argent)', c['key']):
            t, mat = c['key'].split('-')
            s_, h_ = _x['types'][t]
            pat = _x['gold'] if mat == 'or' else _x['silver']
            c[_lang] = (pat[0].format(s=s_), pat[1].format(h=h_, hl=h_.lower()), pat[2].format(h=h_), pat[3])


# ---------------------------------------------------------------- texts around the products
UI = {
    'fr': dict(home='Accueil', coll='Collection', more='Voir aussi',
               groups={'watches': 'Montres', 'jewellery': 'Bijoux', 'brands': 'Marques'},
               facts="Notre sélection compte {n} modèles{brands}, de {min} à {max}. Livraison offerte en France dès 70 €, retours sous 30 jours, garantie {war}.",
               war={'w': '2 ans', 'j': '1 an', 'x': '2 ans sur les montres et 1 an sur les bijoux'},
               brands_prefix=' signés ', title='{h1} — {n} modèles dès {min} | ROLF',
               desc='{h1} : {n} modèles{brands} de {min} à {max}. Distributeur officiel, livraison offerte en France dès 70 €, retours 30 jours.',
               price=lambda v: f"{v:,.0f} €".replace(',', ' ') if v == int(v) else f"{v:,.2f} €".replace(',', ' ').replace('.', ','),
               see='Voir', items='articles'),
    'en': dict(home='Home', coll='Collection', more='See also',
               groups={'watches': 'Watches', 'jewellery': 'Jewellery', 'brands': 'Brands'},
               facts="Our selection features {n} pieces{brands}, priced from {min} to {max}. Delivery across the EU, 30-day returns, {war} warranty.",
               war={'w': '2-year', 'j': '1-year', 'x': '2-year (watches) or 1-year (jewellery)'},
               brands_prefix=' by ', title='{h1} — {n} models from {min} | ROLF',
               desc='{h1}: {n} models{brands} from {min} to {max}. Official retailer, delivery across the EU, 30-day returns.',
               price=lambda v: f"€{v:,.0f}" if v == int(v) else f"€{v:,.2f}",
               see='See', items='items'),
    'de': dict(home='Startseite', coll='Kollektion', more='Siehe auch',
               groups={'watches': 'Uhren', 'jewellery': 'Schmuck', 'brands': 'Marken'},
               facts="Unsere Auswahl umfasst {n} Modelle{brands}, von {min} bis {max}. Versand in die ganze EU, 30 Tage Rückgabe, {war} Garantie.",
               war={'w': '2 Jahre', 'j': '1 Jahr', 'x': '2 Jahre (Uhren) bzw. 1 Jahr (Schmuck)'},
               brands_prefix=' von ', title='{h1} — {n} Modelle ab {min} | ROLF',
               desc='{h1}: {n} Modelle{brands} von {min} bis {max}. Offizieller Händler, Versand in die ganze EU, 30 Tage Rückgabe.',
               price=lambda v: f"{v:,.0f} €".replace(',', '.') if v == int(v) else f"{v:,.2f} €".replace(',', 'X').replace('.', ',').replace('X', '.'),
               see='Ansehen', items='Artikel'),
}
UI['es'] = dict(home='Inicio', coll='Colección', more='Ver también',
               groups={'watches': 'Relojes', 'jewellery': 'Joyas', 'brands': 'Marcas'},
               facts="Nuestra selección cuenta con {n} modelos{brands}, de {min} a {max}. Envío a toda la UE, devoluciones en 30 días, garantía de {war}.",
               war={'w': '2 años', 'j': '1 año', 'x': '2 años (relojes) o 1 año (joyas)'},
               brands_prefix=' de ', title='{h1} — {n} modelos desde {min} | ROLF',
               desc='{h1}: {n} modelos{brands} de {min} a {max}. Distribuidor oficial, envío a toda la UE, devoluciones en 30 días.',
               price=lambda v: f"{v:,.0f} €".replace(',', '.') if v == int(v) else f"{v:,.2f} €".replace(',', 'X').replace('.', ',').replace('X', '.'),
               see='Ver', items='artículos')
UI['it'] = dict(home='Home', coll='Collezione', more='Vedi anche',
               groups={'watches': 'Orologi', 'jewellery': 'Gioielli', 'brands': 'Marchi'},
               facts="La nostra selezione conta {n} modelli{brands}, da {min} a {max}. Spedizione in tutta l'UE, resi entro 30 giorni, garanzia di {war}.",
               war={'w': '2 anni', 'j': '1 anno', 'x': '2 anni (orologi) o 1 anno (gioielli)'},
               brands_prefix=' di ', title='{h1} — {n} modelli da {min} | ROLF',
               desc='{h1}: {n} modelli{brands} da {min} a {max}. Rivenditore ufficiale, spedizione in tutta l\'UE, resi entro 30 giorni.',
               price=lambda v: f"{v:,.0f} €".replace(',', '.') if v == int(v) else f"{v:,.2f} €".replace(',', 'X').replace('.', ',').replace('X', '.'),
               see='Vedi', items='articoli')
UI['nl'] = dict(home='Home', coll='Collectie', more='Zie ook',
               groups={'watches': 'Horloges', 'jewellery': 'Sieraden', 'brands': 'Merken'},
               facts="Onze selectie telt {n} modellen{brands}, van {min} tot {max}. Verzending naar de hele EU, 30 dagen retour, {war} garantie.",
               war={'w': '2 jaar', 'j': '1 jaar', 'x': '2 jaar (horloges) of 1 jaar (sieraden)'},
               brands_prefix=' van ', title='{h1} — {n} modellen vanaf {min} | ROLF',
               desc='{h1}: {n} modellen{brands} van {min} tot {max}. Officiële dealer, verzending naar de hele EU, 30 dagen retour.',
               price=lambda v: f"€ {v:,.0f}".replace(',', '.') if v == int(v) else f"€ {v:,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.'),
               see='Bekijk', items='artikelen')
TEMPLATE = {l: ROOT / ('collection.html' if l == 'fr' else f'{l}/collection.html') for l in ALL_LANGS}


def prefix(lang):
    return '' if lang == 'fr' else lang + '/'


def url(cat, lang):
    return BASE + prefix(lang) + cat[lang][0] + '.html'


def listed(p):
    return (not p.get('retired') and p.get('img') and (p.get('availability') or 'in') != 'out'
            and not is_paused(p)   # brand on pause (data/paused_brands.json)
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


def thumb(img):
    """Light WebP thumbnail of a product photo (scripts/make_thumbs.py)."""
    return re.sub(r'\.(jpe?g|png)$', '.webp', img, flags=re.I)


def stars(p, lang):
    """« ★ 4,5 (3) » under the name, from real reviews (scripts/fetch_reviews.py)."""
    r = p.get('rating')
    if not r:
        return ''
    v = f'{r[0]:.1f}' if lang == 'en' else f'{r[0]:.1f}'.replace('.', ',')
    return f'<div class="card-stars" title="{r[0]} / 5">★ {v} <span>({r[1]})</span></div>'


def card(p, lang, first=False):
    """first: one of the cards seen without scrolling, its photo loads at once (Google LCP)."""
    L = UI[lang]
    load = 'eager' if first else 'lazy'
    root = '' if lang == 'fr' else '../'
    href = esc(phref(p, lang))
    name = esc(pname(p, lang))
    return (f'<div class="product-card"><div class="product-img-wrap"><a href="{href}" class="card-track">'
            f'<img src="{root}images/thumbs/{esc(thumb(p["img"]))}" data-full="{root}images/products/{esc(p["img"])}" alt="{name}" loading="{load}" '
            f'onerror="if(this.dataset.full){{this.src=this.dataset.full;this.dataset.full=\'\'}}" /></a></div>'
            f'<div class="product-info"><div class="product-cat">{esc(p["brand"])}</div>'
            f'<a href="{href}" class="product-name">{name}</a>'
            + stars(p, lang) +
            f'<div class="product-footer"><div class="product-price"><span class="price-now">{L["price"](p["price"])}</span></div></div></div></div>')


def brand_list(items, lang):
    names = []
    for p in items:
        b = p['brand'].replace(' 14K', '')
        if b not in names:
            names.append(b)
    if len(names) > 4:
        return ''
    sep = {'fr': ' et ', 'en': ' and ', 'de': ' und ', 'es': ' y ', 'it': ' e ', 'nl': ' en '}[lang]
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


def _is_watch(cat):
    return cat['f'].get('type') == ['montres']


# « Voir aussi » : 10 to 15 links, the closest pages first (the ones sharing the most products),
# grouped under Montres / Bijoux / Marques. Same result in every language.
def related(cat, items, pages):
    mine = {p['ref'] for p in items}
    watch = _is_watch(cat)
    scored = []
    for c, its in pages:
        if c is cat:
            continue
        other = {p['ref'] for p in its}
        common = len(mine & other) / max(1, min(len(mine), len(other)))
        scored.append((common, len(its), c))
    scored.sort(key=lambda t: (-t[0], -t[1]))
    out = {'watches': [], 'jewellery': [], 'brands': []}
    same = 'watches' if watch else 'jewellery'
    other_kind = 'jewellery' if watch else 'watches'
    # same kind: the parent page first, then the closest pages
    parent = next((c for _, _, c in scored if c['key'] == ('montres' if watch else 'bijoux')), None)
    if parent:
        out[same].append(parent)
    for _, _, c in scored:
        if len(out[same]) >= 7:
            break
        if c['group'] == same and c not in out[same]:
            out[same].append(c)
    # brands: those of this page first, then the other brands of the same kind
    for common, _, c in scored:
        if len(out['brands']) >= 4:
            break
        if c['group'] == 'brands' and _is_watch(c) == watch and (common > 0 or cat['group'] == 'brands'):
            out['brands'].append(c)
    # the other kind: its 3 main pages
    keys = ['bijoux', 'bijoux-or', 'bijoux-argent'] if watch else ['montres', 'montres-femme', 'montres-homme']
    by_key = {c['key']: c for c, _ in pages}
    out[other_kind] = [by_key[k] for k in keys if k in by_key]
    order_ = [same, 'brands', other_kind]
    return {g: out[g] for g in order_ if out[g]}


BRAND_GUIDES = json.loads((ROOT / 'data' / 'brand_guides.json').read_text(encoding='utf-8'))


def brand_guide(cat, lang):
    """The ROLF text + FAQ of a brand page in this language, or None (other pages, missing text)."""
    # Smarty has no « Montres Smarty » page: its page is « Montres connectées » (same products)
    slug = 'smarty' if cat['key'] == 'montres-connectees' else cat['key'][len('brand-'):] if cat['key'].startswith('brand-') else None
    if not slug:
        return None
    g = BRAND_GUIDES['brands'].get(slug, {}).get(lang)
    return g if g and g.get('p') and g.get('faq') else None


def build_page(cat, lang, items, pages):
    L = UI[lang]
    slug, h1, lead, body = cat[lang]
    lead, body = (warranty.for_items(t, items, lang) if isinstance(t, str) else t for t in (lead, body))
    n = len(items)
    prices = [p['price'] for p in items]
    vals = dict(h1=h1, n=n, min=L['price'](min(prices)), max=L['price'](max(prices)), brands=brand_list(items, lang))
    title = fit_title([L['title'].format(**vals), f'{h1} | ROLF', h1])     # ≤ 60 characters for Google
    desc = fit_desc(L['desc'].format(**vals))                                 # ≤ 155, never cut mid-sentence
    facts = L['facts'].format(**vals, war=warranty.for_items(L['war'][kind(items)], items, lang))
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
                                      f'    <h1>{esc(h1)}</h1>\n    <p>{esc(lead)}</p>' + (f'\n    <p class="cat-intro">{esc(body)}</p>' if body else ''), s, count=1, flags=re.S)
    # static products + count
    grid = ''.join(card(p, lang, first=i < 4) for i, p in enumerate(items[:PAGE_SIZE]))
    s = s.replace('<div class="collection-grid" id="productsGrid"></div>', f'<div class="collection-grid" id="productsGrid">{grid}</div>', 1)
    s = s.replace('<span id="resultCount">…</span>', f'<span id="resultCount">{n}</span>', 1)
    # text + links to the other categories, after the products
    groups = {}
    for g, chosen in related(cat, items, pages).items():
        for c in chosen:
            groups.setdefault(g, []).append(f'<a href="{esc(c[lang][0])}.html">{esc(c[lang][1])}</a>')
    links =''.join(f'<p class="cat-links-group"><strong>{esc(L["groups"][g])}</strong> {" · ".join(v)}</p>'
                    for g, v in groups.items())
    # The brand story stays in its banner at the top of brand pages (renderBrandStory), not repeated here
    # the 2-3 sentences of the category are at the top (hero); here only the facts
    paras = f'<p>{esc(facts)}</p>' if facts else ''
    # Brand pages: the ROLF text + frequently asked questions (data/brand_guides.json), also as FAQPage data
    guide = brand_guide(cat, lang)
    if guide:
        head_t, head_q = BRAND_GUIDES['headings'][lang]
        paras = (f'<h3>{esc(head_t)}</h3>' + ''.join(f'<p>{esc(t)}</p>' for t in guide['p']) + paras
                 + f'<h3>{esc(head_q)}</h3>' + ''.join(f'<p class="cat-faq"><strong>{esc(q)}</strong><br>{esc(r)}</p>' for q, r in guide['faq']))
        faq = {'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [
            {'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': r}} for q, r in guide['faq']]}
        s = s.replace('</head>', f'  <script type="application/ld+json">{json.dumps(faq, ensure_ascii=False)}</script>\n</head>', 1)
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
    # The filter chips of the page (« Montres ✕ Femme ✕ ») are drawn by the script: their place is
    # kept from the start so the products do not jump down when they appear (Google CLS)
    if preset['filters']:
        s = s.replace('<div class="active-filters" id="activeFilters"></div>',
                      '<div class="active-filters has-preset" id="activeFilters"></div>', 1)
    return open_if_launched(s)


# Guides and gift pages → the category pages that match them (internal links in every language)
GUIDES = {
    'guide-choisir-montre.html': ['montres-homme', 'montres-femme', 'montres-enfant', 'montres-automatiques', 'montres-suisses',
                                  'montres-chrono', 'montres-squelette', 'montres-cuir', 'montres-milanais', 'montres-connectees'],
    'fiancailles.html': ['bagues', 'bagues-or', 'bagues-argent', 'topaze', 'perles', 'coeur', 'bijoux-or'],
    'mariage.html': ['montres-homme', 'montres-homme-auto', 'montres-femme', 'colliers', 'boucles', 'perles', 'bijoux-or'],
    'naissance.html': ['bracelets', 'colliers', 'pendentifs', 'coeur', 'bijoux-argent', 'montres-enfant'],
    'anniversaire.html': ['cadeaux-femme-100', 'montres-femme-moins-100', 'montres-homme-moins-100', 'montres-enfant',
                          'montres-connectees', 'bijoux', 'puces', 'creoles'],
    'blog.html': ['montres-femme', 'montres-homme', 'montres-enfant', 'bijoux-or', 'bijoux-argent', 'bagues', 'colliers', 'cadeaux-femme-100'],
}
GUIDE_RX = re.compile(r'\n?<!-- guide-links -->.*?<!-- /guide-links -->', re.S)


def guide_links(pages):
    by_key = {c['key']: c for c, _ in pages}
    done = 0
    for lang in LANGS:
        for page, keys in GUIDES.items():
            path = ROOT / (prefix(lang) + page)
            if not path.exists():
                continue
            s = GUIDE_RX.sub('', path.read_text(encoding='utf-8'))
            links = ' · '.join(f'<a href="{esc(by_key[k][lang][0])}.html">{esc(by_key[k][lang][1])}</a>' for k in keys if k in by_key)
            block = (f'\n<!-- guide-links --><div class="container guide-links"><nav class="cat-links" aria-label="{esc(UI[lang]["more"])}">'
                     f'<h3>{esc(UI[lang]["more"])}</h3><p class="cat-links-group">{links}</p></nav></div><!-- /guide-links -->')
            anchor = '\n\n<script>rolfFooter()</script>'
            if anchor not in s:
                raise SystemExit(f'{path}: footer anchor not found')
            new = s.replace(anchor, block + anchor, 1)
            if new != path.read_text(encoding='utf-8'):
                path.write_text(new, encoding='utf-8')
            done += 1
    return done


def static_page_blocks(olds):
    """The hand-made pages of every language (home, collection, guides, contact…): each with the
    language versions its own <link rel="alternate"> tags list. Generated, private and noindex pages
    are left out."""
    import build_product_pages as B
    from pause import PRIVATE_PAGES
    out = []
    for lang in LANGS:
        for path in sorted((ROOT / prefix(lang).rstrip('/') if prefix(lang) else ROOT).glob('*.html')):
            if path.name in PRIVATE_PAGES:
                continue
            src = path.read_text(encoding='utf-8')
            if MARK in src[:400] or B.MARK in src[:400] or re.search(r'<meta name="robots" content="noindex', src[:6000]):
                continue
            canon = re.search(r'<link rel="canonical" href="([^"]+)"', src)
            if not canon:
                continue
            loc = canon.group(1)
            alts = re.findall(r'<link rel="alternate" hreflang="([a-zA-Z-]+)" href="([^"]+)" />', src)
            alt_xml = ''.join(f'    <xhtml:link rel="alternate" hreflang="{l}" href="{u}" />\n' for l, u in alts)
            body = re.sub(r'\?v=\d+', '', src)   # asset versions change at every build: not a content change
            h = ST.fingerprint(body)
            out.append(f'  <url><!-- page h={h} -->\n    <loc>{loc}</loc>\n{alt_xml}    <lastmod>{ST.lastmod(loc, h, olds)}</lastmod>\n  </url>\n')
    return out


def sitemap(pages):
    old = SITEMAP.read_text(encoding='utf-8')
    olds = ST.old_dates(old)
    # products (written just before by build_product_pages.py) are kept; pages and categories rewritten
    keep = [b for b in re.findall(r'  <url>.*?</url>\n', old, flags=re.S) if '<!-- product' in b]
    out = []
    for cat, items in pages:
        alts = ''.join(f'    <xhtml:link rel="alternate" hreflang="{l}" href="{url(cat, l)}" />\n' for l in LANGS)
        alts += f'    <xhtml:link rel="alternate" hreflang="x-default" href="{url(cat, "en")}" />\n'
        h = ST.fingerprint([(p['ref'], p['price'], p.get('was'), p.get('availability')) for p in items])
        for l in LANGS:
            loc = url(cat, l)
            out.append(f'  <url><!-- category h={h} -->\n    <loc>{loc}</loc>\n{alts}    <lastmod>{ST.lastmod(loc, h, olds)}</lastmod>\n  </url>\n')
    SITEMAP.write_text(ST.HEAD + ''.join(static_page_blocks(olds)) + ''.join(out) + ''.join(keep) + '</urlset>\n', encoding='utf-8')


def category_pages(ignore_pause=False):
    """The category pages that exist: enough products, and not the same products as an earlier page."""
    products = [p for p in json.loads(PRODUCTS.read_text(encoding='utf-8'))
                if listed(p) or (ignore_pause and is_paused(p) and listed({**p, 'brand_slug': ''}))]
    pages, seen = [], set()
    for cat in CATS:
        items = order([p for p in products if matches(p, cat)], cat)
        refs = frozenset(p['ref'] for p in items)
        if len(items) >= MIN_PRODUCTS and refs not in seen:   # same products as an earlier page → no duplicate
            seen.add(refs)
            pages.append((cat, items))
    return pages


def main():
    pages = category_pages()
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
    # pages that only exist when no brand is on pause: the site hides its links to them meanwhile
    full = {prefix(l) + c[l][0] + '.html' for c, _ in category_pages(ignore_pause=True) for l in LANGS}
    write_state(sorted(full - wanted))
    linked = guide_links(pages)   # before the sitemap: its fingerprints must see the final guide pages
    sitemap(pages)
    print(f'Guide pages linked to categories: {linked}')
    print(f'Category pages: {len(pages)} categories → {len(wanted)} pages, {removed} removed.')
    for cat, items in pages:
        print(f'  {cat["fr"][0]:40} {len(items)}')
    # the Montres / Bijoux menus only link to pages that exist: refresh them
    import build_nav
    build_nav.main(pages)


if __name__ == '__main__':
    main()
