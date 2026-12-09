# Stratégie mots-clés ROLF

Objectif : être en première page puis premier sur les recherches d'achat de montres et de bijoux,
dans chaque langue. Principe (celui d'Amazon, Histoire d'Or, Temu) : **une page par intention de
recherche**, avec le mot-clé dans l'adresse, le titre, le H1, l'introduction, le texte et les liens.

## 1. Pages catégorie (générées par `scripts/build_category_pages.py`)

Chaque ligne = une recherche visée, sa page en français, anglais et allemand.

| Requête FR | Page FR | Requête EN | Page EN | Requête DE | Page DE |
|---|---|---|---|---|---|
| Montres | `montres.html` | Watches | `en/watches.html` | Uhren | `de/uhren.html` |
| Montres femme | `montres-femme.html` | Women's watches | `en/womens-watches.html` | Damenuhren | `de/damenuhren.html` |
| Montres homme | `montres-homme.html` | Men's watches | `en/mens-watches.html` | Herrenuhren | `de/herrenuhren.html` |
| Montres enfant | `montres-enfant.html` | Kids' watches | `en/kids-watches.html` | Kinderuhren | `de/kinderuhren.html` |
| Montres automatiques | `montres-automatiques.html` | Automatic watches | `en/automatic-watches.html` | Automatikuhren | `de/automatikuhren.html` |
| Montres connectées | `montres-connectees.html` | Smartwatches | `en/smartwatches.html` | Smartwatches | `de/smartwatches.html` |
| Montres dorées | `montres-dorees.html` | Gold-tone watches | `en/gold-watches.html` | Goldene Uhren | `de/goldene-uhren.html` |
| Montres femme à moins de 100 € | `montres-femme-moins-de-100-euros.html` | Women's watches under €100 | `en/womens-watches-under-100.html` | Damenuhren unter 100 € | `de/damenuhren-unter-100-euro.html` |
| Montres homme à moins de 100 € | `montres-homme-moins-de-100-euros.html` | Men's watches under €100 | `en/mens-watches-under-100.html` | Herrenuhren unter 100 € | `de/herrenuhren-unter-100-euro.html` |
| Bijoux | `bijoux.html` | Jewellery | `en/jewellery.html` | Schmuck | `de/schmuck.html` |
| Bijoux en or 14 carats | `bijoux-or.html` | 14k gold jewellery | `en/gold-jewellery.html` | Goldschmuck 585 (14 Karat) | `de/goldschmuck.html` |
| Bijoux en argent 925 | `bijoux-argent.html` | 925 silver jewellery | `en/silver-jewellery.html` | Silberschmuck 925 | `de/silberschmuck.html` |
| Bagues | `bagues.html` | Rings | `en/rings.html` | Ringe | `de/ringe.html` |
| Boucles d'oreilles | `boucles-d-oreilles.html` | Earrings | `en/earrings.html` | Ohrringe | `de/ohrringe.html` |
| Bracelets | `bracelets.html` | Bracelets | `en/bracelets.html` | Armbänder | `de/armbaender.html` |
| Colliers | `colliers.html` | Necklaces | `en/necklaces.html` | Halsketten | `de/halsketten.html` |
| Boucles d'oreilles en or 14 carats | `boucles-d-oreilles-or.html` | 14k gold earrings | `en/gold-earrings.html` | Goldohrringe | `de/goldohrringe.html` |
| Boucles d'oreilles en argent 925 | `boucles-d-oreilles-argent.html` | Sterling silver earrings | `en/silver-earrings.html` | Silberohrringe | `de/silberohrringe.html` |
| Bracelets en or 14 carats | `bracelets-or.html` | 14k gold bracelets | `en/gold-bracelets.html` | Goldarmbänder | `de/goldarmbaender.html` |
| Bracelets en argent 925 | `bracelets-argent.html` | Sterling silver bracelets | `en/silver-bracelets.html` | Silberarmbänder | `de/silberarmbaender.html` |
| Colliers en or 14 carats | `colliers-or.html` | 14k gold necklaces | `en/gold-necklaces.html` | Goldketten | `de/goldketten.html` |
| Colliers en argent 925 | `colliers-argent.html` | Sterling silver necklaces | `en/silver-necklaces.html` | Silberketten | `de/silberketten.html` |
| Montres Lee Cooper | `montres-lee-cooper.html` | Lee Cooper watches | `en/lee-cooper-watches.html` | Lee Cooper Uhren | `de/lee-cooper-uhren.html` |
| Montres Trendy Kiss | `montres-trendy-kiss.html` | Trendy Kiss watches | `en/trendy-kiss-watches.html` | Trendy Kiss Uhren | `de/trendy-kiss-uhren.html` |
| Montres Earnshaw | `montres-earnshaw.html` | Earnshaw watches | `en/earnshaw-watches.html` | Earnshaw Uhren | `de/earnshaw-uhren.html` |
| Montres AVI-8 | `montres-avi-8.html` | AVI-8 watches | `en/avi-8-watches.html` | AVI-8 Uhren | `de/avi-8-uhren.html` |
| Montres Jacques du Manoir | `montres-jacques-du-manoir.html` | Jacques du Manoir watches | `en/jacques-du-manoir-watches.html` | Jacques du Manoir Uhren | `de/jacques-du-manoir-uhren.html` |
| Montres Spinnaker | `montres-spinnaker.html` | Spinnaker watches | `en/spinnaker-watches.html` | Spinnaker Uhren | `de/spinnaker-uhren.html` |
| Montres Nubeo | `montres-nubeo.html` | Nubeo watches | `en/nubeo-watches.html` | Nubeo Uhren | `de/nubeo-uhren.html` |
| Montres JDM Military | `montres-jdm-military.html` | JDM Military watches | `en/jdm-military-watches.html` | JDM Military Uhren | `de/jdm-military-uhren.html` |
| Montres automatiques homme | `montres-homme-automatiques.html` | Men's automatic watches | `en/mens-automatic-watches.html` | Herren-Automatikuhren | `de/herren-automatikuhren.html` |
| Montres dorées femme | `montres-femme-dorees.html` | Women's gold-tone watches | `en/womens-gold-watches.html` | Goldene Damenuhren | `de/goldene-damenuhren.html` |
| Montres chronographe | `montres-chronographe.html` | Chronograph watches | `en/chronograph-watches.html` | Chronographen | `de/chronographen.html` |
| Montres squelette | `montres-squelette.html` | Skeleton watches | `en/skeleton-watches.html` | Skelettuhren | `de/skelettuhren.html` |
| Montres bracelet cuir | `montres-bracelet-cuir.html` | Leather strap watches | `en/leather-strap-watches.html` | Uhren mit Lederarmband | `de/uhren-mit-lederarmband.html` |
| Montres bracelet milanais | `montres-bracelet-milanais.html` | Mesh strap watches | `en/mesh-strap-watches.html` | Uhren mit Milanaise-Armband | `de/uhren-mit-milanaise-armband.html` |
| Montres à mouvement suisse | `montres-mouvement-suisse.html` | Swiss movement watches | `en/swiss-movement-watches.html` | Uhren mit Schweizer Uhrwerk | `de/uhren-mit-schweizer-uhrwerk.html` |
| Montres en édition limitée | `montres-edition-limitee.html` | Limited edition watches | `en/limited-edition-watches.html` | Limitierte Uhren | `de/limitierte-uhren.html` |
| Montres carrées et rectangulaires | `montres-carrees-rectangulaires.html` | Square and rectangular watches | `en/square-watches.html` | Eckige und rechteckige Uhren | `de/eckige-uhren.html` |
| Montres noires homme | `montres-homme-noires.html` | Men's black watches | `en/mens-black-watches.html` | Schwarze Herrenuhren | `de/schwarze-herrenuhren.html` |
| Montres connectées femme | `montres-connectees-femme.html` | Women's smartwatches | `en/womens-smartwatches.html` | Damen-Smartwatches | `de/damen-smartwatches.html` |
| Créoles | `creoles.html` | Hoop earrings | `en/hoop-earrings.html` | Creolen | `de/creolen.html` |
| Puces d'oreilles | `puces-d-oreilles.html` | Stud earrings | `en/stud-earrings.html` | Ohrstecker | `de/ohrstecker.html` |
| Bijoux en perles | `bijoux-perles.html` | Pearl jewellery | `en/pearl-jewellery.html` | Perlenschmuck | `de/perlenschmuck.html` |
| Bijoux topaze | `bijoux-topaze.html` | Topaz jewellery | `en/topaz-jewellery.html` | Topasschmuck | `de/topasschmuck.html` |
| Bijoux cœur | `bijoux-coeur.html` | Heart jewellery | `en/heart-jewellery.html` | Herzschmuck | `de/herzschmuck.html` |
| Colliers pendentif | `colliers-pendentif.html` | Pendant necklaces | `en/pendant-necklaces.html` | Ketten mit Anhänger | `de/ketten-mit-anhaenger.html` |
| Idées cadeaux femme à moins de 100 € | `idees-cadeaux-femme-moins-de-100-euros.html` | Gifts for her under €100 | `en/gifts-for-her-under-100.html` | Geschenke für Sie unter 100 € | `de/geschenke-fuer-sie-unter-100-euro.html` |

