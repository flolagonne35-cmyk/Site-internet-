# Jour J — mettre ROLF en ligne et le faire connaître de Google

Ordre à suivre le jour du lancement. Compter environ 1 h 30 en tout, avec Claude.
Avant ce jour-là, le site reste **invisible** pour les moteurs de recherche (voulu).

---

## 0. Avant le jour J (à préparer)

- [ ] Le **nom de domaine** est acheté (ex. `maisonrolf.com`, environ 10 €/an chez OVH, Gandi, IONOS…).
- [ ] Le **paiement Stripe** est validé par ton patron et activé (voir `docs/STRIPE.md`).
- [ ] Les **frais de port** par grande région du monde sont fixés.
- [ ] L'adresse mail **contact@maisonrolf.com** fonctionne.

## 1. Brancher le nom de domaine (15 min)

1. Chez le vendeur du domaine, dans la zone DNS, ajouter :
   - 4 enregistrements **A** pour `maisonrolf.com` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - 1 enregistrement **CNAME** pour `www` → `flolagonne35-cmyk.github.io`
2. Dire à Claude : « lance le site sur https://maisonrolf.com ». Claude exécute
   `python3 scripts/launch.py https://maisonrolf.com --apply`, qui en une fois :
   - remplace l'ancienne adresse par le domaine partout (2 300 pages, plan du site, paiement) ;
   - ouvre toutes les pages publiques à Google (retire « noindex ») — les pages privées
     (registre, confirmation de commande, compte) restent fermées ;
   - écrit `robots.txt` (tout autorisé + adresse du plan du site) et le fichier `CNAME`.
