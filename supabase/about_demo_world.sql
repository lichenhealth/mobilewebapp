-- ABOUT-PAGE DEMO WORLD (2026-12-01, founder: update the /about mockups from the
-- live platform, "pull stock images for profile pics so things feel more real").
--
-- A small, PRIVATE cast the /about screenshots are taken from: members and
-- spaces that are NOT findable (they never show in anyone's Directory or
-- search), posts addressed only to their own spaces (never the open river).
-- The only real member inside it is the standing test account (Claude Test),
-- seated so the harness can photograph it as a member would see it.
-- Faces: Unsplash stock photos (free to use under the Unsplash license),
-- stored in avatars/seed-about/.
--
-- Every id starts de4000… — the wipe block at the bottom removes all of it.

do $seed$
declare
  b text := 'https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/';
  test uuid := '73df6242-372b-4cf2-b9d5-3c70ebf4876b';
  r record;
begin
  -- ── 1. Members ─────────────────────────────────────────────────────────
  for r in select * from (values
    ('de400001-0000-4000-a000-000000000001'::uuid, 'rosa',  'Rosa',  'Vega',     'Herbalist · Bailey, Colorado',            'Bailey, Colorado',  'I keep a tincture shelf for the valley and teach herb walks from spring to first frost. Ask me about elderberry, nettle and the plants growing outside your door.', 'rosa'),
    ('de400001-0000-4000-a000-000000000002', 'marco', 'Marco', 'Ruiz',     'Woodworker · Pine, Colorado',             'Pine, Colorado',    'Furniture from fallen and reclaimed timber.', 'marco-ruiz'),
    ('de400001-0000-4000-a000-000000000003', 'maria', 'Maria', 'Alvarez',  'Teacher · Bailey, Colorado',              'Bailey, Colorado',  null, null),
    ('de400001-0000-4000-a000-000000000004', 'rick',  'Rick',  'Smith',    'Equine energy healer · Conifer, Colorado','Conifer, Colorado', 'Thirty years with horses. Energy work for horses and their people, at the barn or on your land.', 'rick-smith'),
    ('de400001-0000-4000-a000-000000000005', 'june',  'June',  'Park',     'Farmer · River & Root Farm',              'Bailey, Colorado',  null, null),
    ('de400001-0000-4000-a000-000000000006', 'sam',   'Sam',   'Okafor',   'Carpenter · trail crew lead',             'Pine, Colorado',    null, null),
    ('de400001-0000-4000-a000-000000000007', 'dan',   'Dan',   'Reyes',    'Captain · Station 12',                    'Conifer, Colorado', null, null),
    ('de400001-0000-4000-a000-000000000008', 'eli',   'Eli',   'Brooks',   'Firefighter · Station 12',                'Conifer, Colorado', null, null),
    ('de400001-0000-4000-a000-000000000009', 'theo',  'Theo',  'Marsh',    'Paramedic · Station 12',                  'Conifer, Colorado', null, null),
    ('de400001-0000-4000-a000-000000000010', 'nora',  'Nora',  'Quinn',    'Firefighter · Station 12',                'Evergreen, Colorado', null, null),
    ('de400001-0000-4000-a000-000000000011', 'bea',   'Bea',   'Holloway', 'Land steward · Stillwater Sanctuary',     'Bailey, Colorado',  null, null),
    ('de400001-0000-4000-a000-000000000012', 'paloma','Paloma','Cruz',     'Steward · Huachuma Foundation',           'Santa Fe, New Mexico', null, null),
    ('de400001-0000-4000-a000-000000000013', 'hank',  'Hank',  'Doyle',    'Retired forester',                        'Pine, Colorado',    null, null),
    ('de400001-0000-4000-a000-000000000014', 'ivy',   'Ivy',   'Chen',     'Firefighter · Station 12',                'Conifer, Colorado', null, null)
  ) as t(id, slug, first, last, headline, loc, bio, handle)
  loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated',
      r.slug || '.about@demo.lichen.health', '', now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', r.first || ' ' || r.last),
      now() - interval '60 days', now(), '', '', '', '')
    on conflict (id) do nothing;
    update public.profiles set first_name = r.first, last_name = r.last, headline = r.headline,
      location = r.loc, bio = r.bio, handle = r.handle, avatar_url = b || r.slug || '.jpg',
      onboarded = true, findable = false, timezone = 'America/Denver'
    where id = r.id;
  end loop;

  -- ── 2. Spaces (creator becomes super admin by trigger) ───────────────
  insert into public.spaces (id, name, kind, description, created_by, location, avatar_url, findable, public_page) values
    ('de400002-0000-4000-a000-000000000001', 'Pine Valley Grange', 'community',
     'Potlucks, seed swaps and a shared tool library — neighbors in the Platte River valley since 1911.',
     'de400001-0000-4000-a000-000000000005', 'Bailey, Colorado', b || 'p-veg.jpg', false, false),
    ('de400002-0000-4000-a000-000000000003', 'Stillwater Sanctuary', 'place',
     'Forty-two acres of meadow and pine, held in the Lichen Land Trust for retreats, gatherings and quiet.',
     'de400001-0000-4000-a000-000000000011', 'Bailey, Colorado', b || 'p-field.jpg', false, false),
    ('de400002-0000-4000-a000-000000000004', 'Huachuma Foundation', 'community',
     'Honoring the medicine of huachuma — teaching, planting and returning value to the lands and lineages it comes from.',
     'de400001-0000-4000-a000-000000000012', 'Santa Fe, New Mexico', b || 'p-forest.jpg', false, false),
    ('de400002-0000-4000-a000-000000000005', 'Station 12', 'organization',
     'Conifer''s volunteer fire station — two engines, one ladder, medics around the clock.',
     'de400001-0000-4000-a000-000000000007', 'Conifer, Colorado', null, false, false)
  on conflict (id) do nothing;

  -- members (the creator is already super_admin)
  insert into public.space_members (space_id, profile_id, role)
  select s, p::uuid, coalesce(role, 'member')::space_member_role from (values
    ('de400002-0000-4000-a000-000000000001'::uuid, 'de400001-0000-4000-a000-000000000006', 'admin'),
    ('de400002-0000-4000-a000-000000000001', 'de400001-0000-4000-a000-000000000001', null),
    ('de400002-0000-4000-a000-000000000001', 'de400001-0000-4000-a000-000000000002', null),
    ('de400002-0000-4000-a000-000000000001', 'de400001-0000-4000-a000-000000000003', null),
    ('de400002-0000-4000-a000-000000000001', 'de400001-0000-4000-a000-000000000004', null),
    ('de400002-0000-4000-a000-000000000001', 'de400001-0000-4000-a000-000000000013', null),
    ('de400002-0000-4000-a000-000000000001', test::text, null),
    ('de400002-0000-4000-a000-000000000003', 'de400001-0000-4000-a000-000000000001', null),
    ('de400002-0000-4000-a000-000000000003', test::text, null),
    ('de400002-0000-4000-a000-000000000004', 'de400001-0000-4000-a000-000000000001', null),
    ('de400002-0000-4000-a000-000000000004', test::text, null),
    ('de400002-0000-4000-a000-000000000005', 'de400001-0000-4000-a000-000000000008', null),
    ('de400002-0000-4000-a000-000000000005', 'de400001-0000-4000-a000-000000000009', null),
    ('de400002-0000-4000-a000-000000000005', 'de400001-0000-4000-a000-000000000010', null),
    ('de400002-0000-4000-a000-000000000005', 'de400001-0000-4000-a000-000000000014', null),
    ('de400002-0000-4000-a000-000000000005', test::text, null)
  ) as t(s, p, role)
  on conflict do nothing;

  -- The Trail Crew nests in the Grange (Sam admins both).
  insert into public.spaces (id, name, kind, description, created_by, parent_space_id, avatar_url, findable, public_page)
  values ('de400002-0000-4000-a000-000000000002', 'The Trail Crew', 'group',
    'Hands that keep the valley''s paths clear — work parties most Saturdays.',
    'de400001-0000-4000-a000-000000000006', 'de400002-0000-4000-a000-000000000001', b || 'p-trail.jpg', false, false)
  on conflict (id) do nothing;
  insert into public.space_members (space_id, profile_id, role) values
    ('de400002-0000-4000-a000-000000000002', 'de400001-0000-4000-a000-000000000013', 'member'),
    ('de400002-0000-4000-a000-000000000002', 'de400001-0000-4000-a000-000000000001', 'member'),
    ('de400002-0000-4000-a000-000000000002', test, 'member')
  on conflict do nothing;

  -- ── 3. What they offer ───────────────────────────────────────────────
  insert into public.profile_categories (profile_id, category_id) values
    ('de400001-0000-4000-a000-000000000001', 's_herbalism'),
    ('de400001-0000-4000-a000-000000000001', 'g_herbal_remedies'),
    ('de400001-0000-4000-a000-000000000004', 's_reiki_energy_healing'),
    ('de400001-0000-4000-a000-000000000004', 's_equine_assisted_therapy')
  on conflict do nothing;
  insert into public.profile_capabilities (profile_id, capability) values
    ('de400001-0000-4000-a000-000000000001', 'service_provider'),
    ('de400001-0000-4000-a000-000000000001', 'goods_provider'),
    ('de400001-0000-4000-a000-000000000004', 'service_provider')
  on conflict do nothing;
  update public.profiles set page = jsonb_build_object('offerings', jsonb_build_array(
      'Elderberry syrup · sliding scale', 'Herbal consults · 45 min', 'Garden hours · trade'))
   where id = 'de400001-0000-4000-a000-000000000001';

  -- ── 4. Hours + session types (real booking pages) ─────────────────────
  insert into public.availability_windows (profile_id, weekday, start_min, end_min, kind)
  select p, d, s, e, 'available' from (values
    ('de400001-0000-4000-a000-000000000004'::uuid, 1, 540, 960), ('de400001-0000-4000-a000-000000000004', 2, 540, 960),
    ('de400001-0000-4000-a000-000000000004', 3, 540, 960), ('de400001-0000-4000-a000-000000000004', 4, 540, 960),
    ('de400001-0000-4000-a000-000000000004', 5, 540, 780),
    ('de400001-0000-4000-a000-000000000001', 1, 600, 900), ('de400001-0000-4000-a000-000000000001', 3, 600, 900),
    ('de400001-0000-4000-a000-000000000001', 5, 600, 900),
    -- Station 12 shift work hours (find a time reads these)
    ('de400001-0000-4000-a000-000000000007', 0, 420, 1140), ('de400001-0000-4000-a000-000000000007', 2, 420, 1140), ('de400001-0000-4000-a000-000000000007', 4, 420, 1140),
    ('de400001-0000-4000-a000-000000000008', 0, 420, 1140), ('de400001-0000-4000-a000-000000000008', 2, 420, 1140), ('de400001-0000-4000-a000-000000000008', 4, 420, 1140),
    ('de400001-0000-4000-a000-000000000009', 1, 420, 1140), ('de400001-0000-4000-a000-000000000009', 3, 420, 1140), ('de400001-0000-4000-a000-000000000009', 5, 420, 1140),
    ('de400001-0000-4000-a000-000000000010', 1, 420, 1140), ('de400001-0000-4000-a000-000000000010', 3, 420, 1140), ('de400001-0000-4000-a000-000000000010', 5, 420, 1140),
    ('de400001-0000-4000-a000-000000000014', 0, 420, 1140), ('de400001-0000-4000-a000-000000000014', 3, 420, 1140), ('de400001-0000-4000-a000-000000000014', 6, 420, 1140)
  ) as t(p, d, s, e)
  where not exists (select 1 from public.availability_windows w where w.profile_id = t.p and w.weekday = t.d);

  insert into public.booking_types (id, profile_id, title, description, duration_min, price, location, approval, audience, active, slug, min_notice_min)
  values
    ('de400003-0000-4000-a000-000000000001', 'de400001-0000-4000-a000-000000000004', 'Equine Energy Healing',
     'An hour with your horse and me — grounding, energy work and what your horse is trying to tell you.',
     60, '$90', 'At the barn, Conifer', 'instant', 'public', true, 'equine-energy-healing', 60),
    ('de400003-0000-4000-a000-000000000002', 'de400001-0000-4000-a000-000000000001', 'Herbal consult',
     'We look at what you''re carrying and what grows near you, and you leave with a plan and a jar.',
     45, '$60', 'Bailey, or on Zoom', 'instant', 'public', true, 'herbal-consult', 60)
  on conflict (id) do nothing;

  -- ── 5. Bookable areas & things at Stillwater ─────────────────────────
  insert into public.resources (id, space_id, name, kind, description, bookable, approval) values
    ('de400004-0000-4000-a000-000000000001', 'de400002-0000-4000-a000-000000000003', 'The Pavilion', 'room', 'Open-sided timber hall, seats 60.', true, 'request'),
    ('de400004-0000-4000-a000-000000000002', 'de400002-0000-4000-a000-000000000003', 'Journey Room', 'room', 'A quiet room with mats and a woodstove.', true, 'instant'),
    ('de400004-0000-4000-a000-000000000003', 'de400002-0000-4000-a000-000000000003', 'Dinner service for 40', 'thing', 'The sanctuary kitchen cooks for your gathering.', true, 'instant'),
    ('de400004-0000-4000-a000-000000000004', 'de400002-0000-4000-a000-000000000003', 'Farm truck', 'thing', 'Flatbed for hauling — bring it back full of fuel.', true, 'request')
  on conflict (id) do nothing;

  -- ── 6. Posts (each addressed only to its own space) ──────────────────
  insert into public.posts (id, author_id, author_space_id, space_id, title, body, content_type, is_public, to_mycelium,
     audience_space_ids, visibility, service_areas, service_area, details, created_at) values
  ('de400005-0000-4000-a000-000000000001', 'de400001-0000-4000-a000-000000000002', null, 'de400002-0000-4000-a000-000000000001',
   'Hand-built white oak table',
   'Seats six. Built from an oak that came down in the spring storm. Ours outgrew our kitchen — I''d love it to go to a family who will fill it.',
   'actionable', false, false, '{de400002-0000-4000-a000-000000000001}', 'space', '{marketplace}', 'marketplace',
   jsonb_build_object('mode', 'free', 'modes', jsonb_build_array('free'), 'condition', 'Like new', 'fulfillment', 'pickup',
     'giftTo', 'a family who needs a table', 'location', 'Pine, Colorado',
     'media', jsonb_build_array(jsonb_build_object('type', 'photo', 'url', b || 'p-table.jpg'))), now() - interval '3 hours'),
  ('de400005-0000-4000-a000-000000000002', 'de400001-0000-4000-a000-000000000001', null, 'de400002-0000-4000-a000-000000000001',
   'Elderberry syrup, quart jars',
   'This year''s batch, slow-simmered with local honey. Sliding scale so it reaches every shelf that needs it.',
   'actionable', false, false, '{de400002-0000-4000-a000-000000000001}', 'space', '{marketplace}', 'marketplace',
   jsonb_build_object('mode', 'sliding', 'modes', jsonb_build_array('sliding'), 'price', '$10–$25', 'fulfillment', 'pickup',
     'media', jsonb_build_array(jsonb_build_object('type', 'photo', 'url', b || 'p-syrup.jpg'))), now() - interval '1 day'),
  ('de400005-0000-4000-a000-000000000003', 'de400001-0000-4000-a000-000000000005', 'de400002-0000-4000-a000-000000000001', 'de400002-0000-4000-a000-000000000001',
   'Potluck & seed swap — Thursday, 5pm at the hall',
   'Bring a dish and any seeds you saved this fall. The kids'' table is back by popular demand.',
   'social', false, false, '{de400002-0000-4000-a000-000000000001}', 'space', '{}', null,
   jsonb_build_object('media', jsonb_build_array(jsonb_build_object('type', 'photo', 'url', b || 'p-veg.jpg'))), now() - interval '5 hours'),
  ('de400005-0000-4000-a000-000000000004', 'de400001-0000-4000-a000-000000000006', 'de400002-0000-4000-a000-000000000001', 'de400002-0000-4000-a000-000000000001',
   'The tool library is open Saturdays',
   'Drills, ladders, canning rigs — check them out Saturday mornings and bring them back sharp.',
   'actionable', false, false, '{de400002-0000-4000-a000-000000000001}', 'space', '{marketplace}', 'marketplace',
   jsonb_build_object('mode', 'lend', 'modes', jsonb_build_array('lend')), now() - interval '2 days'),
  ('de400005-0000-4000-a000-000000000005', 'de400001-0000-4000-a000-000000000006', null, 'de400002-0000-4000-a000-000000000002',
   'Work party at the north gate',
   'Saturday, 9am to noon. Bring loppers and gloves — six of us so far, two maybe. Coffee at the kiosk after.',
   'social', false, false, '{de400002-0000-4000-a000-000000000002}', 'space', '{}', null,
   jsonb_build_object('media', jsonb_build_array(jsonb_build_object('type', 'photo', 'url', b || 'p-trail.jpg'))), now() - interval '4 hours'),
  ('de400005-0000-4000-a000-000000000006', 'de400001-0000-4000-a000-000000000013', null, 'de400002-0000-4000-a000-000000000002',
   null, 'Borrowed the Grange''s chipper for the weekend — it''ll be back Sunday, gassed up.',
   'social', false, false, '{de400002-0000-4000-a000-000000000002}', 'space', '{}', null, '{}'::jsonb, now() - interval '1 day'),
  ('de400005-0000-4000-a000-000000000007', 'de400001-0000-4000-a000-000000000012', 'de400002-0000-4000-a000-000000000004', 'de400002-0000-4000-a000-000000000004',
   'Huachuma Wisdom — a six-month journey',
   'An immersive exploration of huachuma: its history, the science, the spiritual practice and how to be in right relationship with it. Guided by elders from the lineage.',
   'social', false, false, '{de400002-0000-4000-a000-000000000004}', 'space', '{}', null,
   jsonb_build_object('media', jsonb_build_array(jsonb_build_object('type', 'photo', 'url', b || 'p-forest.jpg'))), now() - interval '6 hours'),
  ('de400005-0000-4000-a000-000000000008', 'de400001-0000-4000-a000-000000000012', 'de400002-0000-4000-a000-000000000004', 'de400002-0000-4000-a000-000000000004',
   'Planting party (in Peru!)',
   'Dates are set for our annual planting. The plant''s own Current-cy covers scholarship spots for anyone who can''t afford the airfare.',
   'social', false, false, '{de400002-0000-4000-a000-000000000004}', 'space', '{}', null, '{}'::jsonb, now() - interval '2 days'),
  ('de400005-0000-4000-a000-000000000009', 'de400001-0000-4000-a000-000000000011', 'de400002-0000-4000-a000-000000000003', 'de400002-0000-4000-a000-000000000003',
   'This weekend: a men''s grief retreat in the Pavilion',
   'Two beds are still open in the bunkhouse. Reach out if someone you know needs it.',
   'social', false, false, '{de400002-0000-4000-a000-000000000003}', 'space', '{}', null,
   jsonb_build_object('media', jsonb_build_array(jsonb_build_object('type', 'photo', 'url', b || 'p-field.jpg'))), now() - interval '7 hours'),
  ('de400005-0000-4000-a000-000000000010', 'de400001-0000-4000-a000-000000000011', 'de400002-0000-4000-a000-000000000003', 'de400002-0000-4000-a000-000000000003',
   'Volunteer day, Saturday the 12th',
   'Creek restoration with the water stewards. Lunch from the garden.',
   'social', false, false, '{de400002-0000-4000-a000-000000000003}', 'space', '{}', null, '{}'::jsonb, now() - interval '3 days')
  on conflict (id) do nothing;

  -- ── 7. The test account's web (so trust & recommend light up) ─────────
  insert into public.mycelium (truster_id, target_type, target_id, vouched) values
    (test, 'profile', 'de400001-0000-4000-a000-000000000001', true),
    (test, 'profile', 'de400001-0000-4000-a000-000000000005', true),
    (test, 'profile', 'de400001-0000-4000-a000-000000000002', false),
    ('de400001-0000-4000-a000-000000000001', 'profile', 'de400001-0000-4000-a000-000000000002', true),
    ('de400001-0000-4000-a000-000000000005', 'profile', 'de400001-0000-4000-a000-000000000002', true)
  on conflict do nothing;
  insert into public.recommendations (recommender_id, target_type, target_id) values
    ('de400001-0000-4000-a000-000000000001', 'post', 'de400005-0000-4000-a000-000000000001'),
    ('de400001-0000-4000-a000-000000000005', 'post', 'de400005-0000-4000-a000-000000000001'),
    ('de400001-0000-4000-a000-000000000005', 'profile', 'de400001-0000-4000-a000-000000000001'),
    ('de400001-0000-4000-a000-000000000003', 'profile', 'de400001-0000-4000-a000-000000000004')
  on conflict do nothing;
