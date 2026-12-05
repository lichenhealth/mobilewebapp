-- MONTHLY COSTS BY KIND — a correction sticks (founder 2026-12-05,
-- docs/WANTS_AND_REWARDS.md piece 6: "monthly expenses, there's food, there's
-- utilities"). When a member files a bank purchase on a line, the MERCHANT
-- remembers it, so the next charge from that merchant files itself. The same
-- row records "not a bill" when a recurring-bill suggestion is dismissed.
create table if not exists public.bank_merchant_rules (
  profile_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  merchant_key   text not null check (char_length(merchant_key) between 1 and 120),
  budget_item_id uuid references public.budget_items(id) on delete cascade,
  not_budget     boolean not null default false,   -- "Not part of my budget" for this merchant
  no_suggest     boolean not null default false,   -- a dismissed "add it as a monthly line?"
  updated_at     timestamptz not null default now(),
  primary key (profile_id, merchant_key)
);
alter table public.bank_merchant_rules enable row level security;
drop policy if exists "bank_merchant_rules: owner" on public.bank_merchant_rules;
create policy "bank_merchant_rules: owner" on public.bank_merchant_rules for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
revoke all on public.bank_merchant_rules from anon;

-- A rule may only point at the member's own line.
create or replace function public.bank_merchant_rules_guard() returns trigger
language plpgsql security definer set search_path = public as $func$
begin
  if new.budget_item_id is not null and not exists (
    select 1 from budget_items where id = new.budget_item_id and profile_id = new.profile_id) then
    raise exception 'That budget line isn''t yours.';
  end if;
  new.updated_at := now();
  return new;
end $func$;
drop trigger if exists bank_merchant_rules_guard on public.bank_merchant_rules;
create trigger bank_merchant_rules_guard before insert or update on public.bank_merchant_rules
  for each row execute function public.bank_merchant_rules_guard();
