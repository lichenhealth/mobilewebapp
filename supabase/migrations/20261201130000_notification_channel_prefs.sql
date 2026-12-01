-- PER-KIND NOTIFICATION SETTINGS (founder 2026-12-01): In app / Email / Phone
-- switches for each kind of notification, in Profile → Notifications, and a
-- Brain tool ("turn off email notifications for calendar invite acceptances").
--
-- Shape:
--   notification_kinds  — the catalog: a member-facing KIND groups one or more
--                         notification `type`s ("RSVPs to your events" =
--                         event_rsvp). One source for the Profile screen AND the
--                         Brain tool. A type in no kind falls under 'other'.
--   notification_prefs  — (profile, kind) → in_app / email / push, each NULL =
--                         follow the member's overall setting
--                         (profiles.notification_pref): in app + phone are on
--                         unless that is 'off'; email is on only for 'both'.
--                         So nothing changes for anyone until they flip a switch.
--   notifications.in_app / deliver_email / deliver_push — STAMPED on every row by
--                         a BEFORE INSERT trigger, so every writer (notify(),
--                         on_message_notify, direct edge-function inserts) obeys.
--                         In app off → the row is still written (email/push ride
--                         its insert) but born read and hidden from the bell.
--                         All three off → no row at all.

-- ── The catalog ─────────────────────────────────────────────────────────────
create table if not exists public.notification_kinds (
  kind        text primary key,
  label       text not null,
  hint        text,
  grp         text not null,
  sort        int  not null default 0,
  types       text[] not null default '{}'
);
alter table public.notification_kinds enable row level security;
drop policy if exists "notification kinds readable" on public.notification_kinds;
create policy "notification kinds readable" on public.notification_kinds
  for select to authenticated using (true);
grant select on public.notification_kinds to authenticated;

insert into public.notification_kinds (kind, grp, sort, label, hint, types) values
  ('messages',          'Messages',             10, 'Messages to you',                     'direct messages, help and space conversations, care-team mentions', array['dm_message']),
  ('event_invites',     'Calendar & events',    20, 'Event & calendar invitations',        'someone invites you, or makes you a co-host', array['event_invite','event_cohost']),
  ('event_rsvps',       'Calendar & events',    21, 'RSVPs to your events',                'when people accept, decline or say maybe to your invitations', array['event_rsvp']),
  ('event_requests',    'Calendar & events',    22, 'Requests to come to your events',     'someone with your link asks to join', array['event_request']),
  ('event_updates',     'Calendar & events',    23, 'Event updates from hosts',            'host messages, time polls and the final time', array['event_message','event_time_decided','event_poll_ready','event_poll_reminder']),
  ('event_reminders',   'Calendar & events',    24, 'Event reminders',                     'a heads-up before an event you''re going to', array['event_reminder']),
  ('reminders',         'Calendar & events',    25, 'Your reminders',                      'reminders you set, or that someone shared with you', array['reminder_due','reminder_shared']),
  ('bookings',          'Bookings',             30, 'Bookings',                            'sessions booked, changed or paid', array['booking','booking_nudge']),
  ('resource_bookings', 'Bookings',             31, 'Bookable areas & things',             'requests and answers for areas and things', array['resource_booking_request','resource_booking_confirmed','resource_booking_declined']),
  ('shared',            'Shared with you',      40, 'Things shared with you',              'tasks, plans, docs, posts and snapshots', array['task_shared','plan_shared','snapshot_shared','post_shared','doc_shared']),
  ('doc_comments',      'Shared with you',      41, 'Comments on your docs',               null, array['doc_comment']),
  ('trades',            'Marketplace & Current-cy', 50, 'Trades & purchases',              'requests, accepts, completions and orders', array['exchange_request','exchange_accepted','exchange_declined','exchange_canceled','exchange_completed','exchange_guardian','exchange_guardian_ok','listing_order']),
  ('currentcy',         'Marketplace & Current-cy', 51, 'Current-cy received',             null, array['currentcy']),
  ('budget',            'Marketplace & Current-cy', 52, 'Budget pacing',                   'when you''re outpacing this month''s plan', array['budget_pacing']),
  ('giving',            'Marketplace & Current-cy', 53, 'Gifts & needs',                   'gifts that may meet your needs, needs funded, value questions', array['gift_for_need','need_funded','routing_suggestion','true_value_question']),
  ('brain',             'Your Brain',           60, 'Brain watches & wish-list hits',      'what your Brain is watching for, its errands, wish-list matches', array['assistant_watch','iso_match','brain_errand','assistant_escalation']),
  ('space_invites',     'Groups & communities', 70, 'Invitations to groups & communities', null, array['space_invite']),
  ('space_updates',     'Groups & communities', 71, 'Membership updates',                  'you were let in, given a role, or a space changed', array['space_join_approved','space_member_removed','space_role','space_offline','group_nesting_approved','group_unnested','section_share_approved']),
  ('steward_desk',      'Groups & communities', 72, 'Steward desk',                        'join requests and suggestions for spaces you steward', array['space_join_request','space_member_suggested','group_nesting_request','section_share_request']),
  ('lichen_invites',    'People',               80, 'Your Lichen invitations',             'people accepting or declining, contacts joining, knocks', array['invite_accepted','invite_declined','contact_joined','join_request_knock']),
  ('connections',       'People',               81, 'Connection suggestions',              null, array['connection_suggestion','connection_suggestion_decided']),
  ('care',              'Care',                 90, 'Care team',                           'care requests, subsidy reviews, coordinators wanted', array['care_request','care_subsidy_review','financial_coordinator_wanted']),
  ('membership',        'Membership',          100, 'Membership & renewals',               'gifts, renewals, endings, expiring coupons', array['membership_gifted','membership_ending','subscription_renewal','coupon_expiring']),
  ('suggestions',       'Membership',          101, 'Your suggestions',                    'categories, identities, lineages and library suggestions you made or review', array['category_suggested','suggestion_decided','collection_suggestion','collection_suggestion_accepted','lineage_decided','lineage_holder_invite','lineage_nomination']),
  ('other',             'Other',               999, 'Everything else',                     'anything not listed above', array[]::text[])
