-- GUEST LOGIN (founder 2026-12-05: "their guest login can be translated into
-- their permanent login if they decide to join… we will delete all of that
-- guest login information after they have done their free trial… and
-- decided not to join… don't gate anything to joining for the 3 free
-- trials"; shape proposed by the Courses agent, blessed by the founder).
--
-- A guest is a real, passwordless auth user (an emailed sign-in link, made
-- by the guest-signin edge function from a guest token the person already
-- holds) with profiles.is_guest = true: not findable, not onboarded, no
-- member-only content, and the app keeps them on their own trials. Being
-- invited (claiming an invite) turns the SAME account into a member. Guests
-- who go quiet are deleted. Event, booking and purchase guests who join get
-- their invitations and bookings carried into their account.
-- Before: archive/2026-12-05-guest-login-before.json.

alter table public.profiles add column if not exists is_guest boolean not null default false;
grant select (is_guest) on public.profiles to authenticated;

create or replace function public.is_guest(p uuid) returns boolean
language sql stable security definer set search_path = public as $func$
  select coalesce((select is_guest from public.profiles where id = p), false);
$func$;
grant execute on function public.is_guest(uuid) to authenticated, service_role;

-- Only the server moves someone in or out of guest status.
create or replace function public.guard_is_guest() returns trigger
language plpgsql security definer set search_path = public as $func$
begin
  if new.is_guest is distinct from old.is_guest
     and auth.uid() is not null
     and coalesce(current_setting('lichen.guest_flip', true), '') <> '1' then
    new.is_guest := old.is_guest;
  end if;
  return new;
end $func$;
drop trigger if exists profiles_guard_is_guest on public.profiles;
create trigger profiles_guard_is_guest before update of is_guest on public.profiles
  for each row execute function public.guard_is_guest();

-- Make a freshly created auth user a guest — unless an invitation already
-- claimed them (an invited person is a member from the first moment).
create or replace function public._mark_guest_profile(p_id uuid, p_name text) returns boolean
language plpgsql security definer set search_path = public as $func$
begin
  if exists (select 1 from public.invite_tokens where claimed_by = p_id) then return false; end if;
  update public.profiles
     set is_guest = true, findable = false, onboarded = false,
         full_name = case when coalesce(full_name, '') = '' then left(coalesce(p_name, ''), 120) else full_name end
   where id = p_id;
  return true;
end $func$;
revoke all on function public._mark_guest_profile(uuid, text) from public, anon, authenticated;

-- Claiming an invitation makes a guest a member (same login, now permanent).
create or replace function public.guest_becomes_member() returns trigger
language plpgsql security definer set search_path = public as $func$
begin
  perform set_config('lichen.guest_flip', '1', true);
  update public.profiles set is_guest = false, findable = true where id = new.claimed_by and is_guest;
  perform set_config('lichen.guest_flip', '', true);
  return new;
end $func$;
drop trigger if exists on_invite_claimed_guest on public.invite_tokens;
create trigger on_invite_claimed_guest after update on public.invite_tokens
  for each row when (old.claimed_by is null and new.claimed_by is not null)
  execute function public.guest_becomes_member();

-- Guests see only what a visitor could, plus people they share a course,
-- room or event with: no browsing of findable members.
create or replace function public.can_see_profile(p_target uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select
    p_target = auth.uid()
    or (coalesce((select p.findable from public.profiles p where p.id = p_target), true)
        and not public.is_guest(auth.uid()))
    or exists (
      select 1 from public.space_members a
      join public.space_members b on b.space_id = a.space_id
      where a.profile_id = p_target and b.profile_id = auth.uid()
    )
    or exists (
      select 1 from public.mycelium m
      where m.target_type = 'profile'
        and ((m.truster_id = auth.uid() and m.target_id = p_target)
          or (m.truster_id = p_target and m.target_id = auth.uid()))
    )
    or exists (
      select 1 from public.guardians g
      where (g.minor_id = p_target and g.guardian_id = auth.uid())
         or (g.guardian_id = p_target and g.minor_id = auth.uid())
    )
    or exists (
      select 1 from public.care_team_members c
      where (c.patient_id = p_target and c.caregiver_id = auth.uid())
         or (c.caregiver_id = p_target and c.patient_id = auth.uid())
    )
    or exists (
      select 1 from public.chat_members a
      join public.chat_members b on b.chat_id = a.chat_id
      where a.profile_id = p_target and b.profile_id = auth.uid()
    )
    or exists (
      select 1 from public.posts po
      where po.author_id = p_target and po.visibility = 'public'
    );
$function$;

-- Members-only posts ('lichen' visibility) stay members-only; guests can't post.
drop policy if exists "posts: read" on public.posts;
create policy "posts: read" on public.posts for select to authenticated using (
  ((author_space_id is null) or space_alive(author_space_id)) and (
    (is_public and (visibility = 'public' or not public.is_guest(auth.uid())))
    or (author_id = auth.uid())
    or (to_mycelium and exists (select 1 from mycelium my where my.truster_id = auth.uid()
          and ((my.target_type = 'profile' and my.target_id = posts.author_id)
            or (my.target_type = 'space' and my.target_id = posts.author_space_id))))
    or exists (select 1 from space_members m where m.profile_id = auth.uid() and m.space_id = any (posts.audience_space_ids))
    or ((linked_event_id is not null) and is_event_attendee(linked_event_id, auth.uid()))
    or (auth.uid() = any (audience_profile_ids))
  )
);
drop policy if exists "posts: insert own" on public.posts;
create policy "posts: insert own" on public.posts for insert to authenticated with check (
  not public.is_guest(auth.uid())
  and ((author_id = auth.uid()) or is_entity_steward(author_id, auth.uid()))
  and (is_public or to_mycelium or (cardinality(audience_space_ids) > 0)
       or ((linked_event_id is not null) and is_event_creator(linked_event_id, auth.uid()))
       or (cardinality(audience_profile_ids) > 0))
  and not exists (select 1 from unnest(posts.audience_space_ids) a(sid)
                   where not exists (select 1 from space_members m where m.space_id = a.sid and m.profile_id = auth.uid()))
  and ((author_space_id is null) or is_space_admin(author_space_id, auth.uid()))
);

-- What a signed-in guest has going: their course passes, invitations,
-- bookings and purchases, by the email/phone on their account.
create or replace function public.my_guest_trials() returns jsonb
language plpgsql stable security definer set search_path = public as $func$
declare
  v_mail text; v_phone text; v_keys text[];
begin
  if auth.uid() is null then return null; end if;
  select lower(email) into v_mail from auth.users where id = auth.uid();
  select phone into v_phone from public.profiles where id = auth.uid();
  v_keys := array_remove(array[public._guest_contact_key(v_mail), public._guest_contact_key(v_phone)], null);
  return jsonb_build_object(
    'courses', coalesce((select jsonb_agg(jsonb_build_object('title', c.name, 'status', cg.status, 'link', '/c/' || cg.token) order by cg.created_at desc)
        from course_guests cg join collections c on c.id = cg.collection_id where cg.contact_key = any(v_keys)), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('title', e.title, 'date', e.start_date, 'status', g.status, 'link', '/e/' || g.token) order by e.start_date desc)
        from event_guests g join events e on e.id = g.event_id
       where (v_mail is not null and lower(g.email) = v_mail) or public._guest_contact_key(g.phone) = any(v_keys)), '[]'::jsonb),
    'bookings', coalesce((select jsonb_agg(jsonb_build_object('title', bt.title, 'date', b.on_date, 'status', b.status, 'link', '/b/' || b.guest_token) order by b.on_date desc)
        from bookings b join booking_types bt on bt.id = b.type_id
       where b.booker_id is null and b.guest_token is not null
         and ((v_mail is not null and lower(b.guest_email) = v_mail) or public._guest_contact_key(b.guest_phone) = any(v_keys))), '[]'::jsonb),
    'purchases', coalesce((select jsonb_agg(jsonb_build_object('title', p.title, 'link', '/p/' || pg.token) order by pg.created_at desc)
        from post_guests pg join posts p on p.id = pg.post_id
       where (v_mail is not null and lower(pg.email) = v_mail) or public._guest_contact_key(pg.phone) = any(v_keys)), '[]'::jsonb)
  );
