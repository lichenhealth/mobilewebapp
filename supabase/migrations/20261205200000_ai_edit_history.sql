-- UNDO ANYTHING THE AI CHANGES (founder 2026-12-04, dev report d331822d:
-- "the AI agent always keeps two to three changes backlogged. So that the
-- person can ask them to go back to the version before or two versions.
-- Basically control-z.")
--
-- Every write the assistant-feed function makes on a member's behalf carries
-- two request headers (x-lichen-ai-actor = the member, x-lichen-ai-batch =
-- the message that started the reply). A trigger on each AI-editable table
-- records the row as it stood BEFORE the change. Undo puts it back, one AI
-- reply ("one step") at a time, newest first. Pages keep their own
-- page_versions history; this covers everything else the AI writes.

create table if not exists public.ai_edit_history (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  batch       text,
  table_name  text not null,
  row_key     jsonb not null,
  op          text not null check (op in ('insert','update','delete')),
  before      jsonb,
  label       text,
  created_at  timestamptz not null default now(),
  undone_at   timestamptz
);
create index if not exists ai_edit_history_profile_idx on public.ai_edit_history (profile_id, created_at desc);
alter table public.ai_edit_history enable row level security;
drop policy if exists "ai edits: own" on public.ai_edit_history;
create policy "ai edits: own" on public.ai_edit_history for select to authenticated using (profile_id = auth.uid());
revoke insert, update, delete on public.ai_edit_history from anon, authenticated;

-- The recorder. TG_ARGV = the table's primary-key columns.
create or replace function public.record_ai_edit() returns trigger
language plpgsql security definer set search_path = public as $func$
declare
  hdr json;
  actor text;
  v_batch text;
  r jsonb;
  k jsonb := '{}'::jsonb;
  i int;
  lbl text;
begin
  if coalesce(current_setting('lichen.ai_undoing', true), '') = '1' then
    return coalesce(new, old);
  end if;
  begin
    hdr := nullif(current_setting('request.headers', true), '')::json;
  exception when others then hdr := null;
  end;
  actor := hdr ->> 'x-lichen-ai-actor';
  if actor is null or actor !~* '^[0-9a-f-]{36}$' then
    return coalesce(new, old);
  end if;
  v_batch := left(hdr ->> 'x-lichen-ai-batch', 64);
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  for i in 0 .. tg_nargs - 1 loop
    k := k || jsonb_build_object(tg_argv[i], r -> tg_argv[i]);
  end loop;
  lbl := left(coalesce(r ->> 'title', r ->> 'name', r ->> 'label', r ->> 'merchant', r ->> 'kind', ''), 120);
  insert into public.ai_edit_history (profile_id, batch, table_name, row_key, op, before, label)
  values (actor::uuid, v_batch, tg_table_name, k, lower(tg_op),
          case when tg_op = 'INSERT' then null else to_jsonb(old) end, nullif(lbl, ''));
  -- keep it light: 30 days per member
  delete from public.ai_edit_history where profile_id = actor::uuid and created_at < now() - interval '30 days';
  return coalesce(new, old);
end $func$;
revoke all on function public.record_ai_edit() from public, anon, authenticated;

do $do$
declare
  t record;
begin
  for t in select * from (values
    ('booking_types', 'id'), ('booking_type_conditions', 'id'), ('booking_type_meetings', 'type_id'),
    ('availability_windows', 'id'), ('reminders', 'id'), ('budget_items', 'id'),
    ('collections', 'id'), ('collection_items', 'collection_id,target_type,target_id'),
    ('chat_docs', 'id'), ('contacts', 'id'), ('guest_lists', 'id'), ('post_drafts', 'id'),
    ('posts', 'id'), ('events', 'id'), ('coupons', 'id'), ('care_posts', 'id'),
    ('practitioner_streams', 'id'), ('assistant_memory', 'id'), ('library_shelf', 'profile_id,post_id'),
    ('true_values', 'id')
  ) as v(tbl, pk) loop
    if to_regclass('public.' || t.tbl) is null then continue; end if;
    execute format('drop trigger if exists ai_edit_history on public.%I', t.tbl);
    execute format('create trigger ai_edit_history after insert or update or delete on public.%I for each row execute function public.record_ai_edit(%s)',
      t.tbl, (select string_agg(quote_literal(c), ',') from unnest(string_to_array(t.pk, ',')) c));
  end loop;
end $do$;

-- Put one recorded change back. Service role (the assistant, after it has
-- named the member) or the member themselves.
create or replace function public._undo_one_ai_edit(p_id uuid) returns text
language plpgsql security definer set search_path = public as $func$
declare
  e public.ai_edit_history;
  w text;
  cols text;
  n int;
begin
  select * into e from public.ai_edit_history where id = p_id for update;
  if e.id is null or e.undone_at is not null then return null; end if;
  select string_agg(format('%I = %L', key, value #>> '{}'), ' and ') into w from jsonb_each(e.row_key);
  select string_agg(quote_ident(column_name), ',' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = e.table_name
     and is_generated = 'NEVER' and coalesce(identity_generation, '') <> 'ALWAYS';
  perform set_config('lichen.ai_undoing', '1', true);
  if e.op = 'insert' then
    execute format('delete from public.%I where %s', e.table_name, w);
  elsif e.op = 'update' then
    execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where %s',
      e.table_name, cols, cols, e.table_name, w) using e.before;
    get diagnostics n = row_count;
    if n = 0 then
      execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)',
        e.table_name, cols, cols, e.table_name) using e.before;
    end if;
  else
    execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) on conflict do nothing',
      e.table_name, cols, cols, e.table_name) using e.before;
  end if;
  perform set_config('lichen.ai_undoing', '', true);
  update public.ai_edit_history set undone_at = now() where id = e.id;
  return coalesce(e.label, e.table_name);
