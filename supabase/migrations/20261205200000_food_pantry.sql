-- FOOD — THE PANTRY + GROCERY RECEIPTS (founder 2026-12-05: "tying in recipes
-- that use what they have in the fridge based on when they got it… scan the
-- QR code of the product… so you know what's in their fridge… the budgeting
-- piece"). Both tables are the member's own, private by construction (the
-- saved_items doctrine — nobody else, the author of nothing, ever reads them).
-- A receipt photo fills both: the items land in the pantry dated the day
-- they were bought, and the total is the grocery spend Exchange's budget reads.

create table if not exists public.food_receipts (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  store text check (store is null or length(store) <= 120),
  bought_on date not null default current_date,
  total_cents integer check (total_cents is null or total_cents between 0 and 10000000),
  item_count integer not null default 0,
  note text check (note is null or length(note) <= 400),
  created_at timestamptz not null default now()
);
create index if not exists food_receipts_owner_idx on public.food_receipts (profile_id, bought_on desc);
alter table public.food_receipts enable row level security;
drop policy if exists "food_receipts owner" on public.food_receipts;
create policy "food_receipts owner" on public.food_receipts
  for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
revoke all on public.food_receipts from anon;

create table if not exists public.pantry_items (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  qty text check (qty is null or length(qty) <= 40),
  category text check (category is null or category in
    ('produce','dairy','meat','seafood','bakery','pantry','frozen','drinks','household','other')),
  brand text check (brand is null or length(brand) <= 80),
  barcode text check (barcode is null or barcode ~ '^[0-9]{6,14}$'),
  got_on date not null default current_date,
  use_by date,
  price_cents integer check (price_cents is null or price_cents between 0 and 1000000),
  store text check (store is null or length(store) <= 120),
  source text not null default 'hand' check (source in ('hand','receipt','barcode','ai','list')),
  receipt_id uuid references public.food_receipts(id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pantry_items_owner_idx on public.pantry_items (profile_id, used_at, use_by);
alter table public.pantry_items enable row level security;
drop policy if exists "pantry owner" on public.pantry_items;
create policy "pantry owner" on public.pantry_items
  for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
revoke all on public.pantry_items from anon;

comment on table public.pantry_items is 'A member''s own pantry/fridge: what they have and when they got it. Owner-only. used_at set = used up (kept briefly for "buy again").';
comment on table public.food_receipts is 'A member''s grocery receipts read from a photo: store, date, total. Owner-only. The month''s totals are the grocery spend the Exchange budget shows.';
