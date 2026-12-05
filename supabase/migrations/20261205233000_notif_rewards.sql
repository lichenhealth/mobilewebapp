-- Points-expiring bells (Exchange's tick_rewards, 2026-12-05) file under the
-- budget kind with the other money-planning notes.
update public.notification_kinds
   set types = array(select distinct unnest(types || array['rewards_expiring'])),
       label = 'Budget, wants & points expiring'
 where kind = 'budget';
