-- Provider Studio (builder shift 2026-12-04, Courses build f): a teacher sees
-- who is enrolled in THEIR OWN course — names only, never progress (progress
-- stays private to each learner). Owner, or a steward of the space that owns
-- the course with the courses duty.
create or replace function public.course_learners(p_collection uuid)
returns table (profile_id uuid, full_name text, enrolled_at timestamptz)
language sql stable security definer set search_path = public as $func$
  select e.profile_id, p.full_name, e.enrolled_at
  from collection_enrollments e
  join collections c on c.id = e.collection_id
  join profiles p on p.id = e.profile_id
  where e.collection_id = p_collection
    and auth.uid() is not null
    and (c.owner_id = auth.uid()
         or (c.space_id is not null and has_space_duty(c.space_id, auth.uid(), 'courses')))
  order by e.enrolled_at;
$func$;
revoke all on function public.course_learners(uuid) from public, anon;
grant execute on function public.course_learners(uuid) to authenticated;
