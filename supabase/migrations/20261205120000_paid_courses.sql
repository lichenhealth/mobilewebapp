-- PAID COURSES (founder 2026-12-04: "Paid courses now."). A teacher sets a
-- price on a course (details.priceCents — $1 to $5,000). A learner pays by
-- card through Lichen's Stripe, or from their own Current-cy, and paying IS
-- what enrolls them. The teacher accrues Current 1:1 (a person, honoring their
-- payout_pref — or a space's treasury for a space's course), the same float
-- rule bookings and listings follow. Free courses enroll exactly as before.
--
-- Old policy archived in archive/collection_enrollments_policies_before_2026-12-05.json.

create or replace function public.course_price_cents(p_details jsonb)
returns integer language sql immutable as $f$
  select case when (p_details->>'priceCents') ~ '^[0-9]{1,7}$'
               and (p_details->>'priceCents')::int between 100 and 500000
              then (p_details->>'priceCents')::int end;
$f$;

create table if not exists public.course_payments (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid references public.collections(id) on delete set null,
  profile_id uuid references public.profiles(id) on delete set null,
  amount_cents integer not null check (amount_cents > 0),
  method text not null check (method in ('card', 'currentcy')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  stripe_session_id text unique,
  ledger_entry_id uuid,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists course_payments_col on public.course_payments (collection_id, profile_id);
alter table public.course_payments enable row level security;
revoke all on public.course_payments from anon;
-- The payer sees their own; the course's makers see who paid their course.
drop policy if exists "course payments read" on public.course_payments;
create policy "course payments read" on public.course_payments for select to authenticated using (
  profile_id = auth.uid()
  or exists (select 1 from public.collections c where c.id = collection_id
             and (c.owner_id = auth.uid()
                  or (c.space_id is not null and public.has_space_duty(c.space_id, auth.uid(), public.collection_duty(c.kind)))))
);

-- May this person enroll themselves? Free → yes. Priced → only once paid
-- (or they make the course). SECURITY DEFINER so the policy never reads
-- course_payments' own policy in a cycle.
create or replace function public.course_enroll_open(p_collection uuid, p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $f$
  select p_uid is not null and exists (
    select 1 from collections c where c.id = p_collection
      and (public.course_price_cents(c.details) is null
           or c.owner_id = p_uid
           or (c.space_id is not null and has_space_duty(c.space_id, p_uid, collection_duty(c.kind)))
           or exists (select 1 from course_payments cp
                      where cp.collection_id = c.id and cp.profile_id = p_uid and cp.status = 'paid')));
$f$;
revoke all on function public.course_enroll_open(uuid, uuid) from public, anon;
grant execute on function public.course_enroll_open(uuid, uuid) to authenticated;

drop policy if exists col_enroll_own on public.collection_enrollments;
drop policy if exists "enroll read own" on public.collection_enrollments;
drop policy if exists "enroll insert own" on public.collection_enrollments;
drop policy if exists "enroll update own" on public.collection_enrollments;
drop policy if exists "enroll delete own" on public.collection_enrollments;
create policy "enroll read own" on public.collection_enrollments for select using (profile_id = auth.uid());
create policy "enroll insert own" on public.collection_enrollments for insert
  with check (profile_id = auth.uid() and public.course_enroll_open(collection_id, auth.uid()));
create policy "enroll update own" on public.collection_enrollments for update
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy "enroll delete own" on public.collection_enrollments for delete using (profile_id = auth.uid());

-- Shared: credit the teacher and enroll the learner. Internal.
create or replace function public._course_paid(p_pay uuid, p_ledger uuid)
returns void language plpgsql security definer set search_path = public as $f$
declare cp record; c record; v_amt numeric; v_txt text; v_pref text; v_burn uuid; v_admin record; v_who text;
begin
  select * into cp from course_payments where id = p_pay;
  select * into c from collections where id = cp.collection_id;
  update course_payments set status = 'paid', paid_at = now(), ledger_entry_id = coalesce(ledger_entry_id, p_ledger) where id = p_pay;
  insert into collection_enrollments (profile_id, collection_id) values (cp.profile_id, cp.collection_id)
    on conflict do nothing;
  v_amt := round(cp.amount_cents / 100.0, 2);
  v_txt := trim(trailing '.' from trim(trailing '0' from to_char(v_amt, 'FM999999990.00')));
  select coalesce(full_name, 'A member') into v_who from profiles where id = cp.profile_id;
  -- The learner hears it went through.
  perform public.notify(cp.profile_id, 'home', null, 'course_paid',
    'You''re in — ' || c.name, 'Your payment went through. Start whenever you like.', '/collections/' || c.id, null);
  if cp.method = 'currentcy' then return; end if;  -- send_currentcy already belled the teacher
  if c.space_id is null then
    select payout_pref into v_pref from profiles where id = c.owner_id;
    if v_pref = 'auto_cashout' then
      insert into ledger_entries (from_type, from_id, to_type, to_id, amount, context, memo, ref_type, ref_id)
      values ('profile', c.owner_id, null, null, v_amt, 'cashout', 'Auto cash-out — course payment', 'collection', c.id)
      returning id into v_burn;
      insert into payout_requests (profile_id, amount, source, burn_ledger_id) values (c.owner_id, v_amt, 'auto', v_burn);
      perform public.notify(c.owner_id, 'currentcy', null, 'currentcy',
        v_who || ' paid $' || v_txt || ' for ' || c.name, 'Queued for cash-out, as you chose.', '/collections/' || c.id || '?manage=1', null);
      for v_admin in select pr.id from profiles pr where pr.is_admin and pr.id <> c.owner_id loop
        perform public.notify(v_admin.id, 'currentcy', null, 'currentcy', 'Cash-out to pay: $' || v_txt,
          'A course payment queued for auto cash-out — the Payouts desk has it.', '/admin/supporters#payouts', null);
      end loop;
    else
      perform public.notify(c.owner_id, 'currentcy', null, 'currentcy',
        v_who || ' paid $' || v_txt || ' for ' || c.name, v_txt || ' Current is in your wallet.', '/collections/' || c.id || '?manage=1', null);
    end if;
  else
    for v_admin in select m.profile_id from space_members m where m.space_id = c.space_id and m.role in ('admin','super_admin') loop
      perform public.notify(v_admin.profile_id, 'currentcy', c.space_id, 'currentcy',
        v_who || ' paid $' || v_txt || ' for ' || c.name, v_txt || ' Current landed in the treasury.', '/collections/' || c.id || '?manage=1', null);
    end loop;
  end if;
end $f$;
revoke all on function public._course_paid(uuid, uuid) from public, anon, authenticated;

-- CARD: the webhook calls this once the money is in. Idempotent per session;
-- a thrown error 500s the webhook so Stripe retries until the mint lands.
create or replace function public.record_course_payment(p_collection uuid, p_profile uuid, p_session text, p_amount_cents integer)
returns uuid language plpgsql security definer set search_path = public as $f$
declare c record; v_pay uuid; v_ledger uuid; v_st text;
begin
  if p_collection is null or p_profile is null or p_session is null or coalesce(p_amount_cents, 0) <= 0 then
    raise exception 'Bad payment.';
  end if;
  select * into c from collections where id = p_collection;
  if c is null then raise exception 'No such course.'; end if;
  select id, status, ledger_entry_id into v_pay, v_st, v_ledger from course_payments where stripe_session_id = p_session;
  if v_st = 'paid' then return v_ledger; end if;
  if v_pay is null then
    insert into course_payments (collection_id, profile_id, amount_cents, method, stripe_session_id)
    values (p_collection, p_profile, p_amount_cents, 'card', p_session) returning id into v_pay;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(case when c.space_id is null then 'profile:' || c.owner_id::text else 'space:' || c.space_id::text end, 42));
  insert into ledger_entries (from_type, from_id, to_type, to_id, amount, context, memo, ref_type, ref_id)
  values (null, null, case when c.space_id is null then 'profile' else 'space' end, coalesce(c.space_id, c.owner_id),
          round(p_amount_cents / 100.0, 2), 'sale', 'Course — ' || c.name, 'collection', c.id)
  returning id into v_ledger;
  update course_payments set amount_cents = p_amount_cents where id = v_pay;
  perform public._course_paid(v_pay, v_ledger);
  return v_ledger;
end $f$;
revoke all on function public.record_course_payment(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.record_course_payment(uuid, uuid, text, integer) to service_role;

-- CURRENT-CY: the learner's own tap. p_expected_cents is the price they saw —
-- a changed price refuses rather than charging a surprise.
create or replace function public.pay_course_with_currentcy(p_collection uuid, p_expected_cents integer)
returns uuid language plpgsql security definer set search_path = public as $f$
declare c record; v_price int; v_ledger uuid; v_pay uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into c from collections where id = p_collection;
  if c is null or c.kind not in ('course','path') then raise exception 'No such course.'; end if;
  if not c.is_public then raise exception 'This course isn''t published yet.'; end if;
  v_price := public.course_price_cents(c.details);
  if v_price is null then raise exception 'This course is free — just enroll.'; end if;
  if v_price <> coalesce(p_expected_cents, -1) then raise exception 'The price just changed — take another look before paying.'; end if;
  if c.owner_id = auth.uid() then raise exception 'It''s your own course.'; end if;
  if exists (select 1 from collection_enrollments where collection_id = c.id and profile_id = auth.uid()) then
    raise exception 'You''re already enrolled.';
  end if;
  v_ledger := public.send_currentcy('profile', auth.uid(),
    case when c.space_id is null then 'profile' else 'space' end, coalesce(c.space_id, c.owner_id),
    round(v_price / 100.0, 2), 'For the course ' || c.name);
  insert into course_payments (collection_id, profile_id, amount_cents, method, ledger_entry_id)
  values (c.id, auth.uid(), v_price, 'currentcy', v_ledger) returning id into v_pay;
  perform public._course_paid(v_pay, v_ledger);
  return v_ledger;
end $f$;
revoke all on function public.pay_course_with_currentcy(uuid, integer) from public, anon;
grant execute on function public.pay_course_with_currentcy(uuid, integer) to authenticated;
update public.notification_kinds set types = array_append(types, 'course_paid') where kind = 'trades' and not ('course_paid' = any(types));
