-- WANTS & REWARDS (founder 2026-12-05, docs/WANTS_AND_REWARDS.md pieces 1–2:
-- "I want to go on a trip to Hawaii, you can put in the max budget for hotel
-- and airfare… a promotion that makes it possible").
--
-- 1) A WANT is a budget line (bucket 'want') for something not yet
--    affordable. Its shape rides budget_items.want jsonb:
--      { parts: [{label, cents, per: 'total'|'night'}], nights_min, nights_max,
--        window_start, window_end (YYYY-MM-DD, a flexible window or exact
--        dates), from, to }
--    amount_cents holds the whole ceiling. Never spent from, never moves
--    money. Watched by default: inserting a want opens a standing wish watch
--    (the existing assistant_watches machinery, label 'Budget · <line>' —
--    the same key watch_budget_line toggles).
-- 2) rewards_programs — miles, points, cashback and status the member holds,
--    owner-only, last 4 of the member number at most; a daily tick bells
--    30 and 7 days before points expire.
-- 3) Read helpers for the Inbox & Mail and AI Partner agents (service role).

alter table public.budget_items drop constraint if exists budget_items_bucket_check;
alter table public.budget_items add constraint budget_items_bucket_check
  check (bucket in ('expense', 'income', 'gift', 'need', 'want'));
alter table public.budget_items add column if not exists want jsonb;
alter table public.budget_items drop constraint if exists budget_items_want_shape;
alter table public.budget_items add constraint budget_items_want_shape
  check (want is null or (jsonb_typeof(want) = 'object' and octet_length(want::text) <= 4000));

-- The words a want's watch reads ("Trip to Hawaii — airfare up to $700;
-- hotel up to $180/night × 5 nights; from Denver; Feb 1 – Apr 30").
create or replace function public._want_summary(p_label text, p_want jsonb, p_total integer)
returns text language sql immutable set search_path = public as $func$
  select left(concat_ws(' · ',
    coalesce(p_label, 'A want'),
    nullif((select string_agg(
        coalesce(x->>'label', 'part') || ' up to $' || round((x->>'cents')::numeric / 100)::text
          || case when x->>'per' = 'night' then '/night' else '' end, '; ')
      from jsonb_array_elements(coalesce(p_want->'parts', '[]'::jsonb)) x
      where (x->>'cents') ~ '^[0-9]+$'), ''),
    case when coalesce(p_want->'parts', '[]'::jsonb) = '[]'::jsonb and coalesce(p_total, 0) > 0
         then 'up to $' || round(p_total::numeric / 100)::text end,
    case when p_want->>'nights_min' is not null or p_want->>'nights_max' is not null
         then coalesce(p_want->>'nights_min', p_want->>'nights_max') ||
              case when coalesce(p_want->>'nights_max','') <> coalesce(p_want->>'nights_min','')
                        and p_want->>'nights_min' is not null and p_want->>'nights_max' is not null
                   then '–' || (p_want->>'nights_max') else '' end || ' nights' end,
    case when nullif(p_want->>'from','') is not null then 'from ' || (p_want->>'from') end,
    case when nullif(p_want->>'to','') is not null then 'to ' || (p_want->>'to') end,
    case when nullif(p_want->>'window_start','') is not null or nullif(p_want->>'window_end','') is not null
         then 'between ' || coalesce(p_want->>'window_start', 'now') || ' and ' || coalesce(p_want->>'window_end', 'whenever') end
  ), 500)
$func$;

-- Watched by default: a new want opens its wish watch.
create or replace function public.budget_want_watch() returns trigger
language plpgsql security definer set search_path = public as $func$
declare v_label text;
begin
  if new.bucket <> 'want' or coalesce((new.want->>'watch')::boolean, true) = false then return new; end if;
  v_label := left('Budget · ' || coalesce(new.label, 'a want'), 200);
  if exists (select 1 from assistant_watches where profile_id = new.profile_id and kind = 'wish' and label = v_label and status = 'active') then
    return new;
  end if;
  insert into assistant_watches (profile_id, kind, label, query, then_note, expires_at)
  values (new.profile_id, 'wish', v_label,
    _want_summary(new.label, new.want, new.amount_cents),
    'This is something I''m saving up for, with ceilings on what each part may cost. Only ring when something could bring it under those ceilings — a stay, a ride, a trade or a gift. Say the price, the dates and how it compares to the ceiling.',
    now() + interval '1 year');
  return new;
exception when others then return new;   -- a watch hiccup must never block saving the want
end $func$;
drop trigger if exists budget_want_watch on public.budget_items;
create trigger budget_want_watch after insert on public.budget_items
  for each row execute function public.budget_want_watch();

