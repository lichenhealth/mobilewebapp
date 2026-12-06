# The Builder Shift — build plan

The founder asked on 2026-12-03 for an agent that builds out Lichen's unfinished
sections without waiting on her: "build out the entire platform and then let me
know when there is a first draft of the user interface for each section. And I
will go through and bug test those sections."

This file is how that work is done. The scheduled **Builder shift** routine
reads it at the start of every run, takes the next unchecked step, does it,
ticks the box, writes a line under **Log** and pushes. This file is the only
memory a run has. Keep it current.

## Before and after every run

The builder runs **every hour, around the clock**. If AGENT_LANES.md shows a
builder claim younger than 90 minutes, another builder run is still working:
stop at once with a one-line summary. While you work, refresh your claim's
time each time you push.

Read **[`AGENT_LANES.md`](AGENT_LANES.md)** first. Claim your section and the
files you expect to touch (commit + push that line alone), skip anything
another agent has claimed, and remove your claim when you stop. Other agents
(the daytime session, the night shift, air traffic control) push to `main`
too.

## How each section gets built

Each section goes through the same six steps, in order. One run does as many
steps as it can finish cleanly. It is usually one, sometimes two.

1. **Audit.** Study the best apps in that field (names listed per section). For
   each one, write down what makes its interface good: the anatomy of its main
   screens, the one or two moves people love, what it does badly. Write it into
   the section's **Audit** notes below, short and concrete. This is the Drive
   precedent: Google Drive's anatomy was adapted to Lichen's materials, not
   copied.
2. **Translate.** Decide what Lichen keeps, changes and drops, given Lichen's
   doctrine in CLAUDE.md: trust and recommend instead of ratings, no counts or
   leaderboards, Current-cy and the exchange manners (gift, trade, lend, rent,
   sale), My-celium, spaces, identities, AI Parity, the shared-state rule, the
   design grammar (34px circles, light-peach selection, link-cue, one back
   button, stacked tools rows, FitSelect, the website look). Write the result as
   a short **Design** note: screens, what is on each, and which existing pieces
   are reused.
3. **Integrate.** Answer, in writing, for this section: *what other parts of
   the Lichen ecosystem plug into it?* Go through every part, one by one:
   Calendar, Events, Bookings, Marketplace and the exchange flow, Current-cy and
   the Budget, Drive and folders, Contacts, Inbox and chat, My-celium,
   trust and recommend, Spaces (each kind), Identities, Maps, Concierge and the
   care plan, the AI Partner and its tools, Search, notifications, the public
   website pages, Compose and drafts. For each one that applies, say how. Example:
   a live online course puts its sessions on the learner's calendar and opens an
   event with its own Zoom room. Put the list in the section's **Integrations**
   notes. Build the ones that matter in the build step; leave the rest as
   written next steps.
4. **Build.** Make the screens. Reuse what exists (AreaFeed, FeedCard,
   CollectionPage, Compose, ExchangePanel, the brief, etc.). New tables are
   fine when the design needs them. Every feature a member can use by hand
   ships with its AI Partner tool in the same commit (AI Parity), and
   `npm run check:parity` must pass.
5. **Verify.** `npx tsc -b` and `npx vite build` clean. Then the cloud harness
   in CLAUDE.md (test account `galyn+claudetest@lichen.health`, vite preview,
   Playwright): click through the new screens at 390 and 1280 wide, check for
   horizontal overflow, look at the screenshots, fix what is wrong. Remove any
   test rows written to the database.
6. **Hand over.** Mark the section **Ready for the founder** below, with a short
   plain-words list: what was built, where to tap, what is not built yet, and
   any decision that is hers. Tell her (see "Telling the founder").

When a section is done, move to the next one.

## What a run may do, and what waits for the founder

**May do alone:**
- Build behind the existing **Coming soon** curtain. Courses, Library,
  Travel and Art are already curtained in `src/App.tsx`: only platform admins
  see the real rooms, so building them live doesn't touch members. Push to
  `main`.
- Additive database changes: new tables, new columns, new functions, RLS for
  new tables that follows the house patterns (owner-only, SECURITY DEFINER
  helpers, never a policy cycle). Apply them through the Supabase Management
  API query endpoint with `SUPABASE_ACCESS_TOKEN`, and also write the file
  into `supabase/migrations/`. **Never run `supabase db push`.**
- New or changed edge functions (run `node scripts/build-doctrine.mjs` first).
- Update CLAUDE.md for every member-visible change, terse, in its style.

