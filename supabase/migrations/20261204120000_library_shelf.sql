-- MY SHELF (builder shift 2026-12-04, Library build a): a member's private
-- Want to · In progress · Finished state for Library pieces (Libby/Goodreads
-- shelf, minus every public signal). Owner-only by construction — never a
-- count, never visible to the author or anyone else.
create table if not exists public.library_shelf (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  status text not null check (status in ('want','reading','done')),
  updated_at timestamptz not null default now(),
  primary key (profile_id, post_id)
);
create index if not exists library_shelf_profile_idx on public.library_shelf (profile_id, updated_at desc);
alter table public.library_shelf enable row level security;
drop policy if exists "library_shelf own" on public.library_shelf;
create policy "library_shelf own" on public.library_shelf
  for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
revoke all on public.library_shelf from anon, public;
grant select, insert, update, delete on public.library_shelf to authenticated;
