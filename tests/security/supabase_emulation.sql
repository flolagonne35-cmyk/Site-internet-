-- TEST ONLY — mimics what Supabase provides, so the real SQL files of supabase/ can be loaded
-- into a local Postgres (PGlite) and attacked there. Never run this on the real project.
create schema if not exists auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
-- auth.uid(): the signed-in user of the current request (set by the test with set_config)
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
-- Supabase grants every table / function / sequence of « public » to these roles by default
-- and relies on Row Level Security: the tests reproduce exactly that.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
