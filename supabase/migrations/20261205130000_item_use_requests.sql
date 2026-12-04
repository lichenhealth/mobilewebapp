-- ASK, DON'T DENY — USE PERMISSIONS (founder 2026-12-04: "If you wanna use
-- someone's content in your course, that might be shared with you but isn't
-- yours, instead of denying you the permission, it pings the person and asks
-- if you can use it in your course"; "build both"). A PLATFORM layer
-- (docs/COURSES_EVENTS.md §10–11) — courses are its first user; use_kind
-- leaves room for art/library.
--
-- * Your own item attaches at once (unchanged).
-- * Someone else's item you can SEE → a request: a chat message to the owner
--   carrying a card. Nothing attaches until the OWNER taps Yes (optionally
--   with conditions: cite me, a discount for a group, their own words).
-- * Standing yes: the owner's profile default (content_use_default='lichen')
--   or a per-item "anyone on Lichen may use this in courses" → attaches at once.
-- * Allowed items are placed BY REFERENCE; learners read them read-only
--   through course_can_read_item(). Take it back any time → it steps out of
--   the course and the lesson shows an honest stub.

alter table public.profiles add column if not exists content_use_default text not null default 'ask'
  check (content_use_default in ('ask', 'lichen'));
grant select (content_use_default) on public.profiles to authenticated;

create table if not exists public.item_use_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  use_kind text not null default 'course' check (use_kind in ('course', 'art', 'library', 'any')),
  collection_id uuid references public.collections(id) on delete cascade,
  lesson_key text check (lesson_key is null or length(lesson_key) <= 64),
  target_type text not null check (target_type in ('doc', 'file', 'post')),
  target_id uuid not null,
  item_title text,
  message text check (message is null or length(message) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn', 'revoked')),
  conditions jsonb not null default '[]'::jsonb check (jsonb_typeof(conditions) = 'array'),
  standing boolean not null default false,   -- approved by a standing yes, no tap needed
  chat_message_id uuid,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists item_use_requests_live
  on public.item_use_requests (requester_id, collection_id, target_type, target_id)
  where status in ('pending', 'approved');
create index if not exists item_use_requests_owner on public.item_use_requests (owner_id, status);
alter table public.item_use_requests enable row level security;
revoke all on public.item_use_requests from anon;
drop policy if exists "use requests parties" on public.item_use_requests;
create policy "use requests parties" on public.item_use_requests for select to authenticated
  using (requester_id = auth.uid() or owner_id = auth.uid());

create table if not exists public.item_use_settings (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('doc', 'file', 'post')),
  target_id uuid not null,
  use_kind text not null default 'course' check (use_kind in ('course', 'art', 'library', 'any')),
  audience text not null default 'lichen' check (audience in ('lichen')),
  created_at timestamptz not null default now(),
  primary key (target_type, target_id, use_kind)
);
alter table public.item_use_settings enable row level security;
revoke all on public.item_use_settings from anon;
drop policy if exists "use settings owner" on public.item_use_settings;
create policy "use settings owner" on public.item_use_settings for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- An approved grant lets the item into that collection, whoever inserts it.
create or replace function public.item_use_granted(p_collection uuid, p_type text, p_id uuid)
returns boolean language sql stable security definer set search_path = public as $f$
  select exists (select 1 from item_use_requests r where r.collection_id = p_collection
                 and r.target_type = p_type and r.target_id = p_id and r.status = 'approved');
$f$;
revoke all on function public.item_use_granted(uuid, text, uuid) from public, anon;

