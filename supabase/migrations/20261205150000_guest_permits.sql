-- GUEST PERMITS — ONE SHARED COUNTER (founder 2026-12-04; docs/BUSINESS.md →
-- Revenue, CLAUDE.md "GUEST PERMITS — 3 PER UTILITY, THEN JOIN"). A guest with
-- no account gets 3 free permits per utility — courses, events, bookings,
-- listing purchases — counted by the email or phone the guest door collects.
-- Permits cover RECEIVING only. Bookings with the SAME provider are exempt
-- (a practitioner's repeat clients never count down). During alpha the
-- counter COUNTS but never blocks (platform_settings.guest_permits_enforce,
-- default false). Built by the Courses agent for the course guest door; the
-- other guest doors (/e/ /b/ /p/) call the same function — never a copy.

create table if not exists public.guest_permits (
  id uuid primary key default gen_random_uuid(),
  utility text not null check (utility in ('courses', 'events', 'bookings', 'purchases')),
  contact_key text not null check (length(contact_key) between 4 and 254),
  subject_type text not null,
  subject_id uuid not null,
  provider_id uuid,
  created_at timestamptz not null default now(),
  unique (utility, contact_key, subject_id)
);
create index if not exists guest_permits_who on public.guest_permits (utility, contact_key);
alter table public.guest_permits enable row level security;
-- No policies: only the SECURITY DEFINER functions below touch it.
revoke all on public.guest_permits from anon, authenticated;

-- One key per person: a lower-cased email, or the last 10 digits of a phone.
create or replace function public._guest_contact_key(p_contact text)
returns text language sql immutable as $f$
  select case
    when p_contact ~ '@' then lower(trim(p_contact))
    when length(regexp_replace(coalesce(p_contact, ''), '\D', '', 'g')) >= 7
      then right(regexp_replace(p_contact, '\D', '', 'g'), 10)
  end;
$f$;

create or replace function public._guest_permits_enforced()
returns boolean language sql stable security definer set search_path = public as $f$
  select coalesce((select (value)::text = 'true' from platform_settings where key = 'guest_permits_enforce'), false);
$f$;

-- Read: how many this person has used, of 3. For guest pages.
create or replace function public.guest_permit_status(p_utility text, p_contact text)
returns jsonb language sql stable security definer set search_path = public as $f$
  select jsonb_build_object(
    'used', (select count(*) from guest_permits g
              where g.utility = p_utility and g.contact_key = public._guest_contact_key(p_contact)),
    'of', 3,
    'enforce', public._guest_permits_enforced());
$f$;
revoke all on function public.guest_permit_status(text, text) from public;
grant execute on function public.guest_permit_status(text, text) to anon, authenticated;

-- Use one. Re-using the same subject never counts twice. Bookings only: a
-- contact who already has a confirmed or completed booking (or a permit row)
-- with that provider is a repeat client and is EXEMPT — nothing is inserted.
-- A contact that is neither a clean email nor 7+ digits returns {nth:null}
-- and the calling door decides. Returns {nth, of, over, enforce, repeat,
-- exempt}; it never raises — the CALLER decides whether "over" blocks (only
-- when enforce is true).
create or replace function public.use_guest_permit(p_utility text, p_contact text, p_subject_type text,
                                                   p_subject uuid, p_provider uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_key text; v_n int; v_had boolean; v_enf boolean := public._guest_permits_enforced();
begin
  v_key := public._guest_contact_key(p_contact);
  if v_key is null or p_subject is null then
    return jsonb_build_object('nth', null, 'of', 3, 'over', false, 'enforce', v_enf, 'repeat', false, 'exempt', false);
  end if;
  select exists (select 1 from guest_permits where utility = p_utility and contact_key = v_key and subject_id = p_subject) into v_had;
  if not v_had and p_utility = 'bookings' and p_provider is not null and (
       exists (select 1 from guest_permits where utility = 'bookings' and contact_key = v_key and provider_id = p_provider)
    or exists (select 1 from bookings b where b.provider_id = p_provider and b.status in ('confirmed', 'completed')
                 and public._guest_contact_key(coalesce(case when v_key ~ '@' then b.guest_email end, b.guest_phone)) = v_key)) then
    select count(*) into v_n from guest_permits where utility = p_utility and contact_key = v_key;
    return jsonb_build_object('nth', v_n, 'of', 3, 'over', v_n > 3, 'enforce', v_enf, 'repeat', true, 'exempt', true);
  end if;
  if not v_had then
    insert into guest_permits (utility, contact_key, subject_type, subject_id, provider_id)
    values (p_utility, v_key, p_subject_type, p_subject, p_provider) on conflict do nothing;
  end if;
  select count(*) into v_n from guest_permits where utility = p_utility and contact_key = v_key;
  return jsonb_build_object('nth', v_n, 'of', 3, 'over', v_n > 3, 'enforce', v_enf, 'repeat', v_had, 'exempt', false);
end $f$;
revoke all on function public.use_guest_permit(text, text, text, uuid, uuid) from public, anon, authenticated;
