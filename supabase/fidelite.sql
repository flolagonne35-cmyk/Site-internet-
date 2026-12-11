-- ROLF — fidélité et parrainage (à lancer APRÈS schema-comptes.sql et droits.sql). Peut être relancé sans risque.
--
-- Barème (gardé identique dans create-checkout, stripe-webhook et la page Mon compte) :
--   * 1 point par euro payé pour les articles (hors livraison), crédité au paiement confirmé ;
--   * 100 points = 5 € de réduction, utilisables par tranche de 100 au moment du paiement ;
--   * parrainage : le filleul (compte client, 1re commande, 80 € minimum) a 10 € de réduction,
--     le parrain reçoit 200 points (= 10 €) quand la commande du filleul est payée.
-- Personne ne peut s'attribuer des points depuis le site : seules les fonctions serveur
-- (clé service_role) écrivent dans loyalty_transactions.

-- Une commande ne crédite / ne débite qu'une fois (Stripe peut renvoyer le même événement)
alter table public.loyalty_transactions add column if not exists order_id text;
create unique index if not exists loyalty_once_per_order
  on public.loyalty_transactions (user_id, reason, order_id);

-- Un code de parrainage par client : PARRAIN-XXXXXX
create table if not exists public.referral_codes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  code text not null unique check (code ~ '^PARRAIN-[A-Z0-9]{6}$'),
  created_at timestamptz not null default now()
);
alter table public.referral_codes enable row level security;
revoke all on public.referral_codes from anon, authenticated;

-- Chaque parrainage utilisé (un filleul ne peut être parrainé qu'une fois)
create table if not exists public.referral_uses (
  order_id text primary key,
  code text not null,
  referrer uuid not null references public.profiles (id) on delete cascade,
  buyer uuid not null unique references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.referral_uses enable row level security;
revoke all on public.referral_uses from anon, authenticated;

-- Le client connecté lit (ou reçoit) son propre code ; il ne voit jamais celui des autres.
create or replace function public.my_referral_code()
returns text
language plpgsql
security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  c text;
begin
  if uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  insert into profiles (id, display_name) values (uid, 'Client ROLF') on conflict (id) do nothing;
  select code into c from referral_codes where user_id = uid;
  while c is null loop
    begin
      insert into referral_codes (user_id, code)
        values (uid, 'PARRAIN-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)))
        on conflict (user_id) do nothing;
    exception when unique_violation then
      -- code déjà pris par un autre client (très improbable) : on en tire un autre
    end;
    select code into c from referral_codes where user_id = uid;
  end loop;
  return c;
end;
$$;
revoke all on function public.my_referral_code() from public, anon;
grant execute on function public.my_referral_code() to authenticated;