3. GitHub → dépôt → **Settings → Pages** : vérifier « Custom domain » = `maisonrolf.com`,
   cocher **Enforce HTTPS** (peut demander jusqu'à 24 h la première fois).

## 2. Google Search Console (15 min) — https://search.google.com/search-console

1. « Ajouter une propriété » → type **Domaine** → `maisonrolf.com`.
2. Google donne un enregistrement **TXT** : l'ajouter dans la zone DNS, puis « Valider ».
3. Menu **Sitemaps** → ajouter `https://maisonrolf.com/sitemap.xml` → Envoyer.
4. Menu **Inspection de l'URL** → coller l'adresse de l'accueil → « Demander une indexation ».
   Faire de même pour 5 à 10 pages importantes (collections, meilleures ventes).
5. Paramètres → **Utilisateurs** : ajouter ton patron si besoin.

> Les premières pages apparaissent en général sous quelques jours ; tout le catalogue en 2 à 6 semaines.

## 3. Bing Webmaster Tools (5 min) — https://www.bing.com/webmasters

Bing alimente aussi **Ecosia, DuckDuckGo, Qwant et Yahoo**.
1. Se connecter → « Importer depuis Google Search Console » → choisir `maisonrolf.com`.
   Tout (site + plan du site) est repris automatiquement.
2. **IndexNow** (Bing, Yandex, Seznam, Naver, Yep) : déjà branché. Le jour du lancement, après
   `scripts/launch.py`, lancer une fois `python3 scripts/indexnow.py --all` (toutes les pages) ;
   ensuite chaque synchro du stock ou du Sheet signale automatiquement les pages modifiées.
   La clé publique est le fichier `de3f55e44ccd684f7724c81ba47df02c.txt` à la racine du site.

## 3 bis. Autres moteurs (10 min)

- **Yandex Webmaster** (https://webmaster.yandex.com) : ajouter le site, valider avec une balise
  meta (Claude l'ajoute), soumettre `sitemap.xml`. Utile pour la Russie, la Turquie, l'Asie centrale.
- **Seznam** (République tchèque) et **Naver** (Corée) : reçoivent déjà les pages via IndexNow.
- **Qwant, Ecosia, DuckDuckGo, Yahoo** : utilisent l'index de Bing → rien de plus à faire.
- **Baidu** (Chine) : seulement si on vend un jour en Chine (hébergement et licence ICP nécessaires).

## 4. Google Merchant Center (30 min) — https://merchants.google.com

Fait apparaître les produits avec **photo et prix dans l'onglet Shopping** de Google, gratuitement.
1. Créer le compte avec le même compte Google → nom de la boutique **ROLF**, site `https://maisonrolf.com`.
2. Valider le site : « Vérifier via Search Console » (déjà fait à l'étape 2).
3. Renseigner : adresse de l'entreprise, **livraison** (tarifs par pays, délais), **retours** (30 jours, frais de retour à la charge du client),
   service client (contact@maisonrolf.com).
4. Produits → **Sources de données** → « Ajouter une source de produits » → **Fichier** → « Récupération
   planifiée » (tous les jours) avec l'adresse du flux de la langue :
   - France / Belgique / Luxembourg : `https://maisonrolf.com/feeds/google-fr.xml`
   - Allemagne / Autriche : `https://maisonrolf.com/feeds/google-de.xml`
   - Espagne : `https://maisonrolf.com/feeds/google-es.xml`
   - Italie : `https://maisonrolf.com/feeds/google-it.xml`
   - Pays-Bas et Belgique (flamand) : `https://maisonrolf.com/feeds/google-nl.xml`
   - Irlande, Malte et autres pays (anglais) : `https://maisonrolf.com/feeds/google-en.xml`
   Les flux sont régénérés automatiquement à chaque synchro du stock et du Sheet
   (`scripts/build_feeds.py`) : prix, stock, EAN, marque, photos, catégorie Google, genre, couleur, matière.
   Livraison : le flux donne le tarif France (4,90 €, offert dès 80 €) ; dans Merchant Center, ajouter
   une règle « Union européenne » à **14,90 €**.
5. Pays de vente : commencer par **France + UE**, puis élargir pays par pays.
6. Activer les **fiches gratuites** (« Free listings »).

> Points qui bloquent souvent : prix ou stock différents entre la page et le flux, photo avec texte
> ou filigrane, CGV / retours / contact introuvables. Tout est déjà en place sur le site.

## 5. Dans les jours qui suivent

- [ ] Search Console → **Pages** : vérifier qu'il n'y a pas d'erreurs (Claude peut aider à les lire).
- [ ] Créer une fiche **Google Business Profile** si un jour il y a un point de vente physique.
- [ ] Demander aux premiers clients de laisser un **avis** (étoiles dans Google).
- [ ] Obtenir quelques **liens** : partenaires, blogs montres/bijoux, annuaires de qualité.

## Ce qui est déjà fait (rappel)

- Une page par produit et par langue, avec titre, description, adresse officielle, langues
  alternatives et fiche produit lisible par Google (`scripts/build_product_pages.py`).
- Plan du site complet `sitemap.xml`, mis à jour automatiquement à chaque synchro.
- 30 pages catégorie par langue (montres femme, montres automatiques, bagues or, Damenuhren…) avec
  les produits écrits dans la page, un texte explicatif et des liens croisés (`scripts/build_category_pages.py`).
- Données de livraison et de retour (30 jours) dans chaque fiche produit, pour les résultats enrichis.
- Flux Google Shopping par langue dans `feeds/` (`scripts/build_feeds.py`).
- Suggestion de langue selon le navigateur du visiteur, sans redirection forcée.

## Après le lancement : se faire citer

Voir `docs/LIENS.md` : mails prêts à envoyer aux marques (« Où acheter »), annuaires gratuits,
presse locale et blogs, plus les codes de vérification (Pinterest, Yandex…).

## Hébergement : Cloudflare

Le site est publié sur Cloudflare (Worker statique « rolf », gratuit) par `.github/workflows/deploy-cloudflare.yml`
après chaque changement. Secrets GitHub : `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
Le jour du lancement : attacher le domaine au Worker « rolf » (Workers et Pages → rolf → Domaines),
mettre les photos sur R2, puis fermer GitHub Pages.