end $func$;
revoke all on function public._undo_one_ai_edit(uuid) from public, anon, authenticated;

-- Undo one whole AI reply (a "step"): every change it made, newest first.
create or replace function public.undo_ai_batch(p_profile uuid, p_batch text) returns jsonb
language plpgsql security definer set search_path = public as $func$
declare
  e record;
  done text[] := '{}';
  failed text[] := '{}';
  lbl text;
begin
  if auth.uid() is not null and auth.uid() <> p_profile then
    raise exception 'Only your own AI changes can be undone.';
  end if;
  for e in select id, coalesce(label, table_name) as what from public.ai_edit_history
            where profile_id = p_profile and batch is not distinct from p_batch and undone_at is null
            order by created_at desc loop
    begin
      lbl := public._undo_one_ai_edit(e.id);
      if lbl is not null then done := done || lbl; end if;
    exception when others then
      failed := failed || (e.what || ': ' || sqlerrm);
    end;
  end loop;
  return jsonb_build_object('undone', to_jsonb(done), 'failed', to_jsonb(failed));
end $func$;
revoke all on function public.undo_ai_batch(uuid, text) from public, anon;
grant execute on function public.undo_ai_batch(uuid, text) to authenticated, service_role;

-- The member's recent AI changes, one row per reply.
create or replace function public.my_ai_edits(p_profile uuid default null, p_limit int default 10)
returns table (batch text, at timestamptz, changes int, labels text[], tables text[], undone boolean)
language sql security definer set search_path = public as $func$
  select h.batch, max(h.created_at), count(*)::int,
         (array_agg(distinct h.label) filter (where h.label is not null))[1:6],
         array_agg(distinct h.table_name), bool_and(h.undone_at is not null)
    from public.ai_edit_history h
   where h.profile_id = coalesce(auth.uid(), p_profile)
     and (auth.uid() is not null or p_profile is not null)
   group by h.batch
   order by max(h.created_at) desc
   limit least(greatest(coalesce(p_limit, 10), 1), 30);
$func$;
revoke all on function public.my_ai_edits(uuid, int) from public, anon;
grant execute on function public.my_ai_edits(uuid, int) to authenticated, service_role;
