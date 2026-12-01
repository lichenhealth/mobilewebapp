-- "ONLY PEOPLE I INVITED" — the strict invite-link rule (founder 2026-12-01).
--
-- events.link_access gains 'invited_only': the link RECOGNIZES the people on
-- the invite list (members already seated as event_attendees, and off-Lichen
-- guests by the email/phone their invitation went to) and tells everyone else
-- plainly that the event isn't for them. Unlike 'invited' there is NO ask —
-- nothing is written, the host is never belled, no request queue grows.
--
-- Also: for this tier open_event withholds the event's description, place,
-- photo and invite form from a viewer it can't recognize (the title, host and
-- date still show, so a real invitee knows they're in the right place), and
-- reports `viewer_invited` so the guest page can greet a signed-in invitee.

alter table public.events drop constraint if exists events_link_access_check;
alter table public.events add constraint events_link_access_check
  check (link_access is null or link_access = any (array['anyone','invited','invited_only','members','circles']));

-- Is this signed-in person one of the event's invitees (or a host)?
-- A seat in event_attendees, or an event_guests row matching the email/phone
-- on their own profile.
create or replace function public._event_viewer_invited(p_event uuid, p_uid uuid)
returns boolean
language sql stable security definer
set search_path to 'public'
as $func$
  select p_uid is not null and (
    public.is_event_host(p_event, p_uid)
    or exists (select 1 from public.event_attendees a where a.event_id = p_event and a.profile_id = p_uid)
    or exists (
      select 1 from public.event_guests g, public.profiles pr
       where g.event_id = p_event and pr.id = p_uid and g.status <> 'requested'
         and ((pr.email is not null and lower(coalesce(g.email, '')) = lower(pr.email))
           or (nullif(regexp_replace(coalesce(pr.phone, ''), '\D', '', 'g'), '') is not null
               and regexp_replace(coalesce(g.phone, ''), '\D', '', 'g')
                 = regexp_replace(pr.phone, '\D', '', 'g')))));
$func$;
revoke all on function public._event_viewer_invited(uuid, uuid) from public, anon, authenticated;

create or replace function public.set_event_link_access(p_event uuid, p_access text, p_spaces uuid[] default null::uuid[])
returns void
language plpgsql security definer
set search_path to 'public'
as $func$
begin
  if not public.is_event_host(p_event, auth.uid()) then raise exception 'Only the host can change who the link lets in.'; end if;
  if p_access is not null and p_access not in ('anyone', 'invited', 'invited_only', 'members', 'circles') then raise exception 'Unknown link setting.'; end if;
  if p_access = 'circles' and coalesce(array_length(p_spaces, 1), 0) = 0 then raise exception 'Pick at least one circle.'; end if;
  if p_access = 'circles' and exists (select 1 from unnest(p_spaces) s where not public.is_space_member(s, auth.uid())) then
    raise exception 'You can only open the link to circles you''re part of.';
  end if;
  update public.events set link_access = p_access,
    link_space_ids = case when p_access = 'circles' then p_spaces else null end
   where id = p_event;
end $func$;

create or replace function public.join_event_by_link(p_link text)
returns uuid
language plpgsql security definer
set search_path to 'public'
as $func$
declare v_ev public.events%rowtype; v_post uuid; v_tier text;
begin
  if auth.uid() is null then raise exception 'Sign in to come as yourself.'; end if;
  select * into v_ev from public.events where guest_link_token = p_link;
  if v_ev.id is null then raise exception 'This event link isn''t valid anymore.'; end if;
  v_tier := public._event_link_tier(v_ev.id);
  if v_tier = 'circles' then
    if not exists (select 1 from unnest(coalesce(v_ev.link_space_ids, '{}')) s where public.is_space_member(s, auth.uid())) then
      raise exception 'This link is for members of the host''s chosen circles — ask the host to invite you.';
    end if;
  elsif v_tier = 'invited_only' then
    if not public._event_viewer_invited(v_ev.id, auth.uid()) then
      raise exception 'This event is only for the people the host invited.';
    end if;
  elsif v_tier not in ('anyone', 'members') then
    raise exception 'This link is for the people the host invited — ask them to add you.';
  end if;
  if not public.is_event_host(v_ev.id, auth.uid()) then
    insert into public.event_attendees (event_id, profile_id, status, invited_by)
    values (v_ev.id, auth.uid(), 'invited', v_ev.creator_id)
    on conflict (event_id, profile_id) do nothing;
  end if;
  select po.id into v_post from public.posts po where po.linked_event_id = v_ev.id limit 1;
  return v_post;
end $func$;

create or replace function public.request_event_spot(p_link text, p_name text, p_email text default null::text, p_phone text default null::text)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $func$
declare
  v_ev public.events%rowtype;
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
  v_name text := trim(coalesce(p_name, ''));
  v_tok text; v_status text; v_post uuid; v_tier text;
