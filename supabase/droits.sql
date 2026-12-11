-- ROLF — droits de base des visiteurs (anon) et des clients connectés (authenticated).
-- Les nouveaux projets Supabase ne donnent plus ces droits automatiquement : sans eux, même
-- avec les règles RLS, le site reçoit « permission denied » (vu le 11 déc. 2026 sur le formulaire).
-- Seulement le strict nécessaire ; les règles RLS de schema-comptes.sql / messages.sql s'appliquent en plus.
-- Peut être relancé sans risque.
grant usage on schema public to anon, authenticated;
grant insert on public.contact_messages to anon, authenticated;          -- envoyer un message (jamais le relire)
grant select on public.reviews, public.profiles to anon, authenticated;  -- afficher les avis et le prénom de l'auteur
grant insert, update, delete on public.reviews to authenticated;          -- ses propres avis (RLS : auth.uid() = user_id)
grant update on public.profiles to authenticated;                         -- son propre nom (RLS)
grant select on public.loyalty_transactions, public.loyalty_balances to authenticated;  -- ses propres points (RLS)
-- newsletter : aucune écriture directe, tout passe par la fonction subscribe_newsletter (déjà autorisée)