end $seed$;


-- ── LATER ADDITIONS (applied live 2026-12-01, recorded here) ───────────────
-- The table's journey (founder 2026-12-01): Marco's table is beetle-kill pine,
-- offered for local organic food; Hank Doyle is the weekend trucker.
update public.posts set title = 'Beetle-kill pine dining table',
  body = 'Seats six. Built from beetle-kill pine that came out of the Station 12 fire-mitigation cut — the blue streaks are the beetles'' signature. Looking to trade for local organic food.',
  details = details - 'giftTo' || '{"mode":"trade","modes":["trade"],"tradeTags":["local organic food"],"fulfillment":"delivery","condition":"New"}'::jsonb
  where id = 'de400005-0000-4000-a000-000000000001';
update public.profiles set headline = 'Trucker · weekend deliveries' where id = 'de400001-0000-4000-a000-000000000013';
-- Marco's Marketplace brain conversation — the /about table phone
-- (about-table-brain), matching the caption: the farm commissions a table in
-- its own dimensions, the wood rides with the volunteer trucker in three days,
-- "local artisanship" (was "table to farm"), produce and honey in trade (founder 2026-12-01).
delete from public.assistant_feed_posts where convo_id = 'de400006-0000-4000-a000-000000000005';
insert into public.assistant_feed_posts (profile_id, author, body, thread, convo_id, sections, attachments, created_at) values
('de400001-0000-4000-a000-000000000002', 'claude',
 '**River & Root Farm** wants a dining table built to order, 8 feet by 40 inches, for a season of organic produce and local honey.',
 'market', 'de400006-0000-4000-a000-000000000005', '{market}', null, now() - interval '40 minutes'),
