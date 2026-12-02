-- Stay in touch: people who want to hear from Lichen but haven't joined yet.
-- Replaces the marketing footer's dead Subscribe box (it used to bounce to
-- /get-involved and keep nothing) and holds the HubSpot import.
-- Additive. Applied by hand in the SQL editor (never `supabase db push`).

create table if not exists public.stay_in_touch (
  id           uuid primary key default gen_random_uuid(),
  email        text not null,
  name         text,
  source       text not null default 'footer',   -- footer | hubspot | <page>
  hubspot_id   text,
  status       text not null default 'subscribed'
               check (status in ('subscribed','unsubscribed','joined')),
  invited_at   timestamptz,                       -- when an alpha invite went out
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint stay_in_touch_email_shape check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  constraint stay_in_touch_name_len check (name is null or length(name) <= 120)
);

create unique index if not exists stay_in_touch_email_uidx on public.stay_in_touch (lower(email));

alter table public.stay_in_touch enable row level security;

drop policy if exists "stay_in_touch: admins read" on public.stay_in_touch;
create policy "stay_in_touch: admins read" on public.stay_in_touch
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));

drop policy if exists "stay_in_touch: admins write" on public.stay_in_touch;
create policy "stay_in_touch: admins write" on public.stay_in_touch
  for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));

revoke all on public.stay_in_touch from anon;

-- The one public door. Answers the same way whether the address was new,
-- already on the list, or already a member — it never reveals which.
create or replace function public.stay_in_touch_subscribe(p_email text, p_source text default 'footer')
returns boolean
language plpgsql
security definer
set search_path = public
as $sit$
declare
  v_email  text := lower(btrim(coalesce(p_email, '')));
  v_source text := left(coalesce(nullif(btrim(p_source), ''), 'footer'), 40);
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'That doesn''t look like an email address.';
  end if;
  -- a light global brake against a script flooding the list
  if (select count(*) from public.stay_in_touch where created_at > now() - interval '1 minute') > 30 then
    return true;
  end if;
  insert into public.stay_in_touch (email, source)
  values (v_email, v_source)
  on conflict (lower(email)) do update
    set status = case when public.stay_in_touch.status = 'unsubscribed' then 'subscribed'
                      else public.stay_in_touch.status end,
        updated_at = now();
  return true;
end;
$sit$;

revoke all on function public.stay_in_touch_subscribe(text, text) from public;
grant execute on function public.stay_in_touch_subscribe(text, text) to anon, authenticated;

-- Marks anyone on the list who has since become a member, so the alpha
-- invite only goes to people still outside. Admin only.
create or replace function public.stay_in_touch_mark_joined()
returns integer
language plpgsql
security definer
set search_path = public
as $sitj$
declare v_n integer;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then
    raise exception 'Admins only.';
  end if;
  update public.stay_in_touch s set status = 'joined', updated_at = now()
   where s.status <> 'joined'
     and exists (select 1 from auth.users u where lower(u.email) = lower(s.email));
  get diagnostics v_n = row_count;
  return v_n;
end;
$sitj$;

revoke all on function public.stay_in_touch_mark_joined() from public, anon;
grant execute on function public.stay_in_touch_mark_joined() to authenticated;
