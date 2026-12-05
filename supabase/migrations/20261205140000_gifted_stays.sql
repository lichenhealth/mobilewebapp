-- GIFTED STAYS (founder 2026-12-05, docs/WANTS_AND_REWARDS.md piece 5):
-- "people can donate their spaces… a vacation home in Hawaii… donate any
-- unbooked space to… veterans and first responders… gift things, but with
-- conditions."
--
-- The host's choices live on the stay POST: details.gift =
--   { on: true, forIdentities: text[] (identity NAMES), anyone: bool,
--     leadDays: int, maxNights: int, note: text }
-- next to details.resourceId (the bookable area whose dates are real).
--
-- A gifted ask is an ordinary resource_bookings row carrying gift_post_id.
-- It is ALWAYS a request — even on an instant-book area — because
-- identities are self-declared and the host's yes is the check. Nothing
-- about a paying/ordinary booking changes.

alter table public.resource_bookings
  add column if not exists gift_post_id uuid references public.posts(id) on delete set null;

create index if not exists resource_bookings_gift_post_idx
  on public.resource_bookings (gift_post_id) where gift_post_id is not null;

-- The one door for asking for gifted nights. The gift's rules are read off
-- the post server-side; nothing the caller sends can widen them.
create or replace function public.request_gifted_stay(
  p_post uuid, p_start date, p_end date, p_note text default null
) returns uuid
language plpgsql security definer set search_path to 'public'
as $func$
declare
  v_post public.posts%rowtype;
  v_gift jsonb; v_res public.resources%rowtype; v_rid uuid;
  v_idents text[]; v_mine text[]; v_anyone boolean;
  v_lead int; v_max int; v_today date; v_tz text;
  v_nights int; v_id uuid; v_who text; v_steward uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to ask for gifted nights.'; end if;
  select * into v_post from public.posts where id = p_post;
  if v_post.id is null then raise exception 'That stay isn''t here anymore.'; end if;
  v_gift := v_post.details -> 'gift';
  if v_gift is null or coalesce((v_gift ->> 'on')::boolean, false) is not true then
    raise exception 'This stay isn''t giving nights away right now.';
  end if;
  begin v_rid := (v_post.details ->> 'resourceId')::uuid;
  exception when others then v_rid := null; end;
  select * into v_res from public.resources where id = v_rid;
  if v_res.id is null or not v_res.bookable then
    raise exception 'This stay''s dates aren''t bookable right now.';
  end if;
  if public.is_resource_steward(v_res.id, auth.uid()) then
    raise exception 'These are your own nights to give.';
  end if;
  if p_end < p_start then raise exception 'Backwards dates'; end if;

  -- Who it's for: the member's OWN identities, matched by name.
  v_anyone := coalesce((v_gift ->> 'anyone')::boolean, false);
  select coalesce(array_agg(lower(trim(x))), '{}') into v_idents
    from jsonb_array_elements_text(coalesce(v_gift -> 'forIdentities', '[]'::jsonb)) x;
  if not v_anyone then
    select coalesce(array_agg(lower(trim(t))), '{}') into v_mine
      from public.profiles p, unnest(coalesce(p.identity_tags, '{}')) t where p.id = auth.uid();
    if cardinality(v_idents) = 0 or not (v_mine && v_idents) then
      raise exception 'These nights are gifted to %. If that''s you, add it to your identities on your profile, then ask.',
        (select string_agg(x, ', ') from jsonb_array_elements_text(coalesce(v_gift -> 'forIdentities', '[]'::jsonb)) x);
    end if;
  end if;

  -- How far ahead it opens: paying guests come first, so only nights still
  -- open within leadDays of today (in the host's own timezone) are gifts.
  select timezone into v_tz from public.profiles
   where id = coalesce(v_res.owner_profile_id, v_post.author_id);
  begin v_today := (now() at time zone coalesce(nullif(v_tz, ''), 'UTC'))::date;
  exception when others then v_today := current_date; end;
  v_lead := least(greatest(coalesce((v_gift ->> 'leadDays')::int, 14), 0), 365);
  v_max := least(greatest(coalesce((v_gift ->> 'maxNights')::int, 7), 1), 90);
  if p_start < v_today then raise exception 'Those dates have passed.'; end if;
  if p_end > v_today + v_lead then
    raise exception 'Gifted nights open % days out — pick nights on or before %.', v_lead, to_char(v_today + v_lead, 'Mon FMDD');
  end if;
  v_nights := (p_end - p_start) + 1;
  if v_nights > v_max then
    raise exception 'This host gives up to % night% per stay.', v_max, case when v_max = 1 then '' else 's' end;
  end if;

  if exists (select 1 from public.resource_bookings b
              where b.gift_post_id = p_post and b.requester_id = auth.uid() and b.status = 'pending') then
    raise exception 'You''ve already asked — the host will answer, and you''ll get a bell.';
  end if;
  if exists (
    select 1 from public.resource_bookings b
    where b.resource_id = v_res.id and b.status = 'confirmed'
      and b.start_date <= p_end and b.end_date >= p_start
  ) or exists (
    select 1 from public.events e
    where e.owner_resource_id = v_res.id
      and e.start_date <= p_end and e.end_date >= p_start
  ) then
    raise exception 'Those dates are already taken';
  end if;

  insert into public.resource_bookings
    (resource_id, requester_id, start_date, end_date, note, gift_post_id)
  values (v_res.id, auth.uid(), p_start, p_end, nullif(trim(coalesce(p_note, '')), ''), p_post)
  returning id into v_id;

  select full_name into v_who from public.profiles where id = auth.uid();
  for v_steward in
    select distinct s.profile_id from (
      select v_res.owner_profile_id as profile_id where v_res.owner_profile_id is not null
      union
      select m.profile_id from public.space_members m
        where m.space_id = v_res.space_id and m.role in ('admin', 'super_admin')
    ) s
  loop
    perform public.notify(
      v_steward, 'calendar', v_res.space_id, 'resource_booking_request',
      coalesce(v_who, 'A member') || ' asked for gifted nights at ' || v_res.name,
      to_char(p_start, 'Mon FMDD') || case when p_end > p_start then ' – ' || to_char(p_end, 'Mon FMDD') else '' end
        || coalesce(' · ' || nullif(trim(coalesce(p_note, '')), ''), ''),
      '/posts/' || p_post || '#gifted', auth.uid());
  end loop;
  return v_id;
end; $func$;

revoke all on function public.request_gifted_stay(uuid, date, date, text) from public, anon;
grant execute on function public.request_gifted_stay(uuid, date, date, text) to authenticated;

-- A completed gifted stay joins both people's value record.
alter table public.true_values drop constraint if exists true_values_source_check;
alter table public.true_values add constraint true_values_source_check
  check (source = any (array['exchange', 'session', 'order', 'stay', 'manual']));

create or replace function public.my_value_flow()
 returns table(at timestamp with time zone, direction text, manner text, title text, other_name text, value_cents integer, source text, source_id uuid)
 language sql stable security definer set search_path to 'public'
as $func$
  with me as (select auth.uid() as id)
  select x.completed_at,
         case when x.seller_id = me.id then 'given' else 'received' end,
         case when x.mode in ('gift', 'free', 'lichen') then 'gift'
              when x.mode = 'trade' then 'trade'
              when x.mode in ('lend', 'borrow') then 'lend'
              else 'sale' end,
         coalesce(nullif(trim(po.title), ''), left(trim(po.body), 60), 'An exchange'),
         case when x.seller_id = me.id then bp.full_name else coalesce(ss.name, sp.full_name) end,
         case when x.amount is null then null else round(x.amount * 100)::int end,
         'exchange', x.id
    from exchanges x cross join me
    left join posts po on po.id = x.post_id
    left join profiles bp on bp.id = x.buyer_id
    left join profiles sp on sp.id = x.seller_id
    left join spaces ss on ss.id = x.seller_space_id
   where x.status = 'completed' and x.completed_at is not null
     and ((x.seller_id = me.id and x.seller_space_id is null)
       or (x.buyer_id = me.id and x.buyer_space_id is null))
  union all
  select b.paid_at,
         case when b.provider_id = me.id then 'given' else 'received' end,
         'sale', coalesce(t.title, 'A session'),
         case when b.provider_id = me.id then coalesce(bp.full_name, b.guest_name) else pp.full_name end,
         b.price_cents, 'session', b.id
    from bookings b cross join me
    left join booking_types t on t.id = b.type_id
    left join profiles bp on bp.id = b.booker_id
    left join profiles pp on pp.id = b.provider_id
   where b.paid_at is not null and (b.provider_id = me.id or b.booker_id = me.id)
  union all
  select o.paid_at, 'given', 'sale',
         coalesce(nullif(trim(po.title), ''), left(trim(po.body), 60), 'A listing'),
         o.buyer_name, o.price_cents, 'order', o.id
    from post_orders o cross join me
    left join posts po on po.id = o.post_id
   where o.paid_at is not null and o.seller_type = 'profile' and o.seller_id = me.id
  union all
  select (rb.end_date + 1)::timestamptz,
         case when r.owner_profile_id = me.id then 'given' else 'received' end,
         'gift',
         coalesce(nullif(trim(po.title), ''), r.name, 'A gifted stay'),
         case when r.owner_profile_id = me.id then rp.full_name else coalesce(rs.name, op.full_name) end,
         null::int, 'stay', rb.id
    from resource_bookings rb cross join me
    join resources r on r.id = rb.resource_id
    left join posts po on po.id = rb.gift_post_id
    left join profiles rp on rp.id = rb.requester_id
    left join profiles op on op.id = r.owner_profile_id
    left join spaces rs on rs.id = r.space_id
   where rb.gift_post_id is not null and rb.status = 'confirmed' and rb.end_date < current_date
     and (rb.requester_id = me.id or r.owner_profile_id = me.id)
  order by 1 desc
  limit 300;
$func$;

-- A HOST'S YES NEVER WORKED: confirming a bookable-area request seats the
-- guest in event_attendees with no inviter, and the invite bell then tried
-- to ring with a NULL title — the whole yes rolled back. A row with no
-- inviter is seated by the system and carries its own bell; skip it here.
create or replace function public.on_event_invite_notify()
 returns trigger language plpgsql security definer set search_path to 'public'
as $func$
declare v_name text; v_title text; v_creator uuid; v_post uuid; v_date date; v_link text;
begin
  if new.invited_by is null then return new; end if;
  select coalesce(nullif(full_name, ''), email, 'A member')
    into v_name from public.profiles where id = new.invited_by;
  select title, creator_id, start_date into v_title, v_creator, v_date from public.events where id = new.event_id;
  select id into v_post from public.posts where linked_event_id = new.event_id limit 1;
  v_link := case when v_post is not null then '/events/' || v_post else '/calendar?d=' || coalesce(v_date::text, '') || '&e=' || new.event_id end;
  if new.invited_by = new.profile_id then
    perform public.notify(v_creator, 'calendar', null, 'event_rsvp',
      v_name, 'is going: ' || coalesce(v_title, 'your event'), v_link, new.profile_id);
  else
    perform public.notify(new.profile_id, 'calendar', null, 'event_invite',
      v_name, 'invited you: ' || coalesce(v_title, 'an event'), v_link, new.invited_by);
  end if;
  return new;
end; $func$;

-- The yes itself: plain dates (the old dash arrived garbled), and a gifted
-- stay says it's a gift.
create or replace function public.confirm_resource_booking_inner(p_booking uuid, p_actor uuid)
 returns void language plpgsql security definer set search_path to 'public'
as $func$
declare v_b public.resource_bookings%rowtype; v_res public.resources%rowtype; v_event uuid;
begin
  select * into v_b from public.resource_bookings where id = p_booking;
  select * into v_res from public.resources where id = v_b.resource_id;
  insert into public.events
    (creator_id, owner_resource_id, title, start_date, end_date, start_min, end_min, all_day)
  values
    (p_actor, v_b.resource_id, 'Booked', v_b.start_date, v_b.end_date,
     v_b.start_min, v_b.end_min, v_b.start_min is null)
  returning id into v_event;
  insert into public.event_attendees (event_id, profile_id, status)
  values (v_event, v_b.requester_id, 'going')
  on conflict do nothing;
  update public.resource_bookings
  set status = 'confirmed', event_id = v_event where id = p_booking;
  perform public.notify(
    v_b.requester_id, 'calendar', v_res.space_id, 'resource_booking_confirmed',
    v_res.name || case when v_b.gift_post_id is not null then ' is yours — a gift from the host' else ' is yours' end,
    to_char(v_b.start_date, 'Mon FMDD') || case when v_b.end_date > v_b.start_date
      then ' – ' || to_char(v_b.end_date, 'Mon FMDD') else '' end,
    case when v_b.gift_post_id is not null then '/posts/' || v_b.gift_post_id else '/calendar?d=' || v_b.start_date end,
    p_actor);
end; $func$;
