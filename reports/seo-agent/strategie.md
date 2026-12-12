# Feuille de route de l'agent SEO ROLF

Écrite par Claude le 12/12/2026, à partir de l'audit, de `docs/MOTS-CLES.md` et du premier rapport
(`reports/seo/`). L'agent la lit chaque lundi avant de choisir ses 5 améliorations, et la met à jour
en bas (section « Où on en est ») quand une priorité est faite.

## Faits à respecter (ne jamais écrire autre chose)
- Distributeur officiel des marques vendues. Garantie : 2 à 5 ans selon la marque.
- Livraison offerte en France dès 70 €. Retours : 30 jours.
- Bijoux Jackie Gold et Orus Bijoux en pause jusqu'au 4 janvier 2027 : ne pas travailler leurs pages avant.
- Chaque caractéristique vient de `data/products.json` (mouvement, verre, étanchéité, taille). Rien d'inventé.

## Situation au départ
- 3 548 pages dans le sitemap, toutes répondent ; aucun problème critique.
- Site très jeune (en ligne depuis le 10/12/2026) : Google commence à peine à le lire.
  Tant que Search Console n'est pas branché, juger sur le rapport du lundi, pas sur des clics.
- 210 fiches ont un nom de modèle de plus de 60 caractères (titre coupé par Google) :
  c'est le nom officiel, l'agent ne le change pas ; il peut le signaler.

## Priorités, dans l'ordre
1. **Pages marques montres** (AVI-8, Earnshaw, Spinnaker, Jacques du Manoir, JDM Military, Nubeo,
   Lee Cooper, Trendy Kiss, Smarty) : ce sont les recherches où un distributeur officiel peut gagner
   vite (« montre AVI-8 », « Earnshaw montre automatique »…). Améliorer les FAQ (vraies questions
   d'acheteurs : taille, mouvement, garantie, entretien) dans `data/brand_guides.json`, 6 langues.
2. **« L'avis ROLF » sur les fiches qui n'en ont pas encore**, en commençant par les montres les plus
   chères en stock (Earnshaw squelette, Spinnaker automatiques, AVI-8 chronographes, Nubeo) :
   `data/product_texts.json`. 3 à 5 phrases utiles, différentes d'un modèle à l'autre.
3. **Pages catégories en espagnol, italien et néerlandais** (`data/i18n/categories/*.json`) :
   textes d'introduction plus riches et naturels pour « relojes automáticos », « orologi da uomo »,
   « automatische horloges »… sans copier le français.
4. **Éditions limitées** : AVI-8 et Spinnaker sortent régulièrement des séries limitées très recherchées
   le jour de leur sortie ; la page « montres en édition limitée » et les FAQ marques doivent le dire
   clairement (sans promettre de date).
5. **Moteurs IA (ChatGPT, Perplexity, Gemini)** : des réponses courtes, exactes et cohérentes partout
   (garantie, retours, livraison, distributeur officiel), dans les FAQ des marques.

## Ce que l'agent ne peut pas faire seul (à proposer dans son résumé)
- Titres et textes des catégories en français, anglais et allemand (dans `scripts/build_category_pages.py`).
- Noms de produits, prix, stock, pages légales, nouvelles pages.
- Un nouveau guide de blog : le proposer avec la recherche visée et les fiches à relier.

## Où on en est
- 12/12/2026 : point de départ. Titres de 720 fiches raccourcis à 60 caractères ; liens vers les bijoux en
  pause retirés ; majuscules parasites des noms de produits corrigées (202 noms).
