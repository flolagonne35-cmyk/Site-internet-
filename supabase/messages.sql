-- ROLF — messages du formulaire de contact et inscriptions à la newsletter.
-- À coller une seule fois dans Supabase : Dashboard → SQL Editor → New query → coller → Run.
-- Les visiteurs peuvent seulement AJOUTER une ligne (jamais lire, modifier ou supprimer) :
-- toi seul les vois, dans Dashboard → Table Editor → contact_messages / newsletter.

-- ============================================================
-- MESSAGES DU FORMULAIRE DE CONTACT
-- ============================================================
create table if not exists public.contact_messages (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  first_name text not null check (char_length(first_name) between 1 and 100),
  last_name  text not null check (char_length(last_name) between 1 and 100),
  email      text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  subject    text check (char_length(subject) <= 200),
  message    text not null check (char_length(message) between 2 and 5000),
  lang       text check (char_length(lang) <= 5),
  page       text check (char_length(page) <= 300),
  handled    boolean not null default false   -- à cocher quand tu as répondu
);

alter table public.contact_messages enable row level security;

drop policy if exists "anyone can send a contact message" on public.contact_messages;
create policy "anyone can send a contact message"
  on public.contact_messages for insert
  to anon, authenticated
  with check (handled = false);

-- ============================================================
-- INSCRIPTIONS NEWSLETTER (une adresse = une ligne)
-- ============================================================
create table if not exists public.newsletter (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  email text not null unique check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  lang  text check (char_length(lang) <= 5),
  unsubscribed boolean not null default false
);

alter table public.newsletter enable row level security;

drop policy if exists "anyone can subscribe" on public.newsletter;
create policy "anyone can subscribe"
  on public.newsletter for insert
  to anon, authenticated
  with check (unsubscribed = false);

-- ============================================================
-- CODE DE BIENVENUE -10 % (un code par inscrit, utilisable une seule fois)
-- ============================================================
-- Chaque adresse inscrite reçoit son propre code ROLF10-XXXXXX. Le paiement (create-checkout)
-- le vérifie, Stripe le limite à une seule utilisation, et le webhook note la date d'utilisation.
alter table public.newsletter add column if not exists code text unique;
alter table public.newsletter add column if not exists code_used_at timestamptz;
alter table public.newsletter add column if not exists code_order text;

-- Inscription depuis le site : ajoute l'adresse si elle est nouvelle et renvoie son code.
-- « security definer » : le visiteur n'a toujours aucun droit de lecture sur la table.
create or replace function public.subscribe_newsletter(p_email text, p_lang text default 'fr')
returns json
language plpgsql
security definer set search_path = public
as $$
declare
  e text := lower(trim(p_email));
  c text;
  used timestamptz;
  created boolean := false;
begin
  if e !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(e) > 200 then
    raise exception 'invalid email';
  end if;
  insert into newsletter (email, lang) values (e, left(coalesce(p_lang, 'fr'), 5))
    on conflict (email) do nothing;
  created := found;
  select code, code_used_at into c, used from newsletter where email = e;
  if c is null then
    loop
      c := 'ROLF10-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
      begin
        update newsletter set code = c where email = e;
        exit;
      exception when unique_violation then
        -- code déjà pris (très improbable) : on en tire un autre
      end;
    end loop;
  end if;
  return json_build_object('code', c, 'used', used is not null, 'new', created);
end;
$$;

revoke all on function public.subscribe_newsletter(text, text) from public;
grant execute on function public.subscribe_newsletter(text, text) to anon, authenticated;
