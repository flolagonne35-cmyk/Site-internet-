-- ROLF — renforcement de la sécurité de la base (à coller UNE fois, APRÈS schema.sql, messages.sql
-- et registre.sql : Dashboard → SQL Editor → New query → coller → Run). Peut être relancé sans risque.
-- Chaque protection est prouvée par tests/security/db_attacks.mjs sur une copie locale de la base.
--
-- Les compteurs anti-abus ne créent AUCUNE écriture en plus pour un visiteur : ils comptent les
-- lignes déjà enregistrées (messages, inscriptions, avis). Seuls les essais ratés de mot de passe
-- du registre sont notés, et ils sont plafonnés (les adresses bloquées ne sont plus notées).

-- ============================================================
-- Adresse de l'appelant, jamais stockée en clair (empreinte)
-- ============================================================
-- cf-connecting-ip est posé par Cloudflare devant Supabase : un visiteur ne peut pas le falsifier.
create or replace function public.rolf_ip_hash() returns text
language sql stable set search_path = public as $$
  select md5('rolf:' || coalesce(nullif(split_part(coalesce(
    (nullif(current_setting('request.headers', true), '')::json) ->> 'cf-connecting-ip', ''), ',', 1), ''), 'inconnue'))
$$;

-- Texte venu de l'extérieur : < > ` remplacés (jamais de balise cachée dans la base)
create or replace function public.rolf_clean(t text) returns text
language sql immutable as $$
  select replace(replace(replace(t, '<', '‹'), '>', '›'), '`', 'ʼ')
$$;

-- ============================================================
-- 1. CODES PROMO : plus lisibles depuis le site
-- ============================================================
-- Le site n'en a pas besoin (les codes de bienvenue sont vérifiés côté serveur).
drop policy if exists "promo codes are publicly readable" on public.promo_codes;

-- ============================================================
-- 2. COMPTES CLIENTS : on ne voit que son propre nom, et le prénom des auteurs d'avis
-- ============================================================
drop policy if exists "profiles are publicly readable" on public.profiles;
drop policy if exists "profiles: own or review author" on public.profiles;
create policy "profiles: own or review author"
  on public.profiles for select
  using (auth.uid() = id or exists (select 1 from public.reviews r where r.user_id = profiles.id));

-- ============================================================
-- 3. FORMULAIRE DE CONTACT : nettoyé et limité
-- ============================================================
-- 5 messages par adresse en 10 min, 100 sur tout le site en 10 min.
alter table public.contact_messages add column if not exists ip_hash text;

