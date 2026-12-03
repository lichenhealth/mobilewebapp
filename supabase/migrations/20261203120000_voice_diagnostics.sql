-- THE VOICE CHECK (founder 2026-12-03: "can you observe me trying to use it
-- and figure out what's going wrong?"). /voice-check sends what the phone
-- actually did — environment, the voice flight-recorder log, a live test —
-- on the member's own tap. Owner insert/read; the builder reads with the
-- service role. Words heard are already cut to 40 characters client-side.
create table if not exists public.voice_diagnostics (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  report jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.voice_diagnostics enable row level security;
drop policy if exists "voice_diagnostics own insert" on public.voice_diagnostics;
create policy "voice_diagnostics own insert" on public.voice_diagnostics for insert to authenticated with check (profile_id = auth.uid());
drop policy if exists "voice_diagnostics own read" on public.voice_diagnostics;
create policy "voice_diagnostics own read" on public.voice_diagnostics for select to authenticated using (profile_id = auth.uid());
revoke all on public.voice_diagnostics from anon;
grant select, insert on public.voice_diagnostics to authenticated;
