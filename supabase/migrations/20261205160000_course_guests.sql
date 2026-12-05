-- GUEST LEARNERS (founder 2026-12-04: "People outside of Lichen should be able
-- to enroll… they shouldn't have to join Lichen to join a course, but they
-- should be invited to join Lichen as an alpha tester"; 2026-12-05: "They can
-- pay for courses as well as do free courses"). docs/COURSES_EVENTS.md §12–13.
--
-- The event-guest pattern: a guest's own token IS the authorization, every
-- guest door is a SECURITY DEFINER function, nothing anon can read a table.
--   course_links  — one shareable link per course + who it lets in
--                   (off · anyone · invited · ask), makers only.
--   course_guests — one row per person off Lichen, keyed by email/phone;
--                   status invited · requested · awaiting_payment · enrolled ·
--                   declined; their own ticked lessons in `done`.
-- Each course a guest is enrolled into uses one shared guest permit
-- (use_guest_permit, utility 'courses'). Paid courses: card through Lichen's
-- Stripe (course-checkout guest mode → record_course_guest_payment), the same
-- 1:1 mint to the teacher as a member's card payment.

create or replace function public.is_course_maker(p_collection uuid, p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $f$
  select p_uid is not null and exists (select 1 from public._course_makers(p_collection) m where m = p_uid);
$f$;
revoke all on function public.is_course_maker(uuid, uuid) from public, anon;
grant execute on function public.is_course_maker(uuid, uuid) to authenticated;

create table if not exists public.course_links (
  collection_id uuid primary key references public.collections(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  access text not null default 'off' check (access in ('off', 'anyone', 'invited', 'ask')),
  updated_at timestamptz not null default now()
);
alter table public.course_links enable row level security;
revoke all on public.course_links from anon;
drop policy if exists "course links makers" on public.course_links;
create policy "course links makers" on public.course_links for select to authenticated
  using (public.is_course_maker(collection_id, auth.uid()));

create table if not exists public.course_guests (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references public.collections(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(20), 'hex'),
  name text not null check (length(name) between 1 and 120),
  email text check (email is null or length(email) <= 254),
  phone text check (phone is null or length(phone) <= 40),
  contact_key text not null,
  status text not null default 'invited'
    check (status in ('invited', 'requested', 'awaiting_payment', 'enrolled', 'declined')),
  done uuid[] not null default '{}',
  invited_by uuid references public.profiles(id) on delete set null,
  opened_at timestamptz, last_opened_at timestamptz, enrolled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (collection_id, contact_key),
  check (email is not null or phone is not null)
);
alter table public.course_guests enable row level security;
revoke all on public.course_guests from anon;
drop policy if exists "course guests makers read" on public.course_guests;
create policy "course guests makers read" on public.course_guests for select to authenticated
  using (public.is_course_maker(collection_id, auth.uid()));
drop policy if exists "course guests makers delete" on public.course_guests;
create policy "course guests makers delete" on public.course_guests for delete to authenticated
  using (public.is_course_maker(collection_id, auth.uid()));

alter table public.course_payments add column if not exists guest_id uuid references public.course_guests(id) on delete set null;

insert into public.notification_kinds (kind, label, hint, grp, sort, types)
values ('course_guests', 'People outside Lichen in your courses', 'Someone asks to take your course, or joins it', 'Courses', 43, array['course_guest'])
on conflict (kind) do nothing;

-- The course as the open web may see it (no lesson bodies, no materials).
create or replace function public._course_public(p_collection uuid)
returns jsonb language sql stable security definer set search_path = public as $f$
  select jsonb_build_object(
    'id', c.id, 'name', c.name, 'description', c.description, 'kind', c.kind,
    'level', c.details->>'level', 'format', c.details->>'format', 'length', c.details->>'length',
    'for_whom', c.details->>'forWhom', 'cover', c.details->>'coverUrl',
    'price_cents', public.course_price_cents(c.details),
    'price_words', c.details->>'price',
    'sessions', coalesce(c.details->'sessions', '[]'::jsonb),
    'modules', coalesce(c.details->'modules', '[]'::jsonb),
    'lesson_min', coalesce(c.details->'lessonMin', '{}'::jsonb),
    'teacher', coalesce(s.name, p.full_name, 'A Lichen member'),
    'teacher_avatar', coalesce(s.avatar_url, p.avatar_url),
    'downloadable', coalesce((c.details->>'downloadable')::boolean, true) and not coalesce((c.details->>'protectedTeaching')::boolean, false),
    'lessons', coalesce((
      select jsonb_agg(jsonb_build_object('id', po.id, 'title', coalesce(nullif(po.title, ''), left(po.body, 80))) order by ci.position)
        from collection_items ci join posts po on po.id = ci.target_id
       where ci.collection_id = c.id and ci.target_type = 'post'), '[]'::jsonb))
    from collections c
    left join profiles p on p.id = c.owner_id
    left join spaces s on s.id = c.space_id
   where c.id = p_collection;
$f$;
revoke all on function public._course_public(uuid) from public, anon, authenticated;

-- What an enrolled guest may read: the lessons' own words and media, and the
-- materials list (opened through the course-guest edge function).
create or replace function public._course_guest_content(p_collection uuid)
returns jsonb language sql stable security definer set search_path = public as $f$
  select jsonb_build_object(
    'lessons', coalesce((
      select jsonb_agg(jsonb_build_object('id', po.id,
               'title', coalesce(nullif(po.title, ''), left(po.body, 80)),
               'body', po.body, 'media', coalesce(po.details->'media', '[]'::jsonb),
               'image', po.image_url) order by ci.position)
        from collection_items ci join posts po on po.id = ci.target_id
       where ci.collection_id = c.id and ci.target_type = 'post'), '[]'::jsonb),
    'materials', coalesce(c.details->'materials', '{}'::jsonb),
    'material_download', coalesce(c.details->'materialDownload', '{}'::jsonb),
    'credits', coalesce(c.details->'credits', '{}'::jsonb),
    'items', coalesce((
      select jsonb_agg(x) from (
        select jsonb_build_object('key', 'doc:' || d.id, 'type', 'doc', 'id', d.id, 'title', d.title, 'kind', d.kind) x
          from collection_items ci join chat_docs d on d.id = ci.target_id
         where ci.collection_id = c.id and ci.target_type = 'doc'
        union all
        select jsonb_build_object('key', 'file:' || f.id, 'type', 'file', 'id', f.id, 'title', f.title, 'kind', f.kind)
          from collection_items ci join drive_files f on f.id = ci.target_id
         where ci.collection_id = c.id and ci.target_type = 'file') q), '[]'::jsonb))
    from collections c where c.id = p_collection;
$f$;
revoke all on function public._course_guest_content(uuid) from public, anon, authenticated;

-- A guest is in: stamp enrolled, use a permit, bell the makers.
create or replace function public._course_guest_enroll(p_guest uuid)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare g record; c record; v_permit jsonb; v_m uuid;
begin
  select * into g from course_guests where id = p_guest;
  select * into c from collections where id = g.collection_id;
  v_permit := public.use_guest_permit('courses', coalesce(g.email, g.phone), 'collection', c.id, null);
  if (v_permit->>'enforce')::boolean and (v_permit->>'over')::boolean then
    raise exception 'You''ve taken three courses as a guest. Becoming a member opens every course on Lichen — and the rest of the collaborative with it.';
  end if;
  update course_guests set status = 'enrolled', enrolled_at = coalesce(enrolled_at, now()) where id = p_guest;
  for v_m in select * from public._course_makers(c.id) loop
    perform public.notify(v_m, 'home', c.space_id, 'course_guest',
      g.name || ' joined ' || c.name, 'From outside Lichen, as a guest learner.', '/collections/' || c.id || '?manage=1#guests', null);
  end loop;
  return v_permit;
end $f$;
revoke all on function public._course_guest_enroll(uuid) from public, anon, authenticated;

-- ── Makers ──────────────────────────────────────────────────────────────
create or replace function public.set_course_link(p_collection uuid, p_access text, p_rotate boolean default false)
returns text language plpgsql security definer set search_path = public as $f$
declare v_tok text;
begin
  if not public.is_course_maker(p_collection, auth.uid()) then raise exception 'Only the course''s makers can change its link.'; end if;
  if p_access not in ('off', 'anyone', 'invited', 'ask') then raise exception 'Unknown link setting.'; end if;
  insert into course_links (collection_id, access) values (p_collection, p_access)
  on conflict (collection_id) do update set access = excluded.access, updated_at = now(),
    token = case when p_rotate then encode(extensions.gen_random_bytes(16), 'hex') else course_links.token end
  returning token into v_tok;
  return v_tok;
end $f$;
revoke all on function public.set_course_link(uuid, text, boolean) from public, anon;
grant execute on function public.set_course_link(uuid, text, boolean) to authenticated;

create or replace function public.invite_course_guest(p_collection uuid, p_name text, p_contact text)
returns uuid language plpgsql security definer set search_path = public as $f$
declare c record; v_key text; v_id uuid; v_mail text; v_phone text;
begin
  if not public.is_course_maker(p_collection, auth.uid()) then raise exception 'Only the course''s makers can invite people.'; end if;
  select * into c from collections where id = p_collection;
  if c.kind not in ('course', 'path') then raise exception 'That isn''t a course.'; end if;
  v_key := public._guest_contact_key(p_contact);
  if v_key is null then raise exception 'That doesn''t look like an email or a phone number.'; end if;
  if p_contact ~ '@' then v_mail := lower(trim(p_contact)); else v_phone := trim(p_contact); end if;
  insert into course_guests (collection_id, name, email, phone, contact_key, status, invited_by)
  values (p_collection, coalesce(nullif(trim(p_name), ''), split_part(coalesce(v_mail, v_phone), '@', 1)), v_mail, v_phone, v_key, 'invited', auth.uid())
  on conflict (collection_id, contact_key) do update set
    status = case when course_guests.status in ('requested', 'declined') then 'invited' else course_guests.status end,
    invited_by = coalesce(course_guests.invited_by, excluded.invited_by)
  returning id into v_id;
  return v_id;
end $f$;
revoke all on function public.invite_course_guest(uuid, text, text) from public, anon;
grant execute on function public.invite_course_guest(uuid, text, text) to authenticated;

-- Approve an ask (→ in, or awaiting payment on a priced course) or say not this time.
create or replace function public.decide_course_guest(p_guest uuid, p_ok boolean)
returns text language plpgsql security definer set search_path = public as $f$
declare g record; c record;
begin
  select * into g from course_guests where id = p_guest;
  if g is null or not public.is_course_maker(g.collection_id, auth.uid()) then raise exception 'Nothing to decide.'; end if;
  if g.status <> 'requested' then raise exception 'They''re not waiting on you.'; end if;
  select * into c from collections where id = g.collection_id;
  if not p_ok then update course_guests set status = 'declined' where id = p_guest; return 'declined'; end if;
  if public.course_price_cents(c.details) is not null then
    update course_guests set status = 'awaiting_payment' where id = p_guest; return 'awaiting_payment';
  end if;
  perform public._course_guest_enroll(p_guest);
  return 'enrolled';
end $f$;
revoke all on function public.decide_course_guest(uuid, boolean) from public, anon;
grant execute on function public.decide_course_guest(uuid, boolean) to authenticated;

-- ── Guests (anon) ───────────────────────────────────────────────────────
-- The course behind a shareable link, open-web view.
create or replace function public.course_by_link(p_link text)
returns jsonb language plpgsql stable security definer set search_path = public as $f$
declare l record; c record;
begin
  select * into l from course_links where token = p_link;
  if l is null or l.access = 'off' then return null; end if;
  select * into c from collections where id = l.collection_id;
  if c is null or not c.is_public or c.kind not in ('course', 'path') then return null; end if;
  return public._course_public(c.id) || jsonb_build_object('access', l.access);
end $f$;
revoke all on function public.course_by_link(text) from public;
grant execute on function public.course_by_link(text) to anon, authenticated;

-- Join through the link. Returns {token, status, member}.
create or replace function public.guest_course_join(p_link text, p_name text, p_contact text)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare l record; c record; v_key text; g record; v_id uuid; v_mail text; v_phone text; v_member boolean := false;
        v_status text; v_m uuid; v_pending int;
begin
  select * into l from course_links where token = p_link;
  if l is null or l.access = 'off' then raise exception 'This link isn''t open anymore — ask the teacher for a new one.'; end if;
  select * into c from collections where id = l.collection_id;
  if c is null or not c.is_public then raise exception 'This course isn''t open right now.'; end if;
  v_key := public._guest_contact_key(p_contact);
  if v_key is null then raise exception 'Type the email or phone number you''d like to use.'; end if;
  if p_contact ~ '@' then
    v_mail := lower(trim(p_contact));
    v_member := exists (select 1 from auth.users u where lower(u.email) = v_mail);
  else v_phone := trim(p_contact); end if;

  select * into g from course_guests where collection_id = c.id and contact_key = v_key;
  if g.id is not null then
    if g.status = 'declined' then raise exception 'The teacher hasn''t added you to this course this time.'; end if;
    return jsonb_build_object('token', g.token, 'status', g.status, 'member', v_member);
  end if;

  if l.access = 'invited' then
    raise exception 'This course is for people the teacher invited — check you typed the email or phone they used.';
  end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Add your name so the teacher knows who you are.'; end if;
  v_status := case when l.access = 'ask' then 'requested'
                   when public.course_price_cents(c.details) is not null then 'awaiting_payment'
                   else 'enrolled' end;
  if v_status = 'requested' then
    select count(*) into v_pending from course_guests where collection_id = c.id and status = 'requested';
    if v_pending >= 50 then raise exception 'Lots of people are waiting on the teacher right now — try again in a little while.'; end if;
  end if;
  insert into course_guests (collection_id, name, email, phone, contact_key, status)
  values (c.id, left(trim(p_name), 120), v_mail, v_phone, v_key, case when v_status = 'enrolled' then 'invited' else v_status end)
  returning id into v_id;
  if v_status = 'enrolled' then perform public._course_guest_enroll(v_id);
  elsif v_status = 'requested' then
    for v_m in select * from public._course_makers(c.id) loop
      perform public.notify(v_m, 'home', c.space_id, 'course_guest',
        left(trim(p_name), 120) || ' asks to take ' || c.name, 'From outside Lichen. Say yes or not this time.',
        '/collections/' || c.id || '?manage=1#guests', null);
    end loop;
  end if;
  select * into g from course_guests where id = v_id;
  return jsonb_build_object('token', g.token, 'status', g.status, 'member', v_member);
end $f$;
revoke all on function public.guest_course_join(text, text, text) from public;
grant execute on function public.guest_course_join(text, text, text) to anon, authenticated;

-- An invited guest accepts (free → in; priced → pay next).
create or replace function public.guest_course_accept(p_token text)
returns text language plpgsql security definer set search_path = public as $f$
declare g record; c record;
begin
  select * into g from course_guests where token = p_token;
  if g is null then raise exception 'This link isn''t valid.'; end if;
  if g.status <> 'invited' then return g.status; end if;
  select * into c from collections where id = g.collection_id;
  if not c.is_public then raise exception 'This course isn''t open right now.'; end if;
  if public.course_price_cents(c.details) is not null then
    update course_guests set status = 'awaiting_payment' where id = g.id; return 'awaiting_payment';
  end if;
  perform public._course_guest_enroll(g.id);
  return 'enrolled';
end $f$;
revoke all on function public.guest_course_accept(text) from public;
grant execute on function public.guest_course_accept(text) to anon, authenticated;

-- A guest's own page.
create or replace function public.guest_course(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare g record; c record; v jsonb;
begin
  select * into g from course_guests where token = p_token;
  if g is null then return null; end if;
  select * into c from collections where id = g.collection_id;
  if c is null then return null; end if;
  update course_guests set opened_at = coalesce(opened_at, now()), last_opened_at = now() where id = g.id;
  v := public._course_public(c.id) || jsonb_build_object(
    'guest_name', g.name, 'status', g.status, 'done', to_jsonb(g.done),
    'published', c.is_public,
    'permits', public.guest_permit_status('courses', coalesce(g.email, g.phone)),
    'pay_pending', exists (select 1 from course_payments where guest_id = g.id and status = 'pending'),
    'pay_failed', exists (select 1 from course_payments where guest_id = g.id and status = 'failed')
                  and not exists (select 1 from course_payments where guest_id = g.id and status in ('pending', 'paid')));
  if g.status = 'enrolled' and c.is_public then v := v || public._course_guest_content(c.id); end if;
  return v;
end $f$;
revoke all on function public.guest_course(text) from public;
grant execute on function public.guest_course(text) to anon, authenticated;

create or replace function public.guest_course_tick(p_token text, p_post uuid, p_done boolean)
returns uuid[] language plpgsql security definer set search_path = public as $f$
declare g record; v uuid[];
begin
  select * into g from course_guests where token = p_token;
  if g is null or g.status <> 'enrolled' then raise exception 'Enroll first.'; end if;
  if not exists (select 1 from collection_items where collection_id = g.collection_id and target_type = 'post' and target_id = p_post) then
    raise exception 'That lesson isn''t in this course.';
  end if;
  update course_guests set done = case when p_done then array(select distinct unnest(done || p_post)) else array_remove(done, p_post) end
   where id = g.id returning done into v;
  return v;
end $f$;
revoke all on function public.guest_course_tick(text, uuid, boolean) from public;
grant execute on function public.guest_course_tick(text, uuid, boolean) to anon, authenticated;

-- ── Card payment for a guest (webhook only) ─────────────────────────────
create or replace function public.record_course_guest_payment(p_guest uuid, p_session text, p_amount_cents integer)
returns uuid language plpgsql security definer set search_path = public as $f$
declare g record; c record; v_pay uuid; v_ledger uuid; v_st text; v_amt numeric; v_txt text; v_pref text; v_burn uuid; v_admin record;
begin
  if p_guest is null or p_session is null or coalesce(p_amount_cents, 0) <= 0 then raise exception 'Bad payment.'; end if;
  select * into g from course_guests where id = p_guest;
  if g is null then raise exception 'No such guest.'; end if;
  select * into c from collections where id = g.collection_id;
  select id, status, ledger_entry_id into v_pay, v_st, v_ledger from course_payments where stripe_session_id = p_session;
  if v_st = 'paid' then return v_ledger; end if;
  if v_pay is null then
    insert into course_payments (collection_id, guest_id, amount_cents, method, stripe_session_id)
    values (c.id, g.id, p_amount_cents, 'card', p_session) returning id into v_pay;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(case when c.space_id is null then 'profile:' || c.owner_id::text else 'space:' || c.space_id::text end, 42));
  v_amt := round(p_amount_cents / 100.0, 2);
  v_txt := trim(trailing '.' from trim(trailing '0' from to_char(v_amt, 'FM999999990.00')));
  insert into ledger_entries (from_type, from_id, to_type, to_id, amount, context, memo, ref_type, ref_id)
  values (null, null, case when c.space_id is null then 'profile' else 'space' end, coalesce(c.space_id, c.owner_id),
          v_amt, 'sale', 'Course — ' || c.name || ' (guest)', 'collection', c.id)
  returning id into v_ledger;
  update course_payments set amount_cents = p_amount_cents, status = 'paid', paid_at = now(), ledger_entry_id = v_ledger where id = v_pay;
  -- In even if a permit would be over: they paid.
  update course_guests set status = 'enrolled', enrolled_at = coalesce(enrolled_at, now()) where id = g.id;
  perform public.use_guest_permit('courses', coalesce(g.email, g.phone), 'collection', c.id, null);
  if c.space_id is null then
    select payout_pref into v_pref from profiles where id = c.owner_id;
    if v_pref = 'auto_cashout' then
      insert into ledger_entries (from_type, from_id, to_type, to_id, amount, context, memo, ref_type, ref_id)
      values ('profile', c.owner_id, null, null, v_amt, 'cashout', 'Auto cash-out — course payment', 'collection', c.id)
      returning id into v_burn;
      insert into payout_requests (profile_id, amount, source, burn_ledger_id) values (c.owner_id, v_amt, 'auto', v_burn);
      perform public.notify(c.owner_id, 'currentcy', null, 'course_paid',
        g.name || ' paid $' || v_txt || ' for ' || c.name, 'A guest from outside Lichen. Queued for cash-out, as you chose.', '/collections/' || c.id || '?manage=1#guests', null);
      for v_admin in select pr.id from profiles pr where pr.is_admin and pr.id <> c.owner_id loop
        perform public.notify(v_admin.id, 'currentcy', null, 'currentcy', 'Cash-out to pay: $' || v_txt,
          'A course payment queued for auto cash-out — the Payouts desk has it.', '/admin/supporters#payouts', null);
      end loop;
    else
      perform public.notify(c.owner_id, 'currentcy', null, 'course_paid',
        g.name || ' paid $' || v_txt || ' for ' || c.name, 'A guest from outside Lichen. ' || v_txt || ' Current is in your wallet.', '/collections/' || c.id || '?manage=1#guests', null);
    end if;
  else
    for v_admin in select m.profile_id from space_members m where m.space_id = c.space_id and m.role in ('admin','super_admin') loop
      perform public.notify(v_admin.profile_id, 'currentcy', c.space_id, 'course_paid',
        g.name || ' paid $' || v_txt || ' for ' || c.name, 'A guest from outside Lichen. ' || v_txt || ' Current landed in the treasury.', '/collections/' || c.id || '?manage=1#guests', null);
    end loop;
  end if;
  return v_ledger;
end $f$;
revoke all on function public.record_course_guest_payment(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.record_course_guest_payment(uuid, text, integer) to service_role;

-- The course-guest edge function calls these with the service role.
grant execute on function public.guest_course_accept(text) to service_role;
grant execute on function public.is_course_maker(uuid, uuid) to service_role;