('de400001-0000-4000-a000-000000000002', 'member',
 'Great! Any free beetle-kill wood?',
 'market', 'de400006-0000-4000-a000-000000000005', null, null, now() - interval '35 minutes'),
('de400001-0000-4000-a000-000000000002', 'claude',
 'Station 12''s fire-mitigation crew has beetle-kill to spare, and **Hank Doyle** drives that route. He can deliver it in 3 days. Table to farm this time! Tell the farm yes?',
 'market', 'de400006-0000-4000-a000-000000000005', '{market}', null, now() - interval '34 minutes');
insert into public.assistant_convo_names (profile_id, convo_id, title) values
 ('de400001-0000-4000-a000-000000000002', 'de400006-0000-4000-a000-000000000005', 'Local artisanship')
 on conflict (profile_id, convo_id) do update set title = excluded.title;
-- The Grange potluck is a real event (the "Community" project-page screen):
insert into public.events (id, creator_id, owner_space_id, title, description, location, start_date, end_date, all_day, start_min, end_min, timezone)
values ('de400007-0000-4000-a000-000000000001', 'de400001-0000-4000-a000-000000000005', 'de400002-0000-4000-a000-000000000001',
  'Potluck & seed swap', 'Bring a dish and any seeds you saved this fall. The kids'' table is back by popular demand.',
  'Pine Valley Grange hall, Pine, Colorado', '2026-12-03', '2026-12-03', false, 1020, 1170, 'America/Denver')
