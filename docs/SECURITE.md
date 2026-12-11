# Sécurité de maisonrolf.com — ce qui protège le site

Mis à jour le 11 décembre 2026. Règle d'or : **aucun secret dans le code**. Les clés et mots de passe sont
uniquement dans les « secrets » de GitHub, de Supabase ou de Cloudflare.

## Ce qui est en place (et prouvé par des tests)

Chaque protection a un test automatique. Le test montre que l'attaque marchait **avant** la protection
et qu'elle échoue **après**. Toutes les simulations se font sur des **copies locales**, jamais sur le vrai site.

| Série de tests | Ce qui est vérifié | Avant | Après |
|---|---|---|---|
| Base de données (copie PGlite) | lecture des codes promo, profils des autres, spam du formulaire et de la newsletter, faux avis, code de bienvenue volé, verrouillage du registre | 11 attaques sur 21 réussissaient | 0 sur 26 |
| Fonctions serveur | deviner le mot de passe du registre, faux jeton, requêtes géantes, champs piégés, paiement à 0,01 € | 6 sur 13 | 0 sur 21 |
| Robots de données (Sheet, stock, Excel) | fichier piégé, stock tout à zéro, Sheet vidé | 4 sur 4 | 0 sur 4 |
| Site public (simulateur Cloudflare) | fichiers internes lisibles, adresses tordues, redirections piégées, en-têtes de sécurité, secrets oubliés, 5 000 requêtes | 26 sur 70 | 0 sur 71 |
| Navigateur | code caché dans un nom de produit (catalogue, recherche, fiche, panier, adresse) | — | 0 sur 7 |
| Paiement : 2 000 paniers | montant toujours lu dans le catalogue, livraison, articles indisponibles, tailles de bague, limites, code -10 % | — | 0 problème sur 27 vérifications |

**Portail bloquant** : `tests/security/run_all.mjs` tourne avant chaque mise en ligne du site
(`deploy-cloudflare.yml`) et avant chaque envoi des fonctions de paiement (`deploy-checkout.yml`).
Si un seul test échoue, **rien n'est mis en ligne**.

## Ce qu'il reste à faire de votre côté (15 minutes)

### 1. Règle Cloudflare « bloquer les robots pirates » (gratuite)
Cloudflare → maisonrolf.com → **Sécurité → WAF → Règles personnalisées → Créer une règle**
- Nom : `Bloquer les robots pirates`
- Cliquer sur **Modifier l'expression** et coller :

```
(http.request.uri.path contains "/wp-") or (http.request.uri.path contains ".php") or
(http.request.uri.path contains "/.env") or (http.request.uri.path contains "/.git") or
(http.request.uri.path contains "phpmyadmin") or (http.request.uri.path contains "xmlrpc") or
(http.request.uri.path contains "/cgi-bin") or (http.request.uri.path contains "/admin")
```

- Action : **Bloquer** → Déployer.

Le site n'a aucune de ces pages : seuls des robots pirates les demandent. Cloudflare les bloque avant
même qu'ils touchent le site. (On bloque, c'est tout : on ne fait jamais rien à l'ordinateur d'un pirate.)

### 2. Mode anti-robots
Cloudflare → maisonrolf.com → **Sécurité → Robots → Bot Fight Mode : activé**.

### 3. Comptes
- Double authentification sur Cloudflare, GitHub, Google, Supabase, Stripe.
- Cloudflare → DNS → Paramètres → **DNSSEC : activer**.

### 4. Base de données
Supabase → SQL Editor : lancer `supabase/securite.sql` (après `messages.sql`). Sans ce fichier, les
protections de la base (anti-spam, codes promo cachés, verrouillage du registre) ne sont **pas** actives.

## Ce qui n'a pas pu être testé (honnêtement)

- **La vraie base Supabase** : les règles ont été testées sur une copie exacte (PGlite), pas sur la vraie
  base, que l'on ne peut pas joindre depuis l'ordinateur de test.
- **Le vrai paiement Stripe** : testé avec un faux Stripe. Un vrai paiement de 1 € remboursé sera à faire
  quand les clés seront en place.
- **Une vraie attaque massive** : 5 000 requêtes simulées passent ; au-delà, c'est Cloudflare qui encaisse
  (c'est son métier, offert dans le plan gratuit).