### Espagnol, italien, néerlandais

| Requête FR | Page ES | Page IT | Page NL |
|---|---|---|---|
| Montres | `es/relojes.html` (Relojes) | `it/orologi.html` (Orologi) | `nl/horloges.html` (Horloges) |
| Montres femme | `es/relojes-mujer.html` (Relojes de mujer) | `it/orologi-donna.html` (Orologi da donna) | `nl/dameshorloges.html` (Dameshorloges) |
| Montres homme | `es/relojes-hombre.html` (Relojes de hombre) | `it/orologi-uomo.html` (Orologi da uomo) | `nl/herenhorloges.html` (Herenhorloges) |
| Montres enfant | `es/relojes-ninos.html` (Relojes para niños) | `it/orologi-bambino.html` (Orologi per bambini) | `nl/kinderhorloges.html` (Kinderhorloges) |
| Montres automatiques | `es/relojes-automaticos.html` (Relojes automáticos) | `it/orologi-automatici.html` (Orologi automatici) | `nl/automatische-horloges.html` (Automatische horloges) |
| Montres connectées | `es/relojes-inteligentes.html` (Relojes inteligentes) | `it/smartwatch.html` (Smartwatch) | `nl/smartwatches.html` (Smartwatches) |
| Bijoux | `es/joyas.html` (Joyas) | `it/gioielli.html` (Gioielli) | `nl/sieraden.html` (Sieraden) |
| Bagues | `es/anillos.html` (Anillos) | `it/anelli.html` (Anelli) | `nl/ringen.html` (Ringen) |
| Boucles d'oreilles | `es/pendientes.html` (Pendientes) | `it/orecchini.html` (Orecchini) | `nl/oorbellen.html` (Oorbellen) |
| Bracelets | `es/pulseras.html` (Pulseras) | `it/bracciali.html` (Bracciali) | `nl/armbanden.html` (Armbanden) |
| Colliers | `es/collares.html` (Collares) | `it/collane.html` (Collane) | `nl/kettingen.html` (Kettingen) |
| Bijoux en or 14 carats | `es/joyas-oro.html` (Joyas de oro de 14 quilates) | `it/gioielli-oro.html` (Gioielli in oro 14 carati) | `nl/gouden-sieraden.html` (Gouden sieraden 14 karaat) |
| Idées cadeaux femme à moins de 100 € | `es/regalos-mujer-menos-de-100-euros.html` (Regalos para mujer por menos de 100 €) | `it/regali-donna-sotto-100-euro.html` (Regali per lei sotto i 100 €) | `nl/cadeaus-voor-haar-onder-100-euro.html` (Cadeaus voor haar onder € 100) |

