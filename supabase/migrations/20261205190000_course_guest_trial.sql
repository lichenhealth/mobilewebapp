-- THE GUEST TRIAL, WHOLE (founder 2026-12-05: "Allow non-members to pay with
-- Venmo and all other options… their guest login can be translated into their
-- permanent login if they decide to join… we will delete all of that guest
-- login information after they have done their free trial… and decided not to
-- join… don't gate anything to joining for the 3 free trials").
--
--   1. Guest permits keep a HASH of the email/phone, never the address — the
--      count survives deletion without keeping anyone's contact details.
--   2. A guest can pay by the teacher's own ways (Venmo, PayPal, Cash App,
--      Zelle, their own words) — "I've sent it", the teacher confirms.
--   3. Guests keep private notes beside each lesson (course_guest_notes).
--   4. When a guest joins Lichen, their courses come with them: enrollment,
--      ticked lessons, notes, payments — then the guest row is deleted.
--   5. Deletion: a guest who has gone quiet is emailed a notice, and 14 days
--      later (still quiet) their guest details are deleted.

-- ── 1. Hashed permit keys ──────────────────────────────────────────────
create or replace function public._guest_permit_hash(p_key text)
returns text language sql immutable as $f$
  select case when p_key is null then null else encode(extensions.digest(p_key, 'sha256'), 'hex') end;
$f$;

update public.guest_permits set contact_key = public._guest_permit_hash(contact_key) where length(contact_key) <> 64;

create or replace function public.guest_permit_status(p_utility text, p_contact text)
returns jsonb language sql stable security definer set search_path = public as $f$
  select jsonb_build_object(
    'used', (select count(*) from guest_permits g
              where g.utility = p_utility and g.contact_key = public._guest_permit_hash(public._guest_contact_key(p_contact))),
    'of', 3,
    'enforce', public._guest_permits_enforced());
$f$;

create or replace function public.use_guest_permit(p_utility text, p_contact text, p_subject_type text,
                                                   p_subject uuid, p_provider uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare v_key text; v_hash text; v_n int; v_had boolean; v_enf boolean := public._guest_permits_enforced();
begin
  v_key := public._guest_contact_key(p_contact);
  if v_key is null or p_subject is null then
    return jsonb_build_object('nth', null, 'of', 3, 'over', false, 'enforce', v_enf, 'repeat', false, 'exempt', false);
  end if;
  v_hash := public._guest_permit_hash(v_key);
  select exists (select 1 from guest_permits where utility = p_utility and contact_key = v_hash and subject_id = p_subject) into v_had;
  if not v_had and p_utility = 'bookings' and p_provider is not null and (
       exists (select 1 from guest_permits where utility = 'bookings' and contact_key = v_hash and provider_id = p_provider)
    or exists (select 1 from bookings b where b.provider_id = p_provider and b.status in ('confirmed', 'completed')
                 and public._guest_contact_key(coalesce(case when v_key ~ '@' then b.guest_email end, b.guest_phone)) = v_key)) then
    select count(*) into v_n from guest_permits where utility = p_utility and contact_key = v_hash;
    return jsonb_build_object('nth', v_n, 'of', 3, 'over', v_n > 3, 'enforce', v_enf, 'repeat', true, 'exempt', true);
  end if;
  if not v_had then
    insert into guest_permits (utility, contact_key, subject_type, subject_id, provider_id)
    values (p_utility, v_hash, p_subject_type, p_subject, p_provider) on conflict do nothing;
  end if;
  select count(*) into v_n from guest_permits where utility = p_utility and contact_key = v_hash;
  return jsonb_build_object('nth', v_n, 'of', 3, 'over', v_n > 3, 'enforce', v_enf, 'repeat', v_had, 'exempt', false);
end $f$;
revoke all on function public.use_guest_permit(text, text, text, uuid, uuid) from public, anon, authenticated;

-- A tick or a maker's answer mails a guest through course-guest.
create or replace function public._course_guest_mail(p_guest uuid, p_kind text)
returns void language plpgsql security definer set search_path = public as $f$
declare v_secret text;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_hook_secret';
  perform net.http_post(
    url := 'https://mjqnaevertyzgjlpwynr.supabase.co/functions/v1/course-guest',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', coalesce(v_secret, '')),
    body := jsonb_build_object('guest', p_guest, 'mail', p_kind));
exception when others then null;
end $f$;
revoke all on function public._course_guest_mail(uuid, text) from public, anon, authenticated;

-- ── 2. Guests pay the teacher's own ways ───────────────────────────────
create or replace function public.guest_course_claim_payment(p_token text, p_kind text, p_note text default null)
returns text language plpgsql security definer set search_path = public as $f$
declare g record; c record; v_price int; v_label text; v_m uuid;
begin
  select * into g from course_guests where token = p_token;
  if g is null then raise exception 'This link isn''t valid.'; end if;
  select * into c from collections where id = g.collection_id;
  if not c.is_public then raise exception 'This course isn''t open right now.'; end if;
  v_price := public.course_price_cents(c.details);
  if v_price is null then raise exception 'This course is free — just start.'; end if;
  if g.status = 'invited' then update course_guests set status = 'awaiting_payment' where id = g.id; g.status := 'awaiting_payment'; end if;
  if g.status = 'enrolled' then raise exception 'You''re already in.'; end if;
  if g.status <> 'awaiting_payment' then raise exception 'The teacher hasn''t said yes yet.'; end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(c.details->'payMethods', '[]'::jsonb)) m
                 where m->>'kind' = p_kind and coalesce(trim(m->>'value'), '') <> '') then
    raise exception 'The teacher doesn''t take that way of paying.';
  end if;
  if exists (select 1 from course_payments where guest_id = g.id and status = 'pending') then
    raise exception 'You already said you paid — the teacher will confirm it.';
  end if;
  insert into course_payments (collection_id, guest_id, amount_cents, method, pay_kind, note)
  values (c.id, g.id, v_price, 'direct', p_kind, nullif(left(trim(coalesce(p_note, '')), 500), ''));
  update course_guests set last_opened_at = now(), notice_at = null where id = g.id;
  v_label := case p_kind when 'venmo' then 'Venmo' when 'paypal' then 'PayPal' when 'cashapp' then 'Cash App'
                         when 'zelle' then 'Zelle' else 'another way' end;
  for v_m in select * from public._course_makers(c.id) loop
    perform public.notify(v_m, 'currentcy', c.space_id, 'course_paid',
      g.name || ' says they paid $' || trim(trailing '.' from trim(trailing '0' from to_char(v_price / 100.0, 'FM999999990.00'))) || ' by ' || v_label,
      'A guest from outside Lichen, for «' || c.name || '». Confirm you got it and they''re in.', '/collections/' || c.id || '?manage=1#payments', null);
  end loop;
  return 'pending';
