-- GUEST PERMITS AT EVERY DOOR (2026-12-05). The shared counter
-- (20261205150000_guest_permits.sql) is called by TRIGGERS on the rows each
-- guest door writes, so no RPC can forget it: an off-Lichen RSVP of going or
-- maybe (event_guests), an off-Lichen booking (bookings with guest_name), and
-- a guest purchase request (post_orders). During alpha it only counts. When
-- platform_settings.guest_permits_enforce is true, a 4th use (not a repeat,
-- not an exempt repeat client) is refused in inviting words.

create or replace function public._guest_permit_gate(p_utility text, p_contact text, p_subject_type text,
                                                     p_subject uuid, p_provider uuid, p_noun text)
returns void language plpgsql security definer set search_path = public as $f$
declare r jsonb;
begin
  r := public.use_guest_permit(p_utility, p_contact, p_subject_type, p_subject, p_provider);
  if coalesce((r->>'enforce')::boolean, false) and coalesce((r->>'over')::boolean, false)
     and not coalesce((r->>'exempt')::boolean, false) and not coalesce((r->>'repeat')::boolean, false) then
    raise exception 'You''ve enjoyed your 3 free % as a guest. Membership opens every one of them — request an invitation at lichen.health/signup and join us.', p_noun
      using errcode = 'P0001';
  end if;
end $f$;
revoke all on function public._guest_permit_gate(text, text, text, uuid, uuid, text) from public, anon, authenticated;

create or replace function public.guest_permit_event_rsvp()
returns trigger language plpgsql security definer set search_path = public as $f$
begin
  if new.status in ('going', 'tentative')
     and (tg_op = 'INSERT' or old.status is distinct from new.status and old.status not in ('going', 'tentative')) then
    perform public._guest_permit_gate('events', coalesce(new.email, new.phone), 'event', new.event_id, new.invited_by, 'events');
  end if;
  return new;
end $f$;
drop trigger if exists guest_permit_event_rsvp on public.event_guests;
create trigger guest_permit_event_rsvp before insert or update of status on public.event_guests
  for each row execute function public.guest_permit_event_rsvp();

create or replace function public.guest_permit_booking()
returns trigger language plpgsql security definer set search_path = public as $f$
begin
  if new.booker_id is null and new.guest_name is not null then
    perform public._guest_permit_gate('bookings', coalesce(new.guest_email, new.guest_phone), 'booking_type',
                                      new.type_id, new.provider_id, 'bookings');
  end if;
  return new;
end $f$;
drop trigger if exists guest_permit_booking on public.bookings;
create trigger guest_permit_booking before insert on public.bookings
  for each row execute function public.guest_permit_booking();

create or replace function public.guest_permit_order()
returns trigger language plpgsql security definer set search_path = public as $f$
begin
  perform public._guest_permit_gate('purchases', coalesce(new.buyer_email, new.buyer_phone), 'post',
                                    new.post_id, new.seller_id, 'purchases');
  return new;
end $f$;
drop trigger if exists guest_permit_order on public.post_orders;
create trigger guest_permit_order before insert on public.post_orders
  for each row execute function public.guest_permit_order();

-- The guest pages know their TOKEN, not the guest's contact, so the "your
-- 2nd of 3" line reads through the token (the token IS the authorization).
create or replace function public.guest_permit_status_for(p_kind text, p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $f$
declare v_contact text; v_util text;
begin
  if p_kind = 'event' then
    select coalesce(email, phone) into v_contact from event_guests where token = p_token; v_util := 'events';
  elsif p_kind = 'booking' then
    select coalesce(guest_email, guest_phone) into v_contact from bookings where guest_token = p_token; v_util := 'bookings';
  elsif p_kind = 'post' then
    select coalesce(email, phone) into v_contact from post_guests where token = p_token; v_util := 'purchases';
  end if;
  if v_contact is null then return null; end if;
  return public.guest_permit_status(v_util, v_contact);
end $f$;
revoke all on function public.guest_permit_status_for(text, text) from public;
grant execute on function public.guest_permit_status_for(text, text) to anon, authenticated;
