-- WANTS & REWARDS, MAIL'S PIECE (founder 2026-12-05: "the mail filters need to
-- be smart enough to be like, okay, this is a promotion from American
-- Airlines. This is an email about rewards points… this promotion is about
-- something that I specified I wanted in budgeting").
-- assistant-watch reads each connected inbox's NEW promotions/updates since
-- this cursor, beside the member's wants and rewards programs.

alter table public.mail_accounts add column if not exists promo_checked_at timestamptz;

-- A promotion that could bring a want under its ceiling: a note in the
-- want's own conversation (the same one its wish-list finds use), with the
-- email's door and Good find / Not for this — remembered per sender + want.
-- NO bell here: the legwork turn that follows plans it, and the AI Partner
-- rings want_doable itself when a combination truly fits (one bell, never two).
create or replace function public._assistant_want_mail_hit(
  p_watch uuid, p_body text, p_link text, p_about text, p_detail text)
returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare w assistant_watches; v_convo uuid; v_thread text;
begin
  select * into w from assistant_watches where id = p_watch and kind = 'wish' and status = 'active' for update;
  if w.id is null then return null; end if;
  v_convo := coalesce(w.convo_id, gen_random_uuid());
  select thread into v_thread from assistant_feed_posts
   where profile_id = w.profile_id and convo_id = v_convo order by created_at limit 1;
  insert into assistant_feed_posts (profile_id, author, body, thread, convo_id, sections, attachments)
  values (w.profile_id, 'claude', left(p_body, 4000), coalesce(v_thread, 'currentcy'), v_convo,
    case when coalesce(v_thread, 'currentcy') = 'currentcy' then '{mail}'::text[] else '{currentcy,mail}'::text[] end,
    jsonb_build_array(jsonb_build_object('type', 'app_link', 'path', p_link, 'label', 'Open the email'),
                      jsonb_build_object('type', 'ping_feedback', 'about', left(p_about, 300), 'wish', w.label, 'mail', true)));
  insert into assistant_convo_names (profile_id, convo_id, title)
  values (w.profile_id, v_convo, left('Want: ' || regexp_replace(w.label, '^Budget · ', ''), 120))
  on conflict (profile_id, convo_id) do nothing;
  update assistant_watches set convo_id = v_convo, hits = hits + 1, fired_detail = left(p_detail, 500) where id = p_watch;
  return v_convo;
end $function$;
revoke all on function public._assistant_want_mail_hit(uuid, text, text, text, text) from public, anon, authenticated;