end $f$;
revoke all on function public.guest_course_claim_payment(text, text, text) from public;
grant execute on function public.guest_course_claim_payment(text, text, text) to anon, authenticated;

create or replace function public.confirm_course_payment(p_payment uuid, p_received boolean)
returns text language plpgsql security definer set search_path = public as $f$
declare cp record; c record; v_who text;
begin
  select * into cp from course_payments where id = p_payment;
  if cp is null or cp.method <> 'direct' or cp.status <> 'pending' then raise exception 'Nothing waiting to confirm.'; end if;
  if not exists (select 1 from public._course_makers(cp.collection_id) m where m = auth.uid()) then
    raise exception 'Only the course''s makers can confirm a payment.';
  end if;
  update course_payments set decided_by = auth.uid() where id = p_payment;
  if cp.guest_id is not null then
    if p_received then
      update course_payments set status = 'paid', paid_at = now() where id = p_payment;
      -- In even past a permit: they paid.
      update course_guests set status = 'enrolled', enrolled_at = coalesce(enrolled_at, now()) where id = cp.guest_id;
      perform public.use_guest_permit('courses', (select coalesce(email, phone) from course_guests where id = cp.guest_id),
                                      'collection', cp.collection_id, null);
      perform public._course_guest_mail(cp.guest_id, 'paid');
      return 'paid';
    end if;
    update course_payments set status = 'failed' where id = p_payment;
    perform public._course_guest_mail(cp.guest_id, 'notseen');
    return 'failed';
  end if;
  if p_received then
    perform public._course_paid(p_payment, null);
    return 'paid';
  end if;
  update course_payments set status = 'failed' where id = p_payment;
  select * into c from collections where id = cp.collection_id;
  select coalesce(full_name, 'The teacher') into v_who from profiles where id = auth.uid();
  perform public.notify(cp.profile_id, 'home', null, 'course_paid',
    v_who || ' hasn''t seen your payment yet', 'For «' || c.name || '» — check it went through, then tell them again from the course page.',
    '/collections/' || c.id, auth.uid());
  return 'failed';
end $f$;
revoke all on function public.confirm_course_payment(uuid, boolean) from public, anon;
grant execute on function public.confirm_course_payment(uuid, boolean) to authenticated;

drop function if exists public.course_pending_payments(uuid);
create function public.course_pending_payments(p_collection uuid)
returns table (id uuid, name text, pay_kind text, note text, amount_cents int, created_at timestamptz, guest boolean)
language sql stable security definer set search_path = public as $f$
  select cp.id, coalesce(p.full_name, g.name || ' (guest)', 'A member'), cp.pay_kind, cp.note, cp.amount_cents, cp.created_at,
         cp.guest_id is not null
    from course_payments cp left join profiles p on p.id = cp.profile_id
    left join course_guests g on g.id = cp.guest_id
   where cp.collection_id = p_collection and cp.method = 'direct' and cp.status = 'pending'
     and exists (select 1 from public._course_makers(p_collection) m where m = auth.uid())
   order by cp.created_at;
