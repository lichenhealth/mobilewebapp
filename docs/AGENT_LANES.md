# Agent lanes — who is working where

Several Claude agents push to `main` on the same codebase (founder 2026-12-03:
"a third agent that monitors the two agents' work, identifies overlaps, and
almost air traffic controls for us"). This file is how they stay out of each
other's way. Every agent reads it before starting and updates it as it works.

## The agents

| Agent | When | Usual territory |
|---|---|---|
| **Main agent + section agents** — persistent sessions the founder opens | When she opens them | Main: the whole platform, shared parts; each section agent: its section |
| **Air traffic control** (scheduled task "Lichen air traffic control — every 2 hours") | Every 2 hours, at :33, around the clock | Watches every push to main; fixes breakage; logs EVERY run (quiet ones too) in the Controller log |
| **Bug hunt** (scheduled task "Lichen bug hunt — daily") | 3:07am Denver | Works ≤2 `dev_reports`, then crawls the app at 390/1280 for its own bugs; ≤4 safe fixes; scores itself in the Bug hunt log. Two-week trial from 2026-12-06 — twice a day if it earns it |
| **Recommended upgrades** (scheduled task "Lichen recommended upgrades — nightly") | 12:41am Denver | Builds NOTHING. Audits ~4 sections a night against the best real apps; writes ideas into the founder's "Recommended upgrades" doc (lichen.health/docs/c55f6744-74bb-4740-838e-e3977d245bbe); hands the ideas she ticked to each section agent (message + the *Approved upgrades* list below); rotation in `docs/UPGRADE_AUDITS.md` |
| **Screenshot refresh** (scheduled task) | Mondays 1:59pm Denver | Retakes the marketing-site app screenshots |
| **Curtain lift** (one-time task) | Sun 2026-12-06, 5:30am Denver | Opens Courses, Library, Travel, Art; bells the Alpha Testers; then gone |

Retired 2026-12-05 (founder approved): the hourly Builder Shift (every section built), the once-a-day night shift (folded into the bug hunt) and the old once-a-day air traffic control. The "bug shift every 2 hours" never existed as a scheduled task.

## Section agents (founder 2026-12-04)

"Now that the platform is fully built out and is just being optimized, I'd
like to create an agent for each section… I can have feedback on work, for
example, and go to the work agent for that and have that work agent tweak
with me independently of the events agent." Each section has its OWN
persistent cloud session (title "Lichen · <Section> agent", tag
`lichen-section-agent` — switch between them in the Claude app's session
list). The **Main agent** ("Lichen · Main agent — whole platform") looks at
the platform holistically: cross-section changes, shared components,
doctrine. A section agent:

- works only inside its own section's screens and data; a change that needs
  a shared component (TopBar, FeedCard, PublicPage, Compose, IconRow, global
  CSS, a migration other sections read) is claimed here first and kept small,
  or handed to the Main agent under *Needs attention*;
- claims its files here before every change and releases them after, pulls
  and builds before every push (the rules below), and folds what it ships
  into CLAUDE.md + docs/MEMBER_GUIDE.md like any session;
- triages `dev_reports` whose `via` is its section;
- lists anything waiting on the founder under *Waiting on Galyn* in its own
  line, with the section's name.

**Syndication** (founder 2026-12-04: "you can see if any of the other
sub-agents are building something out for their section. You'll let them
finish, and then you will take that and syndicate that change across all the
other sections if it's universally a rule for Lichen"): a section agent builds
in its own section and ships; the Main agent watches what lands, never builds
a second copy of work another agent has in progress (check *Active claims* and
the agent's session first), and once it ships, carries any change that is a
platform-wide rule to every other section that shares the shape, then writes
the rule into CLAUDE.md. A section agent that knows its change is universal
says so in its commit message ("platform rule:") so the Main agent picks it up.

**Ship order** — when two section agents have changes ready for the same
file, the one listed first in *Active claims* ships first and the other
rebases onto it. Air traffic control watches every push and settles what
collides.

| Agent | Section (where it works) |
|---|---|
| Main agent | The whole platform; anything shared |
| Profile | Profile, member pages, public websites, the page builder |
| Communities & places | Community / group / organization / place pages, directories, identities |
| Home & My-celium | Home feed, My-celium, the network filter, presence |
| Events | Events, invitations, guest pages, RSVPs, time polls |
| Calendar & bookings | Calendar, hours, session types, bookings, tasks |
| Marketplace | Marketplace, exchanges, private listing links, guest checkout |
| Work | Work |
| Food | Food, recipes, shopping lists |
| Travel | Travel, rides, flights, stays |
| Art & Library | Art, Library, the shelf, the reader |
| Courses | Courses, the course player, the studio |
| Inbox & Mail | Inbox, chat, Mail |
| Drive & Contacts | Drive, docs/sheets/slides, Contacts, trash |
| Concierge | Concierge, WOW, care plan, care team, practice |
| Current-cy | Current-cy, budget, subscriptions, coupons, cash-out, donations |
| Maps | Maps and the places list, directions, navigation |
| AI Partner | The assistant's screens, tools and voice |

## The rules every agent follows

1. **Claim before you start.** Add a line under *Active claims*: who, what, the
   files or folders you expect to touch, and the time (Denver). Commit and
   push that line first, on its own.
2. **Check before you claim.** If another agent's live claim covers a file you
   need, work on something else first. If you truly need the file, keep your
   change small and say so in your claim.
3. **Shared files are fine, in small edits.** `CLAUDE.md`, `src/App.tsx`,
   `docs/parity.json`, `src/components/Icon.tsx` and `src/styles/global.css`
   are touched by nearly every change. Add to them in small, separate hunks;
   never reformat or reorder them.
4. **Pull before every push.** `git pull --rebase`, then build (`npx tsc -b`),
   then push. If the rebase conflicts in code you didn't write, stop and leave
   a note under *Needs attention* instead of choosing for the other agent.
5. **Release when you stop.** Delete your claim line when your work is pushed.
   A claim older than 6 hours is stale and anyone may remove it.

## Approved upgrades

Section agents: build these, then delete your line. (Written by the nightly upgrades audit when the founder ticks an idea.)

## Active claims

- Communities & places agent · gifted-stays identity nudge (WANTS_AND_REWARDS piece 5) · src/routes/Identities.tsx, src/routes/Profile.tsx (one hunk near Identity field), docs/WANTS_AND_REWARDS.md (my checklist line) · 2026-12-05 Denver
- Travel agent · gifted stays (WANTS_AND_REWARDS piece 5) · new migration *_gifted_stays.sql, src/lib/giftStayApi.ts (new), src/components/GiftNights*.tsx (new), src/components/StayDates.tsx/.css, src/components/TravelGifts.tsx (new), src/routes/PostPage.tsx (StayDates props), src/routes/Compose.tsx (small stay-field hunks), src/App.tsx (travel topSlot, one hunk), src/components/ValueFlowCard.tsx + src/lib/trueValueApi.ts (a 'stay' source, small), _shared/lifeTools.ts (find_travel hunk), assistant-feed draft_post (gift fields hunk), docs/parity.json, docs/WANTS_AND_REWARDS.md (my checklist line) · 2026-12-05 Denver
- Current-cy agent · wants & rewards (docs/WANTS_AND_REWARDS.md pieces 1–2) · new migration *_wants_rewards.sql, src/lib/budgetApi.ts, src/lib/rewardsApi.ts (new), src/components/BudgetCard.tsx, src/components/WantsCard*.tsx (new), src/components/RewardsCard*.tsx (new), src/routes/Currentcy.tsx, _shared/lifeTools.ts (budget_line want + rewards tool hunks), assistant-feed (one APP_DOORS line + rule mention), docs/parity.json · 2026-12-05 Denver
- AI Partner agent · wants & rewards piece 4 (the "now it's doable" plan) · supabase/functions/_shared/lifeTools.ts (two new tools, separate hunks), supabase/functions/assistant-feed/index.ts (a rule + PREP_TOOLS line), docs/WANTS_AND_REWARDS.md (my checklist line) · 2026-12-05 11:10 Denver
- Courses agent · course room for signed-in guests · new migration *_course_room.sql (also a one-line guest refusal in ensure_direct_chat), src/routes/GuestCourse.tsx, src/lib/courseGuestApi.ts, src/routes/CollectionPage.tsx (room door), src/lib/chatApi.ts (one kind label) · 2026-12-05 11:00 Denver


## Needs attention

(Overlaps or breakage the controller couldn't fix on its own, newest first.)

## Controller log

(One line per air-traffic-control run, newest first — quiet runs included. Newest 60 kept.)

## Bug hunt log

(One line per bug-hunt run, newest first: screens checked · problems found on its own · fixed · reported bugs fixed · handed to Main.)
