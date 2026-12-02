-- Unsubscribe for the stay-in-touch list: every row carries its own private
-- link token; lichen.health/unsubscribe/?t=<token> takes that person off in
-- one tap (and can put them back). Additive. Applied by hand in the SQL editor.

alter table public.stay_in_touch
  add column if not exists unsub_token uuid not null default gen_random_uuid(),
  add column if not exists unsubscribed_at timestamptz;

create unique index if not exists stay_in_touch_unsub_token_uidx on public.stay_in_touch (unsub_token);

-- The token IS the authorization. Returns the masked address so the page can
-- say who was unsubscribed, or null when the link doesn't match anyone.
create or replace function public.stay_in_touch_unsubscribe(p_token uuid, p_resubscribe boolean default false)
returns text
language plpgsql
security definer
set search_path = public
as $situ$
declare v_email text;
begin
  update public.stay_in_touch
     set status = case when status = 'joined' then status
                       when p_resubscribe then 'subscribed'
                       else 'unsubscribed' end,
         unsubscribed_at = case when p_resubscribe then null else coalesce(unsubscribed_at, now()) end,
         updated_at = now()
   where unsub_token = p_token
  returning email into v_email;
  if v_email is null then return null; end if;
  return left(v_email, 1) || '•••' || substr(v_email, position('@' in v_email));
end;
$situ$;

revoke all on function public.stay_in_touch_unsubscribe(uuid, boolean) from public;
grant execute on function public.stay_in_touch_unsubscribe(uuid, boolean) to anon, authenticated;
