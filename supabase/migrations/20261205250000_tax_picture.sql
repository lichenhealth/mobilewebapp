-- THE TAX PICTURE (founder 2026-12-05): a rough, disclaimed sort of one
-- member's year by what usually happens at tax time — "might be income",
-- "might be deductible", "usually neither", "worth asking". GENERAL US
-- FEDERAL RULES OF THUMB ONLY, never advice: Lichen is not an accountant.
-- One source for the Exchange card (my_tax_picture) and the AI Partner
-- (_tax_picture, service role). Reads only rows the member is a party to.

create or replace function public._tax_picture(p_profile uuid, p_year int)
returns table(bucket text, kind text, label text, other_name text, cents bigint, at timestamptz, note text)
language sql stable security definer set search_path = public
as $tax$
  with yr as (
    select make_timestamptz(p_year, 1, 1, 0, 0, 0, 'UTC') as a,
           make_timestamptz(p_year + 1, 1, 1, 0, 0, 0, 'UTC') as b
  ),
  ex as (
    select x.id, x.completed_at as at,
           (x.seller_id = p_profile and x.seller_space_id is null) as gave,
           x.mode, round(x.amount * 100)::bigint as cents,
           coalesce(nullif(trim(po.title), ''), left(trim(po.body), 60), 'An exchange') as title,
           case when x.seller_id = p_profile then bp.full_name else coalesce(ss.name, sp.full_name) end as other,
           (po.details ? 'forIdentities' or po.details ? 'giftToIdentities') as for_identity
      from exchanges x cross join yr
      left join posts po on po.id = x.post_id
      left join profiles bp on bp.id = x.buyer_id
      left join profiles sp on sp.id = x.seller_id
      left join spaces ss on ss.id = x.seller_space_id
     where x.status = 'completed' and x.completed_at >= yr.a and x.completed_at < yr.b
       and ((x.seller_id = p_profile and x.seller_space_id is null)
         or (x.buyer_id = p_profile and x.buyer_space_id is null))
  )
  -- Exchanges
  select case
           when e.mode = 'lichen' and e.gave then 'deduct'
           when e.mode in ('gift', 'free') then 'neither'
           when e.mode in ('lend', 'borrow') then 'neither'
           when e.mode = 'trade' then 'income'
           when e.gave then 'income'
           else 'check' end,
         'exchange', e.title, e.other, e.cents, e.at,
         case
           when e.mode = 'lichen' and e.gave then 'Given to Lichen to route to whoever needs it. Goods given to a qualified charity are generally deductible at fair market value if you itemize; services and your time are not. Keep Lichen''s acknowledgment.'
           when e.mode in ('gift', 'free') and e.gave and e.for_identity then 'A gift that goes straight to a person isn''t deductible, even when it''s offered to a group like veterans or first responders. Giving it to Lichen to route usually can be.'
           when e.mode in ('gift', 'free') and e.gave then 'A gift to a person isn''t deductible — only gifts to a qualified charity are.'
           when e.mode in ('gift', 'free') then 'A gift you receive generally isn''t income to you.'
           when e.mode in ('lend', 'borrow') then 'Lending and borrowing usually aren''t income or a deduction.'
           when e.mode = 'trade' then 'Trades are generally taxable for both people at the fair value of what each received (the IRS''s barter rule), even when no money moves.'
           when e.gave then 'Selling is generally income. Selling something personal for less than you paid usually isn''t a gain; regular selling may be a business.'
           else 'A purchase. If it was for your work, it may be a business expense.' end
    from ex e
  union all
  -- Paid sessions
  select case when b.provider_id = p_profile then 'income' else 'check' end,
         'session', coalesce(t.title, 'A session'),
         case when b.provider_id = p_profile then coalesce(bp.full_name, b.guest_name) else pp.full_name end,
         b.price_cents::bigint, b.paid_at,
         case when b.provider_id = p_profile
              then 'Paid for your work — generally self-employment income.'
              else 'Care like therapy may count as a medical expense if you itemize, or a business expense if it was for your work.' end
    from bookings b cross join yr
    left join booking_types t on t.id = b.type_id
    left join profiles bp on bp.id = b.booker_id
    left join profiles pp on pp.id = b.provider_id
   where b.paid_at >= yr.a and b.paid_at < yr.b and (b.provider_id = p_profile or b.booker_id = p_profile)
  union all
  -- Listings sold to guests
  select 'income', 'order', coalesce(nullif(trim(po.title), ''), left(trim(po.body), 60), 'A listing'),
         o.buyer_name, o.price_cents::bigint, o.paid_at,
         'Selling is generally income. Selling something personal for less than you paid usually isn''t a gain.'
    from post_orders o cross join yr
    left join posts po on po.id = o.post_id
   where o.paid_at >= yr.a and o.paid_at < yr.b and o.seller_type = 'profile' and o.seller_id = p_profile
  union all
  -- Gifted stays
  select 'neither', 'stay', coalesce(nullif(trim(po.title), ''), r.name, 'A gifted stay'),
         case when r.owner_profile_id = p_profile then rp.full_name else coalesce(rs.name, op.full_name) end,
         null::bigint, (rb.end_date + 1)::timestamptz,
         case when r.owner_profile_id = p_profile
              then 'Giving the use of a home or space generally isn''t deductible, even to a charity. Costs you paid directly for a charity''s use sometimes are — ask.'
              else 'A gifted stay generally isn''t income to you.' end
    from resource_bookings rb cross join yr
    join resources r on r.id = rb.resource_id
    left join posts po on po.id = rb.gift_post_id
    left join profiles rp on rp.id = rb.requester_id
    left join profiles op on op.id = r.owner_profile_id
    left join spaces rs on rs.id = r.space_id
   where rb.gift_post_id is not null and rb.status = 'confirmed'
     and (rb.end_date + 1) >= yr.a::date and (rb.end_date + 1) < yr.b::date
     and (rb.requester_id = p_profile or r.owner_profile_id = p_profile)
  union all
  -- Money donated to Lichen
  select case when d.kind = 'donation' then 'deduct' else 'neither' end,
         'donation', case when d.kind = 'donation' then 'Donation to Lichen' else 'Gift to someone you chose' end,
         'Lichen Health', d.amount_cents::bigint, d.created_at,
         case when d.kind = 'donation'
              then 'Cash given to a qualified charity is generally deductible if you itemize. Your receipt is in Giving.'
              else 'Choosing who receives it makes it a gift to that person, which isn''t deductible.' end
    from donations d cross join yr
   where d.donor_profile_id = p_profile and d.created_at >= yr.a and d.created_at < yr.b
  union all
  -- In-kind given to Lichen
  select case when i.kind = 'goods' then 'deduct' else 'neither' end,
         'inkind', i.description, 'Lichen Health', null::bigint, i.accepted_at,
         case when i.kind = 'goods'
              then 'Goods given to a qualified charity are generally deductible at what they''d sell for today (you set the value; Lichen''s receipt describes, never values). Over $500 of goods in a year usually needs Form 8283.'
              else 'Your time and services aren''t deductible. Out-of-pocket costs of giving them (supplies, mileage) sometimes are — keep receipts.' end
    from inkind_donations i cross join yr
   where i.donor_profile_id = p_profile and i.status = 'accepted'
     and i.accepted_at >= yr.a and i.accepted_at < yr.b
  union all
  -- Deliveries carried for pay
  select 'income', 'delivery', d.what, rp.full_name, d.pay_cents::bigint, d.paid_at,
         'Paid for carrying — generally income.'
    from delivery_requests d cross join yr
    left join profiles rp on rp.id = d.requester_id
   where d.carrier_id = p_profile and d.status = 'paid' and d.paid_at >= yr.a and d.paid_at < yr.b
  union all
  -- Current-cy sent person to person (not loads, cash-outs, sales or bookings — counted above)
  select 'check', 'currentcy',
         case when l.to_id = p_profile then 'Current-cy received' else 'Current-cy sent' end,
         coalesce(case when l.to_id = p_profile then coalesce(fp.full_name, fs.name) else coalesce(tp.full_name, ts.name) end, 'Lichen'),
         round(l.amount * 100)::bigint, l.created_at,
         case when l.to_id = p_profile
              then 'If it paid for something you did or sold, it''s generally income at its dollar value (1 Current-cy = $1). A true gift isn''t.'
              else 'If it paid for something for your work, it may be a business expense. A gift to a person isn''t deductible.' end
    from ledger_entries l cross join yr
    left join profiles fp on l.from_type = 'profile' and fp.id = l.from_id
    left join spaces fs on l.from_type = 'space' and fs.id = l.from_id
    left join profiles tp on l.to_type = 'profile' and tp.id = l.to_id
    left join spaces ts on l.to_type = 'space' and ts.id = l.to_id
   where l.context in ('gift', 'exchange', 'contribution') and l.ref_type is distinct from 'exchange'
     and l.created_at >= yr.a and l.created_at < yr.b
     and ((l.to_type = 'profile' and l.to_id = p_profile) or (l.from_type = 'profile' and l.from_id = p_profile))
  union all
  -- Help funded from donations
  select 'check', 'funded', coalesce(bi.label, 'A need'), 'Lichen Health', bi.funded_cents::bigint, bi.paid_at,
         'Help from a charity given because of need often isn''t income, but it depends — ask.'
    from budget_items bi cross join yr
   where bi.profile_id = p_profile and bi.paid_at >= yr.a and bi.paid_at < yr.b and bi.funded_cents > 0
  union all
  -- Loads (one summary row)
  select 'neither', 'load', 'Current-cy you loaded', null, sum(round(l.amount * 100))::bigint, max(l.created_at),
         'Buying Current-cy with dollars isn''t income or a deduction — the tax question is what you later spend it on.'
    from ledger_entries l cross join yr
   where l.context = 'load' and l.to_type = 'profile' and l.to_id = p_profile
     and l.created_at >= yr.a and l.created_at < yr.b
  having count(*) > 0
  union all
  -- Cash-outs paid (one summary row)
  select 'neither', 'cashout', 'Cash-outs paid to you', null, sum(round(pr.amount * 100))::bigint, max(pr.resolved_at),
         'Turning your own Current-cy into dollars isn''t new income — the income was when you earned it. Paid earnings over $600 a year may get a 1099.'
    from payout_requests pr cross join yr
   where pr.profile_id = p_profile and pr.status = 'paid' and pr.resolved_at >= yr.a and pr.resolved_at < yr.b
  having count(*) > 0
  order by 6 desc nulls last
  limit 500;
$tax$;

revoke all on function public._tax_picture(uuid, int) from public, anon, authenticated;
grant execute on function public._tax_picture(uuid, int) to service_role;

create or replace function public.my_tax_picture(p_year int)
returns table(bucket text, kind text, label text, other_name text, cents bigint, at timestamptz, note text)
language sql stable security definer set search_path = public
as $tax$ select * from public._tax_picture(auth.uid(), p_year) where auth.uid() is not null; $tax$;

revoke all on function public.my_tax_picture(int) from public, anon;
grant execute on function public.my_tax_picture(int) to authenticated;