on conflict (id) do nothing;
update public.posts set linked_event_id = 'de400007-0000-4000-a000-000000000001', service_areas = '{events}', content_type = 'actionable'
  where id = 'de400005-0000-4000-a000-000000000003';
-- Rick reads as a real provider (founder 2026-12-01): a Marketplace listing,
-- a feed post, recommendations, and Crystal (the test account) trusts him.
insert into public.posts (id, author_id, author_space_id, space_id, title, body, content_type, is_public, to_mycelium,
  audience_space_ids, visibility, service_areas, service_area, details, created_at) values
('de400005-0000-4000-a000-000000000011', 'de400001-0000-4000-a000-000000000004', null, 'de400002-0000-4000-a000-000000000001',
 'Equine energy healing — at your barn',
 'An hour of hands-on energy work for your horse, and for you if you''d like. I come to you anywhere from Conifer to Bailey. Sliding scale for rescues and therapy herds.',
 'actionable', false, false, '{de400002-0000-4000-a000-000000000001}', 'space', '{marketplace}', 'marketplace',
 '{"mode":"paid","modes":["paid","trade"],"price":"$90 per session","priceUnit":"session","fulfillment":"delivery","categories":["s_equine_assisted_therapy"],"location":"Conifer, Colorado","media":[{"type":"photo","url":"https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/p-horse.jpg"}]}'::jsonb,
 now() - interval '2 days'),
('de400005-0000-4000-a000-000000000012', 'de400001-0000-4000-a000-000000000004', null, 'de400002-0000-4000-a000-000000000001',
 'Two new horses joined the therapy herd',
 'Juniper and Bo came up from a rescue in Pueblo this week. They''re settling in slowly — by spring they''ll be ready to work with kids from the Grange''s grief circle.',
 'social', false, false, '{de400002-0000-4000-a000-000000000001}', 'space', '{}', null,
 '{"media":[{"type":"photo","url":"https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/p-field.jpg"}]}'::jsonb,
 now() - interval '6 hours')
on conflict (id) do nothing;
insert into public.recommendations (recommender_id, target_type, target_id) values
 ('de400001-0000-4000-a000-000000000001','profile','de400001-0000-4000-a000-000000000004'),
 ('de400001-0000-4000-a000-000000000005','profile','de400001-0000-4000-a000-000000000004'),
 ('de400001-0000-4000-a000-000000000001','post','de400005-0000-4000-a000-000000000011')
on conflict do nothing;
insert into public.mycelium (truster_id, target_type, target_id, vouched) values
 ((select id from auth.users where email = 'galyn+claudetest@lichen.health'),'profile','de400001-0000-4000-a000-000000000004', true)
on conflict do nothing;
update public.mycelium set vouched=true where truster_id=(select id from auth.users where email = 'galyn+claudetest@lichen.health') and target_type='profile' and target_id='de400001-0000-4000-a000-000000000004';


-- New faces (founder 2026-12-01): Kai Nakamura, steward of the Eagle Cohort (a
-- curanderismo circle, a simple line-drawn eagle as its photo) — the jars
-- conversation is his; Elena Garza, Tango's steward, books Rick; Ruby's photo.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values ('00000000-0000-0000-0000-000000000000', 'de400001-0000-4000-a000-000000000016', 'authenticated', 'authenticated',
  'kai.about@demo.lichen.health', '', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Kai Nakamura"}',
  now() - interval '60 days', now(), '', '', '', '')
on conflict (id) do nothing;
update public.profiles set first_name='Kai', last_name='Nakamura', headline='Gardener · Bailey, Colorado', location='Bailey, Colorado',
  avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/kai.jpg',
  onboarded=true, findable=false, timezone='America/Denver' where id='de400001-0000-4000-a000-000000000016';
insert into public.space_members (space_id, profile_id) values ('de400002-0000-4000-a000-000000000001','de400001-0000-4000-a000-000000000016') on conflict do nothing;
update public.assistant_feed_posts set profile_id='de400001-0000-4000-a000-000000000016' where convo_id='de400006-0000-4000-a000-000000000001';
update public.assistant_feed_posts set body='Two good things. **Rosa accepted your trade** — her elderberry syrup for two of your garden hours, Thursday afternoon. And a gift on the Grange''s Marketplace matches something you said you were looking for: **a dozen canning jars from Alexis Smith**. Rosa trusts her and June recommends her.

