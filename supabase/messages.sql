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