$f$;
revoke all on function public.course_pending_payments(uuid) from public, anon;
grant execute on function public.course_pending_payments(uuid) to authenticated;

-- ── 3. Guest notes ─────────────────────────────────────────────────────
create table if not exists public.course_guest_notes (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null references public.course_guests(id) on delete cascade,
  post_id uuid,
  body text not null check (length(body) between 1 and 10000),
  updated_at timestamptz not null default now()
);
create unique index if not exists course_guest_notes_one
  on public.course_guest_notes (guest_id, coalesce(post_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.course_guest_notes enable row level security;
revoke all on public.course_guest_notes from anon, authenticated;

create or replace function public.guest_course_note_save(p_token text, p_post uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $f$
declare g record; v_body text := left(trim(coalesce(p_body, '')), 10000);
begin
  select * into g from course_guests where token = p_token;
  if g is null or g.status <> 'enrolled' then raise exception 'Enroll first.'; end if;
  if p_post is not null and not exists (select 1 from collection_items where collection_id = g.collection_id
                                         and target_type = 'post' and target_id = p_post) then
    raise exception 'That lesson isn''t in this course.';
  end if;
  delete from course_guest_notes where guest_id = g.id and post_id is not distinct from p_post;
  if v_body <> '' then
    insert into course_guest_notes (guest_id, post_id, body) values (g.id, p_post, v_body);
  end if;
  update course_guests set last_opened_at = now(), notice_at = null where id = g.id;
end $f$;
revoke all on function public.guest_course_note_save(text, uuid, text) from public;
grant execute on function public.guest_course_note_save(text, uuid, text) to anon, authenticated;

-- ── 5 (columns first). Quiet guests are told, then deleted ─────────────
alter table public.course_guests add column if not exists notice_at timestamptz;

-- The guest's own page: now with notes, ways to pay, and the deletion promise.
create or replace function public.guest_course(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $f$
declare g record; c record; v jsonb; v_permits jsonb; v_paid boolean;
begin
  select * into g from course_guests where token = p_token;
  if g is null then return null; end if;
  select * into c from collections where id = g.collection_id;
  if c is null then return null; end if;
  update course_guests set opened_at = coalesce(opened_at, now()), last_opened_at = now(), notice_at = null where id = g.id;
  v_permits := public.guest_permit_status('courses', coalesce(g.email, g.phone));
  v_paid := exists (select 1 from course_payments where guest_id = g.id and status = 'paid');
  v := public._course_public(c.id) || jsonb_build_object(
    'guest_name', g.name, 'status', g.status, 'done', to_jsonb(g.done),
    'published', c.is_public,
    'permits', v_permits,
    'pay_pending', exists (select 1 from course_payments where guest_id = g.id and status = 'pending'),
    'pay_pending_kind', (select pay_kind from course_payments where guest_id = g.id and status = 'pending' limit 1),
    'pay_failed', exists (select 1 from course_payments where guest_id = g.id and status = 'failed')
                  and not exists (select 1 from course_payments where guest_id = g.id and status in ('pending', 'paid')),
    'pay_methods', coalesce((select jsonb_agg(m) from jsonb_array_elements(coalesce(c.details->'payMethods', '[]'::jsonb)) m
                              where coalesce(trim(m->>'value'), '') <> ''), '[]'::jsonb),
    'paid', v_paid,
    'has_email', g.email is not null,
    'quiet_days', case when v_paid then 365 when (v_permits->>'used')::int >= 3 then 30 else 90 end,
    'ai_open', coalesce((c.details->>'aiReadable')::boolean, true) and not coalesce((c.details->>'protectedTeaching')::boolean, false));
  if g.status = 'enrolled' and c.is_public then
    v := v || public._course_guest_content(c.id)
           || jsonb_build_object('notes', coalesce((select jsonb_object_agg(coalesce(n.post_id::text, '_course'), n.body)
                                                     from course_guest_notes n where n.guest_id = g.id), '{}'::jsonb));
  end if;
  return v;
end $f$;
revoke all on function public.guest_course(text) from public;
grant execute on function public.guest_course(text) to anon, authenticated;

-- Activity on the other guest doors counts as a visit too.
create or replace function public.guest_course_tick(p_token text, p_post uuid, p_done boolean)
returns uuid[] language plpgsql security definer set search_path = public as $f$
declare g record; v uuid[];
begin
  select * into g from course_guests where token = p_token;
  if g is null or g.status <> 'enrolled' then raise exception 'Enroll first.'; end if;
  if not exists (select 1 from collection_items where collection_id = g.collection_id and target_type = 'post' and target_id = p_post) then
    raise exception 'That lesson isn''t in this course.';
  end if;
  update course_guests set done = case when p_done then array(select distinct unnest(done || p_post)) else array_remove(done, p_post) end,
         last_opened_at = now(), notice_at = null
   where id = g.id returning done into v;
  return v;
end $f$;
revoke all on function public.guest_course_tick(text, uuid, boolean) from public;
grant execute on function public.guest_course_tick(text, uuid, boolean) to anon, authenticated;

-- AI Partner asks: a per-guest daily cap (no words kept).
create table if not exists public.course_guest_asks (
  guest_id uuid not null references public.course_guests(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists course_guest_asks_who on public.course_guest_asks (guest_id, created_at);
alter table public.course_guest_asks enable row level security;
revoke all on public.course_guest_asks from anon, authenticated;

-- ── 4. Joining Lichen brings the course along ──────────────────────────
create or replace function public.carry_course_guests_to_member()
returns trigger language plpgsql security definer set search_path = public as $f$
declare v_mail text; v_keys text[]; g record; v_names text[] := '{}'; v_n int := 0;
begin
  if not coalesce(new.onboarded, false) then return new; end if;
  select lower(email) into v_mail from auth.users where id = new.id;
  v_keys := array_remove(array[public._guest_contact_key(v_mail), public._guest_contact_key(new.phone)], null);
  if array_length(v_keys, 1) is null then return new; end if;
  for g in select cg.*, c.name as cname from course_guests cg join collections c on c.id = cg.collection_id
            where cg.contact_key = any(v_keys) loop
    update course_payments set profile_id = new.id, guest_id = null where guest_id = g.id;
    if g.status = 'enrolled' then
      insert into collection_enrollments (profile_id, collection_id) values (new.id, g.collection_id) on conflict do nothing;
      insert into collection_progress (profile_id, collection_id, post_id, done_at)
        select new.id, g.collection_id, x, now() from unnest(g.done) x on conflict do nothing;
      insert into course_notes (profile_id, collection_id, post_id, body)
        select new.id, g.collection_id, n.post_id, n.body from course_guest_notes n where n.guest_id = g.id;
      v_names := v_names || g.cname; v_n := v_n + 1;
    end if;
    delete from course_guests where id = g.id;
  end loop;
  if v_n > 0 then
    perform public.notify(new.id, 'home', null, 'course_guest',
      case when v_n = 1 then 'Your course came with you — ' || v_names[1] else 'Your ' || v_n || ' courses came with you' end,
      'Everything you ticked and noted as a guest is here now.', '/courses', null);
  end if;
  return new;
exception when others then
  return new;   -- never let a carry-over stand between someone and their account
end $f$;
drop trigger if exists carry_course_guests on public.profiles;
create trigger carry_course_guests after insert or update of onboarded, phone on public.profiles
  for each row execute function public.carry_course_guests_to_member();

-- ── 5. The quiet-guest tick ────────────────────────────────────────────
-- Quiet = no visit, tick, note or payment claim for: 365 days if they paid,
-- 30 days once all three free courses are used, 90 days otherwise. A declined
-- ask goes after 30 days without a notice. A notice (email when we have one)
-- gives 14 days; coming back clears it. Payment rows stay for the teacher's
-- records, with the guest link and note removed. The permit hashes stay so
-- the three free courses can't restart — they hold no contact details.
create or replace function public.tick_course_guest_retention()
returns void language plpgsql security definer set search_path = public as $f$
declare r record;
begin
  delete from course_guests where status = 'declined' and created_at < now() - interval '30 days';
  for r in
    select cg.id, cg.email is not null as mailable from course_guests cg
     where cg.notice_at is null and cg.status <> 'declined'
       and greatest(cg.created_at, coalesce(cg.last_opened_at, cg.created_at), coalesce(cg.enrolled_at, cg.created_at))
           < now() - case
               when exists (select 1 from course_payments p where p.guest_id = cg.id and p.status = 'paid') then interval '365 days'
               when (public.guest_permit_status('courses', coalesce(cg.email, cg.phone))->>'used')::int >= 3 then interval '30 days'
               else interval '90 days' end
     limit 200
  loop
    update course_guests set notice_at = now() where id = r.id;
    if r.mailable then perform public._course_guest_mail(r.id, 'retention'); end if;
  end loop;
  update course_payments set note = null
   where guest_id in (select id from course_guests where notice_at < now() - interval '14 days');
  delete from course_guests where notice_at < now() - interval '14 days';
end $f$;
revoke all on function public.tick_course_guest_retention() from public, anon, authenticated;

select cron.unschedule('tick-course-guest-retention') where exists (select 1 from cron.job where jobname = 'tick-course-guest-retention');
select cron.schedule('tick-course-guest-retention', '41 13 * * *', 'select public.tick_course_guest_retention()');
