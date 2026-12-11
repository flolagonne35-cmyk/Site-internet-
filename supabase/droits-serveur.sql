-- ROLF — droits de la clé SERVEUR (service_role), utilisée seulement par les fonctions Supabase
-- (paiement, webhook Stripe, registre). Les nouveaux projets Supabase ne les donnent plus
-- automatiquement aux tables créées dans l'éditeur SQL. Jamais utilisée par le site public.
-- Peut être relancé sans risque.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
