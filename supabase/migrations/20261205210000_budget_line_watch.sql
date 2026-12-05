-- NEEDS YOUR AI PARTNER WATCHES FOR (founder 2026-12-05: "the AI agent is
-- monitoring Marketplace… to help identify the most cost-effective way to get
-- every need on the list met… The agent knows what you want and starts
-- browsing for you"). A budget line can turn on a standing WISH watch
-- (assistant_watches kind 'wish', the existing machinery — assistant-watch
-- reads every new Marketplace/Travel/Events post and rings when one fits).
-- Keyed by label 'Budget · <line>' so no schema change to the shared table.
create or replace function public.watch_budget_line(p_item uuid, p_on boolean)
returns boolean language plpgsql security definer set search_path = public as $func$
declare b budget_items; v_label text;
begin
  select * into b from budget_items where id = p_item and profile_id = auth.uid();
  if b.id is null then raise exception 'That budget line isn''t yours.'; end if;
  v_label := left('Budget · ' || coalesce(b.label, 'a line'), 200);
  if not p_on then
    update assistant_watches set status = 'cancelled'
     where profile_id = auth.uid() and kind = 'wish' and label = v_label and status = 'active';
    return false;
  end if;
  if exists (select 1 from assistant_watches where profile_id = auth.uid() and kind = 'wish' and label = v_label and status = 'active') then
    return true;
  end if;
  insert into assistant_watches (profile_id, kind, label, query, then_note, expires_at)
  values (auth.uid(), 'wish', v_label,
    left(coalesce(b.label, '') || ' — anything that would cover my ' || lower(coalesce(b.label, '')) || ' budget line', 500),
    'This is a line on my monthly budget. Gifts, trades and loans count most; a fair price helps too.',
    now() + interval '1 year');
  return true;
end $func$;
revoke all on function public.watch_budget_line(uuid, boolean) from public, anon;
grant execute on function public.watch_budget_line(uuid, boolean) to authenticated;

-- Which of my lines are being watched (labels of my active budget wishes).
create or replace function public.my_watched_budget_lines()
returns setof text language sql stable security definer set search_path = public as $func$
  select substr(label, 10) from assistant_watches
   where profile_id = auth.uid() and kind = 'wish' and status = 'active' and label like 'Budget · %'
$func$;
revoke all on function public.my_watched_budget_lines() from public, anon;
grant execute on function public.my_watched_budget_lines() to authenticated;
