-- YOUR OWN POSTS SHOW COUNTS, NEVER NAMES (founder 2026-12-04): on a post you
-- wrote, the footer shows how many people trust you (or the space the post
-- speaks for) and how many recommended this post — numbers only, so nobody
-- can tell who didn't endorse. Only the AUTHOR gets numbers back; anyone else
-- gets no rows. Self-endorsements are never counted.
create or replace function public.my_post_endorsement_counts(p_post_ids uuid[])
returns table (post_id uuid, trust_count integer, recommend_count integer)
language sql
stable
security definer
set search_path = public
as $fn$
  select p.id,
    (select count(distinct m.truster_id)::int
       from mycelium m
      where m.vouched
        and m.truster_space_id is null
        and m.truster_id <> p.author_id
        and ((p.author_space_id is null and m.target_type = 'profile' and m.target_id = p.author_id)
          or (p.author_space_id is not null and m.target_type = 'space' and m.target_id = p.author_space_id))),
    (select count(distinct r.recommender_id)::int
       from recommendations r
      where r.target_type = 'post'
        and r.target_id = p.id
        and r.recommender_id <> p.author_id)
  from posts p
  where p.id = any(p_post_ids[1:200])
    and p.author_id = auth.uid();
$fn$;

revoke all on function public.my_post_endorsement_counts(uuid[]) from public, anon;
grant execute on function public.my_post_endorsement_counts(uuid[]) to authenticated;
