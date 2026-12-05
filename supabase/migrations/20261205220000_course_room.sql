-- THE COURSE ROOM (founder 2026-12-04, COURSES_EVENTS §13a; built 2026-12-05 on
-- Main's guest login): every course gets ONE group chat — teacher, enrolled
-- members, and enrolled guests who have signed in with their guest login.
-- A guest talks inside the course; starting a DM with anyone needs membership.
-- Born lazily the first time someone eligible opens it; seats are taken the same
-- way, so nobody is ever put in a room they didn't open.

alter table public.chats drop constraint if exists chats_kind_check;
alter table public.chats add constraint chats_kind_check check (kind = any (array[
  'organization','community','group','place','care_team','direct','event','help',
  'space_dm','suggestion','course']));
alter table public.chats add column if not exists collection_id uuid
  references public.collections(id) on delete cascade;
create unique index if not exists chats_course_room_uidx on public.chats (collection_id)
  where kind = 'course';

-- Who may sit in a course's room: its makers, members enrolled in it, and a
-- guest account whose own email/phone matches an enrolled guest pass for it.
create or replace function public._course_room_eligible(p_collection uuid, p_uid uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_mail text; v_phone text; v_keys text[];
begin
  if p_uid is null then return false; end if;
  if public.is_course_maker(p_collection, p_uid) then return true; end if;
  if exists (select 1 from collection_enrollments where collection_id = p_collection and profile_id = p_uid) then
    return true;
  end if;
  if not public.is_guest(p_uid) then return false; end if;
  select lower(u.email), coalesce(u.phone, p.phone) into v_mail, v_phone
    from auth.users u left join profiles p on p.id = u.id where u.id = p_uid;
  v_keys := array_remove(array[public._guest_contact_key(v_mail), public._guest_contact_key(v_phone)], null);
  return exists (select 1 from course_guests g
                  where g.collection_id = p_collection and g.status = 'enrolled'
                    and g.contact_key = any(v_keys));
end $$;
revoke all on function public._course_room_eligible(uuid, uuid) from public, anon, authenticated;

create or replace function public.ensure_course_room(p_collection uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_chat uuid; v_name text; v_owner uuid; v_kind text;
begin
  if v_me is null then raise exception 'Please sign in first.'; end if;
  select name, owner_id, kind into v_name, v_owner, v_kind from collections where id = p_collection;
  if v_name is null or v_kind not in ('course', 'path') then raise exception 'That course isn''t here.'; end if;
  if not public._course_room_eligible(p_collection, v_me) then
    raise exception 'The course room is for its teacher and the people taking it.';
  end if;
  select id into v_chat from chats where kind = 'course' and collection_id = p_collection;
  if v_chat is null then
    insert into chats (kind, collection_id, title) values ('course', p_collection, v_name)
      on conflict (collection_id) where kind = 'course' do nothing
      returning id into v_chat;
    if v_chat is null then
      select id into v_chat from chats where kind = 'course' and collection_id = p_collection;
    end if;
    if v_owner is not null then
      insert into chat_members (chat_id, profile_id) values (v_chat, v_owner) on conflict do nothing;
    end if;
  end if;
  insert into chat_members (chat_id, profile_id) values (v_chat, v_me) on conflict do nothing;
  return v_chat;
end $$;
revoke all on function public.ensure_course_room(uuid) from public, anon;
grant execute on function public.ensure_course_room(uuid) to authenticated;

-- A guest pass that ends (retention, a removal) takes its guest's seat with it.
-- A guest who JOINED keeps theirs: carry-over deletes the pass only after the
-- account stopped being a guest.
create or replace function public.course_guest_leaves_room() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from chat_members m
   using chats c, profiles p, auth.users u
   where c.id = m.chat_id and c.kind = 'course' and c.collection_id = old.collection_id
     and p.id = m.profile_id and p.is_guest and u.id = p.id
     and old.contact_key in (public._guest_contact_key(lower(u.email)),
                             public._guest_contact_key(coalesce(u.phone, p.phone)))
     and not public._course_room_eligible(old.collection_id, p.id);
  return old;
exception when others then return old;
end $$;
drop trigger if exists course_guest_leaves_room on public.course_guests;
create trigger course_guest_leaves_room after delete on public.course_guests
  for each row execute function public.course_guest_leaves_room();

-- A member who un-enrolls leaves the room too (makers stay).
create or replace function public.course_enrollment_leaves_room() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public._course_room_eligible(old.collection_id, old.profile_id) then
    delete from chat_members m using chats c
     where c.id = m.chat_id and c.kind = 'course' and c.collection_id = old.collection_id
       and m.profile_id = old.profile_id;
  end if;
  return old;
exception when others then return old;
end $$;
drop trigger if exists course_enrollment_leaves_room on public.collection_enrollments;
create trigger course_enrollment_leaves_room after delete on public.collection_enrollments
  for each row execute function public.course_enrollment_leaves_room();

-- Guests talk inside their course; starting a direct message needs membership.
create or replace function public.ensure_direct_chat(p_other uuid)
 returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare
  v_me   uuid := auth.uid();
  v_key  text;
  v_chat uuid;
begin
  if v_me is null then raise exception 'Not signed in'; end if;
  if public.is_guest(v_me) then
    raise exception 'As a guest you can talk in your course''s room. Messaging people directly is part of membership.';
  end if;
  if p_other is null or p_other = v_me then raise exception 'Invalid recipient'; end if;
  if not exists (select 1 from public.profiles where id = p_other) then
    raise exception 'No such member';
  end if;

  v_key := case when v_me < p_other
                then v_me::text || ':' || p_other::text
                else p_other::text || ':' || v_me::text end;

  select id into v_chat from public.chats where direct_key = v_key;
  if v_chat is null then
    insert into public.chats (kind, direct_key, title)
    values ('direct', v_key, null)
    on conflict (direct_key) where direct_key is not null do nothing
    returning id into v_chat;

    if v_chat is null then
      select id into v_chat from public.chats where direct_key = v_key;
    end if;

    insert into public.chat_members (chat_id, profile_id) values (v_chat, v_me)    on conflict do nothing;
    insert into public.chat_members (chat_id, profile_id) values (v_chat, p_other) on conflict do nothing;
  end if;

  return v_chat;
end;
$function$;