begin
  select * into v_ev from public.events where guest_link_token = p_link;
  if v_ev.id is null then raise exception 'This event link isn''t valid anymore.'; end if;
  v_tier := public._event_link_tier(v_ev.id);
  -- The strict tier only LOOKS UP an invitation, so a name isn't needed.
  if v_name = '' and v_tier <> 'invited_only' then raise exception 'Please tell the host your name.'; end if;
  if v_email is null and v_phone is null then
    raise exception 'An email or a phone number is how the host reaches you.';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then
    raise exception 'That email doesn''t look complete.';
  end if;
  if v_phone is not null and (length(v_phone) < 7 or length(v_phone) > 16) then
    raise exception 'That phone number doesn''t look complete.';
  end if;

  -- Already on the invite list? Their own invitation answers, every tier.
  select token, status into v_tok, v_status from public.event_guests
   where event_id = v_ev.id
     and ((v_email is not null and lower(coalesce(email, '')) = v_email)
       or (v_phone is not null and regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_phone))
   limit 1;
  if v_tok is not null and not (v_tier = 'invited_only' and v_status = 'requested') then
    return jsonb_build_object('on_list', v_status <> 'requested', 'token', v_tok);
  end if;

  -- "Only people I invited": no ask, no bell, no row. Just the plain answer.
  if v_tier = 'invited_only' then
    return jsonb_build_object('on_list', false, 'not_invited', true);
  end if;

  select po.id into v_post from public.posts po where po.linked_event_id = v_ev.id limit 1;

  if v_tier in ('members', 'circles') then
    raise exception 'This link is for Lichen members — sign in to come, or ask the host to invite you.';
  end if;

  if v_tier = 'anyone' then
    if (select count(*) from public.event_guests where event_id = v_ev.id) >= 200 then
      raise exception 'This event''s guest list is full — reach out to the host directly.';
    end if;
    insert into public.event_guests (event_id, invited_by, name, email, phone, status)
    values (v_ev.id, v_ev.creator_id, v_name, v_email, v_phone, 'invited')
    returning token into v_tok;
    return jsonb_build_object('on_list', true, 'token', v_tok);
  end if;

  -- 'invited': ask and wait on the host.
  if (select count(*) from public.event_guests where event_id = v_ev.id and status = 'requested') >= 25 then
    raise exception 'The host''s request list is full right now — reach out to them directly.';
  end if;
  insert into public.event_guests (event_id, invited_by, name, email, phone, status)
  values (v_ev.id, v_ev.creator_id, v_name, v_email, v_phone, 'requested')
  returning token into v_tok;
  perform public.notify(v_ev.creator_id, 'calendar', null, 'event_request',
    v_name, 'asked to come: ' || coalesce(v_ev.title, 'your event'),
    case when v_post is not null then '/events/' || v_post else '/calendar' end, null);
  return jsonb_build_object('on_list', false, 'token', v_tok);
end $func$;

-- open_event grows viewer_invited (a RETURNS TABLE change needs drop+create).
drop function if exists public.open_event(text);
create function public.open_event(p_link text)
returns table(title text, description text, location text, start_date date, end_date date, all_day boolean,
              start_min smallint, end_min smallint, recurrence jsonb, host_name text, post_id uuid,
              photo_url text, invite jsonb, event_tz text, link_tier text, viewer_invited boolean)
language sql stable security definer
set search_path to 'public'
as $func$
  with ev as (
    select e.*, public._event_link_tier(e.id) as tier,
           public._event_viewer_invited(e.id, auth.uid()) as invited
    from public.events e where e.guest_link_token = p_link
  )
  select ev.title,
         case when ev.tier = 'invited_only' and not ev.invited then null else ev.description end,
         case when ev.tier = 'invited_only' and not ev.invited then null else ev.location end,
         ev.start_date, ev.end_date, ev.all_day, ev.start_min, ev.end_min, ev.recurrence,
         public._event_host_line(ev.id),
         case when ev.tier = 'invited_only' and not ev.invited then null else p.id end,
         case when ev.tier = 'invited_only' and not ev.invited then null else coalesce(
           (select m->>'url'
            from jsonb_array_elements(
              case when jsonb_typeof(p.details->'media') = 'array'
                   then p.details->'media' else '[]'::jsonb end) m
            where m->>'type' = 'photo' limit 1),
           p.image_url) end,
         case when ev.tier = 'invited_only' and not ev.invited then null
              when jsonb_typeof(p.details->'invite') = 'object' then p.details->'invite' end,
         coalesce(ev.timezone, (select timezone from public.profiles where id = ev.creator_id)),
         ev.tier,
         ev.invited
  from ev
  left join lateral (
    select po.id, po.details, po.image_url
    from public.posts po where po.linked_event_id = ev.id limit 1
  ) p on true;
$func$;
revoke all on function public.open_event(text) from public;
grant execute on function public.open_event(text) to anon, authenticated, service_role;