-- ─── Rewards & points ─────────────────────────────────────────────────────
create table if not exists public.rewards_programs (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  program       text not null check (char_length(btrim(program)) between 1 and 120),
  kind          text not null default 'points' check (kind in ('miles', 'points', 'cashback', 'status')),
  balance       numeric check (balance is null or balance >= 0),
  balance_as_of date,
  expires_on    date,
  member_last4  text check (member_last4 is null or member_last4 ~ '^[0-9A-Za-z]{1,4}$'),
  status_level  text check (status_level is null or char_length(status_level) <= 60),
  url           text check (url is null or (url ~ '^https://\S+$' and char_length(url) <= 600)),
  note          text check (note is null or char_length(note) <= 500),
  source        text not null default 'hand' check (source in ('hand', 'mail', 'ai')),
  mail_account_id uuid,
  mail_thread_id  text check (mail_thread_id is null or char_length(mail_thread_id) <= 120),
  nudged_30_at  timestamptz,
  nudged_7_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists rewards_programs_owner_program on public.rewards_programs (profile_id, lower(program));
alter table public.rewards_programs enable row level security;
drop policy if exists "rewards_programs: owner" on public.rewards_programs;
create policy "rewards_programs: owner" on public.rewards_programs for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
revoke all on public.rewards_programs from anon;

-- A changed expiry earns fresh reminders; touches stamp updated_at.
create or replace function public.rewards_programs_touch() returns trigger
language plpgsql set search_path = public as $func$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.expires_on is distinct from old.expires_on then
    new.nudged_30_at := null; new.nudged_7_at := null;
  end if;
  return new;
end $func$;
drop trigger if exists rewards_programs_touch on public.rewards_programs;
create trigger rewards_programs_touch before insert or update on public.rewards_programs
  for each row execute function public.rewards_programs_touch();

create or replace function public._rewards_amount(r public.rewards_programs) returns text
language sql immutable set search_path = public as $func$
  select case when r.balance is null then null
              when r.kind = 'cashback' then '$' || trim(to_char(r.balance, 'FM999G999G990D00'))
              else trim(to_char(r.balance, 'FM999G999G999G990')) || ' ' || case when r.kind = 'miles' then 'miles' else 'points' end end
$func$;

-- 30 and 7 days out: one bell each. Rewards are never deleted — an expired
-- program still exists, its balance just lapsed.
create or replace function public.tick_rewards() returns void
language plpgsql security definer set search_path to 'public' as $func$
declare r record; v_today date; v_left int; v_amt text;
begin
  for r in
    select rp.*, coalesce(p.timezone, 'America/Denver') as tz
      from rewards_programs rp join profiles p on p.id = rp.profile_id
     where rp.expires_on is not null and (rp.nudged_30_at is null or rp.nudged_7_at is null)
  loop
    v_today := (now() at time zone r.tz)::date;
    v_left := r.expires_on - v_today;
    if v_left < 0 then continue; end if;
    select _rewards_amount(x) into v_amt from rewards_programs x where x.id = r.id;
    if v_left <= 7 and r.nudged_7_at is null then
      perform notify(r.profile_id, 'currentcy', null, 'rewards_expiring',
        left('Your ' || r.program || ' ' || coalesce(v_amt, r.kind) || ' expire ' ||
          case when v_left = 0 then 'today' when v_left = 1 then 'tomorrow' else 'in ' || v_left || ' days' end, 200),
        'Earning or spending even a little usually keeps them alive — see how on the Rewards card.',
        '/currentcy#rewards', null);
      update rewards_programs set nudged_7_at = now(), nudged_30_at = coalesce(nudged_30_at, now()) where id = r.id;
    elsif v_left <= 30 and r.nudged_30_at is null then
      perform notify(r.profile_id, 'currentcy', null, 'rewards_expiring',
        left('Your ' || r.program || ' ' || coalesce(v_amt, r.kind) || ' expire ' || to_char(r.expires_on, 'FMMon FMDD'), 200),
        'A month to go. Earning or spending even a little usually keeps them alive.',
        '/currentcy#rewards', null);
      update rewards_programs set nudged_30_at = now() where id = r.id;
    end if;
  end loop;
end $func$;
revoke all on function public.tick_rewards() from public, anon, authenticated;
select cron.unschedule('tick-rewards') where exists (select 1 from cron.job where jobname = 'tick-rewards');
select cron.schedule('tick-rewards', '29 14 * * *', $cron$select public.tick_rewards()$cron$);

-- The bell type files under Exchange's money notifications.
update public.notification_kinds set types = array_append(types, 'rewards_expiring')
 where kind = (select kind from public.notification_kinds where 'coupon_expiring' = any(types) limit 1)
   and not ('rewards_expiring' = any(types));

-- ─── Read helpers for the Mail and AI Partner agents (service role) ─────────
create or replace function public.my_wants(p_profile uuid)
returns table (id uuid, label text, ceiling_cents integer, want jsonb, summary text, watching boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $func$
  select b.id, b.label, b.amount_cents, coalesce(b.want, '{}'::jsonb),
         _want_summary(b.label, b.want, b.amount_cents),
         exists (select 1 from assistant_watches w where w.profile_id = b.profile_id and w.kind = 'wish'
                  and w.status = 'active' and w.label = left('Budget · ' || coalesce(b.label, 'a want'), 200)),
         b.created_at
    from budget_items b
   where b.profile_id = p_profile and b.bucket = 'want'
   order by b.created_at desc
$func$;
revoke all on function public.my_wants(uuid) from public, anon, authenticated;
grant execute on function public.my_wants(uuid) to service_role;

create or replace function public.my_rewards(p_profile uuid)
returns table (id uuid, program text, kind text, balance numeric, balance_as_of date, expires_on date,
               member_last4 text, status_level text, url text, source text, summary text)
language sql stable security definer set search_path = public as $func$
  select r.id, r.program, r.kind, r.balance, r.balance_as_of, r.expires_on, r.member_last4, r.status_level, r.url, r.source,
         concat_ws(' · ', r.program, _rewards_amount(r), r.status_level,
           case when r.expires_on is not null then 'expires ' || r.expires_on end,
           case when r.balance_as_of is not null then 'as of ' || r.balance_as_of end)
    from rewards_programs r
   where r.profile_id = p_profile
   order by r.expires_on asc nulls last, r.program
$func$;
revoke all on function public.my_rewards(uuid) from public, anon, authenticated;
grant execute on function public.my_rewards(uuid) to service_role;

-- Upsert from mail (Inbox & Mail agent): by program name, newest facts win;
-- a fact it didn't read (null) never erases one already known.
create or replace function public.upsert_reward_from_mail(
  p_profile uuid, p_program text, p_kind text, p_balance numeric, p_as_of date, p_expires date,
  p_last4 text, p_status text, p_url text, p_account uuid, p_thread text)
returns uuid language plpgsql security definer set search_path = public as $func$
declare v_id uuid; v_last4 text := nullif(right(regexp_replace(coalesce(p_last4,''), '[^0-9A-Za-z]', '', 'g'), 4), '');
begin
  if coalesce(btrim(p_program), '') = '' then raise exception 'program required'; end if;
  insert into rewards_programs (profile_id, program, kind, balance, balance_as_of, expires_on, member_last4, status_level, url, source, mail_account_id, mail_thread_id)
  values (p_profile, left(btrim(p_program), 120),
          case when p_kind in ('miles','points','cashback','status') then p_kind else 'points' end,
          p_balance, coalesce(p_as_of, case when p_balance is not null then current_date end), p_expires, v_last4,
          left(p_status, 60), case when p_url ~ '^https://\S+$' then left(p_url, 600) end, 'mail', p_account, left(p_thread, 120))
  on conflict (profile_id, lower(program)) do update set
    kind = case when p_kind in ('miles','points','cashback','status') then p_kind else rewards_programs.kind end,
    balance = case when p_balance is not null and (rewards_programs.balance_as_of is null or coalesce(p_as_of, current_date) >= rewards_programs.balance_as_of)
                   then p_balance else rewards_programs.balance end,
    balance_as_of = case when p_balance is not null and (rewards_programs.balance_as_of is null or coalesce(p_as_of, current_date) >= rewards_programs.balance_as_of)
                   then coalesce(p_as_of, current_date) else rewards_programs.balance_as_of end,
    expires_on = coalesce(p_expires, rewards_programs.expires_on),
    member_last4 = coalesce(v_last4, rewards_programs.member_last4),
    status_level = coalesce(left(p_status, 60), rewards_programs.status_level),
    url = coalesce(case when p_url ~ '^https://\S+$' then left(p_url, 600) end, rewards_programs.url),
    mail_account_id = coalesce(p_account, rewards_programs.mail_account_id),
    mail_thread_id = coalesce(left(p_thread, 120), rewards_programs.mail_thread_id)
  returning id into v_id;
  return v_id;
end $func$;
revoke all on function public.upsert_reward_from_mail(uuid, text, text, numeric, date, date, text, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.upsert_reward_from_mail(uuid, text, text, numeric, date, date, text, text, text, uuid, text) to service_role;
