-- GIFTED STAYS — THE GIVER MAY TURN ON INSTANT BOOKING (founder 2026-12-05,
-- answering the open question in docs/WANTS_AND_REWARDS.md piece 5): a
-- setting the host turns on, OFF by default. With details.gift.instant =
-- true, a qualifying member's gifted ask confirms at once (trusting their
-- declared identity); off, every gifted ask waits for the host's yes.
-- Everything else in request_gifted_stay is unchanged.
create or replace function public.request_gifted_stay(
  p_post uuid, p_start date, p_end date, p_note text default null
) returns uuid
language plpgsql security definer set search_path to 'public'
as $func$
declare
  v_post public.posts%rowtype;
  v_gift jsonb; v_res public.resources%rowtype; v_rid uuid;
  v_idents text[]; v_mine text[]; v_anyone boolean; v_instant boolean;
  v_lead int; v_max int; v_today date; v_tz text; v_host uuid;
  v_nights int; v_id uuid; v_who text; v_steward uuid; v_when text;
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

  v_anyone := coalesce((v_gift ->> 'anyone')::boolean, false);
  v_instant := coalesce((v_gift ->> 'instant')::boolean, false);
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

  v_host := coalesce(v_res.owner_profile_id, v_post.author_id);
  select timezone into v_tz from public.profiles where id = v_host;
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
  -- One gifted stay at a time: with instant booking on, back-to-back asks
  -- would otherwise step around the per-stay limit.
  if exists (select 1 from public.resource_bookings b
              where b.gift_post_id = p_post and b.requester_id = auth.uid()
                and b.status = 'confirmed' and b.end_date >= v_today) then
    raise exception 'You already have gifted nights here coming up — one gifted stay at a time.';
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

  -- The host turned on instant booking: confirm now, in the host's name.
  if v_instant then
    perform public.confirm_resource_booking_inner(v_id, v_host);
  end if;

  select full_name into v_who from public.profiles where id = auth.uid();
  v_when := to_char(p_start, 'Mon FMDD') || case when p_end > p_start then ' – ' || to_char(p_end, 'Mon FMDD') else '' end
    || coalesce(' · ' || nullif(trim(coalesce(p_note, '')), ''), '');
  for v_steward in
    select distinct s.profile_id from (
      select v_res.owner_profile_id as profile_id where v_res.owner_profile_id is not null
      union
      select m.profile_id from public.space_members m
        where m.space_id = v_res.space_id and m.role in ('admin', 'super_admin')
    ) s
  loop
    perform public.notify(
      v_steward, 'calendar', v_res.space_id,
      case when v_instant then 'resource_booking_confirmed' else 'resource_booking_request' end,
      coalesce(v_who, 'A member') || case when v_instant then ' booked gifted nights at ' else ' asked for gifted nights at ' end || v_res.name,
      v_when, '/posts/' || p_post || '#gifted', auth.uid());
  end loop;
  return v_id;
end; $func$;

revoke all on function public.request_gifted_stay(uuid, date, date, text) from public, anon;
grant execute on function public.request_gifted_stay(uuid, date, date, text) to authenticated;
