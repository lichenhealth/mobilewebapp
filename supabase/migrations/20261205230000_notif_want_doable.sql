-- "«Want» looks doable" bells (AI Partner's trip_doable, 2026-12-05) file under
-- the budget kind instead of "Everything else".
update public.notification_kinds
   set types = array(select distinct unnest(types || array['want_doable'])),
       label = 'Budget pacing & wants that became doable'
 where kind = 'budget';
