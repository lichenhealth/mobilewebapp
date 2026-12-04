-- COURSE MATERIALS — LEARNERS READ WHAT A LESSON HOLDS (founder 2026-12-04:
-- "a course becomes a repository with lessons within it, and the lessons
-- become repositories for documents, recordings, etc."; she approved this
-- read-access change). A course's docs/slides/sheets (chat_docs) and uploaded
-- files (drive_files) are collection_items rows of that course; which lesson
-- each belongs to lives in collections.details.materials. Attaching stays
-- OWNER-ONLY (enforce_folder_file, unchanged): you can only put your own
-- Drive items in a course. This adds ONE read-only arm, consulted by every
-- read path, so a learner can open what the course holds and never edit it.
--
-- Who reads a course's materials:
--   * the course's owner
--   * a steward of the course's space who holds its duty (courses/library)
--   * an enrolled learner — only while the course is PUBLISHED (is_public);
--     enrollment rows are self-inserted, so a draft course never leaks
-- Guests (learner passes) and the audience lock come later and widen/narrow
-- THIS function only.

create or replace function public.course_can_read_item(p_type text, p_id uuid, p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $f$
  select p_uid is not null and exists (
    select 1
    from collection_items ci
    join collections c on c.id = ci.collection_id
    where ci.target_type = p_type and ci.target_id = p_id
      and c.kind in ('course', 'path')
      and (c.owner_id = p_uid
           or (c.space_id is not null and has_space_duty(c.space_id, p_uid, collection_duty(c.kind)))
           or (c.is_public and exists (
                 select 1 from collection_enrollments e
                 where e.collection_id = c.id and e.profile_id = p_uid)))
  );
$f$;
revoke all on function public.course_can_read_item(text, uuid, uuid) from public, anon;
grant execute on function public.course_can_read_item(text, uuid, uuid) to authenticated;

-- 1. Docs: read arm (the edit policy is untouched — learners never edit).
drop policy if exists "chat docs read" on public.chat_docs;
create policy "chat docs read" on public.chat_docs for select to authenticated using (
  case when chat_id is null then
    created_by = auth.uid()
    or public.doc_share_level(id, auth.uid()) is not null
    or link_access in ('lichen','anyone')
    or public.course_can_read_item('doc', id, auth.uid())
  else is_chat_member(chat_id, auth.uid()) end
);

-- 2. Comments + doc media follow whoever can read the doc.
create or replace function public.can_see_chat_doc(p_doc uuid, p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $function$
  select exists (
    select 1 from chat_docs d
    where d.id = p_doc
      and ((d.chat_id is null and (d.created_by = p_uid
              or exists (select 1 from chat_doc_shares s where s.doc_id = d.id and s.profile_id = p_uid)
              or (p_uid is not null and d.link_access in ('lichen','anyone'))
              or public.course_can_read_item('doc', d.id, p_uid)))
        or (d.chat_id is not null and is_chat_member(d.chat_id, p_uid)))
  );
$function$;

-- 3. Uploaded files: a read-only SELECT arm beside the owner's ALL policy.
drop policy if exists "drive files course" on public.drive_files;
create policy "drive files course" on public.drive_files for select to authenticated
  using (public.course_can_read_item('file', id, auth.uid()));

-- 4. The file's bytes: signing a course file's storage object.
create or replace function public.drive_object_in_course(p_name text, p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $f$
  select p_uid is not null and exists (
    select 1 from drive_files f
    where f.path = p_name and public.course_can_read_item('file', f.id, p_uid)
  );
$f$;
revoke all on function public.drive_object_in_course(text, uuid) from public, anon;
grant execute on function public.drive_object_in_course(text, uuid) to authenticated;
drop policy if exists "drive course files" on storage.objects;
create policy "drive course files" on storage.objects for select to authenticated
  using (bucket_id = 'drive' and public.drive_object_in_course(name, auth.uid()));

-- 5. Pictures inside a course doc (slides, doc images).
create or replace function public.drive_object_in_visible_doc(p_name text, p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $f$
  select p_uid is not null and exists (
    select 1 from chat_docs d
    where d.chat_id is null
      and (d.created_by::text = split_part(p_name, '/', 1)
           or exists (select 1 from chat_doc_shares s2 where s2.doc_id = d.id and s2.profile_id::text = split_part(p_name, '/', 1)))
      and position(p_name in coalesce(d.data::text, '')) > 0
      and (d.created_by = p_uid
           or exists (select 1 from chat_doc_shares s where s.doc_id = d.id and s.profile_id = p_uid)
           or d.link_access in ('lichen','anyone')
           or public.course_can_read_item('doc', d.id, p_uid))
  );
$f$;