She''ll be at the Grange potluck and seed swap this Thursday. Want me to ask her to bring the jars for you?' where id='d42d1c6c-6225-4463-98fb-2416b7eb85ef';
update public.assistant_feed_posts set body='Yes, ask her to bring the jars. And see if there''s anything I can do for Alexis in exchange, based on her profile.' where id='a61b7995-0487-49be-ae9b-122c1b6a2465';
update public.assistant_feed_posts set body='Done — **Alexis confirmed she''ll bring the jars**, and she appreciates your wish to be reciprocal. Nothing on her profile matches what you offer right now, but she''s happy the jars won''t go to waste.' where id='abdd3030-a6cf-42f5-99c2-a1d5f3b2c4e1';
select profile_id, count(*) from public.assistant_feed_posts where convo_id='de400006-0000-4000-a000-000000000001' group by 1;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values ('00000000-0000-0000-0000-000000000000', 'de400001-0000-4000-a000-000000000017', 'authenticated', 'authenticated',
  'elena.about@demo.lichen.health', '', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Elena Garza"}',
  now() - interval '60 days', now(), '', '', '', '')
on conflict (id) do nothing;
update public.profiles set first_name='Elena', last_name='Garza', headline='Tango''s steward · Conifer, Colorado', location='Conifer, Colorado',
  avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/elena.jpg',
  onboarded=true, findable=false, timezone='America/Denver' where id='de400001-0000-4000-a000-000000000017';
insert into public.space_members (space_id, profile_id) values ('de400002-0000-4000-a000-000000000001','de400001-0000-4000-a000-000000000017') on conflict do nothing;
insert into public.mycelium (truster_id, target_type, target_id, vouched) values ('de400001-0000-4000-a000-000000000017','profile','de400001-0000-4000-a000-000000000004', true) on conflict do nothing;
-- Ruby: the same girl as /about's drawing photo (Unsplash, Tim Mossholder, same shoot), founder 2026-12-02.
-- Source file: supabase/seed-about/ruby.jpg — upload it to avatars/seed-about/ruby.jpg (upsert), then run this line.
update public.profiles set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/ruby.jpg?v=3' where id='de400001-0000-4000-a000-000000000015';
select id, avatar_url from public.profiles where id in ('de400001-0000-4000-a000-000000000017','de400001-0000-4000-a000-000000000015');

insert into public.spaces (id, name, kind, created_by, avatar_url, findable, public_page, description)
values ('de400002-0000-4000-a000-000000000006', 'Curanderismo Cohort 1', 'group', 'de400001-0000-4000-a000-000000000016',
  'https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/cohort.jpg', false, false,
  'A year of curanderismo, weekend by weekend. The teachings stay in the room.')
on conflict (id) do nothing;
update public.profiles set headline='Curandero · cohort leader' where id='de400001-0000-4000-a000-000000000016';
update public.assistant_feed_posts set body='You were looking for **a dozen canning jars** for activating medicines. **Alexis Smith** — Rosa trusts her and June recommends her — will be at the natural healing conference you''re facilitating next week. Would you like me to ask her to bring the jars to the conference for you?' where id='d42d1c6c-6225-4463-98fb-2416b7eb85ef';
update public.assistant_feed_posts set body='Yes, ask her to bring the jars. And see if there''s anything I can do for her in exchange.' where id='a61b7995-0487-49be-ae9b-122c1b6a2465';
update public.assistant_feed_posts set body='Done — **Alexis confirmed she''ll bring the jars**. She appreciates your wish to be reciprocal, but nothing on her profile matches what you offer right now. She''s happy the jars aren''t going to waste.' where id='abdd3030-a6cf-42f5-99c2-a1d5f3b2c4e1';
select profile_id, role from public.space_members where space_id='de400002-0000-4000-a000-000000000006';

update public.spaces set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/eagle-cohort-line.jpg' where id='de400002-0000-4000-a000-000000000006';
update public.assistant_convo_names set title='Local artisanship' where convo_id='de400006-0000-4000-a000-000000000005';
select title from public.assistant_convo_names where convo_id='de400006-0000-4000-a000-000000000005';

update public.spaces set name = 'Eagle Cohort' where id = 'de400002-0000-4000-a000-000000000006';
-- Tango (a chestnut mare, stewarded by Elena) and Jed Fry (barn manager on her care team).
insert into public.profiles (id, full_name, kind, aspect, onboarded, findable, steward_profile_id, headline, avatar_url, timezone)
values ('de400001-0000-4000-a000-000000000018', 'Tango', 'animal', 'individual', true, false,
  'de400001-0000-4000-a000-000000000017', 'Chestnut mare · Conifer, Colorado',
  'https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/tango.jpg', 'America/Denver')
on conflict (id) do update set avatar_url = excluded.avatar_url, headline = excluded.headline;
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values ('00000000-0000-0000-0000-000000000000', 'de400001-0000-4000-a000-000000000019', 'authenticated', 'authenticated',
  'jed.about@demo.lichen.health', '', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Jed Fry"}',
  now() - interval '60 days', now(), '', '', '', '')
on conflict (id) do nothing;
update public.profiles set first_name='Jed', last_name='Fry', headline='Barn manager · Conifer, Colorado', location='Conifer, Colorado',
  avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/jed.jpg',
  onboarded=true, findable=false, timezone='America/Denver' where id='de400001-0000-4000-a000-000000000019';
insert into public.care_team_members (patient_id, caregiver_id, status, initiated_by) values
 ('de400001-0000-4000-a000-000000000018','de400001-0000-4000-a000-000000000019','pending','de400001-0000-4000-a000-000000000017'),
 ('de400001-0000-4000-a000-000000000018','de400001-0000-4000-a000-000000000017','pending','de400001-0000-4000-a000-000000000017')
on conflict do nothing;
update public.care_team_members set status='active' where patient_id='de400001-0000-4000-a000-000000000018';
select json_agg(json_build_object('chat',c.id,'members',(select json_agg(profile_id) from chat_members m where m.chat_id=c.id))) from chats c where c.patient_id='de400001-0000-4000-a000-000000000018';

insert into public.chat_messages (chat_id, sender_id, body, via_brain, created_at) values
 ((select id from public.chats where patient_id='de400001-0000-4000-a000-000000000018'),'de400001-0000-4000-a000-000000000019',
  'Tango needs a healing session with Rick Smith: lichen.health/rick-smith', false, now() - interval '50 minutes'),
 ((select id from public.chats where patient_id='de400001-0000-4000-a000-000000000018'),'de400001-0000-4000-a000-000000000018',
  'Tango has 587 Current-cy, more than enough for a session with Rick (90 for an hour). Want me to book it?', true, now() - interval '48 minutes');
insert into public.ledger_entries (from_type, from_id, to_type, to_id, amount, context, memo)
values (null, null, 'profile', 'de400001-0000-4000-a000-000000000018', 587, 'grant', 'Demo: gifts to Tango for the horse sessions she gives');
select count(*) from chat_messages where chat_id=(select id from public.chats where patient_id='de400001-0000-4000-a000-000000000018');

