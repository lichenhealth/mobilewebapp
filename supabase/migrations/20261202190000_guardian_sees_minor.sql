CREATE OR REPLACE FUNCTION public.can_see_profile(p_target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    p_target = auth.uid()
    or coalesce((select p.findable from public.profiles p where p.id = p_target), true)
    -- Somewhere you both stand
    or exists (
      select 1 from public.space_members a
      join public.space_members b on b.space_id = a.space_id
      where a.profile_id = p_target and b.profile_id = auth.uid()
    )
    -- Woven, either direction (membership, not trust — trust is private)
    or exists (
      select 1 from public.mycelium m
      where m.target_type = 'profile'
        and ((m.truster_id = auth.uid() and m.target_id = p_target)
          or (m.truster_id = p_target and m.target_id = auth.uid()))
    )
    -- A young person and their guardian always see each other (2026-12-02)
    or exists (
      select 1 from public.guardians g
      where (g.minor_id = p_target and g.guardian_id = auth.uid())
         or (g.guardian_id = p_target and g.minor_id = auth.uid())
    )
    -- Care, either direction, at any stage
    or exists (
      select 1 from public.care_team_members c
      where (c.patient_id = p_target and c.caregiver_id = auth.uid())
         or (c.caregiver_id = p_target and c.patient_id = auth.uid())
    )
    -- In a room together
    or exists (
      select 1 from public.chat_members a
      join public.chat_members b on b.chat_id = a.chat_id
      where a.profile_id = p_target and b.profile_id = auth.uid()
    )
    -- They put their name on something public
    or exists (
      select 1 from public.posts po
      where po.author_id = p_target and po.visibility = 'public'
    );
$function$
