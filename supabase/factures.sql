-- ROLF — factures (à lancer APRÈS schema-comptes.sql). Peut être relancé sans risque.
--
-- Chaque commande payée reçoit une facture numérotée F-AAAA-NNNN : numéros qui se suivent sans trou,
-- repartant à 0001 chaque année (obligation légale). Le numéro est donné par le webhook Stripe
-- (clé service_role) au moment du paiement ; un même paiement garde toujours le même numéro.
-- Le contenu de la facture est figé à ce moment-là (colonne donnees) : il ne change plus jamais.
-- Le client la télécharge par un lien qui contient un jeton secret (e-mail « Merci pour votre
-- commande » ou page Mon compte). Personne ne peut lire, écrire ou effacer une facture depuis le site.

create table if not exists public.factures (
  numero text primary key check (numero ~ '^F-[0-9]{4}-[0-9]{4,}$'),
  annee int not null,
  rang int not null check (rang > 0),
  stripe_session text not null unique,
  commande text not null,
  user_id uuid references public.profiles (id) on delete set null,
  jeton uuid not null default gen_random_uuid() unique,
  donnees jsonb not null,
  created_at timestamptz not null default now(),
  unique (annee, rang)
);
alter table public.factures enable row level security;
revoke all on public.factures from anon, authenticated;

-- Donne le numéro suivant (ou celui déjà donné à ce paiement). Le verrou empêche 2 paiements
-- simultanés de prendre le même numéro ; un échec annule tout, sans laisser de trou.
create or replace function public.attribuer_facture(p_session text, p_commande text, p_user uuid, p_donnees jsonb)
returns table (numero text, jeton uuid)
language plpgsql
security definer set search_path = public
as $$
#variable_conflict use_column
declare
  y int := extract(year from (now() at time zone 'Europe/Paris'))::int;
  r int;
  u uuid;
begin
  if coalesce(p_session, '') !~ '^cs_[A-Za-z0-9_]{1,250}$' then raise exception 'session invalide'; end if;
  if p_donnees is null or jsonb_typeof(p_donnees) <> 'object' then raise exception 'donnees invalides'; end if;
  lock table public.factures in share row exclusive mode;
  return query select f.numero, f.jeton from public.factures f where f.stripe_session = p_session;
  if found then return; end if;
  select p.id into u from public.profiles p where p.id = p_user;   -- compte inconnu : facture sans compte
  select coalesce(max(f.rang), 0) + 1 into r from public.factures f where f.annee = y;
  return query
    insert into public.factures (numero, annee, rang, stripe_session, commande, user_id, donnees)
    values (format('F-%s-%s', y, lpad(r::text, 4, '0')), y, r, p_session, left(coalesce(p_commande, ''), 40), u, p_donnees)
    returning factures.numero, factures.jeton;
end;
$$;
revoke all on function public.attribuer_facture(text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.attribuer_facture(text, text, uuid, jsonb) to service_role;

-- Le client connecté voit les liens de SES factures (Mon compte → Mes commandes), jamais celles des autres.
create or replace function public.mes_factures()
returns table (commande text, numero text, jeton uuid)
language sql
stable
security definer set search_path = public
as $$
  select f.commande, f.numero, f.jeton from public.factures f
  where auth.uid() is not null and f.user_id = auth.uid()
  order by f.created_at desc limit 200;
$$;
revoke all on function public.mes_factures() from public, anon, authenticated;
grant execute on function public.mes_factures() to authenticated;
