-- STANDING GIFTS + WHERE YOUR MONEY LIVES (founder 2026-12-05, Exchange agent):
-- "someone is giving you organic produce every month or every week for 2
-- months. It should be smart enough to know like, okay, that's off your
-- grocery list" + "manage all of your financial partners in one place. So
-- PayPal, Venmo, Stripe, your bank account… and then currency".
-- Planning and pointers only: nothing here moves a Current or a dollar, and
-- Lichen never holds a bank login or account number.

-- 1) budget_standing — something that keeps coming (a weekly produce box from
-- June, a monthly trade of time). Each delivery counts as MET on its line at
-- the store price, in whichever month it falls. Computed, never copied into
-- budget_entries, so changing or ending it changes every month at once.
create table if not exists public.budget_standing (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  budget_item_id uuid references public.budget_items(id) on delete set null,
  label text not null check (char_length(label) between 1 and 160),
  from_name text check (from_name is null or char_length(from_name) <= 120),
  manner text not null default 'gift' check (manner in ('gift', 'trade', 'lend', 'currentcy', 'other')),
  cents integer not null check (cents > 0 and cents <= 100000000),
  cadence text not null check (cadence in ('weekly', 'biweekly', 'monthly')),
  starts_on date not null default current_date,
  ends_on date,
  post_id uuid references public.posts(id) on delete set null,
  exchange_id uuid references public.exchanges(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index if not exists budget_standing_profile on public.budget_standing (profile_id);
alter table public.budget_standing enable row level security;
drop policy if exists "budget_standing owner" on public.budget_standing;
create policy "budget_standing owner" on public.budget_standing
  for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
revoke all on public.budget_standing from anon;

create or replace function public.budget_standing_guard()
returns trigger language plpgsql security definer set search_path = public as $func$
begin
  if new.budget_item_id is not null and not exists (
    select 1 from budget_items b where b.id = new.budget_item_id and b.profile_id = new.profile_id
  ) then
    raise exception 'That budget line isn''t yours.';
  end if;
  return new;
end $func$;
drop trigger if exists budget_standing_guard on public.budget_standing;
create trigger budget_standing_guard before insert or update on public.budget_standing
  for each row execute function public.budget_standing_guard();

-- 2) money_places — where a member's money lives OUTSIDE Lichen. Handles and
-- nicknames only: a bank is a nickname + last four digits, never an account
-- or routing number. One may be marked as where cash-outs should go.
create table if not exists public.money_places (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('venmo', 'paypal', 'cashapp', 'zelle', 'bank', 'other')),
  label text check (label is null or char_length(label) <= 80),
  handle text check (handle is null or char_length(handle) <= 120),
  last4 text check (last4 is null or last4 ~ '^[0-9]{4}$'),
  is_payout boolean not null default false,
  created_at timestamptz not null default now(),
  check (kind <> 'bank' or handle is null),
  check (kind = 'bank' or (handle is not null and char_length(btrim(handle)) > 0))
);
create unique index if not exists money_places_one_payout on public.money_places (profile_id) where is_payout;
alter table public.money_places enable row level security;
drop policy if exists "money_places owner" on public.money_places;
create policy "money_places owner" on public.money_places
  for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
revoke all on public.money_places from anon;

-- The payouts desk needs to know where a requested cash-out should go — and
-- nothing else about a member's money places. Admins only.
create or replace function public.payout_destination(p_profile uuid)
returns table (kind text, label text, handle text, last4 text)
language plpgsql security definer stable set search_path = public as $func$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Only Lichen admins can see where a payout goes.';
  end if;
  return query select m.kind, m.label, m.handle, m.last4
    from money_places m where m.profile_id = p_profile and m.is_payout limit 1;
end $func$;
revoke all on function public.payout_destination(uuid) from public, anon;
grant execute on function public.payout_destination(uuid) to authenticated;
