-- Close public.notify() to clients.
--
-- notify() is SECURITY DEFINER and was EXECUTE-granted to PUBLIC, anon and
-- authenticated, so anyone holding the public anon key could insert a
-- notification for ANY member — any title, body, link, and a spoofed actor —
-- which then rides push (push_on_notification → send-push) and email.
--
-- Unaffected: every SECURITY DEFINER SQL function that calls notify()
-- internally (they run as their owner, postgres), and the edge functions
-- that call rpc/notify with the service role (event-poll, fire-reminders,
-- assistant-feed, brain-errand, twilio-inbound).
--
-- ORDER: apply only after the client that calls send_booking_nudge
-- (20261201120000) is live — the old client's "Let them know" button
-- calls notify() directly and would start failing.
revoke execute on function public.notify(uuid,text,uuid,text,text,text,text,uuid)
  from public, anon, authenticated;
grant execute on function public.notify(uuid,text,uuid,text,text,text,text,uuid)
  to service_role;