on conflict (kind) do update set grp = excluded.grp, sort = excluded.sort, label = excluded.label,
  hint = excluded.hint, types = excluded.types;

create or replace function public.notification_kind_of(p_type text)
returns text language sql stable security definer set search_path to 'public'
as $func$
  select coalesce((select kind from public.notification_kinds where p_type = any(types) limit 1), 'other');
$func$;

-- ── The member's switches ──────────────────────────────────────────────────
create table if not exists public.notification_prefs (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  kind       text not null references public.notification_kinds(kind) on delete cascade,
  in_app     boolean,
  email      boolean,
  push       boolean,
  updated_at timestamptz not null default now(),
  primary key (profile_id, kind)
);
alter table public.notification_prefs enable row level security;
drop policy if exists "own notification prefs" on public.notification_prefs;
create policy "own notification prefs" on public.notification_prefs
  for all to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
grant select, insert, update, delete on public.notification_prefs to authenticated;

-- The ONE resolver: what this person gets for this type, channel by channel.
create or replace function public.notification_channels(p_recipient uuid, p_type text)
returns table(kind text, in_app boolean, email boolean, push boolean)
language sql stable security definer set search_path to 'public'
as $func$
  with k as (select public.notification_kind_of(p_type) as kind),
       g as (select coalesce((select notification_pref from public.profiles where id = p_recipient), 'in_app') as pref)
  select k.kind,
         coalesce(np.in_app, g.pref <> 'off'),
         coalesce(np.email,  g.pref = 'both'),
         coalesce(np.push,   g.pref <> 'off')
  from k cross join g
  left join public.notification_prefs np on np.profile_id = p_recipient and np.kind = k.kind;
$func$;
revoke all on function public.notification_channels(uuid, text) from public, anon, authenticated;
grant execute on function public.notification_channels(uuid, text) to service_role;

-- Every kind with the member's effective + explicit choice (Profile + Brain).
create or replace function public.notification_settings_for(p_profile uuid)
returns table(kind text, grp text, label text, hint text, sort int,
              in_app boolean, email boolean, push boolean,
              in_app_set boolean, email_set boolean, push_set boolean)
