-- The "Let them know" booking nudge gets its own narrow door (2026-12-01).
--
-- It used to call public.notify() straight from the browser, which meant
-- notify() had to be open to every signed-in (and signed-out) caller — and
-- anyone could then send any member any bell, with any words and any link,
-- claiming to be anyone. This function sends ONLY the nudge, with words and
-- link fixed here, from the real caller, about a session type they can see,
-- at most once a day per person. notify() is closed in the next migration.

create or replace function public.send_booking_nudge(p_type uuid)
returns void
language plpgsql security definer
set search_path to 'public'
as $func$
declare v_me uuid := auth.uid(); v_provider uuid; v_title text;
begin
  if v_me is null then raise exception 'Sign in to let them know.'; end if;
  select bt.profile_id, bt.title into v_provider, v_title
    from public.booking_types bt where bt.id = p_type and bt.active;
  if v_provider is null or not public.booking_type_visible(p_type, v_me) then
    raise exception 'That session isn''t available to book.';
  end if;
  if v_provider = v_me then return; end if;
  -- Once a day per person is plenty; a second press is quietly a no-op.
  if exists (select 1 from public.notifications
              where recipient_id = v_provider and actor_id = v_me
                and type = 'booking_nudge' and created_at > now() - interval '1 day') then
    return;
  end if;
  perform public.notify(v_provider, 'calendar', null, 'booking_nudge',
    'Someone wants to book time with you',
    'They tried to book “' || coalesce(v_title, 'a session') || '”, but you haven’t set up your availability hours yet. Set them in Calendar settings and they can pick a time.',
    '/calendar/settings', v_me);
end $func$;

revoke all on function public.send_booking_nudge(uuid) from public, anon;
grant execute on function public.send_booking_nudge(uuid) to authenticated;
