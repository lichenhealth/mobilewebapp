-- A SPACE'S POSTS ANSWER ITS STEWARDS (founder 2026-12-04: "if it's your post
-- as Countryman Stables and you're logged in as Countryman Stables, it'll show
-- you as Countryman Stables how many people trust you and how many people
-- recommend you, but not who"). Same counts, same never-names rule; a post in
-- a space's voice now answers any admin of that space, not only the human who
-- happened to write it. Personal posts still answer only their author.
create or replace function public.my_post_endorsement_counts(p_post_ids uuid[])
returns table(post_id uuid, trust_count integer, recommend_count integer)
language sql stable security definer set search_path to 'public' as $func$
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
    and auth.uid() is not null
    and ((p.author_space_id is null and p.author_id = auth.uid())
      or (p.author_space_id is not null and public.is_space_admin(p.author_space_id, auth.uid())));
$func$;