Les 48 catégories existent dans les 6 langues (liste complète : `data/category_pages.json`).

## 2. Fiches produit (longue traîne)

- Titre : `Nom du modèle — Montre femme Marque | ROLF` → capte « montre jacques du manoir emily »,
  « jdm emily ii », la référence (JWL05501) et l'EAN.
- Adresse : `montre-marque-modele-reference.html` (FR), `watch-…` (EN), `uhr-…` (DE), `reloj-…` (ES), `orologio-…` (IT), `horloge-…` (NL).
- Données produit (prix, stock, EAN, livraison, retours) → résultats enrichis + Google Shopping gratuit.
- Questions fréquentes dans la page → réponses aux recherches « … est-elle étanche », « taille bague … ».

## 3. Guides et idées cadeaux (blog)

Requêtes informatives qui amènent des acheteurs : « comment choisir sa montre », « cadeau
fiançailles », « idée cadeau naissance », « cadeau anniversaire femme ». Chaque guide renvoie vers
les pages catégorie correspondantes.

## 4. À faire après le lancement (avec Search Console)

1. Après 4 à 6 semaines, regarder dans Search Console → Performances les requêtes en position 5 à 20 :
   ce sont les plus rapides à faire monter (enrichir le texte de la page, ajouter des liens internes).
2. Créer une page catégorie pour toute requête qui revient souvent sans page dédiée.
3. Obtenir des liens : marques (page « où acheter »), blogs mode/montres, presse locale (Bretagne).
4. Avis clients : chaque avis ajoute du contenu unique et des étoiles dans Google.
5. Volumes de recherche : à vérifier dans Google Keyword Planner (gratuit avec un compte Google Ads)
   — les estimations des outils gratuits trouvées en ligne ne sont pas fiables.
