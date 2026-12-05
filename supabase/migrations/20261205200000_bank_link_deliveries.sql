-- BANK LINKING + DELIVERIES ALONG ROUTES (founder 2026-12-05, Exchange agent):
-- "it's worth having the bank account connection so that we don't have to
-- manually, and, you know, obviously credit card bills" + "people can start
-- posting their delivery routes or posting where they're going, and people
-- can pick up extra money by delivering items alongside whatever exchange
-- they're already doing… DoorDash, but for everything".

-- ─── 1) Banks and cards, read through Plaid ─────────────────────────────────
-- The member signs into their bank on Plaid's own screen; Lichen holds only
-- Plaid's access token (bank_secrets: RLS on, no policies, nothing granted —
-- the mail_tokens posture) and reads balances + transactions. Read-only:
-- Lichen never moves money through these.
create table if not exists public.bank_items (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  institution_name text,
  institution_id text,
  status text not null default 'ok' check (status in ('ok', 'needs_reconnect', 'error')),
  last_error text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists bank_items_profile on public.bank_items (profile_id);
alter table public.bank_items enable row level security;
drop policy if exists "bank_items owner read" on public.bank_items;
create policy "bank_items owner read" on public.bank_items for select to authenticated using (profile_id = auth.uid());
revoke all on public.bank_items from anon;

create table if not exists public.bank_secrets (
  item_id uuid primary key references public.bank_items(id) on delete cascade,
  plaid_item_id text not null unique,
  access_token text not null,
  cursor text
);
alter table public.bank_secrets enable row level security;
revoke all on public.bank_secrets from anon, authenticated;

create table if not exists public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.bank_items(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  plaid_account_id text not null unique,
  name text, official_name text, mask text, type text, subtype text,
  balance_current_cents bigint, balance_available_cents bigint, credit_limit_cents bigint,
  currency text default 'USD',
  hidden boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists bank_accounts_profile on public.bank_accounts (profile_id);
alter table public.bank_accounts enable row level security;
drop policy if exists "bank_accounts owner read" on public.bank_accounts;
create policy "bank_accounts owner read" on public.bank_accounts for select to authenticated using (profile_id = auth.uid());
drop policy if exists "bank_accounts owner hide" on public.bank_accounts;
create policy "bank_accounts owner hide" on public.bank_accounts for update to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
revoke all on public.bank_accounts from anon;
revoke update on public.bank_accounts from authenticated;
grant update (hidden) on public.bank_accounts to authenticated;

-- amount_cents follows Plaid: positive = money OUT, negative = money IN.
create table if not exists public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  account_id uuid not null references public.bank_accounts(id) on delete cascade,
  plaid_txn_id text not null unique,
  on_date date not null,
  name text, merchant text,
  amount_cents bigint not null,
  category text, detailed text,
  pending boolean not null default false,
  budget_item_id uuid references public.budget_items(id) on delete set null,
  ignored boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists bank_txn_profile_date on public.bank_transactions (profile_id, on_date desc);
alter table public.bank_transactions enable row level security;
drop policy if exists "bank_txn owner read" on public.bank_transactions;
create policy "bank_txn owner read" on public.bank_transactions for select to authenticated using (profile_id = auth.uid());
drop policy if exists "bank_txn owner sort" on public.bank_transactions;
create policy "bank_txn owner sort" on public.bank_transactions for update to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
revoke all on public.bank_transactions from anon;
revoke update on public.bank_transactions from authenticated;
grant update (budget_item_id, ignored) on public.bank_transactions to authenticated;

create or replace function public.bank_txn_guard()
returns trigger language plpgsql security definer set search_path = public as $func$
begin
  if new.budget_item_id is not null and not exists (
    select 1 from budget_items b where b.id = new.budget_item_id and b.profile_id = new.profile_id
  ) then raise exception 'That budget line isn''t yours.'; end if;
  return new;
end $func$;
drop trigger if exists bank_txn_guard on public.bank_transactions;
create trigger bank_txn_guard before insert or update on public.bank_transactions
  for each row execute function public.bank_txn_guard();

-- Nightly sync of every linked bank.
create or replace function public.tick_bank_sync() returns void
language plpgsql security definer set search_path = public as $func$
declare v_secret text;
begin
  if not exists (select 1 from bank_items where status = 'ok') then return; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_hook_secret';
  begin
    perform net.http_post(
      url := 'https://mjqnaevertyzgjlpwynr.supabase.co/functions/v1/bank-link',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', coalesce(v_secret, '')),
      body := '{"mode":"sync_all"}'::jsonb);
  exception when others then null;
  end;
end $func$;
revoke all on function public.tick_bank_sync() from public, anon, authenticated;
select cron.unschedule('tick-bank-sync') where exists (select 1 from cron.job where jobname = 'tick-bank-sync');
select cron.schedule('tick-bank-sync', '41 9 * * *', $$select public.tick_bank_sync()$$);

-- ─── 2) Deliveries along routes ─────────────────────────────────────────────
-- Someone with a thing to move posts a delivery request (town to town, by a
-- date, what they'll pay). People already heading that way see it and offer
-- to carry it; the requester picks one; when it arrives the requester pays
-- the carrier with their own tap (send_currentcy — nothing moves by itself).
-- Places are TOWNS in the member's own words, never a street address.
create table if not exists public.delivery_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  exchange_id uuid references public.exchanges(id) on delete set null,
  post_id uuid references public.posts(id) on delete set null,
  what text not null check (char_length(what) between 1 and 160),
  pickup_place text not null check (char_length(pickup_place) between 2 and 80),
  dropoff_place text not null check (char_length(dropoff_place) between 2 and 80),
  by_date date,
  pay_cents integer check (pay_cents is null or (pay_cents >= 0 and pay_cents <= 1000000)),
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'matched', 'delivered', 'paid', 'cancelled')),
  carrier_id uuid references public.profiles(id) on delete set null,
  matched_at timestamptz, delivered_at timestamptz, paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists delivery_requests_open on public.delivery_requests (status, by_date);
