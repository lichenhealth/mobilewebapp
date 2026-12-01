-- AN RSVP COUNTS WHEREVER IT'S GIVEN (founder 2026-12-01: "have lichen mark her
-- as going if she: 1. accepts the google invite, 2. replies with an email that
-- the brain can discern as an acceptance; or, 3 accepts in lichen. make this
-- the rule for all cal invites as I'm sure there will be a period where people
-- use multiple calendars").
--
-- (3) already worked. (1) and (2) arrive as mail to the HOST — Google/Apple/
-- Outlook send an "Accepted: …" reply to the organizer, and a typed reply goes
-- to the host's Reply-To. The calendar-replies edge function reads the host's
-- connected Lichen Mail inboxes every 10 minutes and records what it finds
-- through record_calendar_reply(). Each mail is read once (calendar_replies
-- holds its id), the newest answer wins, and the host is belled the ordinary
-- way (on_event_rsvp_notify for members; here for off-Lichen guests).

create table if not exists public.calendar_replies (
  message_id  text primary key,          -- Gmail message id, read once
  event_id    uuid not null references public.events(id) on delete cascade,
  email       text not null,
  status      text not null check (status in ('going', 'tentative', 'declined', 'none')),  -- none = read, not an answer
  source      text not null check (source in ('calendar', 'email')),
  replied_at  timestamptz not null,
  note        text,
  created_at  timestamptz not null default now()
);
create index if not exists calendar_replies_event_idx on public.calendar_replies (event_id, email, replied_at desc);
alter table public.calendar_replies enable row level security;
drop policy if exists "hosts read calendar replies" on public.calendar_replies;
create policy "hosts read calendar replies" on public.calendar_replies
  for select to authenticated using (public.is_event_host(event_id, auth.uid()));
grant select on public.calendar_replies to authenticated;

-- Service role only: record one reply and move the RSVP if it's the newest.
create or replace function public.record_calendar_reply(
  p_message_id text, p_event uuid, p_email text, p_status text, p_source text,
  p_replied_at timestamptz, p_note text default null)
returns text
language plpgsql security definer
set search_path to 'public'
as $func$
declare
  v_email text := lower(trim(p_email));
  v_newer boolean;
  v_pid uuid; v_gid uuid; v_gname text; v_gstatus text;
  v_title text; v_creator uuid; v_post uuid; v_date date; v_moved int := 0;
begin
  if p_status not in ('going', 'tentative', 'declined', 'none') then return 'ignored'; end if;
  if exists (select 1 from public.calendar_replies where message_id = p_message_id) then return 'seen'; end if;
  if p_status = 'none' then
    insert into public.calendar_replies (message_id, event_id, email, status, source, replied_at, note)
    values (p_message_id, p_event, v_email, 'none', p_source, p_replied_at, left(p_note, 300));
    return 'not_an_answer';
  end if;
  -- Only someone this event actually invited.
  select profile_id into v_pid from public.event_calendar_sends
   where event_id = p_event and lower(email) = v_email limit 1;
  select id, name, status into v_gid, v_gname, v_gstatus from public.event_guests
   where event_id = p_event and lower(coalesce(email, '')) = v_email and status <> 'requested' limit 1;
  if v_pid is null and v_gid is null and not exists (
       select 1 from public.event_calendar_sends where event_id = p_event and lower(email) = v_email) then
    return 'not_invited';
  end if;

  v_newer := not exists (select 1 from public.calendar_replies
                          where event_id = p_event and email = v_email and status <> 'none' and replied_at > p_replied_at);
  insert into public.calendar_replies (message_id, event_id, email, status, source, replied_at, note)
  values (p_message_id, p_event, v_email, p_status, p_source, p_replied_at, left(p_note, 300));
  if not v_newer then return 'older'; end if;

  -- A member: their seat moves (on_event_rsvp_notify bells the host).
  if v_pid is not null then
    update public.event_attendees set status = p_status
     where event_id = p_event and profile_id = v_pid and status <> p_status;
    get diagnostics v_moved = row_count;
  end if;
  -- An off-Lichen guest: their invitation moves, and the host hears it here.
  if v_gid is not null and v_gstatus <> p_status then
    update public.event_guests set status = p_status where id = v_gid;
    select title, creator_id, start_date into v_title, v_creator, v_date from public.events where id = p_event;
    select id into v_post from public.posts where linked_event_id = p_event limit 1;
    perform public.notify(v_creator, 'calendar', null, 'event_rsvp',
      coalesce(nullif(v_gname, ''), v_email),
      (case p_status when 'going' then 'is going: ' when 'tentative' then 'might come: ' else 'can''t make it: ' end)
        || coalesce(v_title, 'your event') || ' (answered by email)',
      case when v_post is not null then '/events/' || v_post else '/calendar?d=' || coalesce(v_date::text, '') || '&e=' || p_event end,
      null);
    v_moved := v_moved + 1;
  end if;
  return case when v_moved > 0 then 'moved' else 'recorded' end;
end $func$;
revoke all on function public.record_calendar_reply(text, uuid, text, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.record_calendar_reply(text, uuid, text, text, text, timestamptz, text) to service_role;

-- Every 10 minutes, only while there's anything worth checking.
create or replace function public.tick_calendar_replies()
returns void language plpgsql security definer set search_path to 'public'
as $func$
declare v_secret text;
begin
  if not exists (
    select 1 from public.event_calendar_sends s where s.sent_at > now() - interval '60 days'
    union all
    select 1 from public.event_guests g where g.email is not null and g.created_at > now() - interval '60 days'
  ) then return; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_hook_secret';
  begin
    perform net.http_post(
      url := 'https://mjqnaevertyzgjlpwynr.supabase.co/functions/v1/calendar-replies',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', coalesce(v_secret, '')),
      body := '{}'::jsonb);
  exception when others then null;
  end;
end $func$;
revoke all on function public.tick_calendar_replies() from public, anon, authenticated;

select cron.unschedule('tick-calendar-replies') where exists (select 1 from cron.job where jobname = 'tick-calendar-replies');
select cron.schedule('tick-calendar-replies', '*/10 * * * *', 'select public.tick_calendar_replies()');
