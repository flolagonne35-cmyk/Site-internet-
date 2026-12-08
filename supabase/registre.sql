-- ROLF — Livre de police (registre des ouvrages en or / argent, art. 537 du CGI).
-- À coller une seule fois dans Supabase : Dashboard → SQL Editor → New query → coller → Run.
--
-- Une ligne = un bijou. La partie « sortie » (vente) est remplie automatiquement par la
-- fonction stripe-webhook à chaque commande payée contenant un bijou Jackie (or) ou Orus (argent).
-- La partie « entrée » (fournisseur, facture, date de réception, poinçon) se complète sur la
-- page privée registre.html.
--
-- Sécurité : RLS activé et AUCUNE policy → la table est invisible avec la clé publique du site.
-- Seules les fonctions serveur (clé service_role, jamais dans le navigateur) y accèdent.
-- Pas de suppression possible depuis la page : un registre ne s'efface pas, on annote.

create table if not exists public.livre_police (
  id               bigint generated always as identity primary key,
  created_at       timestamptz not null default now(),
  source           text not null default 'site',       -- 'site' (automatique) ou 'manuel'

  -- ENTRÉE (achat / réception)
  date_reception   date,
  fournisseur      text,
  adresse_fournisseur text,
  facture_achat    text,
  ref              text not null,
  marque           text,
  designation      text,
  taille           text,
  metal            text,                                -- 'Or' | 'Argent' | 'Platine'
  titre            integer,                             -- 585, 750, 925…
  poids_g          numeric(8,2),
  poincon          text,

  -- SORTIE (vente / livraison)
  date_vente       date,
  client_nom       text,
  client_adresse   text,
  commande         text,                                -- n° de commande (session Stripe)
  prix_vente       numeric(10,2),
  mode_sortie      text,
  remarques        text,

  -- identifiant technique pour ne jamais créer deux fois la même ligne
  stripe_session   text,
  unite            integer not null default 1,
  constraint livre_police_unique_vente unique (stripe_session, ref, taille, unite)
);

alter table public.livre_police enable row level security;
revoke all on public.livre_police from anon, authenticated;
