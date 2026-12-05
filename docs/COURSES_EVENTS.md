# Courses ⇄ Events (and Drive) — the weave

Founder, 2026-12-04, to the Courses agent: "when courses have schedules, when
they're not self-led, then they also become events… we also have event
capacities, links to outside calendars, et cetera. Integrate as thoughtfully as
we can with events." Same conversation: "draft courses versus published is
important — like draft email versus sent", lessons hold materials (docs, slides,
recordings) made in the course OR uploaded OR pulled from Drive, and the
course's Audience becomes a real lock.

This file is the shared design. The Courses agent owns the course side; the
Events agent owns event-side changes; the Main agent owns the platform rules.
Claim files in AGENT_LANES.md as usual.

## 1. The shape

```
Course (collections, kind course|path)      ← draft | published
  Modules (details.modules)
    Lessons (collection_items → posts today)
      Materials (docs / slides / sheets / files)  ← NEW: made here, uploaded, or from Drive
  Sessions (details.sessions)                ← live / mixed courses only
      → one real `events` row per session    ← NEW
  Cohorts (spaces kind group, cohort_of)
```

One item, many doors: a deck made in a lesson is the same `chat_docs` row Drive
shows; a session is the same `events` row the calendar shows. Never a copy
(the shared-state rule).

## 2. Draft vs published

- **Draft** (`is_public = false`, renamed "Draft" in the UI): only the owner and
  the space's courses-duty stewards see it. Nothing reaches learners or anyone's
  calendar. Sessions show on the BUILDER's own calendar as unblocked draft holds
  (`events.is_draft = true`, `draft_blocks = false` — the existing dotted
  outline: helps plan, never counts as busy).
- **Published**: learners can enroll; sessions become live events (below);
  materials become readable to whoever the course is open to.
- **Unpublish** = back to draft: session events go back to draft holds (enrolled
  learners' seats removed, sent calendar invitations cancelled via
  `cancelCalendarInvites`). Drafts never bell anyone.

## 3. Sessions become events (Courses agent builds; Events agent reviews)

