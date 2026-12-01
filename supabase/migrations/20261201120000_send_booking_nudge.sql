-- send_booking_nudge: the ONE door for a booker's "Let them know" bell.
--
-- Replaces BookSession's client call to public.notify(...), which let any
-- caller (even anon, with the public key) bell ANY member with any title,
-- body, link and spoofed actor. This RPC takes only the booking type id:
-- the recipient, the words, the link and the actor are all server facts.
--
-- Checks, in order:
--   * signed in (anon has no execute grant anyway);
--   * the type exists, is active, and the caller may see it
--     (booking_type_visible — the same rule the board uses);
--   * the caller isn't the provider;
--   * the type's hours pool really is EMPTY (the only moment the button
--     shows) — mirrors booking_board's windows clause;
--   * once per booker per provider per day — a second press answers quietly
--     (the DM the booker sends carries anything more).
create or replace function public.send_booking_nudge(p_type uuid)
returns void
language plpgsql security definer
set search_path to 'public'
as $func$
declare
  v_me uuid := auth.uid();
  t public.booking_types%rowtype;
begin
  if v_me is null then
    raise exception 'Sign in to let them know.';
  end if;

  select * into t from public.booking_types where id = p_type;
  if not found or not t.active or not public.booking_type_visible(p_type, v_me) then
    raise exception 'That session isn''t available.';
  end if;
  if t.profile_id = v_me then
    return;  -- your own session: nothing to nudge
  end if;

  if exists (
    select 1 from public.availability_windows w
    where case when t.hours_kind = 'custom'
               then w.booking_type_id = t.id
               else w.profile_id = t.profile_id and w.booking_type_id is null
                    and w.kind = case t.hours_kind when 'work' then 'available' else t.hours_kind end
          end
  ) then
    raise exception 'They have hours set up now — pick a time from the calendar.';
  end if;

  if exists (
    select 1 from public.notifications n
    where n.recipient_id = t.profile_id and n.actor_id = v_me
      and n.type = 'booking_nudge'
      and n.created_at > now() - interval '1 day'
  ) then
    return;  -- already told them today
  end if;

  perform public.notify(
    t.profile_id, 'calendar', null, 'booking_nudge',
    'Someone wants to book time with you',
    'They tried to book “' || left(t.title, 120) || '”, but you haven’t set up your availability hours yet. Set them in Calendar settings and they can pick a time.',
    '/calendar/settings',
    v_me
  );
end;
$func$;

alter function public.send_booking_nudge(uuid) owner to postgres;
revoke all on function public.send_booking_nudge(uuid) from public, anon;
grant execute on function public.send_booking_nudge(uuid) to authenticated;
