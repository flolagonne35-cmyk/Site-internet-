-- ROLF — un mail vers contact@maisonrolf.com à chaque message du formulaire de contact.
-- À coller une seule fois dans Supabase : Dashboard → SQL Editor → New query → coller → Run.
-- (Sans danger à relancer.) La fonction contact-notify relit le message avec la clé serveur,
-- l'envoie une seule fois (notified_at) et jamais plus de 20 par heure.

-- 1) Date d'envoi du mail (vide = pas encore envoyé)
alter table public.contact_messages add column if not exists notified_at timestamptz;

-- Un visiteur ne peut pas remplir cette colonne lui-même
drop policy if exists "anyone can send a contact message" on public.contact_messages;
create policy "anyone can send a contact message"
  on public.contact_messages for insert
  to anon, authenticated
  with check (handled = false and notified_at is null);

-- 2) À chaque nouveau message, la base appelle la fonction (elle ne transmet que le numéro)
create extension if not exists pg_net;

create or replace function public.contact_message_notify()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform net.http_post(
    url := 'https://yuyfurkzeomniwynfjyj.supabase.co/functions/v1/contact-notify',
    body := jsonb_build_object('id', new.id),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return new;
exception when others then
  return new;   -- un souci d'envoi ne doit jamais empêcher d'enregistrer le message
end;
$$;

revoke all on function public.contact_message_notify() from public, anon, authenticated;

drop trigger if exists contact_message_notify on public.contact_messages;
create trigger contact_message_notify
  after insert on public.contact_messages
  for each row execute function public.contact_message_notify();
