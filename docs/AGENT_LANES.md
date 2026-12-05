# Agent lanes — who is working where

Several Claude agents push to `main` on the same codebase (founder 2026-12-03:
"a third agent that monitors the two agents' work, identifies overlaps, and
almost air traffic controls for us"). This file is how they stay out of each
other's way. Every agent reads it before starting and updates it as it works.

## The agents

| Agent | When | Usual territory |
|---|---|---|
| **Daytime session** — the founder working with Claude | Daytime | Anything live: fixes, polish, updates |
| **Builder shift** (routine "Lichen builder shift — unfinished sections") | Every hour, around the clock | The curtained sections in `docs/BUILD_PLAN.md` |
| **Night shift** (routine "Lichen night shift — bug fixes") | 3am Denver |
| **Bug shift** (routine "Lichen bug shift — around the clock") | Every 2 hours, around the clock | Small bug fixes from `dev_reports` |
| **Air traffic control** (routine "Lichen air traffic control") | Every 2 hours | Watches the others; fixes breakage |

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

## Active claims
- **Current-cy agent** — 2026-12-05 ~11:00 Denver: gifts that repeat (weekly produce counts off Groceries each month), a this-month flow statement (needed − covered by the network = left to pay vs money coming in), and "Where your money lives" (Current-cy, Stripe, Venmo/PayPal/Cash App/Zelle handles, bank nickname, payout destination). Files: `src/components/BudgetTracker.*`, `src/components/BudgetCard.*`, `src/lib/budgetApi.ts`, new `src/components/MoneyPlaces.*`, new `src/lib/moneyPlacesApi.ts`, new migration `*_standing_gifts_money_places.sql`, `src/components/CashOutCard.tsx`, `src/components/PayoutsDesk.tsx`, `src/routes/Currentcy.tsx`; SMALL edits: `supabase/functions/_shared/lifeTools.ts` (budget_line standing + money_places tool), `docs/parity.json`, CLAUDE.md, docs/MEMBER_GUIDE.md.
- **Courses agent** — 2026-12-05 ~10:00 Denver: guest learners get Venmo & other ways to pay, notes, the AI Partner; their course comes with them when they join; guest info is deleted after a quiet period. Files: new migration `*_course_guest_trial.sql`, `src/routes/GuestCourse.*`, `src/lib/courseGuestApi.ts`, `supabase/functions/course-guest/*`, `src/components/CourseGuestsPanel.*`; SMALL edits: `docs/parity.json`, CLAUDE.md, docs/MEMBER_GUIDE.md, docs/COURSES_EVENTS.md.
- **Food agent** — 2026-12-05 ~09:00 Denver: pantry + receipts + barcode, smarter shopping lists, groceries budget, Market view, grocery prices. Files: `src/routes/Food.tsx`, `src/components/food/*` (new), `src/components/RecipeIngredients.*`, `src/lib/pantryApi.ts` (new), `supabase/functions/food/*` (new), new migration `*_food_pantry.sql`; SMALL edits: `src/routes/TaskPage.tsx` (one helper panel), `supabase/functions/_shared/lifeTools.ts` (pantry tool), `supabase/functions/assistant-watch` (wish watch reads Food), `docs/parity.json`, CLAUDE.md, docs/MEMBER_GUIDE.md.



## Needs attention

(Overlaps or breakage the controller couldn't fix on its own, newest first.)

## Controller log

(One line per controller run that found something: time, what it found, what it did.)