update public.assistant_feed_posts set body='Yes, ask her to bring the jars. And see if there''s anything we can do for her in exchange.' where id='a61b7995-0487-49be-ae9b-122c1b6a2465';
select body from assistant_feed_posts where id='a61b7995-0487-49be-ae9b-122c1b6a2465';

update public.profiles set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/jed.jpg?v=2', headline='Equine bodyworker · Conifer, Colorado' where id='de400001-0000-4000-a000-000000000019';
-- Crystal's concierge conversation (founder 2026-12-01): her care team AND
-- two founders she can build with, in one exchange. The test account's own.
delete from public.assistant_feed_posts where convo_id = 'de400006-0000-4000-a000-000000000002';
insert into public.assistant_feed_posts (profile_id, author, body, thread, convo_id, sections, attachments, created_at) values
((select id from auth.users where email = 'galyn+claudetest@lichen.health'), 'member',
 'I''m wearing down. Everything at the company still runs through me.',
 'concierge', 'de400006-0000-4000-a000-000000000002', null, null, now() - interval '9 hours'),
((select id from auth.users where email = 'galyn+claudetest@lichen.health'), 'claude',
 'Thank you for saying it. Your care team is meeting with you together Thursday. And two founders here could share the load: **Maya** needs the field-sales help you''re hiring for, and **Dev**''s clinic pilot could run your tool. Introduce you?',
 'concierge', 'de400006-0000-4000-a000-000000000002', '{concierge}', null, now() - interval '9 hours' + interval '1 minute'),
((select id from auth.users where email = 'galyn+claudetest@lichen.health'), 'member',
 'Yes, please.',
 'concierge', 'de400006-0000-4000-a000-000000000002', null, null, now() - interval '9 hours' + interval '3 minutes'),
((select id from auth.users where email = 'galyn+claudetest@lichen.health'), 'claude',
 'Done. **Maya and Dev both said yes**, and you''re meeting Friday. You don''t have to build this alone.',
 'concierge', 'de400006-0000-4000-a000-000000000002', '{concierge}', null, now() - interval '8 hours');
insert into public.assistant_convo_names (profile_id, convo_id, title)
values ((select id from auth.users where email = 'galyn+claudetest@lichen.health'), 'de400006-0000-4000-a000-000000000002', 'Wearing down')
on conflict (profile_id, convo_id) do update set title = excluded.title;
select count(*) from public.assistant_feed_posts where convo_id = 'de400006-0000-4000-a000-000000000002';

-- Founder 2026-12-01: the Huachuma Foundation is an ORGANIZATION (it stewards
-- the equity the cactus earns), wearing a single-stem cactus; Tango wears a
-- chestnut with a blaze.
update public.spaces set kind='organization', avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/huachuma-cactus.jpg' where id='de400002-0000-4000-a000-000000000004';
update public.profiles set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/tango.jpg?v=2' where id='de400001-0000-4000-a000-000000000018';
select kind from public.spaces where id='de400002-0000-4000-a000-000000000004';

-- Founder 2026-12-01: Jed becomes Jenny Fry, an equine bodyworker; Tango a red chestnut.
update public.profiles set first_name='Jenny', last_name='Fry', avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/jenny.jpg' where id='de400001-0000-4000-a000-000000000019';
update auth.users set raw_user_meta_data='{"full_name":"Jenny Fry"}' where id='de400001-0000-4000-a000-000000000019';
update public.profiles set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/tango.jpg?v=3' where id='de400001-0000-4000-a000-000000000018';
-- Tango: a red chestnut, small star, dark nose (Unsplash, Marco Grosso), founder 2026-12-02
update public.profiles set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/tango.jpg?v=4' where id='de400001-0000-4000-a000-000000000018';
select full_name from public.profiles where id='de400001-0000-4000-a000-000000000019';

-- Tango: red chestnut with a stripe like the photo with Jenny (Unsplash, Fausto Marqués); the eagle on the platform's beige — founder 2026-12-02
update public.profiles set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/tango.jpg?v=5' where id='de400001-0000-4000-a000-000000000018';
update public.spaces set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/eagle-cohort-line.jpg?v=2' where id='de400002-0000-4000-a000-000000000006';

-- Tango's Brain wears the bolt on amounts (founder 2026-12-02)
update public.chat_messages set body='Tango has ⚡587 Current-cy, more than enough for a session with Rick (⚡90 for an hour). Want me to book it?' where body like 'Tango has 587 Current-cy%';

-- Galyn is Tango's steward (founder 2026-12-02): the Concierge screen is seen by her.
update public.profiles set steward_profile_id = (select id from auth.users where email='galyn@lichen.health')
  where id='de400001-0000-4000-a000-000000000018';
insert into public.care_team_members (patient_id, caregiver_id, status, initiated_by)
values ('de400001-0000-4000-a000-000000000018', (select id from auth.users where email='galyn@lichen.health'), 'pending',
        (select id from auth.users where email='galyn@lichen.health'))
on conflict do nothing;
update public.care_team_members set status='active' where patient_id='de400001-0000-4000-a000-000000000018'
  and caregiver_id=(select id from auth.users where email='galyn@lichen.health');
delete from public.care_team_members where patient_id='de400001-0000-4000-a000-000000000018'
  and caregiver_id='de400001-0000-4000-a000-000000000017';
select (select json_agg(caregiver_id) from care_team_members where patient_id='de400001-0000-4000-a000-000000000018') cg,
  (select json_agg(profile_id) from chat_members where chat_id=(select id from chats where patient_id='de400001-0000-4000-a000-000000000018')) cm;

-- Tango's care team coordinates (founder 2026-12-02): worded links to the booking and to Rick.
update public.chat_messages set body='I''d recommend Tango have a [healing session](/book/rick-smith/equine-energy-healing) with [Rick Smith](/rick-smith), ideally within the week.'
  where chat_id=(select id from public.chats where patient_id='de400001-0000-4000-a000-000000000018') and via_brain=false and body like 'Tango needs a healing session%';
update public.chat_messages set body='Tango has ⚡587 Current-cy, more than enough for a session with Rick (⚡90 for an hour). Want me to book the soonest available time that works for you, Tango and Rick?'
  where chat_id=(select id from public.chats where patient_id='de400001-0000-4000-a000-000000000018') and via_brain=true;
select body from public.chat_messages where chat_id=(select id from public.chats where patient_id='de400001-0000-4000-a000-000000000018') order by created_at;

-- Station 12's retreat venue is a generic name (founder 2026-12-02).
update public.assistant_feed_posts set body = replace(body, 'Heroes Journey Center', 'Eco Mountain Retreat Center')
  where convo_id='de400006-0000-4000-a000-000000000006';
select count(*) from public.assistant_feed_posts where convo_id='de400006-0000-4000-a000-000000000006' and body like '%Eco Mountain%';
-- Station 12: a shorter reply with the drafts riding beneath it, voice-first (founder 2026-12-02).
update public.assistant_feed_posts set
  body = 'Held **Jan 14–17** as a draft. **Eco Mountain Retreat Center** has room those nights. Both drafts are below — nothing goes out until you say the word.',
  attachments = '[{"type":"chat_draft","profile_id":"de400001-0000-4000-a000-0000000000e1","name":"Eco Mountain Retreat Center","body":"Hi — we''d love to book the Pavilion and bunkhouse for Station 12, Thu Jan 14 – Sun Jan 17: 34 people, three nights. Could you hold those dates while I confirm with the crew?"},{"type":"cal_invite","event_id":"de400005-0000-4000-a000-0000000000e1","title":"Station 12 retreat · Jan 14–17","members":[{"id":"de400001-0000-4000-a000-0000000000e2","name":"All 34 of Station 12"}],"emails":[],"calendar":true}]'::jsonb
