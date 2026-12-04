-- TRUST IS FOR WHO, RECOMMEND IS FOR WHAT (founder 2026-12-04: "you can
-- trust an individual, an organization, a community, etc., and then
-- recommend content, products, and services" + "change recommended people,
-- communities to trusted, and do the same with stewarded. You can trust
-- Tango, the therapy horse"). Every personal recommendation of a person,
-- being or space becomes trust; a recommendation of one SERVICE someone
-- offers (offering_category set) stays — that is a thing. A copy of the
-- converted rows: archive/recommendations_of_people_and_spaces_backup_2026-12-04.json

-- 1. An existing edge (woven but not trusted) becomes trusted.
update public.mycelium m set vouched = true
  from public.recommendations r
 where r.target_type in ('profile','space') and r.offering_category is null
   and r.recommender_space_id is null
   and m.truster_space_id is null and m.truster_id = r.recommender_id
   and m.target_type = r.target_type and m.target_id = r.target_id
   and not m.vouched;

-- 2. No edge yet: a new trust edge.
insert into public.mycelium (truster_id, target_type, target_id, vouched)
select distinct r.recommender_id, r.target_type, r.target_id, true
  from public.recommendations r
 where r.target_type in ('profile','space') and r.offering_category is null
   and r.recommender_space_id is null
   and not (r.target_type = 'profile' and r.target_id = r.recommender_id)
   and not exists (
     select 1 from public.mycelium m
      where m.truster_space_id is null and m.truster_id = r.recommender_id
        and m.target_type = r.target_type and m.target_id = r.target_id);

-- 3. The recommendations themselves go.
delete from public.recommendations
 where target_type in ('profile','space') and offering_category is null;

-- 4. From here on a recommendation is for a thing: a post, or one service
--    someone offers.
alter table public.recommendations
  add constraint recommendations_things_only
  check (target_type = 'post' or offering_category is not null);
