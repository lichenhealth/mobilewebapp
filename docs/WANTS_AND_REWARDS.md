# Wants & rewards — mail that makes a nice-to-have doable

Founder, 2026-12-05 (after the Inbox agent unsubscribed her from a pile of
promotions and turned up MileagePlus miles about to expire):

> "In the coupons section or the budgeting section of Exchange, all of your
> subscriptions that have rewards points or promotions that we want to monitor
> … the mail filters need to be smart enough to be like, okay, this is a
> promotion from American Airlines. This is an email about rewards points. This
> is a promotion that I don't care about versus this promotion is about
> something that I specified I wanted in budgeting. … I want to go on a trip to
> Hawaii, you can put in the max budget for hotel and airfare. And let's say
> American Airlines has a promotion that makes it possible … Claude looks at your
> calendar and says you're free in these dates. We can get a hotel at this cost
> and flights at that cost. So we have a combination to book that's now within
> your budget."

Three section agents build this together. The Main agent wrote this file and
holds the seams; each agent builds only its own part and records progress in
the checklist at the bottom.

## The four pieces

### 1. Wants: a budget line for something you can't afford yet (Exchange agent)

A **want** is a budget line in Exchange (`budget_items`, its own bucket or a
flag; the Exchange agent picks the cleanest shape) holding:
- what it is ("Trip to Hawaii"), in the member's own words;
- **parts with ceilings**: e.g. airfare ≤ $700, hotel ≤ $180/night × 5 nights.
  A want may have one total ceiling instead of parts;
- **when**: a flexible window ("sometime Feb–Apr, 5–7 nights") or exact dates;
- where from / to, where it applies (home airport, destination);
- **watch it** on by default: a want is something the AI Partner keeps an eye
  out for.

It lives beside envelopes in the budget card, under a heading like
**Saving up for / Wants**, with **"Watching for a way"** showing while it's
watched. It is never spent from, and it never moves money.

The AI tool is `budget_line`, extended (or a sibling `wants` tool) so "I want to
go to Hawaii, max $700 airfare and $180 a night" creates it from words.

### 2. Rewards & points (Exchange agent: storage + UI; Inbox & Mail agent: reading mail)

A new owner-only table, e.g. `rewards_programs`, holds:
- program, e.g. "United MileagePlus" or "American AAdvantage";
- kind: miles | points | cashback | status;
- balance, with an "as of" date;
- expires_on;
- the last 4 digits of the member number only, never the whole number;
- source: `mail` (thread id + inbox) or `hand`;
- `nudged_at`.

The table shows on Exchange next to Coupons as a **Rewards & points** card. Each row shows the balance and expiry. A row turns peach within 60 days of expiry, and offers a "How to keep them" link pointing to the program's site.

A daily tick rings one bell 30 days before expiry and another at 7 days, in the
style of `tick_coupons`. Miles are value, so the AI Partner's money read
(`my_money_activity` or the pulse) mentions points about to lapse.

AI tool: `rewards` (list · add · update · remove), with the coupons tool's posture.

### 3. Mail reads promotions against what you want (Inbox & Mail agent)

On top of the sorter (`classifyMail`) and the important/wish watches in
`assistant-watch`:
- **Rewards mail.** Statements, "your miles expire", points earned → upsert
  `rewards_programs` (balance, expiry) and file the thread as an Update. These
  threads are NEVER offered for unsubscribe and never swept by a tidy. The
  unsubscribe tool skips senders the member has a rewards program with, unless
  they name that sender.
- **Promotions sorted three ways.** Every promotion lands in one of:
  - (a) **matches a want**: a sale, fare or code that could bring a want under
    its ceiling;
  - (b) **matches a coupon or store they use**: the code goes to `coupons`,
    which already exists;
  - (c) **don't care**: left in Promotions and offered for unsubscribe, as today.

  For (a) and (b) the deterministic sorter can't judge, so the existing
  important-tick model call gets the member's wants plus their rewards list as
  context. Use one small model call per batch and keep the daily cap.
