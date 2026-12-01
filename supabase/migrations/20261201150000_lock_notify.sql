-- Close public.notify() to the browser (2026-12-01).
--
-- notify() writes a bell (plus phone push and email) for ANY recipient with
-- caller-chosen words, link and "from" person. It was executable by PUBLIC,
-- anon and authenticated, so anyone holding the public app key could send any
-- member a fake notification. Every legitimate caller is either a SECURITY
-- DEFINER database function (runs as its owner, unaffected) or an edge
-- function using the service role (kept). The one browser caller, the booking
-- nudge, now goes through send_booking_nudge() (previous migration).
--
-- Apply only AFTER the app build that calls send_booking_nudge() is live.

revoke execute on function public.notify(uuid, text, uuid, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.notify(uuid, text, uuid, text, text, text, text, uuid) to service_role;
