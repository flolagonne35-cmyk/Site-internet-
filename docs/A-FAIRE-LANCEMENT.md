# Lancement de maisonrolf.com — liste à cocher

Mis à jour par Claude dans la nuit du 10 au 11 décembre 2026.
Légende : 👤 = à faire par Florian · 🤖 = Claude s'en occupe (dis-lui « go »).

## Avant d'ouvrir le site (dans l'ordre)

- [x] 👤 **Supabase → SQL Editor** : `messages.sql`, base des comptes (`schema-comptes.sql`), puis `securite.sql` — fait le 11 déc.
      (formulaire de contact, newsletter et code -10 % enregistrés + toutes les protections testées).
- [ ] 👤 **Stripe** (quand le patron valide) : créer le compte, puis mettre dans GitHub (Settings → Secrets → Actions)
      `SUPABASE_ACCESS_TOKEN` (supabase.com → Account → Access Tokens), `STRIPE_SECRET_KEY` (sk_live_…)
      et `STRIPE_WEBHOOK_SECRET` (whsec_…). Guide : `docs/STRIPE.md`.
      Aujourd'hui ces secrets manquent : la fonction de paiement n'a jamais été envoyée chez Supabase.
      Ordre important : lancer `supabase/securite.sql` **avant** (sinon la page registre ne s'ouvre plus).
      Dès que les secrets sont là, l'envoi se fait tout seul, **après** les tests de sécurité et les 2000 paniers.
- [ ] 🤖 Activer le paiement sur le site (`CHECKOUT_ENABLED`) dès que les clés sont en place, et faire un vrai
      paiement test de 1 € remboursé.
- [ ] 👤 **Brancher le Sheet** : script `docs/apps-script-rolf.gs` dans le Sheet → Déployer en Application Web →
      adresse dans le secret GitHub `SHEET_EXPORT_URL`.
- [x] 🤖 **Bascule des adresses** sur `https://maisonrolf.com` (pages, plan du site, flux Google, retour de paiement) — fait le 11/12.
- [ ] 🤖 **Au lancement** : ouvrir le site aux moteurs de recherche (`python3 scripts/launch.py https://maisonrolf.com --apply`).

- [ ] 👤 **Activation du compte Stripe** (Kbis, pièce d'identité, IBAN), puis dans Stripe :
      - Paramètres → Informations publiques → **Conditions d'utilisation** : `https://maisonrolf.com/cgv.html`
        (la case « J'accepte les CGV » apparaît alors toute seule sur la page de paiement) ;
      - **E-mail de contact** : remplacer `maisonrolf.contact@gmail.com` par **`contact@maisonrolf.com`** (demandé par Florian le 11 déc.) ;
      - plus tard, au choix : domaine d'envoi `maisonrolf.com` (reçus envoyés à ton nom, lignes DNS dans Cloudflare).
- [x] Reçus Stripe « Paiements réussis » et « Remboursements » activés (11 déc.)

- [x] **E-mails des comptes clients** via **Brevo** (11 déc.) : domaine maisonrolf.com authentifié (DKIM, DMARC p=none,
      ajoutés automatiquement dans Cloudflare), SMTP Brevo branché dans Supabase (expéditeur `noreply@maisonrolf.com`),
      « Confirm email » réactivé. Essai : mail de confirmation reçu en 2 s, en boîte de réception.
- [ ] ⏰ **Clé SMTP Brevo « Supabase »** : expire le **11 déc. 2027** (et après **90 jours sans aucun envoi**).
      La renouveler avant : Brevo → SMTP et API → nouvelle clé → Supabase → Authentication → Emails → SMTP → Password.
      Si les mails de compte cessent d'arriver, c'est la première chose à vérifier.
- [x] Modèles des mails Supabase en français aux couleurs ROLF (11 déc.) — textes dans `docs/emails/`.
- [x] Brevo : sous-domaine de marque `em.maisonrolf.com` (liens en `r.em.maisonrolf.com`), suivi anonyme (11 déc.).
- [ ] 🟡 Mail « mot de passe oublié » : recoller `docs/emails/mot-de-passe.html` dans Supabase (lien direct vers
      Mon compte, consommé seulement au clic sur « Enregistrer » → les robots anti-spam ne l'abîment plus).
- [x] **Formulaire de contact → mail** vers contact@ (11 déc.) : fonction contact-notify + `supabase/contact-mail.sql`,
      max 20 mails/heure, « Répondre » écrit au client. Essai réel OK.
- [ ] ⏰ **Clé API Brevo « Supabase contact »** (secret Supabase `BREVO_API_KEY`) : expire le **11 déc. 2027** ou après
      **90 jours sans message de contact**. Si les mails du formulaire s'arrêtent : nouvelle clé Brevo (Restreint →
      Emails transactionnels : Tous) → Supabase → Edge Functions → Secrets → BREVO_API_KEY.
- [ ] Ménage avant lancement : commande test ROLF-261211-50B7E3 (loyalty_transactions), messages « Test » de
      contact_messages, adresses test-auto-… de newsletter.
- [ ] 🔴 **Médiateur de la consommation** (obligatoire avant de vendre à des particuliers) : adhérer à un médiateur
      de la liste officielle (economie.gouv.fr → CECMC), puis envoyer son nom et ses coordonnées pour l'article 10 des CGV.
- [ ] 🟡 Mentions légales et CGV : faire relire par un professionnel (expert-comptable, CCI ou avocat).
- [x] Supabase → URL Configuration : Site URL `https://maisonrolf.com`, Redirect URL `https://maisonrolf.com/**` (11 déc.)

## Le jour du lancement

- [x] 👤 **Éteindre l'ancienne version GitHub Pages** (fait le 11/12) (rappel demandé) : GitHub → dépôt Site-internet- →
      **Settings → Pages** → désactiver. À faire **après** la bascule des adresses ci-dessus.
- [ ] 👤 Google Search Console : ajouter `maisonrolf.com`, envoyer `https://maisonrolf.com/sitemap.xml`.
- [ ] 👤 Bing Webmaster Tools : importer depuis Search Console.
- [ ] 👤 Google Merchant Center : ajouter les flux `https://maisonrolf.com/feeds/google-fr.xml` (et de, es, it, nl, en).

## Sécurité (recommandé, 15 min)

- [ ] 👤 Double authentification (code SMS ou appli) sur Cloudflare, GitHub, Google, Supabase, Stripe.
- [ ] 👤 Cloudflare → maisonrolf.com → **DNS → Paramètres → activer DNSSEC**.
- [ ] 👤 Remettre le Google Sheet en partage « Limité » quand trendy-catalogue n'en a plus besoin
      (il contient les prix d'achat).
- [ ] 👤 Cloudflare → maisonrolf.com → **Sécurité → Règles WAF → règle personnalisée** « bloquer les robots pirates »
      (texte exact dans `docs/SECURITE.md`).

## Plus tard

- [ ] 👤 **Adresse** : si l'activité est maintenant à Val d'Anast, déclarer le transfert sur formalites.entreprises.gouv.fr
      (gratuit). Avec le nouveau Kbis, Claude met la nouvelle adresse et le nouveau RCS dans les mentions légales.

- [ ] Réseaux sociaux : créer les comptes, Claude ajoute les liens dans le pied de page.
- [ ] Boîte mail pro : `contact@maisonrolf.com` arrive aujourd'hui dans `maisonrolf.contact@gmail.com`.
      Régler « Envoyer en tant que contact@maisonrolf.com » dans ce Gmail (Claude guide).
- [ ] 5 janvier 2027 : fin de Jacques du Manoir et JDM Military (automatique). Le site passera de 11 à 9 marques :
      Claude met à jour la phrase « 11 marques ».
- [ ] 1er janvier 2027 : le stock Orus repasse automatiquement sur le fichier du fournisseur.
- [ ] Déclaration douane (Saumur) : signer et envoyer.


## Médiateur de la consommation ✅ (12 déc. 2026)
- CM2C (Centre de la Médiation de la Consommation de Conciliateurs de Justice), adhésion 3 ans payée le 12/12/2026 (48 €). Échéance : décembre 2029.
- Ajouté aux CGV art. 10 (6 langues) avec le lien www.cm2c.net.
- Mention officielle CM2C (49 rue de Ponthieu 75008 Paris, 01 89 47 00 14, litiges@cm2c.net, cm2c.net/declarer-un-litige.php) dans les CGV, 6 langues. Convention, attestation et factures : espace privé cm2c.net.