- **A (a) hit** writes a watch-style note into the Exchange thread ("A fare
  that could make *Trip to Hawaii* doable") with an Open-the-email door and
  the feedback buttons ("Good find" / "Not for this"). It then hands off to
  piece 4. It never buys, books or replies.
- The member's corrections teach it, the way `mail_sort_rules` and the
  notebook already do: "Not for this" on a want-match is remembered for that
  sender + want.

### 4. "Now it's doable": the plan (AI Partner agent)

When a (a) hit lands, or the member asks ("can I do Hawaii yet?"), the AI
Partner builds a plan **in prep mode** (read and draft only, nothing booked):
1. **Dates.** Read the calendar (`my_calendar_setup`/free-busy and imported calendars) for free windows inside the want's window.
2. **Flights.** Combine the promotion's fare with a `web_search` for current fares on those dates from their home airport.
3. **Stays.** Search hotels and Airbnb-type stays (`web_search`/`read_website`), plus Lichen Travel stays (`find_travel`), under the nightly ceiling.
4. **Points.** Add any rewards that could cover part of it, e.g. "your 42,000 MileagePlus miles could cover one leg".
5. **The answer.** Reply with 1–3 **combinations that fit the ceiling**: dates · flight · stay · total vs ceiling · what points cover. Each has links to book on the provider's own site. End with "What only you can do: book and pay."

Honesty rules:
- Prices are "as of" the search and can change.
- It never claims a seat or a room is held.
- It never books, pays or signs in.

A plan that fits rings one bell, "Trip to Hawaii looks doable", linking to the
conversation. One that doesn't fit stays quiet unless the member asked.

### 5. Gifted stays: unbooked nights given to an identity (Travel agent, with Communities & places)

Founder, 2026-12-05: "people can donate their spaces. Like, let's say you have
a vacation home in Hawaii, and you can say, I want to donate any unbooked space
to … veterans and first responders … this will encourage people to put their
identities in there in case there are people who want to gift things, but with
conditions."

- **The host's switch.** On a stay that has real dates (a Travel stay linked to a bookable area, `details.resourceId`), the host can turn on **Give unbooked nights away**. They choose:
  - **who for:** one or more identities from the vocabulary, the same picker and storage as Compose's *For an identity*, `details.forIdentities`; or "anyone in need";
  - **how far ahead it opens:** e.g. only nights still unbooked 14 days out, so paying guests come first;
  - **limits:** e.g. at most 7 nights per stay, and a short note ("for rest and recovery").

  Stored as stay/area data (the Travel agent picks the shape). Nothing about a paying booking changes.
- **Who can ask.** A member whose own `identity_tags` carry one of those identities sees the gifted nights as **free for you** on the stay's dates and on /travel, and asks through the normal stay request.
  - Gifted nights are ALWAYS by request, so the host sees who is asking and says yes. Identities are self-declared on Lichen, and the host's yes is the check.
  - A non-qualifying viewer just sees the ordinary listing.
- **Value is recorded, not taxed.** A completed gifted stay is an in-kind gift. It shows in both people's value record (`my_value_flow` / true value) and can file an in-kind record. For a home, that means no deduction claims in the copy: donated USE of property is generally not deductible, the services/goods tax rule's cousin. The copy stays neutral and says "ask your tax person".
- **The identity nudge (Communities & places agent).** Where a member sets identities (Profile, the identity pages), one quiet line: "Some members gift stays, goods and services to identities, so adding yours lets those gifts find you." It never pressures and never says "verify". It is the identities directory's existing doctrine.
- **The plan (AI Partner, piece 4)** includes gifted stays the member qualifies for: "a member's Hawaii home has free nights for veterans in your window." The member's request still goes to the host.
- **Mail is not involved.**

Founder's answer (2026-12-05): **instant booking is a setting the giver can turn on**, but it **defaults to approve each booking**. With it on, a qualifying member's request for gifted nights confirms at once (trusting their declared identity); off — the default — the host says yes to each.

### 6. Exchange knows your real monthly costs; every outside connection is listed in one place (Exchange + Profile agents)

Founder, 2026-12-05: "however the exchange UI needs to update to best support,
like, monthly expenses, there's food, there's utilities, things like that. That
means you also have to be able to connect to like PG&E… a general connect…
in your profile, it shows all the connections you've made outside of Lichen.
And, we'll want to do your banks, which I'm doing through Plaid, but also, your
utility holders, et cetera."

- **Monthly costs by kind (Exchange agent).** The budget's envelopes are organised by the kinds people live by: Housing, Utilities, Food/Groceries, Transport, Health, Kids & family, Pets, Subscriptions, Fun, Giving.
  - Linked bank and card transactions (Plaid, already in progress) fill them, using Plaid's own categories mapped to these kinds. The member corrects a mapping once and it sticks.
  - A bill seen in a linked account becomes a suggested monthly line, e.g. "PG&E about $140/mo — add it?". It is never added silently.
- **Utilities, the honest way.** PG&E and most utilities offer no simple consumer API. The member-facing path is:
  1. the bill as it leaves the bank or card (Plaid);
  2. the bill EMAIL, read by Mail. Due date and amount become a reminder and an envelope update, owned by the Inbox & Mail agent once wants/rewards land.

  A direct utility connection (usage, bills straight from the utility) needs a paid aggregator (UtilityAPI, Arcadia) or Green Button "Connect My Data" registration with each utility. That is a founder money call, recorded under "Waiting on Galyn" and not built until she says so.
- **Profile → Connections lists EVERYTHING outside Lichen (Profile agent, with Exchange).** One list, with each connection's status, what Lichen may do with it, and **Disconnect**:
  - banks and cards (Plaid);
  - mail inboxes;
  - Twilio;
  - the browser extension;
  - Google Drive;
  - calendars (Google/ICS feeds and shares);
  - later, utilities.

  Exchange exposes its bank list and disconnect through bankApi; the Profile agent renders the rows. The **+ Connect** chooser (already there) gains Bank or card (Plaid Link). It keeps "Don't see yours?" for utilities and anything else (the suggestion queue is the demand signal).

### 7. The Travel brain is your travel agent (AI Partner + Travel agents)

Founder: "when you go into the brain in travel, it is really your travel agent,
and it speaks with the exchange brain." The brains are already one system (the
one-brain rule). This is about the Travel brief and conversation SPEAKING as a
travel agent:
- Its brief leads with trips: upcoming travel on the calendar, wants that are travel, rewards miles about to lapse, and gifted stays the member qualifies for.
- It plans with the budget in view, reading Exchange wants, envelopes and rewards through Exchange's read helpers.
- It does the piece-4 plan on request.