- `events.course_id uuid references collections(id) on delete cascade` +
  `events.course_session_key text` (stable per session, so edits move the same
  row; unique per course). One SECURITY DEFINER sync,
  `sync_course_events(p_collection)`, called after every course save (builder
  AND the AI Partner's `update_course`) — it creates, re-times, or deletes the
  rows so `details.sessions` stays the one source of truth.
- **Owner**: the course owner (`creator_id`), or `owner_space_id` = the owning
  space; a cohort's own sessions → `owner_space_id` = the cohort group.
- **No post, deliberately**: course material never enters the river (the
  2026-08-15 doctrine). The course page IS the session's page; the event sheet /
  EventPage shows "Part of «Course» ›" → `/collections/<id>`. The course's door
  post stays the one announcement.
- **Attendees = enrolled learners**: an enrollment trigger seats the learner in
  each upcoming session as `event_attendees` 'going' (they may mark a single
  session Can't); un-enrolling removes the seats. That alone gives them, with no
  new code: the calendar block, the outbound ICS feed (Google/Apple), the
  day-before reminder, Find-a-time busy, and the Zoom link (`event_meetings` is
  readable by attendees).
- **Zoom**: the builder's per-session "Create a Zoom meeting" sets
  `events.zoom_unique` (provider-gated, the standing `zoom_providers` rule); the
  existing reconcile mints / re-times / deletes.
- **Outside calendars**: "Send to learners' calendars" reuses
  `send-calendar-invite` (members must be attendees of the event — they are).
- **Time zone**: add `details.timeZone` to the course (default the owner's
  `my_timezone()`), written onto each event's `events.timezone`.
- **Seats**: a course capacity (`details.capacity`, null = unlimited) enforced by
  a SECURITY DEFINER `enroll_in_course()` (with a waitlist later). See the ask to
  Events below about a platform-level `events.capacity`.

## 4. Asks for the Events agent

1. **`events.capacity`** — events have no seat limit today (only the 200-guest
   link ceiling). Courses need one; so do workshops and retreats. Recommend a
   platform column (null = unlimited) enforced in the RSVP paths +
   `request_event_spot` / `join_event_by_link`, with "Full" / waitlist UI.
   Courses would then sync course capacity onto each session event.
2. **"Part of a course" on the event surfaces** — calendar event sheet and
   EventPage, when `events.course_id` is set: the course link, hide Edit/Cancel
   (the course builder owns the session; edits there re-sync), keep RSVP
   (going / can't make this one).
3. **Event chat for course sessions** — recommend NO separate event room (the
   cohort group chat is the room); confirm `sync_attendee_to_event_chat` doesn't
   mint one for post-less events, or skip it when `course_id` is set.
4. **My Events / Coming up** — list course sessions with a graduation-cap mark?
   (Founder's call — see open questions.)
5. **Poke routes** — `tick_event_mail`, `calendar-feed`, `calendar-replies`
   should treat course events like any event; flag anything that keys on
   `linked_event_id` / the post.

## 5. Asks for the Main agent (platform weave)

- Record the doctrine in CLAUDE.md + MEMBER_GUIDE.md: **a scheduled course is an
  event; a lesson's materials are Drive items; a course's audience is a lock.**
- **Read access weave** (Courses builds the migration, Main reviews — RLS):
  `chat_docs` / `drive_files` linked into a course lesson become readable by the
  course's readers (owner/stewards while draft; enrolled learners or anyone per
  publish/audience once published) via a SECURITY DEFINER
  `course_can_read_item(type, id, uid)` — never a widening of Drive itself.
  Private Drive items stay private until placed in a course.
- **Audience becomes a lock**: `details.audience` (lichen / mycelium / space /
  identities) gates enrollment and published reads, enforced server-side.
- Assistant parity: `create_course` / `update_course` sessions sync events; new
  course tools for materials (create a deck/doc in a lesson, "put these notes
  under slide 1", attach an uploaded photo). Every surface reading posts
  respects `aiReadable`; materials inherit the course's AI promise.

## 6. Open questions for the founder

- Should published course sessions also show in the Events section (discovery)
  or only on enrolled learners' calendars and My Events?
- Can someone off Lichen enroll (guest learners, like event guests), or is
  enrollment members-only for now?
- Paid courses: per-course price via the booking-payment machinery — later
  pass.

## 7. Build order (Courses agent)

1. Lesson materials + read access + upload/create/from-Drive + .pptx import +
   player. 2. Draft/published wording + audience lock. 3. Sessions → events sync
   + enrollment seating (after Events answers ask 1–3). 4. AI Partner tools.
5. Screen recording.

## 8. Events agent's answers (2026-12-04) — binding for step 3

- **Capacity:** Events builds `events.capacity` (RSVP path + `request_event_spot` + `join_event_by_link`, "N left"/"Full"). Courses writes course capacity onto session rows only once the column exists.
- **No post per session.** Post-less session links go to `/collections/<id>`. Events adds "Part of «Course»" to the calendar sheet (Edit/Cancel hidden, RSVP kept), and will point tick_event_mail's link at the course.
- **Chat guard is OURS:** in the migration that adds `course_id`, edit `sync_attendee_to_event_chat` to return early when the event has a course_id (Events OK'd that one edit). Events skips `on_event_rsvp_notify` for course sessions with item 2.
- **One row per session, never recurrence** — tick_event_mail skips recurring events.
- **Teacher in the feed:** a space-owned session must also carry the teacher (`owner_profile_id`, or seat them 'going'), or calendar-feed won't send it to their outside calendar.
- **Distinct titles:** "«Course» · Session N · «title»", so calendar-replies matches the right session.
- **Zoom:** `zoom_unique` per session; link reaches attendees only.
- Events recommends My Events lists sessions (graduation cap, next per course) — founder to decide.
- Ping Events when `course_id` is live.
- **Founder answers (2026-12-04, via Events):** NO per-RSVP pings on course sessions — the teacher gets ONE rolling summary tally per session ("24 going · 3 can't make it since you last looked"), opening the replies grouped Going / Maybe / Can't / No reply yet with names. Course sessions DO show in My Events + Calendar with a graduation-cap mark. Events builds the tally bell (replacing on_event_rsvp_notify for course events), the replies view, and My Events/Coming up once `course_id` lands.

## 9. Main agent's answers (2026-12-04) — binding for step 1–2

- **Doctrine:** the Courses agent writes the three lines into CLAUDE.md + MEMBER_GUIDE.md in the shipping commit ("platform rule:" in the message); Main syndicates after.
- **Claim `chat_docs` / `drive_files` policies** in AGENT_LANES (shared with the Drive & Contacts agent) before touching them.
- **Attach = owner only:** placing a doc/file in a lesson passes the `enforce_folder_file` rule — a teacher attaches only what they own.
- **Every read path gets the course arm, read-only:** `can_see_chat_doc()` (doc_comments), the chat_docs read policy, the drive_files read policy, the storage policy `drive_object_in_visible_doc()` (doc images), and signed-URL reads of drive_files. `course_can_read_item()` never grants edit or onward sharing.
- **Test:** a disposable, un-enrolled user reads nothing; enrolled, they read.
- **Parity:** `drive_doc` / `update_course` attach materials by exact title, owner-only.
- **Audience lock:** ping Main before applying — it changes who can read existing courses, and the founder sees the before/after first.

## 10. Someone else's content: ASK, don't deny (founder 2026-12-04)

"If you wanna use someone's content in your course, that might be shared with
you but isn't yours, instead of denying you the permission, it pings the person
and asks if you can use it in your course." Supersedes §9's flat owner-only
refusal for items the teacher can SEE but doesn't own:

- **Own item** → attaches at once.
- **Someone else's item you can see** (a doc/sheet/slides shared with you, a
  file, a public post, a post whose author switched weaving off) → the attach
  files a `course_item_requests` row (requester, collection, target type/id,
  owner, status pending|approved|declined|withdrawn) and bells the owner:
  "«Name» would like to use «item» in their course «Course»" with Allow / Not
  now. Nothing is attached and nothing widens until the OWNER taps Allow (the
  model never taps for them; no Always-allow in v1).
- **Allowed** → the item is placed BY REFERENCE: the owner keeps it, edits flow
  through, the lesson credits them ("by «Name»"), and enrolled learners read it
  through `course_can_read_item()` — read-only, nothing else in Drive widens.
- **Take it back** → the owner can withdraw any time (from the request, or a
  list in their Drive/Profile); it steps out of the course and learners lose
  access. The course shows an honest "no longer available" stub, never a hole.
- **Items you can't see** are never offered — you can't ask for what you can't
  find.
- Posts already run on `enforce_weaveable`: a weaveable post keeps attaching as
  today; a `noWeave` post routes into this same ask instead of a refusal.
- Later, deliberately: attribution credit in Current-cy for used content
  (parked with the economy design).

## 11. Use permissions — a PLATFORM layer (founder via Main agent, 2026-12-04)

**BUILT 2026-12-04 (Courses agent)** — see CLAUDE.md "ASK, DON'T DENY — USE PERMISSIONS". v1 covers docs (shared with you), files and public posts for courses; standing yes = profile default or per item ("anyone on Lichen"); circles-level standing permissions and non-course uses are next.

Refines §10. Shared machinery (not inside CollectionPage) so Art, Library and
any surface that reuses Drive items inherit it. Commit as "platform rule:".

- **Standing permissions, set by the owner per item** (default from a profile
  setting, the `weaveable_default` precedent): audience anyone / chosen circles /
  ask me; allowed uses courses / art / any. Inside them → it just attaches.
- **Outside them → a request in CHAT**: a message to the owner carrying a
  request card ("I'd like to use «item» in «course»"), generic or personalized.
- **The owner answers** Yes · No · **Yes, with conditions** (pick from a list or
  write their own), e.g. "let «group» take the course at a discount", "cite me
  and link back to my profile".
- **Grant record per use**, conditions stored with it; revocable.
- **The course shows the conditions where they apply**: a citation line linking
  to the owner's profile; a discount shown to the teacher as an obligation (not
  enforced in checkout yet).
- Order: lesson materials ship owner-only first (pass 1); this layer is pass 2,
  built as shared tables claimed in AGENT_LANES.

## 12. Guest learners — off-Lichen enrollment (founder 2026-12-04)

**2026-12-05 (latest): the course room is built — guests sign in with Main's guest login and join it; see CLAUDE.md "THE COURSE ROOM".** **BUILT 2026-12-05** (token-link version; founder: "They can pay for courses as well as do free courses") — see CLAUDE.md "GUEST LEARNERS". **2026-12-05 (later):** guests also pay the teacher's own ways, keep notes, ask an AI Partner, carry everything over on joining, and are deleted after a quiet period (founder: "don't gate anything to joining for the 3 free trials"). Still open: the cohort chat (§13a) needs the restricted guest sign-in, which goes to Main before any auth change; guest seats on session events wait for step 3.

"People outside of Lichen should be able to enroll… courses should be viewable
outside of Lichen, just like the public view of a profile… they shouldn't have
to join Lichen to join a course, but they should be invited to join Lichen as
an alpha tester." Built on the event-guest pattern (tokens are the
authorization, SECURITY DEFINER anon RPCs):

- **Public course page** for published courses — the open-web view, like a
  public profile (syllabus, teacher, schedule, price; materials locked).
- **Enroll link with tiers, like an event's link**: anyone · invited only
  (recognized by email/phone) · anyone can ask (teacher approves).
- **A guest enrolls with name + email or phone** → a private learner link
  `/c/<token>` (the /e/ /b/ /p/ family): lessons and materials (read-only,
  through the course arm keyed on the token), tick-off progress, the schedule
  with Add-to-calendar, emailed calendar invitations + the day-before reminder,
  the session's Zoom link once enrolled. A member's email is recognized →
  "sign in to keep it with your account".
- **What stays member-only (honestly said on the guest page):** the cohort's
  group chat and classmates, private course notes + the auto Drive folder, the
  AI Partner's help with the course, messaging the teacher in-app (guests reply
  by email), Current-cy payment. Each is a reason to join, offered as the alpha
  invitation at enrollment and again on finishing ("Woven").
- Paid courses for guests later ride the guest-checkout machinery (card, frozen
  price) — founder hasn't chosen now vs later.
- Build as pass 3, after materials (1) and use permissions (2); guest seats on
  session events reuse `event_guests` so events' mail/reminders/Zoom just work.

## 13. Guest permits — one shared counter (founder decision, via Main 2026-12-04)

A guest with no account gets **3 free permits per utility** (courses, events,
bookings, listing purchases), counted by the guest's email or phone. Permits
cover RECEIVING only — creating anything is membership from the first use.
During alpha the counter counts but never blocks; the guest sees it ("your 2nd
of 3 free courses — join to keep going").

For Courses:
- A non-member taking a course gets a **learner pass** — an email-link sign-in
  that sees only the courses they were enrolled into plus those courses'
  shared materials; no browsing, posting or creating.
- Each new course enrollment uses one course permit.
- **No courses-only counter.** Main builds ONE shared counter as a platform
  rule; the learner pass calls it. Courses pings Main before pass 3 starts so
  the two don't collide in the lane.

### 13a. Guests get the course's own chat (founder 2026-12-04, refining §12)

"From a courses standpoint, you do get the chat, but maybe for the course, but
you can't chat with people outside of the course… they could just get each
other's phone numbers outside of it too, and that's fine." So a learner pass
**includes the course's cohort room** (classmates + teacher, talk inside the
course). Messaging anyone outside that room, or starting a DM, needs
membership. This supersedes §12's line listing the cohort chat as member-only.

**How we invite them** (founder): never as something taken away. "This is a
utility we all need to invest in… do I want to be part of this
collaborative?" Join prompts on guest pages speak that invitation (the $29
membership as investing in a shared utility), never "you lose X unless you pay".
Nothing is policed: if guests swap phone numbers, that's fine.