alter table public.delivery_requests enable row level security;
drop policy if exists "delivery read" on public.delivery_requests;
create policy "delivery read" on public.delivery_requests for select to authenticated
  using (status = 'open' or requester_id = auth.uid() or carrier_id = auth.uid());
drop policy if exists "delivery insert" on public.delivery_requests;
create policy "delivery insert" on public.delivery_requests for insert to authenticated
  with check (requester_id = auth.uid() and status = 'open' and carrier_id is null);
revoke all on public.delivery_requests from anon;
revoke update, delete on public.delivery_requests from authenticated;

-- An exchange-linked request must come from one of that exchange's people.
create or replace function public.delivery_request_guard()
returns trigger language plpgsql security definer set search_path = public as $func$
begin
  if new.exchange_id is not null and not exists (
    select 1 from exchanges x where x.id = new.exchange_id and new.requester_id in (x.buyer_id, x.seller_id)
  ) then raise exception 'You can only ask for a delivery on your own exchange.'; end if;
  return new;
end $func$;
drop trigger if exists delivery_request_guard on public.delivery_requests;
create trigger delivery_request_guard before insert on public.delivery_requests
  for each row execute function public.delivery_request_guard();

create table if not exists public.delivery_offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.delivery_requests(id) on delete cascade,
  carrier_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  travel_post_id uuid references public.posts(id) on delete set null,
  note text check (note is null or char_length(note) <= 300),
  status text not null default 'offered' check (status in ('offered', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  unique (request_id, carrier_id)
);
alter table public.delivery_offers enable row level security;
drop policy if exists "offers read" on public.delivery_offers;
create policy "offers read" on public.delivery_offers for select to authenticated
  using (carrier_id = auth.uid() or exists (select 1 from delivery_requests r where r.id = request_id and r.requester_id = auth.uid()));
revoke all on public.delivery_offers from anon;
revoke insert, update, delete on public.delivery_offers from authenticated;

-- Words of a place, for town-level route matching ("Conifer, CO" → conifer).
create or replace function public._place_words(t text) returns text[]
language sql immutable as $func$
  select coalesce(array_agg(w), '{}') from unnest(regexp_split_to_array(lower(coalesce(t, '')), '[^a-z0-9]+')) w
   where char_length(w) >= 3 and w not in ('the', 'and', 'from', 'near', 'area', 'county', 'city', 'town', 'usa')
$func$;

-- Does a travel post's route pass this request? Both towns named on the
-- route = 2, one of them = 1, 0 = no. Dates must fit when both carry one.
create or replace function public._route_fit(p_post posts, r delivery_requests) returns int
language plpgsql stable set search_path = public as $func$
declare v_from text[]; v_to text[]; v_route text[]; v_score int := 0;
begin
  v_route := _place_words(coalesce(p_post.details->>'routeFrom', '') || ' ' || coalesce(p_post.details->>'routeTo', '') || ' ' || coalesce(p_post.title, ''));
  v_from := _place_words(r.pickup_place); v_to := _place_words(r.dropoff_place);
  if v_from && v_route then v_score := v_score + 1; end if;
  if v_to && v_route then v_score := v_score + 1; end if;
  if v_score = 0 then return 0; end if;
  if r.by_date is not null and (p_post.details->>'availFrom') ~ '^\d{4}-\d{2}-\d{2}' and (p_post.details->>'availFrom')::date > r.by_date then return 0; end if;
  if (p_post.details->>'availTo') ~ '^\d{4}-\d{2}-\d{2}' and (p_post.details->>'availTo')::date < current_date then return 0; end if;
  return v_score;
end $func$;

-- Open requests that fit MY routes (my own travel posts), best first.
create or replace function public.deliveries_on_my_routes()
returns table (request_id uuid, travel_post_id uuid, route text, score int)
language sql stable security definer set search_path = public as $func$
  select r.id, p.id, coalesce(p.details->>'routeFrom', '?') || ' → ' || coalesce(p.details->>'routeTo', '?'), _route_fit(p, r)
    from delivery_requests r
    join posts p on p.author_id = auth.uid() and 'travel' = any(p.service_areas)
                and coalesce(p.details->>'travelKind', 'ride') in ('ride', 'flight')
                and p.created_at > now() - interval '120 days'
   where r.status = 'open' and r.requester_id <> auth.uid()
     and (r.by_date is null or r.by_date >= current_date)
     and _route_fit(p, r) > 0
   order by _route_fit(p, r) desc, r.by_date nulls last
   limit 30
$func$;
revoke all on function public.deliveries_on_my_routes() from public, anon;
grant execute on function public.deliveries_on_my_routes() to authenticated;

-- A new request rings people already heading that way (both towns on their
-- route), once each.
create or replace function public.delivery_request_notify()
returns trigger language plpgsql security definer set search_path = public as $func$
declare p record;
begin
  for p in
    select distinct on (x.author_id) x.author_id, x.id
      from posts x
     where 'travel' = any(x.service_areas) and x.is_public and x.author_id <> new.requester_id
       and coalesce(x.details->>'travelKind', 'ride') in ('ride', 'flight')
       and x.created_at > now() - interval '120 days'
       and _route_fit(x, new) >= 2
     limit 20
  loop
    perform notify(p.author_id, 'currentcy', null, 'delivery_on_route',
      left('A delivery on your route: ' || new.what, 200),
      left(new.pickup_place || ' → ' || new.dropoff_place ||
           coalesce(' · by ' || to_char(new.by_date, 'Mon FMDD'), '') ||
           coalesce(' · pays ⚡' || (new.pay_cents / 100)::text, ''), 300),
      '/currentcy#deliveries', new.requester_id);
  end loop;
  return new;
end $func$;
drop trigger if exists delivery_request_notify on public.delivery_requests;
create trigger delivery_request_notify after insert on public.delivery_requests
  for each row execute function public.delivery_request_notify();

-- The doors (all SECURITY DEFINER, all checked here).
create or replace function public.offer_delivery(p_request uuid, p_travel_post uuid default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $func$
declare r delivery_requests;
begin
  select * into r from delivery_requests where id = p_request;
  if r.id is null or r.status <> 'open' then raise exception 'That delivery isn''t open anymore.'; end if;
  if r.requester_id = auth.uid() then raise exception 'That''s your own delivery.'; end if;
  insert into delivery_offers (request_id, carrier_id, travel_post_id, note)
  values (p_request, auth.uid(), p_travel_post, nullif(left(btrim(coalesce(p_note, '')), 300), ''))
  on conflict (request_id, carrier_id) do update set status = 'offered', note = excluded.note, travel_post_id = excluded.travel_post_id;
  perform notify(r.requester_id, 'currentcy', null, 'delivery_offer',
    left((select coalesce(full_name, 'Someone') from profiles where id = auth.uid()) || ' can carry ' || r.what, 200),
    left(r.pickup_place || ' → ' || r.dropoff_place, 300), '/currentcy#deliveries', auth.uid());
end $func$;

create or replace function public.accept_delivery_offer(p_offer uuid)
returns void language plpgsql security definer set search_path = public as $func$
declare o delivery_offers; r delivery_requests;
begin
  select * into o from delivery_offers where id = p_offer;
  select * into r from delivery_requests where id = o.request_id;
  if r.id is null or r.requester_id <> auth.uid() then raise exception 'Only the person who asked can choose a carrier.'; end if;
  if r.status <> 'open' then raise exception 'That delivery already has a carrier.'; end if;
  update delivery_requests set status = 'matched', carrier_id = o.carrier_id, matched_at = now() where id = r.id;
  update delivery_offers set status = case when id = o.id then 'accepted' else 'declined' end where request_id = r.id and status = 'offered';
  perform notify(o.carrier_id, 'currentcy', null, 'delivery_accepted',
    left('You''re carrying ' || r.what, 200), left(r.pickup_place || ' → ' || r.dropoff_place || ' — message them to set the hand-off', 300),
    '/currentcy#deliveries', auth.uid());
end $func$;

create or replace function public.set_delivery_status(p_request uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $func$
declare r delivery_requests;
begin
  select * into r from delivery_requests where id = p_request;
  if r.id is null then raise exception 'That delivery is gone.'; end if;
  if p_status = 'cancelled' then
    if r.requester_id <> auth.uid() then raise exception 'Only the person who asked can cancel it.'; end if;
    if r.status in ('delivered', 'paid') then raise exception 'It already arrived.'; end if;
    update delivery_requests set status = 'cancelled' where id = r.id;
    if r.carrier_id is not null then
      perform notify(r.carrier_id, 'currentcy', null, 'delivery_cancelled', left('Delivery cancelled: ' || r.what, 200), null, '/currentcy#deliveries', auth.uid());
    end if;
  elsif p_status = 'delivered' then
    if auth.uid() not in (r.requester_id, coalesce(r.carrier_id, '00000000-0000-0000-0000-000000000000'::uuid)) then raise exception 'Only the two of you can mark it delivered.'; end if;
    if r.status <> 'matched' then raise exception 'It needs a carrier first.'; end if;
    update delivery_requests set status = 'delivered', delivered_at = now() where id = r.id;
    perform notify(case when auth.uid() = r.requester_id then r.carrier_id else r.requester_id end, 'currentcy', null, 'delivery_delivered',
      left('Delivered: ' || r.what, 200), case when auth.uid() = r.carrier_id then 'Pay them from your Exchange page when you''re ready.' end, '/currentcy#deliveries', auth.uid());
  elsif p_status = 'withdraw' then
    update delivery_offers set status = 'withdrawn' where request_id = r.id and carrier_id = auth.uid() and status = 'offered';
  else raise exception 'Unknown status.'; end if;
end $func$;

-- Paying a carrier: the requester's own tap, through send_currentcy (same
-- checks, floor and lock as every other send), then the request reads paid.
create or replace function public.pay_delivery(p_request uuid)
returns void language plpgsql security definer set search_path = public as $func$
declare r delivery_requests;
begin
  select * into r from delivery_requests where id = p_request for update;
  if r.id is null or r.requester_id <> auth.uid() then raise exception 'Only the person who asked can pay for it.'; end if;
  if r.status <> 'delivered' then raise exception 'Mark it delivered first.'; end if;
  if coalesce(r.pay_cents, 0) <= 0 then raise exception 'No amount was set for this delivery — send a thank-you from your wallet instead.'; end if;
  perform send_currentcy('profile', auth.uid(), 'profile', r.carrier_id, (r.pay_cents::numeric / 100), left('Delivery: ' || r.what, 140));
  update delivery_requests set status = 'paid', paid_at = now() where id = r.id;
end $func$;

revoke all on function public.offer_delivery(uuid, uuid, text) from public, anon;
revoke all on function public.accept_delivery_offer(uuid) from public, anon;
revoke all on function public.set_delivery_status(uuid, text) from public, anon;
revoke all on function public.pay_delivery(uuid) from public, anon;
grant execute on function public.offer_delivery(uuid, uuid, text) to authenticated;
grant execute on function public.accept_delivery_offer(uuid) to authenticated;
grant execute on function public.set_delivery_status(uuid, text) to authenticated;
grant execute on function public.pay_delivery(uuid) to authenticated;