It never books or pays. The Travel agent owns the brief's gather (AssistantBrief's travel frame); the AI Partner owns the conversation rule text.

## Who builds what — order

1. **Exchange agent:** wants (piece 1) and `rewards_programs` plus the card, tick and tools (piece 2, storage). It publishes the read helpers the others need (e.g. `my_wants()` / `my_rewards()` RPCs, or documented REST reads) and tells the Main agent when they're live.
2. **Inbox & Mail agent:** piece 3, once (1) exists. That covers rewards extraction, the three-way promotion sorting, the unsubscribe and tidy protections, and the want-match note plus hand-off.
3. **AI Partner agent:** piece 4, the planner, triggered by the want-match note or by the member's words.

Shared files (`_shared/lifeTools.ts`, `assistant-watch`, `assistant-feed`) take
small, separate hunks, claimed in AGENT_LANES.md first.

Every new member-facing write gets its parity entry in the same commit. Doctrine goes into CLAUDE.md, and member words into docs/MEMBER_GUIDE.md.

## Doctrine that binds all three

- Money, booking and publishing stay the person's tap; agents prepare
  everything up to it.
- Wants and rewards are owner-only. No one else, not the providers and not the
  network, sees them.
- Mail content is read live and never stored. Only the extracted facts are
  kept: program, balance, expiry, the fare that matched.
- A want is honest about uncertainty: no "guaranteed", no invented prices.

## Checklist (each agent ticks its own line)

- [x] Exchange: wants on budget lines (parts, ceilings, window, watched) + AI tool — 2026-12-05: bucket `want` + `budget_items.want` jsonb, Saving up for in the Budget card, `wants` tool
- [x] Exchange: `rewards_programs` + Rewards & points card + expiry tick + `rewards` tool + read helpers for Mail/AI — 2026-12-05: service-role RPCs `my_wants(p_profile)`, `my_rewards(p_profile)`, `upsert_reward_from_mail(...)` (see CLAUDE.md → WANTS & REWARDS)
- [x] Inbox & Mail: rewards mail → `rewards_programs`; never unsubscribed or tidied — 2026-12-05: assistant-watch `promoTick` + `upsert_reward_from_mail`; `isRewardsSender` guards unsubscribe_mail/tidy_mail unless the member names the sender
- [x] Inbox & Mail: promotions read against wants + coupons; want-match note + hand-off; corrections remembered — 2026-12-05: one triage call per batch (rewards · want · coupon · none), `_assistant_want_mail_hit` + prep legwork (AI Partner rings want_doable), Good find / Not for this per sender + want
- [x] Travel: gifted unbooked nights for chosen identities (host switch, lead time, limits, approve-by-default with an optional instant-booking setting, free-for-you view, value record)
- [x] Exchange: envelopes by kind (Housing, Utilities, Food…) filled from linked accounts; bills suggested as monthly lines; bank list + disconnect exposed for Connections — 2026-12-05: "Each month" grouped by the ten kinds (`LIFE_ORDER` in envelopes.ts; Subscriptions + Giving kinds added), a filing correction becomes a per-merchant rule (`bank_merchant_rules`), "Bills we noticed" (`recurringBills`/`adoptBill`/`dismissBill`), bankApi `listBanks(me)` + `disconnectBank(itemId)` + `linkBank()` are what Connections calls. Direct utility connections → Waiting on Galyn in BUILD_PLAN.md.
- [x] Profile: Connections lists every outside connection (banks/cards, mail, Twilio, extension, Google Drive, calendars) with status + Disconnect; + Connect gains Bank or card
- [ ] Travel: the Travel brief speaks as a travel agent (trips, travel wants, expiring miles, gifted stays)
- [x] AI Partner: the travel conversation rule (plans with Exchange in view; never books) — a TRAVEL AGENT sentence in assistant-feed's lifeRule, beside the doable plan
- [x] Communities & places: the quiet identity nudge where identities are set
- [x] AI Partner: the "now it's doable" plan (calendar windows, flights, stays, points; 1–3 combinations under the ceiling; links; nothing booked; includes gifted stays the member qualifies for)
  - AI Partner note (2026-12-05): built as `my_free_days` + `trip_doable` + the NOW IT'S DOABLE rule in assistant-feed. It reads wants/rewards through Exchange's tools once they ship (until then, from the member's words). Mail's hand-off: a want-match should start a watch legwork turn (prep mode) whose note names the want — the rule picks it up from there. Gifted stays: the rule already asks find_travel for stays gifted to an identity they carry and says "free for you, by request" — it works once Travel stores them.
