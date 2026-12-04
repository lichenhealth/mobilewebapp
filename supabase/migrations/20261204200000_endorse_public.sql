-- "LET PEOPLE OUTSIDE MY WEB SEE WHAT I ENDORSE" (founder 2026-12-04: "if
-- someone wants strangers to be able to see that they trusted something or
-- recommended something, they can. And if not, they can't… people that are
-- open to meeting new people being able to have that happen" → "Yeah, let's
-- let people outside my network see what I endorse"). Off by default: a
-- member who never opts in is only ever one of "and N others" to a stranger.
alter table public.profiles add column if not exists endorse_public boolean not null default false;
grant select (endorse_public) on public.profiles to authenticated;

-- Who endorses a post's poster (trust) and the post (recommend), for the
-- footer pop: totals (so the pop can say "and N others") plus the names of
-- endorsers who opted in. The viewer's own web is listed by the client
-- (loadEndorsements); this adds the opted-in strangers and the counts.
create or replace function public.post_endorsers(p_post uuid)
returns jsonb
language sql stable security definer set search_path = public as $func$
  with p as (
    select id, author_id, author_space_id from public.posts where id = p_post
  ),
  t as (
    select distinct m.truster_id as who from public.mycelium m, p
     where m.vouched and m.truster_space_id is null and m.truster_id <> p.author_id
       and ((p.author_space_id is null and m.target_type = 'profile' and m.target_id = p.author_id)
         or (p.author_space_id is not null and m.target_type = 'space' and m.target_id = p.author_space_id))
  ),
  r as (
    select distinct rc.recommender_id as who from public.recommendations rc, p
     where rc.target_type = 'post' and rc.target_id = p.id
       and rc.recommender_space_id is null and rc.recommender_id <> p.author_id
  ),
  pub as (
    select id, full_name, handle, avatar_url from public.profiles
     where endorse_public and onboarded
  )
  select case when auth.uid() is null or not exists (select 1 from p) then null else jsonb_build_object(
    'trust_total', (select count(*) from t),
    'rec_total', (select count(*) from r),
    'trust_public', coalesce((select jsonb_agg(jsonb_build_object('id', pub.id, 'name', pub.full_name, 'handle', pub.handle, 'avatar_url', pub.avatar_url))
        from (select pub.* from t join pub on pub.id = t.who where t.who <> auth.uid() limit 24) pub), '[]'::jsonb),
    'rec_public', coalesce((select jsonb_agg(jsonb_build_object('id', pub.id, 'name', pub.full_name, 'handle', pub.handle, 'avatar_url', pub.avatar_url))
        from (select pub.* from r join pub on pub.id = r.who where r.who <> auth.uid() limit 24) pub), '[]'::jsonb)
  ) end;
$func$;
revoke all on function public.post_endorsers(uuid) from public, anon;
grant execute on function public.post_endorsers(uuid) to authenticated;