language sql stable security definer set search_path to 'public'
as $func$
  with g as (select coalesce((select notification_pref from public.profiles where id = p_profile), 'in_app') as pref)
  select nk.kind, nk.grp, nk.label, nk.hint, nk.sort,
         coalesce(np.in_app, g.pref <> 'off'), coalesce(np.email, g.pref = 'both'), coalesce(np.push, g.pref <> 'off'),
         np.in_app is not null, np.email is not null, np.push is not null
  from public.notification_kinds nk cross join g
  left join public.notification_prefs np on np.profile_id = p_profile and np.kind = nk.kind
  order by nk.sort;
$func$;
revoke all on function public.notification_settings_for(uuid) from public, anon, authenticated;
grant execute on function public.notification_settings_for(uuid) to service_role;

create or replace function public.my_notification_settings()
returns table(kind text, grp text, label text, hint text, sort int,
              in_app boolean, email boolean, push boolean,
              in_app_set boolean, email_set boolean, push_set boolean)
language sql stable security definer set search_path to 'public'
as $func$ select * from public.notification_settings_for(auth.uid()); $func$;
revoke all on function public.my_notification_settings() from public, anon;
grant execute on function public.my_notification_settings() to authenticated;

-- ── Stamp every notification with its channels ─────────────────────────────
alter table public.notifications
  add column if not exists in_app boolean not null default true,
  add column if not exists deliver_email boolean,
  add column if not exists deliver_push boolean;

create or replace function public.notifications_apply_prefs()
returns trigger language plpgsql security definer set search_path to 'public'
as $func$
declare c record;
begin
  select * into c from public.notification_channels(new.recipient_id, new.type);
  if not (c.in_app or c.email or c.push) then
    return null;   -- every channel off: nothing is written
  end if;
  new.in_app := c.in_app;
  new.deliver_email := c.email;
  new.deliver_push := c.push;
  if not c.in_app then
    new.read_at := coalesce(new.read_at, now());   -- never lights the bell or the badge
  end if;
  return new;
end $func$;

drop trigger if exists notifications_apply_prefs on public.notifications;
create trigger notifications_apply_prefs before insert on public.notifications
  for each row execute function public.notifications_apply_prefs();

-- notify(): the same rule up front (the trigger is the backstop for direct writers).
create or replace function public.notify(p_recipient uuid, p_section text, p_space uuid, p_type text,
  p_title text, p_body text, p_link text, p_actor uuid)
returns void language plpgsql security definer set search_path to 'public'
as $func$
declare c record;
begin
  if p_recipient is null or p_recipient = p_actor then return; end if;
  select * into c from public.notification_channels(p_recipient, p_type);
  if not (c.in_app or c.email or c.push) then return; end if;
  insert into public.notifications (recipient_id, section, space_id, type, title, body, link, actor_id)
  values (p_recipient, p_section, p_space, p_type, p_title, p_body, p_link, p_actor);
end $func$;

-- The push trigger skips a row whose phone channel is off.
create or replace function public.push_on_notification()
returns trigger language plpgsql security definer set search_path to 'public'
as $func$
declare v_secret text;
begin
  if new.deliver_push is false then return new; end if;
  if not exists (select 1 from public.push_subscriptions where profile_id = new.recipient_id) then
    return new;
  end if;
  begin
    select decrypted_secret into v_secret
      from vault.decrypted_secrets where name = 'push_hook_secret';
    perform net.http_post(
      url := 'https://mjqnaevertyzgjlpwynr.supabase.co/functions/v1/send-push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', coalesce(v_secret, '')),
      body := jsonb_build_object(
        'type', 'INSERT',
        'record', jsonb_build_object(
          'recipient_id', new.recipient_id, 'type', new.type,
          'title', new.title, 'body', new.body, 'link', new.link,
          'deliver_push', new.deliver_push
        )
      )
    );
  exception when others then
    null;  -- a push hiccup must NEVER block the in-app bell
  end;
  return new;
end $func$;