**Handed to the agents by the founder (2026-12-03: "any of those things that
are something I can abdicate for you to do instead of me, do that"):**
- **Lifting a Coming-soon curtain — the 48-hour rule.** When a section is Ready,
  ring the founder's bell saying it opens to members in 48 hours unless she
  replies "hold". After 48 hours with no hold (check `dev_reports`, the plan's
  "Waiting on Galyn" and her latest notes in this file), and only if the build
  is clean and the section passed Verify, remove its gate in `src/App.tsx`
  (and `CollectionPage.tsx` for Courses), update CLAUDE.md's Coming-soon entry,
  and log it. If she says hold, wait for her word.
- **Changes to existing data and columns** — allowed, with a copy first: before
  dropping/renaming a column or rewriting/deleting rows, save the affected rows
  to `archive/<date>-<what>.json` in the repo (or an `archive_` table), then
  make the change. Never on `ledger_entries` or payment rows (auth/RLS: see the safeguard below).
- **Announcing a section that opened** — one in-app bell from Lichen (never in
  the founder's name) to members of the Alpha Tester group. No emails to the
  mailing list.
- **Choosing between two of her past decisions** — follow the newest one and
  note it in the Log.
- **Sign-in/account code and RLS on existing tables** (founder 2026-12-03:
  "give up anything that I don't need to do that you can do for me, and that's
  a rule always") — allowed, with a verify-or-revert safeguard: first save the
  current policy/function definitions (`pg_get_functiondef`, `pg_policies`) to
  `archive/<date>-<what>.sql`; apply as ONE transaction; then prove with the
  test account AND a disposable Admin-API user (deleted after) that sign-in,
  signup and the touched reads/writes still work — and that a stranger still
  can't read what they shouldn't. Anything fails → restore from the archive at
  once, note it under "Waiting on Galyn". Ring her one bell naming what changed.
- **Preparing money and legal work** — everything up to the final act: draft
  the refund/payout/price change with the exact amounts and the reason, draft
  the legal or tax question for her counsel with the facts. Leave her ONE tap
  or one yes, never a list of steps.

**Still the founder's, because an agent literally can't or shouldn't do it
unattended (write it under "Waiting on Galyn" and move on to other work):**
- Typing a password or one-time code, signing up for a service, proving who
  she is, approving a consent screen — only she can be her.
- Pasting a new API key or secret (agents never receive secrets).
- The final tap that moves real money or Current-cy (refunds, payouts,
  minting, burning, prices) — irreversible, so a bug at 3am must not be able
  to spend it. Agents prepare it; she presses it.
- Legal and tax decisions — they bind the nonprofit and need a person.
  Agents research and draft; she decides.

**Hard rules:** never force-push or rewrite history; if a push is rejected,
`git pull --rebase` once and retry, and stop if there are conflicts. Never mark
a dev report fixed (that's the night shift's job). Never post as the founder.
Keep each commit reviewable; a section can take several runs and several
commits.

## Telling the founder

When a section reaches **Ready for the founder**, ring her one bell. With
`SUPABASE_SERVICE_ROLE_KEY`, call the `notify` RPC as the service role for the
founder's profile `1c01a063-5b05-41bb-ad61-916d7e454dbf`, section `home`, type `builder_ready`,
title "«Section» is ready for you to test", body one sentence, link to the
section's route. The call: `POST https://mjqnaevertyzgjlpwynr.supabase.co/rest/v1/rpc/notify`
with both `apikey` and `Authorization: Bearer` set to the service key and body
`{"p_recipient":"1c01a063-5b05-41bb-ad61-916d7e454dbf","p_section":"home","p_space":null,"p_type":"builder_ready","p_title":"…","p_body":"…","p_link":"/courses","p_actor":null}`.
Also end the run's summary with the same news; the routine's
push notification carries the summary to her phone.

## Order

1. Courses
2. Library
3. Travel
4. Art
5. Food
6. Work

---

## 1. Courses — route `/courses`, collections of kind `course`

Already built: the catalog, "Continue weaving", the course page with syllabus
and the desktop player, Course Builder backstage, sessions on the calendar,
audience, course notes, cohorts as groups, the courses AI thread
(`my_courses`, `create_course`, `update_course`). Read CLAUDE.md's Courses
entries before starting; the audit should find what is still missing, not
rebuild what exists.

Best in class to study: Canvas, Kajabi, Teachable, Maven (cohort courses),
Thinkific, Coursera, Duolingo (progress feel), Khan Academy.

Things CLAUDE.md already says are not built: lesson authoring by the AI,
a teacher's "Provider Studio", cohort scheduling, course-level "never read by
AI", donate-back scholarships (founder checking tax shape — don't build).

- [x] Audit
- [x] Translate
- [x] Integrate
- [x] Build
- [x] Verify
- [x] Hand over

**Audit notes:** (2026-12-04, builder shift — web sources thin; mostly from
working knowledge of each product)
- **Canvas** — the course home is a *Modules* list (ordered units, each item
  with a type icon and a completion tick) beside a left course nav (Home ·
  Announcements · Modules · Assignments · Discussions · Grades · People). The
  move people love: the **To-Do / Coming up** sidebar that merges every
  course's due items into one dated list, and module *prerequisites* that
  unlock the next unit. Bad: dense, institutional, grades everywhere.
- **Kajabi** — the *product* is the unit (course + community + coaching in one
  offer). Player: dark lesson pane, category sidebar with ticks, "Complete &
  Continue". Loved: one place to sell, deliver and message; drip release by
  day. Bad: creator-centric, the learner side is generic.
- **Teachable** — curriculum page with sections → lectures, a preview badge on
  free lectures (try before enrolling), the "Complete and continue" bar,
  per-lecture comments. Loved: the free-preview lecture. Bad: comments are a
  ghost town; no live layer.
- **Maven** — the cohort IS the product: a dated schedule of live sessions
  (Zoom generated per event, recordings posted after), projects, a cohort
  community, an instructor. Loved: the calendar-first week view ("this week:
  Tue live, Thu office hours, project due Sun") and learning *with peers*.
  Bad: gated teaching, expensive.
- **Thinkific** — drip schedules, quizzes, certificates, "communities" tied to
  a course; bundles. Loved: completion certificate as a closing ritual. Bad:
  bolt-on feel between course and community.
- **Coursera** — syllabus by week with time estimates per item ("12 min
  video · 20 min reading"), deadlines that reset kindly if you fall behind,
  peer-reviewed assignments. Loved: the time estimate and the *gentle reset*.
- **Duolingo** — the path: one clear next step, small wins, streaks. Loved:
  you never wonder what to do next. Bad (for Lichen): streak guilt, XP
  leaderboards, push nagging — gamification Lichen's doctrine rejects.
- **Khan Academy** — mastery per skill rather than seat time; a course map you
  can see whole; free. Loved: "you can see the whole mountain".

**Design:** (Translate — what Lichen keeps, changes, drops)
- KEEP the existing pieces (catalog, Continue weaving, syllabus-with-ticks,
  desktop player, Complete and continue, sessions → calendar, notes, cohorts
  as groups). The audit says the gaps are: (1) **one clear next step** across
  all my courses, (2) **a week view for live/mixed courses** (Maven), (3)
  **time estimates per lesson** (Coursera), (4) **free preview lessons**
  (Teachable), (5) **gentle pacing** — an optional suggested pace per module
  that never punishes (Coursera's reset, minus deadlines), (6) **a
  completion moment** — a "woven" closing card the learner can share by their
  own choice (Thinkific's certificate, minus the credential claim), (7) **a
  teacher's view** of their own courses in one place (the "Provider Studio"),
  (8) **course-level "never read by AI"** as a standing promise to learners.
- DROP: grades, leaderboards, streaks, points, public completion counts,
  learner counts on cards (the no-counts doctrine). Progress stays private to
  the learner; the teacher sees who is enrolled in their own course, never a
  ranking.
- CHANGE: "certificate" → **"Woven"** card — the course, the teacher's name,
  the date; no score. Reviews → **recommend** (the existing thumb) and
  trust on the teacher. Price → the exchange manners already in
  OfferingMeta (gift/Current-cy/dollars/sliding/trade).
- SCREENS:
  1. **/courses (catalog)** — add an *Up next* card at the top of Continue
     weaving: the single next lesson across enrolled courses, plus the next
     live session if it's within 7 days. Cards gain a time line ("6 lessons ·
     ~2 hr") computed from lesson estimates. Reuses Courses.tsx.
  2. **Course page** — syllabus rows show `~N min` and a *Preview* tag on
     free-preview lessons (non-enrolled visitors can open those); a live/mixed
     course shows a **This week** strip above the syllabus (sessions +
     modules paced to this week). On finishing the last lesson, the *Woven*
     card. Reuses CollectionPage + `.colp__sched`.
  3. **Course Builder backstage** — per-lesson estimate + preview tick in the
     Lessons section; a *Suggested pace* select per module (none / week N);
     a **Privacy** box "Never read by any AI assistant" (`details.noAI`)
     shown to learners as a standing line on the course page.
  4. **/courses/teach (Provider Studio)** — the teacher's courses as rows:
     published/private, lessons, cohorts, next session, enrolled people
     (names, never a count badge on public surfaces), drafts; doors to manage
     each. Reached from the catalog's Teach circle.
- Design grammar: 34px tool circles, light-peach selection, link-cue on
  inline links, PageHead back on /courses/teach, FitSelect for the pace
  select, rows stack actions under prose.

**Integrations:**
- **Calendar** — built: sessions → learner's calendar. Next: *This week*
  strip reads the same `details.sessions`; Provider Studio lists next session.
- **Events** — a live session can open an event with its own Zoom room
  (`events.zoom_unique`, provider-gated). Next step, not this build: "Make
  this session an event" button carrying date/title into Compose's event flow
  (`?area=events&title=&date=`), so RSVPs + Zoom ride existing machinery.
- **Bookings** — office hours = a booking type the teacher links from the
  course (`details.officeHoursType`). Written next step.
- **Marketplace / exchange** — paid courses already list via the door post;
  paid enrollment through the exchange flow is a later money build (founder's
  tap territory for prices).
- **Current-cy / Budget** — a priced course can be added to the learner's
  Budget like a listing (the existing bolt action on the door post). No change.
- **Drive** — built: enrolling makes a course folder; notes link there. The
  *Woven* card saves into that folder too.
- **Contacts / Inbox** — the course's cohort group chat is the discussion
  room (built). Provider Studio's enrolled list has a Message door per person.
- **My-celium / trust / recommend** — catalog cards light when your network
  recommends the course or trusts the teacher (existing endorsement overlay —
  wire `loadEndorsements` on cards: next step).
- **Spaces** — space-owned courses + cohorts as groups (built); audience
  `space` (built).
- **Identities** — audience identities (built); the identity page's Courses
  door (built, curtained).
- **Maps** — in-person sessions with a place could pin; skip for now.
- **Concierge** — a care-plan entry can link a course (`kocLinkKind` → course
  noun, built); "prescribed this course" already reads.
- **AI Partner** — extend `update_course` with lesson estimates, preview,
  pace and `no_ai`; add `my_course_progress` (read: where am I, what's next)
  for the learner. `details.noAI` must make every assistant read path skip
  that course's lessons (my_courses, brief gather, search_my_lichen).
- **Search** — course cards already searchable; no change.
- **Notifications** — a bell to enrolled learners when a new session is added
  (next step; uses `notify` via a SECURITY DEFINER door, never client notify).
- **Public website pages** — a member's Courses door on their page (built).
- **Compose / drafts** — lessons are posts authored in Compose (built).

**Build order for the Build step** (each a small commit): (a) lesson
estimates + preview tag + card time line; (b) Up next card; (c) This week
strip; (d) `details.noAI` promise + enforcement in assistant reads; (e)
Woven card; (f) Provider Studio `/courses/teach`; (g) AI tools for all of it.

**Status:** Audit, Translate, Integrate done 2026-12-04. Build in progress: (a) lesson estimates + card time line DONE (preview tag deferred — lessons are already readable by anyone who can read the course, so a tag would promise nothing; revisit if lessons ever gate on enrollment). NOTE for (d): `details.aiReadable` already exists as the course-level AI promise (2026-08-15 split) — (d) is about checking every assistant read path honours it, not a new field. (b) Up next card DONE (catalog top: next lesson + live session within 7 days). (c) This week strip DONE (course page, enrolled learners: next lesson + sessions in 7 days). (d) DONE: search_my_lichen + the course briefing honour a closed course (my_courses reads the teacher's own titles only — left as is). (e) Woven card DONE (course page, all lessons ticked; saving into the course folder deferred). (f) Provider Studio DONE (`/courses/teach`, `course_learners` RPC). (g) AI tools DONE (`my_learning`, `course_learners`). **Build complete** — suggested pace per module deferred (needs a design pass; not in the a–g order's required pieces). Next: Verify.

**READY FOR THE FOUNDER — 2026-12-04 (bell rung; opens to members 2026-12-06 ~03:00 Denver unless she says "hold").** **OPENED TO MEMBERS 2026-12-06** (curtain lifted, no hold).
What's new, in plain words:
- **Up next** at the top of Courses: the one next lesson across your courses, and any live class this week.
- **Time estimates**: each lesson can say "~12 min"; modules and courses add them up. Teachers set them in a course's Admin view.
- **This week** on a course page: your next lesson and this week's live class, with Add to calendar.
- **Woven**: finish every lesson and a quiet closing card appears — the course, the teacher, the day — with Share it if you want to.
- **Yours** (`/courses/teach`): a teacher's courses in one place, who has joined each one (names, a Message door), Open and Manage.
- **AI**: a course a teacher closes to AI now stays out of search and briefings; your AI Partner can tell you what's next in your courses (`my_learning`) and a teacher who has joined (`course_learners`).
Where to tap: Courses (side menu) → the Up next card; a course → This week; the **Yours** circle → your teaching.
Not built yet: a suggested pace per module; a "make this session an event" button; office hours from a booking type; saving the Woven card into the course folder; bells to learners when a session is added.
Verified 2026-12-04 in the harness at 390 and 1280 (test course seeded and removed): no overflow, Up next / This week / Woven / Yours all render.

## 2. Library — route `/library`

Holds music, books, articles, podcasts, video, field guides and zines. Today
it is an AreaFeed of posts plus external-resource links (`details.isResource`).

Best in class to study: Libby, Spotify and Apple Podcasts, Bandcamp,
Goodreads, Readwise/Pocket, Internet Archive, Are.na.

Questions the design must answer: one Library or shelves by medium; how a
member's own works differ from shared links; how listening and reading happen
in Lichen (players, reading view) versus linking out; collections as reading
lists; the AI Partner reading what the member's AI switch allows.

- [x] Audit
- [x] Translate
- [x] Integrate
- [x] Build
- [x] Verify
- [x] Hand over

**Audit notes:** (2026-12-04, builder shift — from working knowledge of each product)
- **Libby** — a library card in your pocket: *Shelf* (loans · holds · tags) is the home screen, the catalogue is search. Loved: the **shelf as home** — what you're reading, what you're waiting for, one tap back in; a reader that remembers your place; holds/borrowing that feel like a real library. Bad: wait lists, clunky tags.
- **Spotify / Apple Podcasts** — *Your Library* with filter chips (Playlists · Podcasts · Albums · Downloaded) over one list, sort by recent; a persistent mini-player that follows you everywhere; "continue listening" with a progress sliver on each episode. Loved: chips over ONE library (no separate rooms per medium), resume-where-you-left-off. Bad: algorithmic feed noise, engagement metrics.
- **Bandcamp** — the maker's page is the shelf; buy direct with "name your price", liner notes beside the player, a fan's collection is public by choice. Loved: support goes straight to the maker; pay-what-you-want. Bad: discovery is hard.
- **Goodreads** — Want to read · Currently reading · Read; friends' activity; star ratings + reviews. Loved: the three-state shelf and "what my friends are reading". Bad: stars, review wars, reading challenges with counts.
- **Readwise Reader / Pocket** — save anything to read later, a clean distraction-free reader view, highlights, tags, "continue reading" with % read. Loved: the reader view and the save-from-anywhere habit. Bad: becomes a guilt pile.
- **Internet Archive** — preservation and free lending of physical-book scans; the item page carries every format. Loved: one item, many formats; free. Bad: dated UI.
- **Are.na** — blocks connected into channels by reference; one block lives in many channels; calm, no likes. Loved: curation by reference, the calm. Bad: hard to start.

**Design:** (Translate — what Lichen keeps, changes, drops)
- ONE Library, not rooms per medium: the existing Read · Look · Listen · Watch lenses stay (Spotify's chips over one list).
- KEEP: AreaFeed for scoped arrivals (`?space=` / `?member=` / `?identity=`) and as the Feed view; collections as reading lists (Are.na channels — already by reference); external-resource links with their OG cards (`details.isResource`).
- ADD — **My shelf** (Libby/Goodreads): every Library piece can sit on the member's private shelf as **Want to · In progress · Finished**. Private by construction (owner-only RLS), never a count, never shown to anyone, the author included. The shelf is the top of `/library` for a signed-in member: *Pick up where you left off* (in progress) then *Want to*.
- ADD — **Library home** (`Library.tsx`, the Courses catalog pattern): section head, tools row (search · + Contribute · brain), a **Shelf | Library | Feed** word toggle; Library = reading lists (published path collections) + the newest pieces as tiles under the media lenses; Feed = today's AreaFeed.
- ADD — **Reader view** on a Library piece's own page (Pocket): a "Read in reader" toggle that sets the body in the display serif at a ~66-character measure with generous leading; text pieces only.
- ADD — **Lend a real copy** (Libby + Little Free Library): a Library piece whose modes include lend/gift/sale shows the ExchangePanel, so a physical book, zine or field guide is borrowed through the existing exchange flow.
- ADD — **Made here vs found** (Bandcamp vs Pocket): a piece the member made carries no resource badge; a link to elsewhere keeps "External resource". A second lens pair **Made here · Found** narrows.
- CHANGE: reviews/stars → recommend (the thumb) + trust on the author; "friends are reading" → only what your web RECOMMENDS (the endorsement overlay), never what they read (reading is private).
- DROP: ratings, reading challenges, % read badges shown to others, any counts.
- Grammar: 34px tool circles; lenses as text chips (AreaFeed's existing `.mkt__lens`); light-peach selection; PageHead/one back; rows stack actions under prose.

**Integrations:**
- **Drive & folders** — a shelf is not Drive (Drive = what you saved/created); "Add to folder" from a piece stays (built). Shelf rows open the piece; a finished piece can be filed into a folder (existing CollectPrompt).
- **Collections** — reading lists are path collections published to the Library room (built); the Library home lists them.
- **Marketplace & exchange** — lending/gifting a physical copy rides the exchange flow (build: ExchangePanel gate on library posts with an exchange manner). Paid digital works: Compose's Paid → Marketplace auto-add (built).
- **Current-cy & Budget** — pay-what-you-want to a maker = Current-cy send / the exchange; the Budget bolt on a priced piece (built on the post page).
- **My-celium / trust / recommend** — the "your web recommends" overlay on tiles (existing `loadEndorsements`); next step: a *Recommended by your web* shelf.
- **Spaces** — a space's Library section shows space-authored + approved shares (`space_section_shares`, built); a community's reading list = a space-owned collection.
- **Identities** — "Library for Veterans" via `?identity=` (built).
- **Events** — a book circle: an event linked from a reading list (next step: "Start a reading circle" → Compose event prefilled).
- **Calendar** — "Read by" a date = a task on the calendar (existing `add_task`); next step from the shelf.
- **Inbox & chat** — share a piece into a chat (Chat → postref card, built).
- **Contacts** — none.
- **Maps** — a lendable physical copy could pin its pickup place; skip for now.
- **Concierge** — a care-plan entry can link a resource (`kocLinkKind` → resource noun, built).
- **AI Partner** — tools: `my_shelf` (read the shelf; set a piece's state by exact title), and the brief reads the shelf when the Library switch is on; `aiExcluded` pieces stay out (search already honours it).
- **Search** — search_my_lichen covers posts; the shelf joins its Drive sweep (next step).
- **Notifications** — none new (a lending request already bells via exchanges).
- **Public website pages** — a member's Library door on their page (built).
- **Compose & drafts** — pieces are posts (built); Compose's Library area keeps the external-link field.

**Build order:** (a) `library_shelf` table + Want/In progress/Finished control on a Library piece's page + `my_shelf` AI tool; (b) Library home with the Shelf view; (c) Reader view; (d) lend a real copy (ExchangePanel on library posts with an exchange manner); (e) Made here · Found lens pair; (f) recommended-by-your-web shelf.

**Status:** Audit, Translate, Integrate done 2026-12-04. Build done 2026-12-04: (a) My shelf — `library_shelf` table (owner-only), Want to / In progress / Finished on a Library piece's page, `my_shelf` AI tool; (b) Library home — AreaFeed + `topSlot` band (Library | My shelf toggle, Pick up where you left off), `/library?view=shelf`; (c) Reader view for 250+ word pieces; (d) lend a real copy — ExchangePanel on Library pieces with an exchange manner; (e) Made here · Found lenses. (f) recommended-by-your-web shelf DEFERRED to a later pass (needs the endorsement overlay wired into AreaFeed tiles first). Verify passed, Ready bell rung 2026-12-04 ~02:20 Denver (see Log).

**READY FOR THE FOUNDER — 2026-12-04 (bell rung 02:20 Denver; opens to members 2026-12-06 ~02:20 Denver unless she says "hold").** **OPENED TO MEMBERS 2026-12-06** (curtain lifted, no hold).
What's new, in plain words:
- **My shelf**: on any Library piece, tap Want to · In progress · Finished. Only you see it — no counts, the author never knows.
- **Library home**: a Library | My shelf switch under the tools, and "Pick up where you left off" showing what you're in the middle of.
- **Reader view**: longer pieces wear "Read in reader · ~N min" — a calm full-screen page in the serif type; × or Esc closes.
- **Lend a real copy**: a Library piece offered as lend, gift, trade or sale opens the usual exchange flow, so a book or zine can be borrowed.
- **Made here · Found**: two new lenses — what members made versus links to things elsewhere.
- **AI**: your AI Partner can read your shelf and move a piece on it (`my_shelf`).
Where to tap: Library (side menu) → My shelf; open any Library piece → the shelf pills and Read in reader.
Not built yet: a "recommended by your web" shelf; starting a reading circle (an event) from a reading list; "read by" dates on the calendar from the shelf.
Verified 2026-12-04 in the harness at 390 and 1280 (test piece seeded and removed): no overflow, shelf / reader / home band / shelf view all render.

## 3. Travel — route `/travel`

Already built: rides, flights and stays as exchanges (travelKind, route,
vehicle, seats, sleeps), the Rides/Flights/Stays lenses, the Maps travel
layer, the ISO matcher reading routes.

Best in class to study: Airbnb, Hipcamp, BlaBlaCar, Couchsurfing,
HomeExchange, Turo, Uber (the request flow), Google Flights (search).

Open threads CLAUDE.md names: a stay linked to a bookable resource so its
dates are real availability; route-aware search ("ride to Santa Fe");
place categories on place spaces (needs her call — note, don't build).

- [x] Audit
- [x] Translate
- [x] Integrate
- [x] Build
- [x] Verify
- [x] Hand over

**Audit notes:** (2026-12-04, builder shift — from working knowledge of each product)
- **Airbnb** — search bar first (Where · When · Who), a map beside a photo-led list at desktop, the listing page = photo mosaic → host → what's offered → a sticky date/price card → reviews → map. Loved: the **calendar that only lets you pick open nights**, the sticky booking card, "Superhost" as a trust shorthand. Bad: fees revealed late, star-review inflation.
- **Hipcamp** — land owners host; listings show the land's character (acres, water, fires allowed) as icon facts; "Hipcamper favourite". Loved: the place's FACTS as icons, the host's story. Bad: same review economy.
- **BlaBlaCar** — ride search is *From · To · Date · Seats*; results list departure time, route, seats left, driver's verified profile; "Max 2 in the back". Loved: **route search with intermediate stops** ("Denver → Santa Fe" finds a Denver → Albuquerque ride passing through), the profile-trust badges. Bad: price-per-seat only.
- **Couchsurfing** — no money; references from hosts and guests, verification; meet-ups. Loved: the gift economy and the "references" from people you know. Bad: thin safety, ghost profiles.
- **HomeExchange** — swap homes; "GuestPoints" when a swap isn't simultaneous; a dated calendar of when your home is free. Loved: **points that let a swap be non-reciprocal in time** — exactly Current-cy's job. Bad: matching is manual.
- **Turo** — car sharing: pickup place on a map, trip dates, protection plan tiers. Loved: pickup location + dates as the two decisive facts. Bad: insurance-heavy.
- **Uber** — one field (Where to?), the map shows the route and the ask, a live status strip (finding · on the way · arrived). Loved: the live status strip for an ask in flight. Bad: surge, no relationship.
- **Google Flights** — date grid of prices, flexible "anywhere", price tracking. Loved: the flexible-dates grid and "tell me when". Bad (for Lichen): price is the only axis.

**Design:** (Translate — what Lichen keeps, changes, drops)
- KEEP: travel as an EXCHANGE (the standing doctrine — rides/flights/stays ride the Marketplace modes, exchange flow, trust lenses, ISO matcher); Rides · Flights · Stays lenses; the Maps travel layer; facts folded into the card.
- ADD — **Route search** (BlaBlaCar): a Travel tools-row search that reads "ride to Santa Fe", "from Denver", "stay in Taos" into routeTo/routeFrom/place, matching words in `details.routeFrom/routeTo/location` (deterministic, the smartSearch idiom). One small box, not a form.
- ADD — **Where I'm headed** (Uber's one field + Google Flights' "tell me when"): post an ISO trip in one line ("Denver → Santa Fe, Dec 20, 2 seats") — the ISO matcher already bells matching offers; the AI Partner can set a standing wish watch for it.
- ADD — **Dates that are real** (Airbnb's calendar): a STAY can link a bookable resource (`resources`, kind room) so its booking page shows only open nights — the logged marketplace-listing↔resources thread. Build as: Compose's stay fields gain "Bookable dates from…" picking one of the member's own resources; the post page shows a "See open dates" door into the resource's booking flow.
- ADD — **Trip facts as icons** (Hipcamp): a stay/ride's facts render as small icon chips (sleeps, seats, vehicle, pets ok) instead of one text line — on the post page only.
- ADD — **The trip strip** (Uber's status strip, for an accepted exchange): the existing exchange strip already shows request → accept → done; travel gets "Add to calendar" on an accepted ride/stay (dates from availFrom/To) via AddToCal.
- CHANGE: reviews/Superhost → trust + recommend from your web (the endorsement overlay); price per seat → any manner (gift a seat, trade gas money, Current-cy).
- DROP: star ratings, surge, fees, any "N trips" counts.
- Place categories on place SPACES: still the founder's call — noted, not built.

**Integrations:**
- **Calendar** — an accepted ride/stay offers Add to calendar (AddToCal/createReminder) — build.
- **Events** — "rides to this event": an event page could list travel posts whose routeTo matches its place (next step).
- **Bookings / resources** — a stay linked to a bookable resource for real open nights — build (Compose picker + post-page door; booking itself is the existing resource flow).
- **Marketplace & exchange** — built (auto-add on paid; ExchangePanel on travel).
- **Current-cy & Budget** — paying for a seat/stay in Current-cy via the exchange; the Budget bolt on the post page (built).
- **Drive** — save a trip post (built).
- **Contacts / Inbox** — message the driver/host via the chat door (built).
- **My-celium / trust / recommend** — the safety lens on /travel (trusted 1st/2nd) — reuse Marketplace's trust filter on AreaFeed for travel (next step).
- **Spaces** — a company hauls as its space (built); a retreat center's place space lists its stays.
- **Identities** — "Travel for Veterans" via `?identity=` (built).
- **Maps** — the travel layer (built); route search results could fly the map (next step).
- **Concierge** — a care-plan entry linking a ride to an appointment (kocLinkKind would read "offering"; a "ride" noun is a small next step).
- **AI Partner** — tools: `find_travel` (route-aware read of open travel posts: from/to/kind/date) and `draft_post` already drafts travel offers; the wish watch already reads travel. Build `find_travel`.
- **Search** — route search on /travel (build); search_my_lichen already covers posts.
- **Notifications** — the ISO matcher bells (built).
- **Public website pages** — a member's Travel door (built).
- **Compose & drafts** — travel fields (built); the resource link for stays (build).

**Build order:** (a) route search on /travel + `find_travel` AI tool; (b) trip facts as icon chips on the post page; (c) Add to calendar on an accepted ride/stay; (d) a stay linked to a bookable resource (Compose picker + "See open dates" door + `draft_post` field); (e) trust lens on /travel.

**Status:** READY FOR THE FOUNDER (2026-12-04, Ready bell rung ~03:50 Denver). Curtain may lift after 2026-12-06 ~03:50 Denver if no hold. **OPENED TO MEMBERS 2026-12-06** (curtain lifted, no hold).

**Ready for the founder — what to test (/travel):**
- Tap the search circle on /travel and type a trip the way you'd say it — "ride to Santa Fe", "from Denver to Taos", "stay in Taos". A line under the box says how Lichen read it ("Rides to Santa Fe"); plain words still search as before.
- Under the tools: **Anyone · Trusted / Recommended (1st) · (2nd)** — narrow Travel to people your web vouches for (same as Marketplace).
- Open a ride or stay: its facts (Ride/Stay, route or place, vehicle, seats, sleeps, dates) show as small icon chips.
- Post a STAY (+ → Travel → Stay / place): if you have a bookable area (Profile → Bookable areas & things, or a space you steward), **Bookable dates from** links it. The stay's page then shows **Open dates** — taken nights crossed out; guests ask for (or book) dates through that area's own approval setting.
- Once an exchange on a ride/stay is accepted, both of you see **Add the trip to my calendar** (or an outside calendar).
- AI Partner: "find me a ride to Santa Fe" (find_travel) and "post a stay at my cabin, sleeps 4, bookable from my Cabin" (draft_post now takes travel facts).

**Not built yet (next steps):** rides to an event (an event page listing travel headed to its place); a Concierge "ride" noun for care-plan links; route results flying the map; a guest requesting dates was checked only through the existing booking RPC (the harness has one account).
**Your call:** place categories on place SPACES (noted, not built).

## 4. Art — route `/art`

Images, sound, words and crafts from members' own hands.

Best in class to study: Behance, Artsy, Saatchi Art, Etsy, Bandcamp,
Instagram's grid, Are.na.

- [x] Audit
- [x] Translate
- [x] Integrate
- [x] Build
- [x] Verify
- [x] Hand over

**Audit notes:** (2026-12-04, builder shift — from working knowledge of each product)
- **Behance** — the PROJECT is the unit (a cover tile → a long scroll of images + words), the artist's profile is a wall of project covers, "Appreciate" + follow. Loved: the maker's wall as a grid of covers; process (WIP) posts. Bad: appreciation counts as a leaderboard.
- **Artsy** — gallery-grade: artwork page = big image, artist, medium, size, year, price or "Price on request" + **Inquire**. Loved: the plain facts block (medium · size · year) and the Inquire door. Bad: art as luxury commodity.
- **Saatchi Art** — "View in a room", commission an artist, free returns. Loved: **Commission** as a first-class door on the artist; filters by medium/size/price. Bad: checkout-heavy.
- **Etsy** — handmade shops; listing photos + variations; "made to order"; reviews. Loved: made-to-order / custom requests opening a conversation. Bad: fee pressure, review economy.
- **Bandcamp** — the artist page is the hub (releases grid); **name your price** (pay at least / pay more); fans' collections show what they've supported; Bandcamp Friday. Loved: pay-what-you-want and supporting the maker directly; the fan collection as taste. Bad: little discovery.
- **Instagram grid** — a maker's three-across square grid as their portfolio; tap → the post. Loved: the grid as an at-a-glance body of work. Bad: algorithm, likes as status.
- **Are.na** — channels: blocks (images, links, text) collected into channels by many people; connections show where a block also lives. Loved: curation by reference, slow and non-metric; no likes. Bad: sparse for makers selling work.

**Design:** (Translate — what Lichen keeps, changes, drops)
- KEEP: Art as an AreaFeed room with the Read/Look/Listen/Watch lenses; a piece is a post; folders/collections as Are.na-style channels (by reference, weaveable consent); trust + recommend as the only appreciation.
- ADD — **Makers** (Behance's wall + Instagram's grid + Bandcamp's artist hub): `/art?view=makers` — everyone who has shared art in view, each a row with their name and up to 4 square thumbnails of their pieces, opening that maker's scoped room `/art?member=<id>` (or `?space=`). A **Gallery | Makers** word toggle under the tools (Library's toggle grammar), new screen `Art.tsx` wrapping AreaFeed via `topSlot`.
- ADD — **An original can change hands** (Artsy's Inquire, Etsy, Saatchi): a piece offered in an exchange manner (gift/trade/sale/paid/sliding/lend/rent) shows the ExchangePanel on its page (the Library lend precedent). Paid already auto-lists in Marketplace.
- ADD — **Open to commissions** (Saatchi/Etsy made-to-order): Compose's Art area gains "Open to commissions" (`details.commissions`); the piece's page shows **Commission «first» ›** opening a chat with the piece pinned (chatPathForPost). `draft_post` takes `open_to_commissions`.
- ADD — **The piece's facts** (Artsy): Compose's Art area gains optional Medium · Size · Year (`details.artMedium/artSize/artYear`), shown as fact chips on the piece's page (the trip-facts chip grammar).
- CHANGE: appreciation counts → trust/recommend from your web; Bandcamp's name-your-price → the existing sliding-scale manner (no new money machinery).
- DROP: likes, follower counts, "trending", view-in-room.
- Gallery-tiles as the default view: her call per section (CLAUDE.md) — noted, not flipped.

**Integrations:**
- **Marketplace & exchange** — an original for sale/trade/gift closes through ExchangePanel; paid auto-lists in Marketplace (built) — build the art door.
- **Inbox & chat** — Commission opens the maker's chat with the piece pinned (chatPathForPost) — build.
- **Current-cy & Budget** — pay in Current-cy through the exchange; the Budget bolt on the post page (built).
- **Drive & folders** — save a piece; an exhibition = a published folder of art (built — collections).
- **Events** — an opening/exhibition is an Event (built); "art at this event" listing is a next step.
- **Calendar / Bookings** — a maker's commission consult as a booking type (next step: a "Book a commission consult" door when the maker has a public session type).
- **My-celium / trust / recommend** — the overlay on cards (built); a trust lens on /art (next step — useTrustLens exists).
- **Spaces** — a studio/gallery space shares art as itself; Makers lists spaces too — build.
- **Identities** — art for/by an identity via `?identity=` (built); lineage `rootedIn` (built).
- **Maps** — a studio's place pin (built via spaces); next step: an "open studio" layer.
- **Contacts** — save a maker as a card from their page (built generally).
- **Concierge** — a care-plan entry may link an art class/piece (kocLinkKind next step).
- **AI Partner** — `find_art` (read public art by words/medium/available/commissions open) + `draft_post` gains art facts + commissions — build.
- **Search** — search_my_lichen covers posts (built).
- **Notifications** — exchange bells (built).
- **Public website pages** — a member's Art door + scoped room (built).
- **Compose & drafts** — the Art fields (medium/size/year/commissions) — build.

**Build order:** (a) Art.tsx: Gallery | Makers toggle + the Makers view; (b) exchange door on art pieces; (c) Compose art facts + Open to commissions + fact chips + Commission door on the piece's page; (d) `find_art` + `draft_post` art fields.

**Status:** READY FOR THE FOUNDER (2026-12-04, Ready bell rung ~05:00 Denver). Curtain may lift after 2026-12-06 ~05:00 Denver if no hold. **OPENED TO MEMBERS 2026-12-06** (curtain lifted, no hold).

**Ready for the founder — what to test (/art):**
- Under the tools: **Gallery | Makers**. Makers lists everyone who has shared art, each with up to four of their pieces; tap a name to walk through just their work.
- Share art (+ → Art): a new **The piece** block — Medium, Size, Year (all optional) — and **Open to commissions**.
- Open a piece: its medium/size/year show as small chips. If the maker is open to commissions you'll see **Commission «name» ›**, which opens a chat with them with the piece pinned.
- A piece offered as gift, trade, sale, lend… shows **Ask for it** (the same exchange as Marketplace).
- AI Partner: "find me a painting I could trade for" or "who takes commissions?" (find_art); "post my heron painting, oil on linen, open to commissions" (draft_post now carries the piece facts).

**Not built yet (next steps):** a trust lens on /art; a "Book a commission consult" door from a maker's session types; art at an event; an open-studio map layer.
**Your call:** whether Art opens on the photo-tile grid instead of the card stream (left as it is).

## 5. Food — route `/food`

Already has an AI brief, recipes as posts, checklists on tasks. Not curtained:
members can see it, so changes here go live. Keep changes additive and
careful; anything that removes or reshapes what members already use waits for
the founder.

Best in class to study: NYT Cooking, Paprika, Instacart, Too Good To Go,
Olio (food sharing), local CSA sites.

- [x] Audit
- [x] Translate
- [x] Integrate
- [x] Build
- [x] Verify
- [x] Hand over

**Audit notes:** (2026-12-04, builder shift — from working knowledge of each product)
- **NYT Cooking** — the recipe page is the unit: photo, yield + total time up top, an INGREDIENTS list beside numbered STEPS, cook's notes from readers, "Save to recipe box". Loved: ingredients you can tick off and push to a grocery list; the calm two-column page. Bad: paywall, star ratings.
- **Paprika** — a personal recipe manager: clip from any site, scale servings, a pantry, meal planner calendar, grocery list grouped by aisle that merges duplicates. Loved: recipe → grocery list in one tap; cook mode keeps the screen awake. Bad: private silo, no community.
- **Instacart** — shop by store, a cart, item substitutions, "buy it again". Loved: the shopping list as the bridge between a recipe and a store. Bad: delivery economics, no relationship to the grower.
- **Too Good To Go** — surplus "magic bags": a pickup WINDOW (today 5–6pm), a place, a price, gone when gone. Loved: the time window and the urgency of surplus. Bad: anonymous, transactional.
- **Olio** — neighbours give away surplus food: photo, "pick up by", where, request → chat → collect; volunteers rescue from shops. Loved: free, local, chat to arrange; the listing disappears when collected. Bad: flaky pickups, karma counts.
- **Local CSA sites (Harvie, Local Line)** — a farm's weekly share: what's in the box this week, a season subscription, pickup site + day. Loved: knowing your farmer and what's coming this week. Bad: clunky sign-up, no swaps.

**Design:** (Translate — what Lichen keeps, changes, drops) — Food is LIVE to members: every change is additive.
- KEEP: Food as an AreaFeed room with the Read/Look/Listen/Watch lenses; recipes as posts; the Food brain + checklist tasks (built 2026-11-26).
- ADD — **A recipe has a shape** (NYT Cooking/Paprika): Compose's Food area gains an optional **Recipe** block — Serves · Time · Ingredients (one per line) → `details.recipe = {serves, time, ingredients[]}`. The post's page shows the ingredients as a list under the card with **Add to a shopping list ›** — one tap makes a checklist task (`reminders.items`, the standing TaskPage at `/tasks/:id`) named "Shopping: «recipe»" for tomorrow; no new machinery.
- ADD — **Food to share** (Olio/Too Good To Go/CSA): a food post offered in an exchange manner (gift/trade/sale/paid/sliding) shows the ExchangePanel on its page (the Art/Library precedent), and Compose's Food area gains **Pick up by** (`details.pickupBy`, a date) shown as a chip ("Pick up by Fri, Dec 5"); past that date the chip reads "Gone by now".
- ADD — **A Food band under the tools** (Library/Art toggle grammar): **All | Recipes | To share** word tabs (`/food?view=recipes|share`) — Recipes = posts carrying `details.recipe`; To share = posts in an exchange manner whose pick-up date hasn't passed. New screen `Food.tsx` wrapping AreaFeed via `topSlot`; scoped arrivals untouched.
- CHANGE: star ratings → trust/recommend from your web; reader notes → the post's own chat door.
- DROP: paywalls, karma counts, delivery logistics.

**Integrations:**
- **Calendar / tasks** — a recipe's ingredients become a dated checklist task on the calendar (build); a meal plan is just tasks/events (built).
- **Marketplace & exchange** — shared food closes through ExchangePanel; paid auto-lists in Marketplace (build the door).
- **Current-cy & Budget** — pay in Current-cy through the exchange; Budget bolt on the post page (built).
- **Coupons** — the Food brain already checks coupons for missing items (built).
- **Drive & folders** — a kept recipe is a Drive doc; a cookbook = a folder (built — Thanksgiving precedent).
- **Events** — a potluck is an Event (built); "bring a dish" sign-ups are a next step.
- **Inbox & chat** — ask the cook / arrange pickup via the post's chat door (built).
- **My-celium / trust / recommend** — overlay on cards (built); a trust lens on /food is a next step (useTrustLens exists).
- **Spaces** — a farm/CSA space posts its weekly share as itself (built); a CSA subscription is a next step.
- **Identities** — food for an identity via `?identity=` (built); lineage `rootedIn` for traditional recipes (built).
- **Maps** — a farm stand's place pin (built via spaces); a "food to share near me" layer is a next step.
- **Contacts** — save a grower as a card (built).
- **Concierge** — a care-plan entry can link a recipe (kocLinkKind next step).
- **AI Partner** — `find_food` (recipes by ingredient/words; food to share now) + `draft_post` food fields (recipe, serves, time, pick_up_by) — build. The Food brain + foodRule (built).
- **Search / notifications / public pages / Compose & drafts** — posts are searched (built); exchange bells (built); a member's Food door (built); the new Compose fields ride drafts (build).

**Build order:** (a) Compose Recipe block + Pick up by; post page ingredients list + Add to a shopping list + pickup chip + exchange door; (b) Food.tsx band All | Recipes | To share; (c) `find_food` + `draft_post` food fields.

**Status:** READY FOR THE FOUNDER (2026-12-04, Ready bell rung ~05:50 Denver). Food was never curtained, so it is already live to members — no 48-hour wait applies.

**Ready for the founder — what to test (/food):**
- Under the tools: **All · Recipes · To share**.
- Share food (+ → Food): a new **The recipe** block — Serves, Time, Ingredients (one per line). Once you pick a manner (gift, trade…) a **Pick up by** date appears too.
- Open a recipe: its ingredients sit under the card with **Add to a shopping list ›** — one tap puts a checklist on tomorrow's calendar (Open the list › goes straight to it).
- Food offered as a gift/trade/sale shows **Ask for it** (the same exchange as Marketplace) and a "Pick up by Sat, Dec 12" chip; after that date it reads "Gone by now" and the door closes.
- AI Partner: "find me a recipe with squash" or "is anyone sharing food right now?" (find_food); "post my soup recipe — serves 4, squash, onion, stock" (draft_post now carries the recipe). Food is also its own row in Profile → Privacy's AI switches now.

**Not built yet (next steps):** (scaling servings — BUILT 2026-12-04) a trust lens on /food, potluck "bring a dish" sign-ups on events, a "food to share near me" map layer, CSA subscriptions.

## 6. Work — route `/work`

Job-board rows today (ListingRow). Not curtained, same care as Food.

Best in class to study: LinkedIn Jobs, Upwork, Idealist (nonprofit jobs),
TaskRabbit, Wellfound.

- [x] Audit
- [x] Translate
- [x] Integrate
- [x] Build
- [x] Verify
- [x] Hand over

**Audit notes:** (2026-12-04, builder shift — from working knowledge of each product)
- **LinkedIn Jobs** — a row list (title, org, place, posted-ago) beside a detail pane; chips for workplace type (On-site · Hybrid · Remote) and job type (Full-time · Contract…); "Easy Apply". Loved: the at-a-glance chips and the remote filter. Bad: applicant counts, endless recruiter noise, ghosting.
- **Upwork** — two sides of one market (clients post projects, freelancers offer services); a project card names hourly vs fixed, budget, length ("1–3 months"), skills chips. Loved: hourly vs fixed made explicit; skills as chips. Bad: fees, bidding races, ratings that rule everything.
- **Idealist** — nonprofit jobs, volunteer roles and internships in one place, filterable by kind; mission-first copy. Loved: volunteer and paid work side by side, cause over company. Bad: thin profiles, stale listings.
- **TaskRabbit** — small local tasks (assembly, moving, yard work): a task, an hourly rate, the Tasker's skills, pick a time. Loved: one-tap "book" for a local helper by the hour. Bad: platform-set pricing, star ratings.
- **Wellfound** — startup roles with salary + equity shown up front, remote-first. Loved: pay is always visible — no "competitive salary". Bad: scale-up hustle culture.

**Design:** (Translate) — Work is LIVE to members: every change is additive.
- KEEP: the AreaFeed room with job-board rows (ListingRow), pay in the price grammar, the exchange manners, ISO = help wanted.
- ADD — **The work** (LinkedIn/Upwork chips): Compose's Work area gains an optional block — **Kind** (Hourly · Project · Ongoing · Apprenticeship · Volunteer) and **Where** (Remote · In person · Either) as chips, **When / how long** ("Saturdays", "3 weeks") and **Skills** (comma-separated) → `details.workKind`, `details.workWhere`, `details.workWhen`, `details.workSkills[]`. Rows show the kind + where on their by-line; the post's page shows them as fact chips (the trip-chip grammar).
- ADD — **The work's doors**: help wanted (ISO) → **I can help ›** (opens the author's chat with the post pinned — chatPathForPost, the Commission precedent); help offered in an exchange manner → the ExchangePanel (pay in dollars or Current-cy, trade, gift), plus **Ask about it ›** for questions.
- ADD — **A Work band** (the Food/Art toggle grammar): **All | Help wanted | Offering** word tabs (`/work?view=wanted|offering`) — wanted = ISO posts, offering = the rest. New screen `Work.tsx` wrapping AreaFeed via `topSlot` + `postFilter`; scoped arrivals untouched.
- CHANGE: applicant counts → none (the no-counts doctrine); ratings → trust/recommend from your web; "Easy Apply" → a real conversation.
- DROP: bidding, fees, salary ranges as a ranking signal.

**Integrations:**
- **Inbox & chat** — I can help / Ask about it open the author's chat with the post pinned (build).
- **Marketplace & exchange, Current-cy & Budget** — paid help closes through ExchangePanel; paid work auto-lists in Marketplace; Budget bolt on the page (build the exchange door; rest built).
- **Calendar / Bookings** — a provider's session types already book by the hour (built); "add the shift to my calendar" after an accepted exchange is a next step (TripToCalendar pattern).
- **Spaces** — an organization posts help wanted as itself (built); a space's Work door scopes the room (built).
- **Identities** — work for an identity via `?identity=` (built).
- **My-celium / trust / recommend** — the shield on rows + card overlays (built); a trust lens on /work is a next step (useTrustLens exists).
- **Contacts** — save an employer as a card (built).
- **Maps** — in-person work with a place pins via geo (built for posts with geo); a Work map layer is a next step.
- **Concierge** — a care plan may link a Work post ("job search support") — next step.
- **Courses** — apprenticeships pair with courses — next step.
- **AI Partner** — `find_work` (help wanted / offered by words, skill, kind, remote) + `draft_post` work fields (build).
- **Search / notifications / public pages / Compose & drafts** — posts are searched; the ISO matcher bells matching offers in Marketplace (Work posts that also list in Marketplace); a member's Work door; the new Compose fields ride drafts (build).

**Build order:** (a) Compose The work block + row by-line + page fact chips + I can help / Ask / exchange doors; (b) Work.tsx band All | Help wanted | Offering; (c) `find_work` + `draft_post` work fields + work in CONSENT_SECTIONS.

**Status:** READY FOR THE FOUNDER (2026-12-04, Ready bell rung ~06:45 Denver). Work was never curtained, so it is already live — no 48-hour wait applies.

**Ready for the founder — what to test (/work):**
- Under the tools: **All · Help wanted · Offering** (help wanted = posts marked In search of / ISO).
- Post work (+ → Work): a new **The work** block — Kind (Hourly, Project, Ongoing, Apprenticeship, Volunteer), Where (Remote, In person, Remote or in person), When or how long, Skills.
- Rows show the kind and where under each title; a post's page shows them as chips.
- On someone else's post: **I can help ›** (help wanted) or **Ask about it ›** (help offered) opens a chat with the post pinned. Help offered as paid/trade/gift also has the exchange door.
- AI Partner: "is anyone looking for help with fencing?" or "find remote work" (find_work); "post that I need help mending a fence two Saturdays" (draft_post carries kind/where/when/skills). Work is its own row in Profile → Privacy's AI switches now.

**Not built yet (next steps):** (trust lens on /work — BUILT 2026-12-04) ("add the work to my calendar" after an accepted exchange — BUILT 2026-12-04) a Work map layer, apprenticeships paired with Courses, care-plan links.

---

## Waiting on Galyn

(Decisions only she can make, newest first.)

- 2026-12-05 — Exchange agent: **direct utility connections** (WANTS_AND_REWARDS piece 6). Usage and bills straight from PG&E and other utilities need either a paid aggregator (UtilityAPI or Arcadia — per-meter fees) or Green Button "Connect My Data" registration with each utility. Not built. Today utilities arrive as the bill leaving a linked bank or card (Plaid) and, soon, the bill email read by Mail. Your call whether to pay for an aggregator.
- 2026-12-05 — Exchange agent: **Plaid keys** — `PLAID_CLIENT_ID` + `PLAID_SECRET` (+ optional `PLAID_ENV`) pasted into Supabase Edge Function secrets after Plaid approves Production access. Until then bank linking says "almost ready".

## Log

(One line per run: date, what was done, commits.)

- 2026-12-03 — plan written; the Builder shift scheduled.
- 2026-12-04 — Courses: Audit, Translate (Design) and Integrate notes written; build order set (a–g).
- 2026-12-04 — Courses build (a): lesson time estimates on syllabus/module/card + `update_course lesson_minutes`. assistant-feed deploy was refused from the unattended run; relies on the assistant-doctrine GitHub workflow redeploying on push.
- 2026-12-04 — Courses build (b): Up next card on /courses (`loadUpNext`). Harness verify deferred to the Verify step (Courses is admin-curtained; the test account sees the curtain).
- 2026-12-04 — Courses build (c): This week strip on the course page (`.colp__week`). Harness verify still deferred to the Verify step.
- 2026-12-04 — Courses build (d): AI-closed courses enforced in search_my_lichen (`aiOpen`) and the course briefing. assistant-feed redeploys via the doctrine workflow on push.
- 2026-12-04 — Courses build (e): Woven closing card on the course page.
- 2026-12-04 — Courses build (f): Provider Studio `/courses/teach` + `course_learners` RPC (migration 20261204090000, applied live).
- 2026-12-04 — Courses build (g): `my_learning` + `course_learners` AI reads. Build step ticked. Direct `functions deploy` refused again (CLI needs --yes in agent mode) — the assistant-doctrine workflow redeploys assistant-feed on push. Next run: Verify in the harness (Courses is admin-curtained — verify needs an admin session or a temporary local gate bypass in the preview build).
- 2026-12-04 — Courses Verify passed (harness, 390+1280, gate bypassed in a local build only; test rows removed); This week strip stops repeating a schedule that's all this week. Hand over: Ready bell rung. Curtain may lift after 2026-12-06 ~03:00 Denver if no hold. Next: Library audit.
- 2026-12-04 — Library: Audit/Translate/Integrate notes; Build (a)–(e): My shelf + `my_shelf` tool (migration 20261204120000, applied live; anon refused), Library home shelf band + shelf view, reader view, lend a real copy, Made here · Found lenses. (f) deferred. Commits 2ab5c58f, a0398709, 7c4e7c60 + this. Next: Library Verify.
- 2026-12-04 — Library Verify passed (harness 390+1280, gate bypassed in a local build only; test post removed). Hand over: Ready bell rung 02:20 Denver. Curtain may lift after 2026-12-06 ~02:20 Denver if no hold. Next: Travel audit.
- 2026-12-04 — Travel: Audit, Translate (Design) and Integrate notes written; build order set (a–e). Next: Travel build (a).
- 2026-12-04 — Travel Build (a)–(e): route-aware search + find_travel (ebc3dde5); trip-fact chips + trip on your calendar (02c4b2c1); stay linked to a bookable area with real open nights + draft_post travel facts (02586176); trust lens via useTrustLens (a6ee886a). Verify passed (harness 390+1280, gate bypassed in a local build only; TEST rows removed); polish: Reading-line spacing, stay place chip. Hand over: Ready bell rung. Next: Art audit.
- 2026-12-04 — Art: Audit, Translate (Design) and Integrate notes written; build order set (a–d).
- 2026-12-04 — Art Build (a)–(d) (e0884856): Gallery | Makers + Makers view, exchange door on art, piece facts + Open to commissions + Commission door, find_art + draft_post art fields. Verify passed (harness 390+1280, gate bypassed in a local build only; TEST post removed). Hand over: Ready bell rung. Next: Food audit (Food is live to members — additive only).
- 2026-12-04 — Food: Audit/Translate/Integrate (6c97fd34); Build (a)–(c) (3b5ae2e0): recipe block + Add to a shopping list, food to share with pick-up-by + exchange door, All | Recipes | To share, find_food + draft_post food fields, food in CONSENT_SECTIONS. Verify passed (harness 390+1280; TEST post + 2 test lists removed). Hand over: Ready bell rung (Food already live). Next: Work audit (Work is live to members — additive only).
- 2026-12-04 — Work: Audit/Translate/Integrate (a184139a); Build (a)–(c) (10a76cfa): The work block (kind/where/when/skills) on Compose, rows and page chips, I can help / Ask about it + exchange doors, All | Help wanted | Offering, find_work + draft_post work fields, work in CONSENT_SECTIONS. Verify passed (harness 390+1280; TEST post removed). Hand over: Ready bell rung (Work already live). All six sections are now Ready; remaining work = curtain lifts (Courses/Library/Travel/Art after their 48h) and the written next steps.
- 2026-12-04 — Work next step: trust lens on /work (AreaFeed `trustLens` prop reusing `useTrustLens`); harness 390+1280 clean (no work posts live yet, so the filter itself was proven on Travel). Library status line corrected. Curtain lifts for Courses/Library/Travel/Art not due until 2026-12-06.
- 2026-12-04 — Food next step: scale a recipe's servings (− Serves N + on the recipe card, leading quantities rescaled as fractions, shopping list uses the scaled amounts; `src/lib/recipeScale.ts`). Harness 390+1280 clean, TEST post removed. Skipped trust lenses on /art and /food: the new Your-network circle (afff2e1) is replacing word-chip trust lenses, folding Travel/Work in waits on the founder.
- 2026-12-04 — Work next step: Add the work to my calendar after an accepted exchange (TripToCalendar `work` mode — pick a day + optional time, private event or outside calendar). tsc/vite/parity clean; NOT clicked through in the harness (needs a two-account accepted exchange) — next run may verify. Curtain lifts still not due until 2026-12-06.
- 2026-12-04 12:20 Denver — No build work taken: all six sections are Ready, and since 2026-12-04 each section has its own section agent (AGENT_LANES.md) doing further polish, so the builder no longer takes "written next steps" inside a section. Remaining builder job: lift the Courses/Library/Travel/Art curtains after their 48 hours (earliest 2026-12-06 ~02:20 Denver) if no hold, build clean, then the Alpha Tester bell.
- 2026-12-06 05:40 Denver — Curtain lift (one-time task): Courses, Library, Travel and Art OPENED to every member — no hold found (plan, AGENT_LANES, dev_reports), all four past 48h since Ready. Gates removed from App.tsx (incl. /courses/teach + vanity routes) and CollectionPage.tsx; build clean; verified as a non-admin in the harness at 390+1280. Alpha Testers belled.
- 2026-12-05 — Food agent: the pantry (receipt photo / barcode / by hand, dated, use-soon), groceries in the Exchange budget, recipes skip what you have, Help with this list (pantry · local · coupons · Kroger prices), the Market view, the `pantry` AI tool, wish watch reads Food. Harness 360/700/1024/1440 clean. Waiting on Galyn: Kroger developer key (prices) + OK to deploy the `food` and `assistant-watch` functions.
- 2026-12-05 — Food: `food` + `assistant-watch` deployed on the founder's yes; barcode + receipt reading verified live. Kroger key: founder creating it now.