where id = '3100986b-f3b4-4181-9dec-5c962a5565d0';
select left(body,40) from public.assistant_feed_posts where id='3100986b-f3b4-4181-9dec-5c962a5565d0';

-- Station 12 wears a fire helmet with its number; the founder stewards it (2026-12-02).
update public.spaces set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/station12.png?v=1'
  where id='de400002-0000-4000-a000-000000000005';
insert into public.space_members (space_id, profile_id, role)
values ('de400002-0000-4000-a000-000000000005', (select id from auth.users where email='galyn@lichen.health'), 'admin')
on conflict (space_id, profile_id) do update set role='admin';
select role from public.space_members where space_id='de400002-0000-4000-a000-000000000005' and profile_id=(select id from auth.users where email='galyn@lichen.health');

-- Station 12's venue is Pine Hollow, donating its unbooked space; the reply packs value, not AI-speak (founder 2026-12-02).
update public.assistant_feed_posts set body='Hold Jan 14–17 and draft it. Pine Hollow if they have room.'
  where id='131bfd1a-9c76-4e8a-96f9-a2fae11735f0';
update public.assistant_feed_posts set
  body = 'Pine Hollow is willing to donate its unbooked space, and it''s open the same nights your department is — that puts the retreat within budget. I''ve drafted a message to reserve **Jan 14–17** below. Say the word and I''ll send it, or send it yourself.',
  attachments = '[{"type":"chat_draft","profile_id":"de400001-0000-4000-a000-0000000000e1","name":"Pine Hollow","body":"Thank you for offering your space! Could we reserve the Pavilion and bunkhouse for Station 12, Jan 14–17? 34 people, three nights."}]'::jsonb
where id = '3100986b-f3b4-4181-9dec-5c962a5565d0';
select count(*) from public.assistant_feed_posts where convo_id='de400006-0000-4000-a000-000000000006' and body like '%Pine Hollow%';

-- Ruby's conversation (founder 2026-12-02): she posted her painting to Art, someone wants it on Marketplace; her mom manages listings.
update public.assistant_feed_posts set body='I posted my sunflower painting to Art and someone wants to buy it on Marketplace!! 🌻' where id='f84d8cc9-ff9e-4dd7-a305-1b197529185e';
update public.assistant_feed_posts set body='That''s wonderful, Ruby — your dream of being a professional artist is coming true!

Because you''re 11, **your mom, Maria**, manages your Marketplace listings. I''ve sent her the offer: **Ada Moreno** would love your sunflower painting for ⚡40. Once your mom says yes, you two can decide how to get it to Ada.' where id='9364292f-2b9f-4b9a-807b-39ba80a7aa82';
update public.assistant_feed_posts set body='Can I paint more and sell them at the Grange?' where id='4a3f21b9-65e0-41ee-9a4e-aba131d64340';
update public.assistant_feed_posts set body='Yes! The **Pine Valley Grange holiday market** is Saturday, Dec 13, and there''s a table for young makers. I''ve asked your mom if it can be yours.

Want to practice first? **June''s kids'' painting class** meets at the Grange Tuesdays at 4 — I can ask your mom about that too.' where id='301ebc13-9192-4700-a652-8b55813c13ae';
select count(*) from public.assistant_feed_posts where convo_id='de400006-0000-4000-a000-000000000004' and body like '%painting%';
update public.assistant_convo_names set title='My sunflower painting' where convo_id='de400006-0000-4000-a000-000000000004';