end $func$;
revoke all on function public.my_guest_trials() from public, anon;
grant execute on function public.my_guest_trials() to authenticated;

-- Event, booking and purchase guests who join: their invitations become
-- RSVPs on their account and their bookings become theirs (the course
-- carry-over's twin; never blocks an account).
create or replace function public.carry_guests_to_member() returns trigger
language plpgsql security definer set search_path = public as $func$
declare v_mail text; v_keys text[]; v_n int := 0; g record;
begin
  if not coalesce(new.onboarded, false) or coalesce(new.is_guest, false) then return new; end if;
  select lower(email) into v_mail from auth.users where id = new.id;
  v_keys := array_remove(array[public._guest_contact_key(v_mail), public._guest_contact_key(new.phone)], null);
  if array_length(v_keys, 1) is null then return new; end if;
  for g in select * from event_guests
            where status <> 'requested'
              and ((v_mail is not null and lower(email) = v_mail) or public._guest_contact_key(phone) = any(v_keys)) loop
    insert into event_attendees (event_id, profile_id, status, invited_by)
      values (g.event_id, new.id, g.status, g.invited_by) on conflict do nothing;
    delete from event_guests where id = g.id;
    v_n := v_n + 1;
  end loop;
  update bookings set booker_id = new.id
   where booker_id is null and guest_name is not null
     and ((v_mail is not null and lower(guest_email) = v_mail) or public._guest_contact_key(guest_phone) = any(v_keys));
  if v_n > 0 then
    perform public.notify(new.id, 'calendar', null, 'guest_carry',
      case when v_n = 1 then 'Your event invitation came with you' else 'Your ' || v_n || ' event invitations came with you' end,
      'They are on your calendar now.', '/calendar', null);
  end if;
  return new;
exception when others then
  return new;
end $func$;
drop trigger if exists carry_guests_to_member on public.profiles;
create trigger carry_guests_to_member after insert or update of onboarded, phone on public.profiles
  for each row execute function public.carry_guests_to_member();

-- Retention: guest details don't outlive their use.
alter table public.bookings add column if not exists guest_erased_at timestamptz;
alter table public.bookings drop constraint if exists bookings_some_booker_check;
alter table public.bookings add constraint bookings_some_booker_check check (
  booker_id is not null or guest_erased_at is not null
  or (guest_name is not null and (guest_email is not null or guest_phone is not null)));

create table if not exists public.guest_signin_log (
  email text not null,
  at timestamptz not null default now()
);
create index if not exists guest_signin_log_idx on public.guest_signin_log (email, at desc);
alter table public.guest_signin_log enable row level security;
revoke all on public.guest_signin_log from anon, authenticated;

create or replace function public.tick_guest_retention() returns jsonb
language plpgsql security definer set search_path = public, auth as $func$
declare n_ev int; n_bk int; n_or int; n_pg int; n_acct int := 0; g record; v_key text;
begin
  -- Invitations to events that ended 90+ days ago (an RSVP, nothing more).
  delete from event_guests eg using events e
   where e.id = eg.event_id and coalesce(e.end_date, e.start_date) < current_date - 90;
  get diagnostics n_ev = row_count;
  -- Guest bookings a year past: the provider keeps the record, not the person's details.
  update bookings set guest_name = 'Former guest', guest_email = null, guest_phone = null,
                      answers = null, guest_erased_at = now()
   where booker_id is null and guest_erased_at is null and on_date < current_date - 365;
  get diagnostics n_bk = row_count;
  -- Guest purchases a year past: the seller keeps the sale, not the buyer's details.
  update post_orders set buyer_name = 'Former guest', buyer_email = null, buyer_phone = null, note = null
   where created_at < now() - interval '365 days' and (buyer_email is not null or buyer_phone is not null);
  get diagnostics n_or = row_count;
  delete from post_guests pg
   where pg.created_at < now() - interval '365 days'
     and not exists (select 1 from post_orders o where o.guest_id = pg.id and o.status in ('requested','accepted'));
  get diagnostics n_pg = row_count;
  -- Guest LOGINS that have gone quiet with nothing left to use.
  for g in select p.id, lower(u.email) as mail, p.phone from profiles p join auth.users u on u.id = p.id
            where p.is_guest and p.created_at < now() - interval '30 days'
              and coalesce(p.last_seen_at, p.created_at) < now() - interval '90 days' loop
    v_key := public._guest_contact_key(g.mail);
    if exists (select 1 from course_guests where contact_key in (v_key, public._guest_contact_key(g.phone))) then continue; end if;
    if exists (select 1 from event_guests eg join events e on e.id = eg.event_id
                where lower(eg.email) = g.mail and coalesce(e.end_date, e.start_date) >= current_date - 90) then continue; end if;
    if exists (select 1 from bookings where booker_id is null and lower(guest_email) = g.mail and on_date >= current_date - 90) then continue; end if;
    delete from auth.users where id = g.id;
    n_acct := n_acct + 1;
  end loop;
  delete from guest_signin_log where at < now() - interval '2 days';
  return jsonb_build_object('event_guests', n_ev, 'bookings', n_bk, 'orders', n_or, 'post_guests', n_pg, 'guest_accounts', n_acct);
end $func$;
revoke all on function public.tick_guest_retention() from public, anon, authenticated;

select cron.unschedule('tick-guest-retention') where exists (select 1 from cron.job where jobname = 'tick-guest-retention');
select cron.schedule('tick-guest-retention', '19 9 * * *', 'select public.tick_guest_retention()');