create or replace function public.enforce_folder_file()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare v_ok boolean;
begin
  if new.target_type = 'post' then return new; end if;
  -- The service role (the assistant's own tools) has already checked
  -- ownership against the member it acts for.
  if auth.uid() is null then return new; end if;
  -- The owner said yes to this course using it (item_use_requests).
  if public.item_use_granted(new.collection_id, new.target_type, new.target_id) then return new; end if;
  if new.target_type = 'doc' then
    select exists(select 1 from chat_docs d where d.id = new.target_id and d.created_by = auth.uid() and d.chat_id is null) into v_ok;
  else
    select exists(select 1 from drive_files f where f.id = new.target_id and f.profile_id = auth.uid()) into v_ok;
  end if;
  if not v_ok then
    raise exception 'Only your own Drive files can go in a folder — ask its owner to use it in your course.';
  end if;
  return new;
end $function$;

create or replace function public.enforce_weaveable()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare v_author uuid; v_noweave text;
begin
  if new.target_type <> 'post' then return new; end if;
  if public.item_use_granted(new.collection_id, new.target_type, new.target_id) then return new; end if;
  select p.author_id, p.details->>'noWeave' into v_author, v_noweave
    from posts p where p.id = new.target_id;
  if v_author is null then return new; end if;  -- not a post row; nothing to guard
  if v_author <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
     and v_noweave = 'true' then
    raise exception 'They keep this piece out of others'' collections.';
  end if;
  return new;
end $function$;

-- Place an approved item in the course (definer: credits ride details).
create or replace function public._grant_item_use(p_req uuid)
returns void language plpgsql security definer set search_path = public as $f$
declare r record; v_pos int; v_key text; v_name text; v_cite boolean; v_mat jsonb; v_lk text;
begin
  select * into r from item_use_requests where id = p_req and status = 'approved';
  if r is null or r.collection_id is null then return; end if;
  select coalesce(max(position), -1) + 1 into v_pos from collection_items where collection_id = r.collection_id;
  insert into collection_items (collection_id, target_type, target_id, position)
  values (r.collection_id, r.target_type, r.target_id, v_pos) on conflict do nothing;
  v_key := r.target_type || ':' || r.target_id;
  select coalesce(full_name, 'A member') into v_name from profiles where id = r.owner_id;
  v_cite := exists (select 1 from jsonb_array_elements(r.conditions) c where c->>'kind' = 'cite');
  update collections c set details =
    jsonb_set(coalesce(c.details, '{}'::jsonb), '{credits}',
      coalesce(c.details->'credits', '{}'::jsonb) || jsonb_build_object(v_key,
        jsonb_build_object('by', v_name, 'profile', r.owner_id, 'cite', v_cite)))
  where c.id = r.collection_id;
  -- Docs/files go under the lesson they were asked for.
  if r.target_type in ('doc', 'file') then
    v_lk := coalesce(nullif(r.lesson_key, ''), '_course');
    select coalesce(details->'materials', '{}'::jsonb) into v_mat from collections where id = r.collection_id;
    if not coalesce((v_mat->v_lk) ? v_key, false) then
      v_mat := jsonb_set(v_mat, array[v_lk], coalesce(v_mat->v_lk, '[]'::jsonb) || to_jsonb(v_key));
      update collections set details = jsonb_set(coalesce(details, '{}'::jsonb), '{materials}', v_mat) where id = r.collection_id;
    end if;
  end if;
end $f$;
revoke all on function public._grant_item_use(uuid) from public, anon, authenticated;

-- Ask to use someone else's item in a course you make.
create or replace function public.request_item_use(p_collection uuid, p_lesson text, p_type text, p_id uuid, p_message text default null)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare me uuid := auth.uid(); c record; v_owner uuid; v_title text; v_visible boolean; v_noweave boolean := false;
        v_req uuid; v_existing record; v_chat uuid; v_msg uuid; v_body text; v_standing boolean; v_me text;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  select * into c from collections where id = p_collection;
  if c is null or c.kind not in ('course', 'path') then raise exception 'No such course.'; end if;
  if not (c.owner_id = me or (c.space_id is not null and has_space_duty(c.space_id, me, collection_duty(c.kind)))) then
    raise exception 'Only the people who make this course can add to it.';
  end if;
  if p_type = 'doc' then
    select created_by, title into v_owner, v_title from chat_docs where id = p_id and chat_id is null;
    v_visible := public.can_see_chat_doc(p_id, me);
  elsif p_type = 'file' then
    select profile_id, coalesce(title, 'A file') into v_owner, v_title from drive_files where id = p_id;
    v_visible := public.course_can_read_item('file', p_id, me);
  elsif p_type = 'post' then
    select author_id, coalesce(nullif(title, ''), left(body, 60)), coalesce(details->>'noWeave', '') = 'true'
      into v_owner, v_title, v_noweave from posts where id = p_id and is_public;
    v_visible := v_owner is not null;
  else
    raise exception 'That can''t go in a course.';
  end if;
  if v_owner is null or not coalesce(v_visible, false) then raise exception 'You can only ask for something you can see.'; end if;
  if v_owner = me then raise exception 'It''s yours — just add it.'; end if;

  select * into v_existing from item_use_requests
   where requester_id = me and collection_id = p_collection and target_type = p_type and target_id = p_id
     and status in ('pending', 'approved') limit 1;
  if v_existing.id is not null then
    return jsonb_build_object('status', v_existing.status, 'request_id', v_existing.id);
  end if;

  -- A standing yes (never for a post its author keeps out of collections).
  v_standing := not v_noweave and (
    exists (select 1 from profiles where id = v_owner and content_use_default = 'lichen')
    or exists (select 1 from item_use_settings s where s.target_type = p_type and s.target_id = p_id
               and s.use_kind in ('course', 'any') and s.audience = 'lichen'));

  insert into item_use_requests (requester_id, owner_id, collection_id, lesson_key, target_type, target_id, item_title, message,
                                 status, standing, decided_at)
  values (me, v_owner, p_collection, nullif(left(coalesce(p_lesson, ''), 64), ''), p_type, p_id, left(v_title, 200),
          nullif(left(trim(coalesce(p_message, '')), 1000), ''),
          case when v_standing then 'approved' else 'pending' end, v_standing, case when v_standing then now() end)
  returning id into v_req;

  select coalesce(full_name, 'A member') into v_me from profiles where id = me;
  if v_standing then
    perform public._grant_item_use(v_req);
    perform public.notify(v_owner, 'home', null, 'use_request_answered',
      v_me || ' is using «' || left(v_title, 80) || '» in their course',
      'You let anyone on Lichen use your content in courses. «' || c.name || '» credits you.',
      '/profile#privacy', me);
    return jsonb_build_object('status', 'approved', 'request_id', v_req);
  end if;

  -- The ask travels as a chat message, so it reads like a person asking.
  v_chat := public.ensure_direct_chat(v_owner);
  v_body := 'I''d like to use «' || left(v_title, 120) || '» in my course «' || c.name || '».'
         || coalesce(E'\n\n' || nullif(trim(coalesce(p_message, '')), ''), '');
  insert into chat_messages (chat_id, sender_id, body, attachments)
  values (v_chat, me, left(v_body, 2000), jsonb_build_array(jsonb_build_object('type', 'use_request', 'url', v_req)))
  returning id into v_msg;
  update item_use_requests set chat_message_id = v_msg where id = v_req;
  return jsonb_build_object('status', 'pending', 'request_id', v_req, 'chat_id', v_chat);
end $f$;
revoke all on function public.request_item_use(uuid, text, text, uuid, text) from public, anon;
grant execute on function public.request_item_use(uuid, text, text, uuid, text) to authenticated;

-- The owner answers: yes (with any conditions) or no. p_always = let anyone
-- on Lichen use THIS item in courses from now on.
create or replace function public.answer_item_use(p_request uuid, p_yes boolean, p_conditions jsonb default '[]'::jsonb, p_always boolean default false)
returns text language plpgsql security definer set search_path = public as $f$
declare r record; v_conds jsonb := '[]'::jsonb; e jsonb; v_owner text; v_course text;
begin
  select * into r from item_use_requests where id = p_request;
  if r is null or r.owner_id is distinct from auth.uid() then raise exception 'Only its owner can answer.'; end if;
  if r.status <> 'pending' then raise exception 'That request was already answered.'; end if;
  if p_yes then
    for e in select * from jsonb_array_elements(case when jsonb_typeof(p_conditions) = 'array' then p_conditions else '[]'::jsonb end) loop
      if (e->>'kind') in ('cite', 'discount', 'other') and jsonb_array_length(v_conds) < 5 then
        v_conds := v_conds || jsonb_build_array(jsonb_build_object('kind', e->>'kind', 'text', left(coalesce(e->>'text', ''), 300)));
      end if;
    end loop;
    update item_use_requests set status = 'approved', conditions = v_conds, decided_at = now() where id = p_request;
    perform public._grant_item_use(p_request);
    if p_always then
      insert into item_use_settings (owner_id, target_type, target_id, use_kind) values (auth.uid(), r.target_type, r.target_id, 'course')
      on conflict do nothing;
    end if;
  else
    update item_use_requests set status = 'declined', decided_at = now() where id = p_request;
  end if;
  select coalesce(full_name, 'The owner') into v_owner from profiles where id = r.owner_id;
  select name into v_course from collections where id = r.collection_id;
  perform public.notify(r.requester_id, 'home', null, 'use_request_answered',
    case when p_yes then v_owner || ' said yes' else v_owner || ' said not this time' end,
    case when p_yes then '«' || coalesce(r.item_title, 'Their piece') || '» is in «' || coalesce(v_course, 'your course') || '» now'
           || case when jsonb_array_length(v_conds) > 0 then ', with conditions — see the lesson.' else '.' end
         else 'You asked to use «' || coalesce(r.item_title, 'their piece') || '» in «' || coalesce(v_course, 'your course') || '».' end,
    '/collections/' || r.collection_id || '?manage=1', r.owner_id);
  return case when p_yes then 'approved' else 'declined' end;
end $f$;
revoke all on function public.answer_item_use(uuid, boolean, jsonb, boolean) from public, anon;
grant execute on function public.answer_item_use(uuid, boolean, jsonb, boolean) to authenticated;

-- Take it back (owner) or withdraw the ask (requester). An approved item
-- steps out of the course; the lesson keeps an honest stub.
create or replace function public.revoke_item_use(p_request uuid)
returns text language plpgsql security definer set search_path = public as $f$
declare r record; v_owner boolean; v_key text; v_name text; v_course text;
begin
  select * into r from item_use_requests where id = p_request;
  if r is null or auth.uid() not in (r.owner_id, r.requester_id) then raise exception 'That isn''t yours to change.'; end if;
  if r.status not in ('pending', 'approved') then return r.status; end if;
  v_owner := auth.uid() = r.owner_id;
  update item_use_requests set status = case when v_owner then 'revoked' else 'withdrawn' end, decided_at = now() where id = p_request;
  if r.status = 'approved' then
    delete from collection_items where collection_id = r.collection_id and target_type = r.target_type and target_id = r.target_id
      and not exists (select 1 from collections c where c.id = r.collection_id and c.owner_id = r.owner_id);
    v_key := r.target_type || ':' || r.target_id;
    update collections c set details = jsonb_set(c.details, array['credits', v_key, 'gone'], 'true'::jsonb)
     where c.id = r.collection_id and c.details->'credits' ? v_key;
  end if;
  select name into v_course from collections where id = r.collection_id;
  if v_owner and r.status = 'approved' then
    select coalesce(full_name, 'The owner') into v_name from profiles where id = r.owner_id;
    perform public.notify(r.requester_id, 'home', null, 'use_request_answered',
      v_name || ' took back «' || coalesce(r.item_title, 'their piece') || '»',
      'It''s no longer in «' || coalesce(v_course, 'your course') || '». The lesson says so plainly.',
      '/collections/' || r.collection_id || '?manage=1', r.owner_id);
  end if;
  return case when v_owner then 'revoked' else 'withdrawn' end;
end $f$;
revoke all on function public.revoke_item_use(uuid) from public, anon;
grant execute on function public.revoke_item_use(uuid) to authenticated;

insert into public.notification_kinds (kind, label, hint, grp, sort, types)
select 'content_use', 'Using your content & asks to use others''', 'someone uses your content in a course, or answers your ask', 'Shared with you', 41, array['use_request_answered']
where not exists (select 1 from public.notification_kinds where kind = 'content_use');