create or replace function public.rolf_contact_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare ip text := public.rolf_ip_hash();
begin
  if (select count(*) from contact_messages where created_at > now() - interval '10 minutes') >= 100 then
    raise exception 'Trop de messages en ce moment, réessayez plus tard.' using errcode = 'P0001';
  end if;
  if (select count(*) from contact_messages where ip_hash = ip and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Trop de messages, réessayez dans quelques minutes.' using errcode = 'P0001';
  end if;
  new.ip_hash := ip;
  new.handled := false;
  new.first_name := public.rolf_clean(new.first_name);
  new.last_name := public.rolf_clean(new.last_name);
  new.email := public.rolf_clean(new.email);
  new.subject := public.rolf_clean(new.subject);
  new.message := public.rolf_clean(new.message);
  new.lang := public.rolf_clean(new.lang);
  new.page := public.rolf_clean(new.page);
  return new;
end;
$$;
drop trigger if exists rolf_contact_guard on public.contact_messages;
create trigger rolf_contact_guard before insert on public.contact_messages
  for each row execute function public.rolf_contact_guard();

-- ============================================================
-- 4. NEWSLETTER : le code -10 % n'est montré qu'à la NOUVELLE inscription
-- ============================================================
-- Avant : taper l'e-mail de quelqu'un d'autre renvoyait son code (vol possible).
-- 10 nouvelles inscriptions par adresse en 10 min, 200 sur tout le site.
alter table public.newsletter add column if not exists ip_hash text;

create or replace function public.subscribe_newsletter(p_email text, p_lang text default 'fr')
returns json
language plpgsql
security definer set search_path = public
as $$
declare
  e text := lower(trim(p_email));
  ip text := public.rolf_ip_hash();
  c text;
begin
  if e !~* '^[^@\s<>"''`]+@[^@\s<>"''`]+\.[^@\s<>"''`]+$' or char_length(e) > 200 then
    raise exception 'invalid email';
  end if;
  if exists (select 1 from newsletter where email = e) then
    -- déjà inscrit : on ne renvoie jamais le code (il a été montré à l'inscription)
    return json_build_object('code', null, 'used', false, 'new', false);
  end if;
  if (select count(*) from newsletter where created_at > now() - interval '10 minutes') >= 200
     or (select count(*) from newsletter where ip_hash = ip and created_at > now() - interval '10 minutes') >= 10 then
    raise exception 'Trop d''inscriptions, réessayez plus tard.' using errcode = 'P0001';
  end if;
  loop
    c := 'ROLF10-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    begin
      insert into newsletter (email, lang, code, ip_hash) values (e, left(public.rolf_clean(coalesce(p_lang, 'fr')), 5), c, ip)
        on conflict (email) do nothing;
      exit;
    exception when unique_violation then
      -- code déjà pris (très improbable) : on en tire un autre
    end;
  end loop;
  if not found then  -- inscrite à l'instant par une autre demande
    return json_build_object('code', null, 'used', false, 'new', false);
  end if;
  return json_build_object('code', c, 'used', false, 'new', true);
end;
$$;
revoke all on function public.subscribe_newsletter(text, text) from public;
grant execute on function public.subscribe_newsletter(text, text) to anon, authenticated;

-- ============================================================
-- 5. AVIS : un seul par produit et par client, 5 par jour au plus, texte nettoyé
-- ============================================================
create unique index if not exists reviews_one_per_product on public.reviews (user_id, product_ref);

create or replace function public.rolf_review_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from reviews where user_id = new.user_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Vous avez déjà publié plusieurs avis aujourd''hui, merci !' using errcode = 'P0001';
  end if;
  new.body := public.rolf_clean(new.body);
  new.product_ref := public.rolf_clean(new.product_ref);
  return new;
end;
$$;
drop trigger if exists rolf_review_guard on public.reviews;
create trigger rolf_review_guard before insert or update on public.reviews
  for each row execute function public.rolf_review_guard();

-- ============================================================
-- 6. REGISTRE (livre de police) : verrou anti-devinette du mot de passe
-- ============================================================
-- Utilisé uniquement par la fonction serveur « registre » (clé service_role).
--  - 10 essais faux d'une même adresse en 15 min → adresse bloquée 15 min ;
--  - 20 essais faux sur tout le site en 15 min → alerte 1 h ;
--  - 50 essais faux en 24 h → alerte 24 h (7 jours si une alerte 24 h a déjà eu lieu dans les 7 jours) ;
--  - pendant une alerte, seuls les appareils déjà connus (jeton signé) peuvent se connecter ;
--  - un appareil connu n'est jamais bloqué à cause de son adresse.
create table if not exists public.security_attempts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  ip_hash text not null
);
create index if not exists security_attempts_at on public.security_attempts (at);
create table if not exists public.security_alerts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  until timestamptz not null,
  level text not null
);
alter table public.security_attempts enable row level security;
alter table public.security_alerts enable row level security;
revoke all on public.security_attempts, public.security_alerts from anon, authenticated;

create or replace function public.registre_gate(p_ip text, p_known_device boolean)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_known_device then return true; end if;
  if exists (select 1 from security_alerts where until > now()) then return false; end if;
  return (select count(*) from security_attempts
          where ip_hash = md5('rolf:' || p_ip) and at > now() - interval '15 minutes') < 10;
end;
$$;

create or replace function public.registre_fail(p_ip text)
returns void
language plpgsql security definer set search_path = public as $$
declare n15 int; n24 int;
begin
  insert into security_attempts (ip_hash) values (md5('rolf:' || p_ip));
  delete from security_attempts where at < now() - interval '8 days';
  select count(*) into n15 from security_attempts where at > now() - interval '15 minutes';
  select count(*) into n24 from security_attempts where at > now() - interval '24 hours';
  if n24 >= 50 and not exists (select 1 from security_alerts where level = 'jour' and until > now()) then
    insert into security_alerts (until, level) values (
      now() + case when exists (select 1 from security_alerts where level = 'jour' and at > now() - interval '7 days')
                   then interval '7 days' else interval '24 hours' end, 'jour');
  elsif n15 >= 20 and not exists (select 1 from security_alerts where until > now()) then
    insert into security_alerts (until, level) values (now() + interval '1 hour', 'heure');
  end if;
end;
$$;

revoke all on function public.registre_gate(text, boolean) from public, anon, authenticated;
revoke all on function public.registre_fail(text) from public, anon, authenticated;
grant execute on function public.registre_gate(text, boolean) to service_role;
grant execute on function public.registre_fail(text) to service_role;
