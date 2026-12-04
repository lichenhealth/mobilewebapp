-- THE BUDGET TRACKER (founder 2026-12-04, Current-cy/Exchange agent):
-- "if you need X or Y in groceries and someone is gifting apples near you…
-- it ticks that off… instead of paying for the apples, which is your
-- assumption at the market rate at the store you usually go to, that apple
-- you got for free. So you have $3 to spend elsewhere."
--
-- budget_entries: what happened against a budget line this month.
--   kind 'spent' — I bought it (dollars out, typed by the member)
--   kind 'met'   — the network covered it; cents = what it WOULD have cost
--                  at the store (the member's own number). manner says how:
--                  a gift, a trade, a loan, Current-cy, or other.
--   kind 'skip'  — a received exchange the member said isn't a budget thing
--                  (so the "count it?" prompt stops asking). Never summed.
-- Strictly private (owner-only RLS — the saved_items doctrine). Planning
-- only: nothing here moves a Current or a dollar.

create table if not exists public.budget_entries (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  budget_item_id uuid references public.budget_items(id) on delete set null,
  kind text not null check (kind in ('spent', 'met', 'skip')),
  manner text check (manner in ('gift', 'trade', 'lend', 'currentcy', 'other')),
  label text check (label is null or char_length(label) <= 160),
  cents integer not null default 0 check (cents >= 0 and cents <= 100000000),
  on_date date not null default current_date,
  post_id uuid references public.posts(id) on delete set null,
  exchange_id uuid references public.exchanges(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists budget_entries_profile_date on public.budget_entries (profile_id, on_date desc);
create unique index if not exists budget_entries_one_per_exchange
  on public.budget_entries (profile_id, exchange_id) where exchange_id is not null;

alter table public.budget_entries enable row level security;
drop policy if exists "budget_entries owner" on public.budget_entries;
create policy "budget_entries owner" on public.budget_entries
  for all to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());
revoke all on public.budget_entries from anon;

-- A line an entry counts against must be the same member's own line.
create or replace function public.budget_entries_guard()
returns trigger language plpgsql security definer set search_path = public as $func$
begin
  if new.budget_item_id is not null and not exists (
    select 1 from budget_items b where b.id = new.budget_item_id and b.profile_id = new.profile_id
  ) then
    raise exception 'That budget line isn''t yours.';
  end if;
  if new.kind <> 'met' then new.manner := null; end if;
  return new;
end $func$;
drop trigger if exists budget_entries_guard on public.budget_entries;
create trigger budget_entries_guard before insert or update on public.budget_entries
  for each row execute function public.budget_entries_guard();
