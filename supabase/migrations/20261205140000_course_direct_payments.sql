-- PAID COURSES — EVERY WAY MARKETPLACE TAKES MONEY (founder 2026-12-04:
-- "Allow people to use Stripe, but also any other payment option we can
-- support via Marketplace"). Card (Stripe) and Current-cy already enroll
-- automatically. Venmo, PayPal, Cash App, Zelle or the teacher's own words
-- (cash, an invoice) move OUTSIDE Lichen, so Lichen can't see them: the
-- learner says "I've sent it", the teacher confirms they got it, and that
-- confirmation is what enrolls them. Nothing mints — those dollars never
-- passed through Lichen (the float rule).
-- The teacher's methods live in collections.details.payMethods [{kind, value}]
-- (the booking_types.pay_methods shape).

alter table public.course_payments drop constraint if exists course_payments_method_check;
alter table public.course_payments add constraint course_payments_method_check
  check (method in ('card', 'currentcy', 'direct'));
alter table public.course_payments add column if not exists pay_kind text
  check (pay_kind is null or pay_kind in ('venmo', 'paypal', 'cashapp', 'zelle', 'other'));
alter table public.course_payments add column if not exists note text check (note is null or length(note) <= 500);
alter table public.course_payments add column if not exists decided_by uuid references public.profiles(id) on delete set null;

-- Direct payments: the teacher already knows (they confirmed it).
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
  perform public.notify(cp.profile_id, 'home', null, 'course_paid',
    'You''re in — ' || c.name, 'Your payment went through. Start whenever you like.', '/collections/' || c.id, null);
  if cp.method in ('currentcy', 'direct') then return; end if;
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

create or replace function public._course_makers(p_collection uuid)
returns setof uuid language sql stable security definer set search_path = public as $f$
  select c.owner_id from collections c where c.id = p_collection
  union
  select m.profile_id from collections c join space_members m on m.space_id = c.space_id
   where c.id = p_collection and c.space_id is not null and m.role in ('admin', 'super_admin')
     and has_space_duty(c.space_id, m.profile_id, collection_duty(c.kind));
$f$;
revoke all on function public._course_makers(uuid) from public, anon, authenticated;

-- The learner: "I've sent it" by one of the teacher's own ways to pay.
create or replace function public.claim_course_payment(p_collection uuid, p_kind text, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $f$
declare c record; v_price int; v_pay uuid; v_who text; v_label text; v_m uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into c from collections where id = p_collection;
  if c is null or c.kind not in ('course','path') then raise exception 'No such course.'; end if;
  if not c.is_public then raise exception 'This course isn''t published yet.'; end if;
  v_price := public.course_price_cents(c.details);
  if v_price is null then raise exception 'This course is free — just enroll.'; end if;
  if c.owner_id = auth.uid() then raise exception 'It''s your own course.'; end if;
  if exists (select 1 from collection_enrollments where collection_id = c.id and profile_id = auth.uid()) then
    raise exception 'You''re already enrolled.';
  end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(c.details->'payMethods', '[]'::jsonb)) m
                 where m->>'kind' = p_kind and coalesce(trim(m->>'value'), '') <> '') then
    raise exception 'The teacher doesn''t take that way of paying.';
  end if;
  if exists (select 1 from course_payments where collection_id = c.id and profile_id = auth.uid() and status = 'pending') then
    raise exception 'You already said you paid — the teacher will confirm it.';
  end if;
  insert into course_payments (collection_id, profile_id, amount_cents, method, pay_kind, note)
  values (c.id, auth.uid(), v_price, 'direct', p_kind, nullif(left(trim(coalesce(p_note, '')), 500), ''))
  returning id into v_pay;
  select coalesce(full_name, 'A member') into v_who from profiles where id = auth.uid();
  v_label := case p_kind when 'venmo' then 'Venmo' when 'paypal' then 'PayPal' when 'cashapp' then 'Cash App'
                         when 'zelle' then 'Zelle' else 'another way' end;
  for v_m in select * from public._course_makers(c.id) loop
    perform public.notify(v_m, 'currentcy', c.space_id, 'course_paid',
      v_who || ' says they paid $' || trim(trailing '.' from trim(trailing '0' from to_char(v_price / 100.0, 'FM999999990.00'))) || ' by ' || v_label,
      'For «' || c.name || '». Confirm you got it and they''re in.', '/collections/' || c.id || '?manage=1#payments', auth.uid());
  end loop;
  return v_pay;
end $f$;
revoke all on function public.claim_course_payment(uuid, text, text) from public, anon;
grant execute on function public.claim_course_payment(uuid, text, text) to authenticated;

-- The course's makers: got it → they're in; didn't see it → they're told.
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

-- What a maker sees waiting: names ride here because a learner's profile may
-- not otherwise be readable to them.
create or replace function public.course_pending_payments(p_collection uuid)
returns table (id uuid, name text, pay_kind text, note text, amount_cents int, created_at timestamptz)
language sql stable security definer set search_path = public as $f$
  select cp.id, coalesce(p.full_name, 'A member'), cp.pay_kind, cp.note, cp.amount_cents, cp.created_at
    from course_payments cp left join profiles p on p.id = cp.profile_id
   where cp.collection_id = p_collection and cp.method = 'direct' and cp.status = 'pending'
     and exists (select 1 from public._course_makers(p_collection) m where m = auth.uid())
   order by cp.created_at;
$f$;
revoke all on function public.course_pending_payments(uuid) from public, anon;
grant execute on function public.course_pending_payments(uuid) to authenticated;
