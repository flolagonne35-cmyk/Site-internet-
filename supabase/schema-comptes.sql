-- ROLF — base des comptes clients (profils, avis, points, codes promo), version qu'on peut relancer sans risque.
-- Lancée dans Supabase le 11 déc. 2026, avant securite.sql. Testée sur copie locale (PGlite).
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "users can update their own profile" on public.profiles;
create policy "users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', 'Client ROLF'))
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
insert into public.profiles (id, display_name)
  select id, coalesce(raw_user_meta_data ->> 'display_name', 'Client ROLF') from auth.users
  on conflict (id) do nothing;

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  product_ref text not null,
  rating smallint not null check (rating between 1 and 5),
  body text not null check (char_length(body) between 10 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists reviews_product_ref_idx on public.reviews (product_ref);
alter table public.reviews enable row level security;
drop policy if exists "reviews are publicly readable" on public.reviews;
create policy "reviews are publicly readable" on public.reviews for select using (true);
drop policy if exists "users can post their own reviews" on public.reviews;
create policy "users can post their own reviews" on public.reviews for insert with check (auth.uid() = user_id);
drop policy if exists "users can edit their own reviews" on public.reviews;
create policy "users can edit their own reviews" on public.reviews for update using (auth.uid() = user_id);
drop policy if exists "users can delete their own reviews" on public.reviews;
create policy "users can delete their own reviews" on public.reviews for delete using (auth.uid() = user_id);

create table if not exists public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  points integer not null,
  reason text not null,
  created_at timestamptz not null default now()
);
alter table public.loyalty_transactions enable row level security;
drop policy if exists "users can read their own loyalty history" on public.loyalty_transactions;
create policy "users can read their own loyalty history"
  on public.loyalty_transactions for select using (auth.uid() = user_id);
create or replace view public.loyalty_balances
with (security_invoker = true) as
  select user_id, coalesce(sum(points), 0) as balance
  from public.loyalty_transactions
  group by user_id;

create table if not exists public.promo_codes (
  code text primary key,
  discount_percent numeric(5,2),
  discount_amount numeric(10,2),
  active boolean not null default true,
  expires_at timestamptz,
  min_cart_total numeric(10,2),
  created_at timestamptz not null default now(),
  constraint one_discount_type check (
    (discount_percent is not null and discount_amount is null) or
    (discount_percent is null and discount_amount is not null)
  )
);
alter table public.promo_codes enable row level security;