-- The demo foundation becomes San Pedro Alliance (founder 2026-12-02: the real
-- Huachuma Foundation shouldn't be used); its own drawn logo.
update public.spaces set name='San Pedro Alliance',
  avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/san-pedro-alliance.png?v=1',
  description='Honoring the medicine of San Pedro — teaching, planting and returning value to the lands and lineages it comes from.'
  where id='de400002-0000-4000-a000-000000000004';
update public.profiles set headline='Steward · San Pedro Alliance' where id='de400001-0000-4000-a000-000000000012';
update public.posts set title=replace(title,'Huachuma Foundation','San Pedro Alliance'), body=replace(body,'Huachuma Foundation','San Pedro Alliance')
  where author_space_id='de400002-0000-4000-a000-000000000004' or body like '%Huachuma Foundation%';
select name from public.spaces where id='de400002-0000-4000-a000-000000000004';

-- Stillwater Sanctuary's feed, for /about's how-to-get-involved example (founder 2026-12-02).
insert into public.posts (id, author_id, author_space_id, space_id, title, body, content_type, visibility, is_public, to_mycelium, audience_space_ids, details, created_at) values
('de400005-0000-4000-a000-000000000021','de400001-0000-4000-a000-000000000011','de400002-0000-4000-a000-000000000003','de400002-0000-4000-a000-000000000003',
 'Garden share is open', 'The fall beds came in heavy — squash, greens and the last tomatoes. Take what you need from the stand by the gate; leave what you can.', 'social','space',false,false,'{de400002-0000-4000-a000-000000000003}',
 '{"media":[{"url":"https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/sw-basket.jpg","type":"photo"}]}', now() - interval '3 hours'),
('de400005-0000-4000-a000-000000000022','de400001-0000-4000-a000-000000000011','de400002-0000-4000-a000-000000000003','de400002-0000-4000-a000-000000000003',
 'Planting day with Walt', 'Walt is putting in the winter garlic Thursday morning. Two more pairs of hands and we''re done by lunch.', 'social','space',false,false,'{de400002-0000-4000-a000-000000000003}',
 '{"media":[{"url":"https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/sw-garden.jpg","type":"photo"}]}', now() - interval '1 day'),
('de400005-0000-4000-a000-000000000023','de400001-0000-4000-a000-000000000011','de400002-0000-4000-a000-000000000003','de400002-0000-4000-a000-000000000003',
 'The Journey Room is open Tuesdays', 'Quiet sitting, 7–9am, woodstove lit. No sign-up — come as you are.', 'social','space',false,false,'{de400002-0000-4000-a000-000000000003}', '{}', now() - interval '2 days')
on conflict (id) do nothing;
select count(*) from public.posts where author_space_id='de400002-0000-4000-a000-000000000003';
update public.spaces set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/stillwater-logo.png?v=1' where id='de400002-0000-4000-a000-000000000003';

-- Ruby is nine and learning to knit from an elder; the knitting photo is her face (founder 2026-12-02).
update public.profiles set birth_date = (current_date - interval '9 years 2 months')::date,
  avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/ruby-knit.jpg?v=1'
  where id='de400001-0000-4000-a000-000000000015';
update public.assistant_feed_posts set body='Our scarves are on Art and Marketplace and two people already asked about them!! 🧶' where id='f84d8cc9-ff9e-4dd7-a305-1b197529185e';
update public.assistant_feed_posts set body='That''s wonderful, Ruby — two buyers already!

Because you''re 9, **your mom, Maria**, looks after your listings, so I''ve passed both questions to her. She''s working out a fair split with **Mei**, who''s teaching you to knit. When a scarf sells, your share arrives as Current-cy **in your own name**.' where id='9364292f-2b9f-4b9a-807b-39ba80a7aa82';
update public.assistant_feed_posts set body='Can you help me save some of mine?' where id='4a3f21b9-65e0-41ee-9a4e-aba131d64340';
update public.assistant_feed_posts set body='Yes! When your share lands, we can split it three ways — **some to spend, some to save, and some to give**.

Want me to make you a little budget the day it arrives? Your mom can see it too.' where id='301ebc13-9192-4700-a652-8b55813c13ae';
update public.assistant_convo_names set title='Our knitted scarves' where convo_id='de400006-0000-4000-a000-000000000004';
select birth_date, avatar_url from public.profiles where id='de400001-0000-4000-a000-000000000015';

-- Ruby wears a portrait looking at the camera (Unsplash photo-1672382001721), founder 2026-12-02.
update public.profiles set avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/ruby-bob.jpg?v=1' where id='de400001-0000-4000-a000-000000000015';

-- Ruby's family is Chinese: her mom is Jia Chen, Ruby is Ruby Chen (founder 2026-12-02).
update public.profiles set first_name='Jia', last_name='Chen', handle='jia-chen',
  avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/jia.jpg?v=1'
  where id='de400001-0000-4000-a000-000000000003';
update public.profiles set last_name='Chen', handle=case when handle like 'ruby%' then 'ruby-chen' else handle end,
  avatar_url='https://mjqnaevertyzgjlpwynr.supabase.co/storage/v1/object/public/avatars/seed-about/ruby-bob.jpg?v=1'
  where id='de400001-0000-4000-a000-000000000015';
update public.assistant_feed_posts set body=replace(body,'your mom, Maria**','your mom, Jia**') where id='9364292f-2b9f-4b9a-807b-39ba80a7aa82';
select id, full_name, handle from public.profiles where id in ('de400001-0000-4000-a000-000000000003','de400001-0000-4000-a000-000000000015');
select count(*) from public.posts where body ilike '%alvarez%' or title ilike '%alvarez%' or body ilike '%maria%';

-- Ruby's conversation, third pass (founder 2026-12-02): her message leads, Claude tags her mom,
-- the elder is May Wong, a meeting is scheduled, May's AI Partner builds the storefront.
update public.assistant_feed_posts set body='We have 2 requests for our scarves on Marketplace!! 🧶' where id='f84d8cc9-ff9e-4dd7-a305-1b197529185e';
update public.assistant_feed_posts set body='That''s wonderful, Ruby — you have 2 buyers already!

[Jia Chen](/members/de400001-0000-4000-a000-000000000003), looks like Ruby is becoming quite the paid artist. I''ve scheduled a time for you to meet with **May Wong** to discuss how you''d like to split the revenue from her and Ruby''s scarves.

I''m also helping May''s AI Partner set up her online marketplace, which can serve as Ruby''s storefront until she''s 18.' where id='9364292f-2b9f-4b9a-807b-39ba80a7aa82';
delete from public.assistant_feed_posts where id in ('4a3f21b9-65e0-41ee-9a4e-aba131d64340','301ebc13-9192-4700-a652-8b55813c13ae');
select count(*) from public.assistant_feed_posts where convo_id='de400006-0000-4000-a000-000000000004';

-- The elder is Mei Wong (founder 2026-12-02).
update public.assistant_feed_posts set body=replace(replace(body,'May Wong','Mei Wong'),'May''s AI Partner','Mei''s AI Partner') where id='9364292f-2b9f-4b9a-807b-39ba80a7aa82';
select body from public.assistant_feed_posts where id='9364292f-2b9f-4b9a-807b-39ba80a7aa82';

-- "Healing Session" is the service's name, so it's capitalized (founder 2026-12-02).
update public.chat_messages set body=replace(body,'[healing session](','[Healing Session](')
  where chat_id=(select id from public.chats where patient_id='de400001-0000-4000-a000-000000000018') and body like '%[healing session](%';

-- Ruby is "quite the paid artisan" (founder 2026-12-02: a knitter is an artisan).
update public.assistant_feed_posts set body=replace(body,'quite the paid artist','quite the paid artisan')
  where convo_id='de400006-0000-4000-a000-000000000004' and body like '%quite the paid artist%';

-- Mei Wong, the elder who teaches Ruby to knit, has her own Lichen profile so Claude can link her (founder 2026-12-02).
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
values ('00000000-0000-0000-0000-000000000000','de400001-0000-4000-a000-000000000020','authenticated','authenticated',
  'mei.about@demo.lichen.health','',now(),'{"provider":"email","providers":["email"]}','{"full_name":"Mei Wong"}',
  now() - interval '60 days', now(),'','','','')
on conflict (id) do nothing;
update public.profiles set first_name='Mei', last_name='Wong', headline='Knitter · teaches the craft in Bailey, Colorado',
  location='Bailey, Colorado', handle='mei-wong', onboarded=true, findable=false, timezone='America/Denver'
  where id='de400001-0000-4000-a000-000000000020';
update public.assistant_feed_posts set body=$b$That's wonderful, Ruby — you have 2 buyers already! [Jia Chen](/members/de400001-0000-4000-a000-000000000003), looks like Ruby is becoming quite the paid artisan. I've scheduled a time for you to meet with [Mei Wong](/members/de400001-0000-4000-a000-000000000020) to discuss how you'd like to split the revenue from her and Ruby's scarves.

Mei isn't much for technology, so I'm helping Ruby set up their storefront on Marketplace, so you don't have to. It can stay Ruby's storefront until she's 18.$b$
  where id='9364292f-2b9f-4b9a-807b-39ba80a7aa82';

-- Hank Doyle is a member, so his name links to his profile (founder 2026-12-02).
update public.assistant_feed_posts set body=replace(body,'**Hank Doyle**','[Hank Doyle](/members/de400001-0000-4000-a000-000000000013)')
  where id='40ae3a1d-1bab-4cef-9f7c-bf56f1284ea0';

-- Screens are retaken from all of this with scripts/screens/recapture.cjs.

-- ── WIPE (run to remove the whole demo world) ──────────────────────────────
-- delete from public.assistant_feed_posts where convo_id::text like 'de400006%';
-- delete from public.events where id::text like 'de400007%';
-- (spaces de400002…006 and members de400001…016/017 are covered by the lines below)
-- delete from public.posts where id::text like 'de400005%';
-- delete from public.spaces where id::text like 'de400002%';
-- delete from public.ledger_entries where to_id='de400001-0000-4000-a000-000000000018';
-- delete from public.chats where patient_id='de400001-0000-4000-a000-000000000018';
-- delete from public.care_team_members where patient_id='de400001-0000-4000-a000-000000000018';
-- delete from public.profiles where id='de400001-0000-4000-a000-000000000018';
-- delete from auth.users where id::text like 'de400001%';
-- (storage: avatars/seed-about/* — remove through the Storage API)
