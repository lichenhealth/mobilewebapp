# Lichen — business & marketing brain

The CLAUDE.md pattern applied to business development (founder 2026-09-01,
preparing a pitch deck across many sessions): ONE canonical file, in the
private repo, updated as part of shipping — never per-thread summaries that
drift. CLAUDE.md carries the rule that keeps this current. Dates on facts;
`⚠ PENDING` on anything not yet true; the public website carries only
audited claims and this file says where each private fact lives.

## The story in one breath

Lichen is a partnership between carbon-based intelligence and silicon-based
intelligence building (a) the corrective social network and (b) a reciprocal
economy with hyper-local chapters — "we are not building a utopia, we are
building an ecosystem." A nonprofit with no investors to pay, radically
collaborating with pilot partners, where revenue flows back into expanding
access to goods, resources and care. The canonical PUBLIC telling is
lichen.health/about (honesty-audited 2026-09: says what exists today, not
what's in process) — every deck's opening duplicates it word-for-word via
the WeavePitch template.

## Entity & posture

- Presented in materials as a **501(c)(3) nonprofit** (HJC/Mons Sana deck,
  Jan 2026) and the donation flow sends deductible tax receipts.
  ⚠ VERIFY with Eva (the accountant) before any deck states determination
  status/EIN specifics — the repo holds no filing paperwork.
  **STATE-LEVEL FACTS CONFIRMED 2026-10-14** (CA Secretary of State
  Certificate of Status No. 507949438, pulled for the Relay application):
  **"Lichen Health", California Nonprofit Corporation — Public Benefit,
  Entity No. 4613838, registered 07/03/2020, status Active.** This is the
  state registration, not the IRS determination — the 501(c)(3) letter and
  EIN still live with Eva.
- "Being courted by a venture firm, but unclear if there is alignment"
  (founder's own deck outline, July 2026) — the no-investors posture is the
  story; any venture conversation is an exception the founder handles.
- Key people: Galyn Burke (founder & CEO; tech professional turned trauma
  therapist — LMFT/LPC/LMHC across CO/CA/WA). Building collaborators on
  indefinite platform gifts: Gabe Miltner, Melanie Bright. Mahsa Ghafourian:
  AI collaboration + the revenue-vs-AI-cost modeling. Eva: accountant
  (records retention, subsidy-policy review). Attorney: engaged for the
  subsidy-policy review; fintech-attorney consult flagged before any
  Current-cy cash-out door opens.

## Revenue & money mechanics (what a deck may claim)

- **Memberships** (Stripe): Community and Concierge tiers. Every new member
  gets one automatic 3-month Concierge gift (the growth gift). Alpha-cohort
  gifts were clocked to ~late Oct 2026 (2026-07-23) as a shared
  make-it-indispensable deadline — SUPERSEDED 2026-11-01 (founder: "we nix
  the 3 months, as we don't know how long we'll be in alpha, and i want it
  to be free throughout"): **membership is free for the WHOLE alpha** —
  `platform_settings.alpha_free_access` (true) keeps the app's paywall gate
  open after the growth gift lapses, and every member-facing "3 months
  free" line (app + marketing site + invite texts) now says free-while-in-
  alpha. Ending alpha = flipping that one switch off (the $29/$99 gate
  resumes untouched) + sweeping the copy back; decks may claim "free during
  alpha", never a fixed free period.
- **GUEST PERMITS — the line between guest and member (founder 2026-12-04):**
  "You get a courses permit or an events permit… 1, 2, or 3 of those, and
  then you have to join the platform… across the different utilities."
  Decided: **3 free permits PER UTILITY** (courses, events, bookings,
  listing purchases), counted per person by the email or phone the guest
  door already asks for. Permits cover RECEIVING what a member offers —
  attending, booking, buying, taking a course — never making things:
  hosting, a booking page, selling, teaching, posting, the network, trust
  and the AI Partner are membership from the first use (so nobody runs
  free event software on Lichen). **Repeat clients are exempt**: bookings
  with the SAME provider never use a permit — the practitioner's membership
  covers their own clients; a new provider, event or course does. The
  guest sees the count in the invitation voice below ("This is your
  2nd of 3 courses as a guest — want to be part of what makes it
  possible?"). During alpha the counter shows but never stops anyone (alpha is
  free); it starts gating when alpha ends, alongside the $29/$99 tiers.
  Why: the walled garden is the NETWORK (trust, My-celium, the economy),
  not any single tool — free tools exist for each, so the tools are the
  recruiting door and the network is what membership buys. Decks may say
  "guests can try Lichen through what members offer"; never "free forever".
  NOT BUILT YET — one shared permit counter for every guest door.
- **JOIN PROMPTS INVITE, NEVER THREATEN (founder 2026-12-04):** every
  guest-door join prompt invites people into a shared utility, with the $29
  as an investment in the collaborative, never "you lose X unless you pay".
  "I don't want to fight with people over whether they value this or not…
  we do that from the beginning with our messaging and our marketing."
  Decks and marketing speak the same voice.
- **PAID ADD-ONS — PENDING, founder 2026-11-24** ("let there be ad ons that
  are voluntary, like the cost of a twilio number... some of them are paid
  for by the user - so lichen isn't absorbing those optional costs"): the
  base stays Community $29 / Concierge $99; optional Connect services that
  cost Lichen real money per member (a Lichen-provided phone number via
  Twilio sub-accounts, texting, voicemail transcription, any future paid
  API) become voluntary add-ons the member pays for, at cost or a small
  pass-through margin — never bundled into the base. Bring-your-own-account
  (the member's own Twilio, own Gmail) stays free: their bill, not ours.
  NOT BUILT: needs Stripe subscription items per add-on, a Twilio
  sub-account per member, and US texting (A2P) registration per brand.
  Founder to set the add-on prices before it ships; decks may say "optional
  paid add-ons are planned", never a price.
- **Donations**: min-5% operating share per gift, donor may direct a larger
  share to operations or give generally (founder 2026-08-28/09-01); the
  remainder funds subsidies. Historical code: `translate_donation` minted
  95% as Current-cy — RESOLVED 2026-10-01: the rate is the admin dial now
  (5–15%, frozen per gift at receipt; see the money-in entry below).
  Sponsorships (donor picks the recipient, the "Give" flow) are the
  non-deductible conduit carve-out, separate from donations.
- **No home address on the open web** (2026-09-08): the /donate check card
  no longer prints a mailing address — it shows connect@lichen.health as
  visible text plus an "Email us" mailto, and donors are sent the current
  address by reply. Any future printed mailing address must be a PO box or
  registered-agent address, never the founder's home.
- **The apples question (founder 2026-10-02: "can someone give apples to
  someone in need on the platform and mark the fair market value of those
  apples as a charitable gift?")** — answered from standing doctrine, Eva
  to confirm the nuances: a gift DIRECTLY to another person is never a
  charitable deduction (same IRS logic as the sponsorship/conduit rule —
  individuals aren't charities). The deductible route already exists:
  donate the apples IN-KIND TO LICHEN (`inkind_donations`, or a Lichen*
  entrusted listing routed by the desk) — Lichen, holding discretion,
  distributes to the charitable class ("those in need", never a named
  person), and the donor substantiates FMV themselves (our acknowledgment
  letter is deliberately NON-VALUING, as the IRS requires; ≥$500 means the
  donor files Form 8283, ≥$5k needs an appraisal — their side, not ours).
  ⚠ Naming the specific recipient flips it to a conduit → not deductible.
- **Donated SERVICES — the honest line (founder 2026-10-02: "give away
  services (like free therapy) or goods… a receipt, kinda like goodwill?"
  — SHIPPED in the marketplace flow the same day; Eva to confirm nuances):**
  the IRS NEVER allows a deduction for the value of donated time or
  services (Pub 526) — no platform design can change that, and no Lichen
  copy may ever promise it. What a service donor CAN deduct: unreimbursed
  out-of-pocket costs of providing the donated services (supplies, travel,
  space rented specifically for the donated sessions) — and for $250+ of
  such expenses the IRS requires a WRITTEN ACKNOWLEDGMENT from the charity
  describing the services, which is exactly what Lichen's donated-services
  acknowledgment is (the `inkind-receipt` services branch). So the
  "Goodwill-style receipt" for services has a real legal job — it
  acknowledges the services, never values the time. **The founder's
  therapy-office case**: if the office is her regular practice space
  already written off as a business expense, there's no second deduction
  for the donated hours (the rent is deducted once, as business rent); an
  INCREMENTAL cost — a room rented just to deliver the donated sessions —
  plausibly qualifies as an out-of-pocket charitable expense, with the
  Lichen acknowledgment as its paper trail. Donor keeps their own cost
  records; we never compute or state amounts.
- **The float rule** (inviolable): never mint more Current-cy than donation
  dollars actually held. `currentcy_float_summary()` is the gauge.
  **RE-AFFIRMED AND GENERALIZED (founder 2026-10-01):** "Current-cy should
  only be possible to send within the network if it is backed by a real
  dollar within the network. So we don't have a fake current-cy." — every
  Current in circulation is backed by a dollar actually held, whatever door
  the dollar came in through (donation, member account load, member gift).
  Enforcement stays at MINT (send only moves existing Current); any new
  money-in flow mints only after Stripe confirms the dollars landed.
- **Banking (founder 2026-10-01; READY TO EXECUTE 2026-10-13: "ready to
  open up a bank account and transfer money to it so I can manage donations
  and revenue via lichen separately from Daniela's accounting"):** a $10K
  donation arrived; the founder is opening a NEW BANK ACCOUNT and moving it
  + other Lichen revenue there, so that **Daniela's accounting stays
  separate**. **THE BANK IS RELAY** (founder 2026-10-13, choosing it over
  Bluevine's interest: "I like the idea of earning interest, but I suspect
  that we will be using our funds pretty quickly on the platform, so maybe
  relay?") — right call for fast-cycling balances; the structural win is
  Relay's free checking SUB-ACCOUNTS (up to 20 under one login), which make
  the money doctrines visibly true in the bank itself. Suggested starting
  set of three: **Operating** (the 5–15% share), **Subsidy fund** (Mark's
  program-restricted $10K), **Current-cy float** (the dollars backing minted
  Current — the float rule, auditable at a glance). Eva gets her own
  read-only Relay login for the books. Caveat stated and accepted context:
  Relay is a fintech whose deposits sit at a partner FDIC-insured bank
  (Thread Bank), not a chartered bank itself. Account opening needs the EIN,
  formation docs, and a board resolution — confirm entity specifics with
  Eva; the repo holds no filing paperwork. (Likely Mark's pledged $10K from the 2026-09-11 subsidy
  decisions — program-restricted, operating share 5–15% per policy — Mark himself said
  5% was too low, in his emails to the founder; settled 2026-11-15.) The order of
  operations, per the 2026-10-13 conversation: (1) founder opens the
  account at the bank — only she can be her (the standing third-party-config
  "unless"); (2) founder adds it in the STRIPE DASHBOARD as the payout
  destination and makes it default (Settings → Bank accounts and scheduling)
  — bank numbers never pass through chat, so this stays hers too; Claude can
  then VERIFY via the Stripe API which account payouts point at and report
  before/after; (3) the initial transfer of held funds is money-irreversible
  → founder executes, Claude reconciles after (the donations table + Stripe
  balance vs. the new account is the check). Once live, every Stripe payout
  (donations, loads, membership) lands in the Lichen account by default —
  nothing in the webhook/minting code changes, payouts are downstream of
  Stripe's balance. **EXECUTED 2026-10-14**: the Relay account was opened
  and approved the same day (verified off the CA Certificate of Status;
  Relay's full doc list wasn't needed), and the founder switched Stripe's
  USD payout destination — Linked accounts now shows USD Default →
  **THREAD BANK ••••5185 / routing 064209588** (Stripe names the bank by
  routing-number lookup, and Relay accounts sit at Thread Bank, so "Thread
  Bank" in Stripe IS the Relay account; Wells Fargo is gone from the list).
  The initial funds transfer from Wells Fargo was initiated the same day
  (ACH timing: 1–3 business days; push-from-WF recommended over a Relay
  pull). **RECONCILIATION SNAPSHOT 2026-10-14** (DB via Management API +
  Stripe via a nonce-gated temp edge fn, deleted + 404-verified after):
  Stripe holds only **$5.00 available / $0 pending** — everything ever
  collected has already been paid out, and EVERY payout to date (last
  2026-10-08) went to the old Wells Fargo account, so the WF→Relay
  transfer IS the whole move; nothing meaningful trails in via Stripe.
  DB: donations table holds one $5.00 row (2026-07-21); currentcy_loads
  $50.01 (the founder's $50 + the 1¢ activation test) — ⚡ in circulation
  is backed by dollars now riding the WF→Relay transfer, float rule
  intact; no pending loads. **Stripe history OUTSIDE the DB, for Eva**:
  (1) **⚠ CORRECTED 2026-11-15 — the $6,802 is RETREAT REVENUE, not the
  donation** (founder: "the 6.8k from mark is revenue, and the 10K is
  donation" — it matches the Mark Correction sheet: Mark paid $6,802 for the
  retreat's practitioners, lodging, food and gas). The $10K is a SEPARATE
  donation — it came as a DAF (donor-advised fund) grant, off Stripe, which is
  why the October reconciliation never saw it; the founder later moved it into
  the Relay account (confirmed 2026-11-15). Operating share 5–15% per policy. The 10-14 note below called the
  charge the donation; read it with this correction: the
  **$6,802.00 charge 2026-09-10 → $6,652.06 paid out 2026-09-14** (net of
  Stripe fees, to WF) is Mark's program-restricted donation. It has NO
  donations-table row (it bypassed donate-checkout — Payment-Link shape),
  so the desk can't see or translate it until a row is backfilled —
  offered to the founder, not yet done. The Subsidy sub-account gets the
  net **$6,652.06** (or gross $6,802 with the $149.94 of fees borne by
  operating — Eva's call). ⚠ The PLEDGE was $10K and Stripe shows $6,802
  — the remainder either arrived off-Stripe (check/wire to WF, invisible
  to this reconciliation) or is still to come; founder/Eva to confirm
  against the WF statement before any deck or mint treats $10K as held.
  (2) **THE $99 + $29 MONTHLY SUBSCRIPTIONS ARE THE FOUNDER PAYING
  HERSELF** (confirmed 2026-10-14): both Stripe customers are Galyn's own
  personal emails — Payment-Link self-billing from the old marketing
  site, running since June/July, never linked to her platform account.
  Her platform membership is ALREADY a gift row (concierge, source gift,
  no end date) — the platform side was always right; only the orphaned
  Stripe billing kept charging. She asked to stop paying: the two
  subscriptions (sub_1ToodjBKK1zvOFIAF4SHBpg5 $99/mo ·
  sub_1To7akBKK1zvOFIAfMbkTESS $29/mo) are PENDING CANCELLATION —
  Claude's cancel call was permission-blocked as a real-world
  transaction, so the founder cancels in the Stripe dashboard or approves
  the retry; next bills land ~Oct 30 / Nov 2, cancel before then. Books
  note for Eva: most non-Mark Stripe "revenue" to date is this
  self-payment cycling, not outside income. **THE SUB-ACCOUNT TAXONOMY IS
  THE FOUNDER'S** (2026-10-14: "use this account moving forward with 3
  sections: operating costs, revenue and donations — put the 15% of
  donations in operating costs manually for now"): Relay sub-accounts =
  **Operating costs · Revenue · Donations** (superseding Claude's
  suggested Operating/Subsidy/Float split), with the operating share
  swept from Donations to Operating BY HAND for now — manual distribution
  is already the doctrine. ⚠ Two sweep rules: each donation moves at ITS
  OWN frozen rate (the rate the donor read, stamped on the row — the
  desk's translate shows it; 15% only if the dial read 15 when they
  gave), and MARK'S GIFT SWEEPS AT 5%, his program restriction, not the
  dial. Advised, founder to decide: a fourth sub-account for the
  CURRENT-CY FLOAT (dollars backing minted ⚡ are member balances, not
  revenue or donations — only $50.01 today but the float rule wants them
  visible as loads grow), and earmarking Mark's restricted money within
  Donations. (3) Pre-platform 2024 charges ($500, $25). **The
  first payout with a NEW destination id is the end-to-end proof Stripe→
  Relay works** (all history shows one old destination id; the $5 balance
  will ride the next auto payout). ⚠ STILL PENDING: WF transfer lands
  (founder confirms the amount sent → close the loop); sub-accounts
  (Operating · Subsidy fund · Current-cy float) + Eva's read-only login;
  cut-over date to Eva.
- **Money-in flows under Current-cy (founder 2026-10-01 — ANSWERED, BUILT and
  ACTIVATED the same day on her "go ahead"; see CLAUDE.md's MONEY IN entry):**
  (1) **Operating share is an admin dial, 5–15%** (her call: "a toggle
  between 5-15%… when I change it on my end as the admin, it will change
  the copy that people see") — `platform_settings.operating_rate_pct`,
  control in DonationsDesk, live copy under /donate's button, the rate a
  donor READ frozen onto their donation row at receipt. The 2026-08/09
  "code lags the policy" note is RESOLVED (live 2026-10-01) — the rate is
  a stored parameter, exactly as SUBSIDY_MECHANICS.md asked; an unstamped
  legacy row translates at the old 5%, erring toward the donor.
  (2) **Loads** — "your Current-cy is like a checking account": members
  load dollars 1:1 into their own wallet (load-checkout → webhook mints
  on payment, idempotent). A load is a PURCHASE of spending power: no
  operating share, NOT tax-deductible (checkout + wallet copy both say
  so). ⚠ The fintech-attorney consult (money transmission / stored value)
  is STILL FLAGGED before the cash-out door opens; loads are spendable-
  not-refundable platform credit until that conversation says otherwise.
  **Bank loads work and are SLOW** (found live 2026-10-02 — the founder's
  own $50 from Chase): Stripe offers ACH/bank debit in checkout on its
  own; bank money clears in ~2–4 business days and the webhook mints on
  the late confirmation (`async_payment_succeeded`, handled since
  2026-10-02 — before that a bank load was charged but never minted; the
  founder's $50 is the first, pending, and mints automatically on
  clearing — CHECK IT LANDED). Bank fees are far cheaper than card
  (0.8% capped $5 vs 2.9%+30¢) — the better rail for large loads.
  **CASH-OUT ASKED 2026-10-02** ("Now I want to cash out my current-cy to
  dollars"): answered with the standing flag — proposed safe v1 is a
  request door + admin-approved manual payout (burn + founder pays by
  hand, W-9/1099 tally), automatic payouts (Stripe Connect) only after
  the attorney consult. **HER GO CAME 2026-10-29** ("Let's do both — you
  can choose to have it be cash out, current-cy or either as the
  practitioner" + "Let's have these options exist across the platform")
  and the SAFE V1 SHAPE ABOVE IS LIVE (see CLAUDE.md's PAYMENTS ON
  BOOKINGS + CASH-OUT entry): bookings collect real dollars by card
  (booking_types.price_cents, frozen per booking; request types never
  charge before her accept), providers accrue Current 1:1 (float rule
  holds), payout_pref chooses keep-vs-auto-cash-out, the wallet's
  Cash-out door covers the WHOLE balance (sessions, Marketplace, gifts,
  and — since 2026-11-06 — GUEST LISTING SALES: someone off Lichen buys a
  shared listing by card, seller-accepted first, minted 1:1 as context
  'sale'; same float rule, same cash-out, same fintech flag),
  and the admin Payouts desk (/admin/supporters#payouts) marks dollars
  paid BY HAND with per-member year totals flagging $600+ 1099
  territory. ⚠ The fintech-attorney flag STANDS — manual founder-paid
  payouts are the lowest-transmission-risk shape, but the consult (money
  transmission / stored value / barter-exchange classification) is still
  hers to have before Connect automation or any volume. ⚠ The
  loaded-vs-earned accounting rule (a refund of a load ≠ income) is
  still undesigned — today's desk notes say HOW each payout was sent,
  not which Current it drew from; raise before 1099 season.
  **Her follow-up tax design, with one caution** (same day: "email folks
  income documentation when they take currentcy earned ON lichen and
  export it into dollars, as that's when the IRS cares… if it stays
  within the platform, it isn't income to declare"): documentation-at-
  export is the right PAPERWORK moment either way, and withdrawing
  LOADED dollars is not income at all (your own money back). But the
  "on-platform Current isn't income" half is a POSITION, not settled
  law — the IRS taxes organized barter-credit systems when credits are
  EARNED, not when cashed out (barter exchanges file 1099-B on the
  credit). Whether Current-cy reads as a barter exchange is exactly the
  fintech/tax-pro question. ⚠ Member-facing copy may say "cashing out
  may be taxable; here's your documentation" but must NEVER promise
  "Current kept on-platform isn't taxable" until Eva/the attorney sign
  off. Loaded-vs-earned Current also needs an accounting rule before
  payouts are labeled (a refund of a load ≠ income). **HELD 2026-10-29**:
  she repeated the framing while greenlighting cash-out ("knowing that if
  things keep flowing internally as current-cy, they're not taxable
  income") — the shipped copy stayed NEUTRAL per this flag ("stays in the
  Lichen economy", "tracked for tax reporting", "ask your tax person"),
  and she was told plainly why in the ship report.
  (3) **Gifts come FROM Current-cy** ("a gift can be made from current-cy"):
  the wallet's Send + a load-the-shortfall prompt replace the dollar-gift
  door once loads are live; ⚡ (the bolt icon) is Current-cy's $ sign.
  (4) **The three wells** — operations / community / concierge (+ general):
  recorded on every chip-designated donation (`donations.fund`), tallied
  in DonationsDesk; distribution stays MANUAL at the desk ("the algo sees
  fit, which will be manually for now").
- **Current-cy** = DB ledger + $1 peg, NO blockchain (settled 2026-07-18,
  re-settled 07-21; do not relitigate). Three channels: dollars IN (minting
  encodes value attribution), Current INSIDE (append-only ledger), dollars
  OUT at fixed $1 peg via Stripe Connect (phase 2). Taxed-at-receipt is
  settled with finality — never promise tax-free earnings.
- **The two economies** (endorsed pitch framing): "Current-cy moves value —
  above-board, bridging the world as it is. Offerings move love — freely
  given, building the world as it could be." Gift layer direction: counted
  hour-equal time-bank (never convertible — the firewall is load-bearing),
  attorney review before build. Skill/risk nuance lives in the bridge and
  in attribution, never as hour-weights.
- **The Two Maps** (keeper deck framing, founder 2026-07-21): Map One =
  actual contribution of every person/plant/animal/place to the ecosystem;
  Map Two = what the human economy priced it at. Care work ~$10T/yr priced
  at zero. Lichen's ledger + attribution = the first rigorous Map One;
  the divergence becomes computable.
- Full economic doctrine (time registers, allocation chains, entrusted
  offerings, hour-equality resolution): the `currentcy-architecture` memory
  file in the builder Claude's memory is the deep source.

### Mail hosting — cost picture (PENDING DECISION, founder 2026-11-14)
The founder asked what hosting mail ourselves would cost and how hard it is
to build. Rough estimates only, not quotes:
- **For the founder alone:** the machinery is a few dollars a month
  (inbound ~10¢ per 1,000 messages, ~5–20 GB of storage under $1/mo). But
  her inboxes carry THERAPY mail, and storing clinical email puts Lichen on
  the Supabase HIPAA upgrade + BAAs (~$900+/mo, honesty rule 6). Google
  Workspace is ~$7–14/user/mo and signs a BAA at no extra cost, so Google
  stays the mailbox for clinical mail.
- **At scale (e.g. 1,000 members, ~10 GB each):** infrastructure is
  ~$200–300/mo plus small send/receive fees, i.e. well under $1/member/mo.
  The real cost is PEOPLE: spam/virus filtering, sending reputation
  (deliverability), abuse handling, legal requests, retention, support.
- **Build tiers:** (1) receive forwarded mail on a sub-domain
  (in.lichen.health) into the Inbox, filed by person: days to a couple of
  weeks, cheap, no HIPAA change if clinical mail stays out. (2) personal
  "from" addresses: small, Resend already sends. (3) a full Gmail
  replacement (phone mail apps, search across years, attachments, spam,
  per-member domains): months plus ongoing operations. If members ever get
  Lichen addresses, PARTNER with an existing mailbox provider (a few
  dollars per user) and put Lichen's Inbox on top. Don't run our own mail
  server.
- **Recommendation on the table:** keep Google Workspace as the mailbox;
  connect every account to Lichen Mail (all four of hers connected 2026-11-14: connect@ and galyn@lichen.health, galyn@galynburke.com, galynburke@gmail.com);
  build tier 1 when she wants it; leave tiers 2–3 until members ask.
  Cancelling Workspace needs tier 1 + storage + an import of each account's
  history, AND the HIPAA upgrade for any clinical inbox. A founder money call.
- **Opening Mail to members + other providers** (founder 2026-11-14,
  agreed): today Mail is a private test (Google Testing mode, ≤100 named
  testers, weekly re-consent). Opening Gmail access to members needs
  Google verification PLUS a yearly third-party security audit (CASA) —
  can run into thousands a year, a founder money call. Provider order if
  members ask: MICROSOFT next (Graph API — similar build, ~1–2 weeks;
  lighter publisher verification, no mandatory paid audit; work/school
  tenants may need their IT admin's approval), then IMAP for iCloud/Yahoo/
  others only on real demand (no Apple API — app-specific passwords stored
  encrypted, a heavier security responsibility). @lichen.health addresses
  stay Google Workspace seats (~$7–14/user/mo); Lichen never mints
  addresses itself.

## The gift economy — doctrine (founder 2026-11-16, PENDING TAX COUNSEL)

**Gifts flow to need. Giving earns no claim on receiving.**

- **Why not a blockchain:** the founder's read (to confirm with counsel) is that trading inside Lichen — "apples for reiki," in Current-cy or not — is generally taxable barter, so a dollar-pegged chain buys nothing on taxes. A *true* gift (nothing expected back) generally isn't the receiver's income; that is the only real way around it, and it only holds if nothing comes back *because of* the giving.
- **Everything is recorded, whatever its manner:** gift, trade or dollars, with the value it carried — a private record of each person's part in rebalancing, never a balance owed and never shown to others (the no-counts doctrine holds). Long-term, Lichen tracks two numbers: what a thing was exchanged for today, and its true value in a fully reciprocal, inclusive economy (land, animals, plants, elements). Who sets "true value" is an open design conversation.
- **Asking:** you list a need and what you can offer for it (pay some, a trade, or nothing right now). The matcher decides whether you pay or trade as offered, or whether it reaches you as a gift — by NEED, never by past giving. The founder's own example: she gifts therapy, but as someone living on tech-career money and investments, clean food doesn't come to her as a gift; she buys it like anyone who can.
- **Beings and land are the exception that proves the rule.** For a person, giving earns no claim. For land, plants, animals and elements, value TAKEN without return IS the need. **The huachuma example:** a guide pays *x* for the cactus and charges participants *y* for the ceremony; the value of the huachuma's flesh, acting on the body to create the healing, is documented. The guides may donate to a huachuma foundation for advocacy and protection directly — and a donation to Lichen Health "for those in need" can run through the algorithm, which may find that huachuma has given the most and received the least in the reciprocal economy, and send it to restoration. This widens where donations go: the wells can serve beings, not only people. (Stewarded members already exist as ledger parties; a restoration well is not built yet.)
- **Honesty for decks and copy:** never promise that giving earns gifts; never promise tax treatment. Say "gifts flow to need."
- **Built 2026-11-16 (slice 1, moves no money):** a private value record on the wallet; needs carry "what I can offer for it" and an opt-in share with the matcher (stewards only); the routing desk matches entrusted gifts to shared needs and a steward offers each one. Not built: the true-value layer, the beings/restoration well, algorithmic (unattended) routing.
 - **A need is specific, and funding covers the gap** (founder 2026-11-16: "as specific as an organization's good (dynamite's DM plus vitamins) or service (body work with cherlynn)… the totality of her fee… or a portion based on how much you can afford"; "this makes gifting a way for people to get access to what they need from you, as well as a donation"). A need names its provider (on Lichen or off) and its price; the wells fund the whole fee when someone can't pay, or the part beyond what they can afford.
 - **Built 2026-11-16 (the true value layer + suggested routing, still moves no money):** each person can note what any exchange was TRULY worth beside what changed hands, and record value that never passed through Lichen (a being's medicine) — private, a record only. The routing desk now SUGGESTS who to fund next, ranked by need (can't pay → waited longest → received least lately; never by past giving), with the gap pre-filled; a steward approves, the member is belled, and a steward arranges the payment by hand. Beings named on records show as "owed restoration" (totals only). Still not built: unattended routing, money moving automatically from a well, who-else-sets-true-value.
 - **Where the money sits and who decides (founder 2026-11-16):** donations are held in **Relay** (Lichen's business bank). For now the founder approves EVERY deduction: the algorithm suggests (a daily bell to her), she approves on the routing desk, pays from Relay by hand, and marks it paid. Auto-deduction from Relay would need an API Relay doesn't publicly offer — revisit if Relay or an aggregator supports payment initiation. True value is the person's own word (honor system) with her review as the check, not a gate.
 - **Wisdom lineages are owed too (founder 2026-11-20):** "The value algorithm should take into account cultural/wisdom appropriation. People have made millions off of appropriating things like essential oils, reiki, etc, and there needs to be reparations or value attribution to the original wisdom holders… just like huachuma gets current-cy, the mexica should get value attribution." A lineage (the Mexica, a reiki lineage…) is a stewarded member like huachuma: offerings name what they're rooted in, true-value records can attribute value to it, and the routing desk shows it owed restoration. Her two calls: **Lichen holds a lineage's value IN TRUST** until the lineage's own recognized holders step in (Lichen never decides who speaks for a people), and **only platform stewards create lineages** — members nominate a lineage or a holder, and a nominated holder must accept. The Mexica lineage exists (held in trust). Built 2026-11-20; still moves no money.
 - **Tax note to keep straight (founder asked 2026-11-16):** gifted TIME or expertise is never deductible (the out-of-pocket costs of giving it may be); donated GOODS are, at the donor's own fair-market value, Goodwill-style. Same split the in-kind flow already says.

## Subsidy policy — state as of 2026-09-01

Live at lichen.health/subsidy-policy. **Eva (accountant, Eva 990 &
Associates) BLESSED the page** — in writing 2026-08-28 ("I read your HOW
SUBSIDIES WORK AT LICHEN and it looks good to me", with her plain
not-a-lawyer caveat) and as-is per founder 2026-09-09, advising the page
be LESS detailed — her written principle: the public page states the
principle, the individualized written commitment carries the
legally-operative detail (FMV + deduction-limit language). Trim pass
awaits the founder's go; ATTORNEY review still open, DRAFT banner stays
until it lands. Original state, **DRAFT pending Eva + attorney**:
purpose funds beside the general pool ("You choose the well — Lichen
chooses who drinks"), restrictions name open charitable classes never
persons, family/household rule is funding-SEGREGATION never denial
(negative-proof tranche accounting — prove whose money it wasn't, never
show whose it was). **Operating allocation finalized on the page 2026-09-09**
(founder's copy, applied to lichen-health/subsidy-policy.astro): designated
gifts carry 5% min / 15% max, the rate set ANNUALLY to actual trailing-
twelve-month operating costs; overage while young is covered by earned
revenue, unrestricted gifts, and the founder's unpaid time and personal
funds; UNRESTRICTED gifts carry no cap (may fund operations in full); the
page names what operations cost as of Sept 2026 (Vercel/Supabase/Figma/
Claude, legal, accounting, periodic engineering consultation; founder
unpaid). Assistants: say "5–15% on designated gifts, set annually to real
costs", never a fixed 95/5. ⚠ NONE of the mechanics are built; the gap must
never be described to third parties as closed. Six build decisions await the founder in the
"Filling the Well" artifact; the mechanics proposal lives on branch
claude/goofy-cori-eb2846 (PR #156, docs-only) — SUPERSEDED 2026-09-15 by
`docs/SUBSIDY_MECHANICS.md` on main (the build spec, written after the
family-rule simplification; reviewed by the builder session same day).
**V1 RESTRICTION SCOPE settled (founder 2026-09-15)**: restrictions are
structured — purpose (care | goods/services | unrestricted) plus
optionally WHICH PROVIDERS the fund buys through; never who receives.
Restricted funds sit until a qualifying request. Population/class
restrictions deferred until identity categories can carry them — donor
free text never defines a fund. Human intake check per Eva: a
provider-restricted gift (esp. DAF) is accepted only after confirming the
provider doesn't personally serve the donor.
**FAMILY RULE SIMPLIFIED (founder 2026-09-11, the Mark's-sister case).**
The segregation mechanics are RETIRED from the page: with one donor and
zero earned revenue (all alpha members use the platform free, by choice)
"funded from dollars given by unrelated donors" was a pool of zero, so
the tranche promise produced the very denial it was written to avoid.
Settled: it was OUR policy, not an IRS rule — the law has no bar on a
donor's relative (or a past donor) receiving a need-based subsidy; what
it polices is EARMARKING (a gift understood to be for a named person),
QUID PRO QUO (a gift replacing care the donor would otherwise pay for),
and INSIDER BENEFIT (a benefit to a disqualified person or their family
beyond what an unrelated applicant would get — siblings count as family
there, nieces/nephews do not, and it bites only if the donor is an
insider at all). Replacement copy for the "Donor Neutrality" section
(pending Eva's read, to be applied in lichen-health/subsidy-policy.astro):
"Being a donor, or being related to one, neither qualifies nor
disqualifies anyone. Subsidies are decided against our written criteria,
never by relationship." The pooled/untraceable paragraph above it stays
and does the legal work; the onboarding household-disclosure ask goes.
The criteria page EXISTS now — see the 2026-09-11 block below. ⚠ Suggested same pass: the bright
line about paying for "a specific person's care" should name "your own
care, or a specific person's" — it is now the only place quid-pro-quo
lives on the page. THE AUDIT DEFENSE IS THE FILE, NOT THE RATIO: one
record per subsidy decision (who, how much, why, how selected, any
relationship to officers or major contributors — written IN the file,
never around it), criteria dated before applications, the donor's
acknowledgment saying unrestricted/general fund, no conversation between
donor and Lichen about a relative's application, board recusal if the
donor ever sits. Founder's plan: a broad alpha client pool in Concierge
so any related applicant is one of many drawing on the same gift, plus a
few more dollars in before launch for optics — comfort measures, neither
legally required. Assistants: never tell a member a relative of a donor
can't receive a subsidy.
**THE CRITERIA PAGE IS PUBLISHED (2026-09-11)** — lichen.health/subsidy-criteria,
linked from the policy page three times (the donor paragraph's
"need-based criteria" anchor — founder's exact wording: "By default, your
gift joins the general subsidy fund, pooled with every other donation
allocated by Lichen alone against the need-based criteria within our Web
of Wellbeing assessment." — plus both "written criteria" phrases), with a
back button to the policy. It carries the assessment→formula story: WOW
assessment as front door, four financial numbers + household size are ALL
the formula reads, deterministic-not-AI stated plainly, FPL tier table
(≤150% pay 0 / 150–200% pay 25% / 200–250% pay 50% / 250–300% pay 75% /
>300% full price), margin adjustment (income−expenses < $200/mo moves one
tier toward more support, only ever in the member's favor), payment flows
through Lichen (practitioner paid in full, never told who's subsidized),
human steward look ONCE at enrollment recorded with reasons then automatic
per-session, exposure door funded in full outside the formula, caps
($150/session, $600/member/month, fund hard-stop), relationship-neutral
line (the simplified family rule), versioned-in-the-open promise.
⚠ Banner reads "Working draft · Numbers pending final approval" — the
percentages/caps are the PROPOSAL the founder has seen but not explicitly
blessed; the structure is presented as settled. FPL dollar figures are
deliberately NOT printed (the page defers to "the federal guidelines
published each year"), so no annual copy edit and no wrong-year number.
**FPL TIERS RETIRED SAME DAY (founder 2026-09-11, before ever taking
effect):** "I don't think we should use the standard poverty line
metrics" — an income line can't see a life. The page's "The tiers"
became **"The Criteria"**: whole-picture reading — what comes in AND HOW
(the work behind it), what goes out AND TOWARD WHAT (spending that
resources a life reads as need, not discretion; support given to others
counts), what's left, and **WHAT CARE COMES NEXT** — a subsidy is AIMED,
not just sized (founder's pair: a poorly-paid teacher funding a
niece/nephew's clean food gets naturopathic care; someone at the same
income dependent on alcohol/online gambling to avoid unresolved-PTSD
distress gets ADDICTION care — different interventions, nobody ranked).
The governing question: what most reduces depletion of collective
resources and most restores capacity for positive contribution. A HUMAN
STEWARD sets rate + aim at enrollment against the written criteria,
recorded with reasons; automatic per-session after. ⚠ The no-AI-ever
promise was SOFTENED (founder 2026-09-11 late pass): the page now says
"Whether AI reads your picture is up to you, but your story will never
be reviewed by an algorithm alone" — the founder wants the model to
read words and become a bigger part of subsidy decision-making over
time, with the human steward and the member's omit lever as the
standing guarantees. Never re-introduce "no model ever reads" claims.
**PER-SESSION CAP IS FMV, NOT A DOLLAR FIGURE (founder 2026-09-11, late
pass):** "$150/session" retired — the fund contributes up to the fair
market value of the session delivered, so practitioners can't game
pricing; a $300 five-hour session at or below FMV is subsidized in
full, an inflated price only ever up to FMV. Per-member cap RAISED to
$1,000/member/month, framed as a while-the-well-is-small number ("While
the platform is in its infancy…"); the fund hard-stop stands. This chimes with Eva's individualized-
commitment principle — FMV language was already hers. Build note:
session billing needs an FMV reference per service type, not a flat
cap constant. Caps
($150/session, $600/member/month, hard-stop) survive unchanged.
**NEW DOCTRINE — SMALL ON PURPOSE (founder, same message):** "we err on
the side of keeping the platform small and adequately supporting current
members before expanding the community... fewer people getting more
support and expand carefully" — stated on the page as its own section;
aligns with the alpha posture ("test this out with a small group and do
it right"). Growth conversations must honor it.
⚠ Build shape change: task "rate computation" is no longer an FPL
formula — it's steward-set rate + aim stored as versioned data at
enrollment; sessions bill against the stored rate.
**Subsidy build decisions (founder 2026-09-11, this session):** whole
payment runs through Lichen (member pays computed rate via Stripe, fund
covers the rest — what makes practitioner-blindness true); Mark's $10K =
program-restricted donation; operating share 5–15% per policy (the 09-11 "5%"
was superseded 2026-11-15 — Mark wrote that 5% was too low; his separate
$6,802 is retreat revenue, not this gift); practitioners accrue Current-cy and cash
out to dollars (mint→grant→burn), 1099 tracked per practitioner per year.
Guided WOW intake shipped at /concierge/intake (PR #157) — the front door
the policy names. Still to build: fund+policy tables, rate computation,
session billing.

## Fundraising strategy & pipeline

- **Founders Circle** (donor circle) = the keystone of the fundraising
  strategy per the founder's deck outline: "host operations and
  perks/benefits to donors circle." Page redesign v2 shipped ~2026-09-01
  (/founders-circle static page; copy drafts in ~/Downloads).
- **Pilot land partnership** = the other named next step ("research
  efficacy of the model"). Live prospect: **Four Winds Wholeness
  Sanctuary** — Andrea Pomarico is gathering a COALITION of nonprofits to
  steward the property. Canonical deck since 2026-09-01:
  **lichen.health/4winds** (stewardship-circle orientation — what Lichen
  is + its role; struck seats for healing/education/operations partners;
  NO financial content by design). It supersedes
  /weave/audacitylabs-4winds (308s there now); the old trifecta deck's
  gdoc mirror (Andrea + Steve Dobo) is historical. Old open items that
  still matter if that content returns anywhere: homestead date
  (1882/1888/1892), Steve's Audacity Lab corrections, AFMOCON number,
  Andrea's owner-financing terms. Framing: first property held in a
  purpose-formed land trust.
  ⚠ REBUILT AGAIN 2026-09-01 to Andrea's synopsis brief (her structure:
  Lichen-in-brief/fit, Galyn bio, who-it-assists, why-Four-Winds): leads
  with EQUINE-ASSISTED THERAPY for first responders/veterans ("8,700
  veterans in Castle Rock" — her figure) and AI SCHEDULING ("breathing
  time for the land, animals and practitioners"); the mycelium economy is
  DEFERRED by her explicit ask. Note: this reopens the healing seat the
  founder struck 2026-08-08; founder directed the change. THIRD PASS same
  day (founder's synthesis, the live version): the fungus-and-algae
  metaphor returns up front, the two platforms named plainly (Community /
  Concierge), the Galyn×Claude lean-build story, the flow-through business
  model (deep links: /business#philanthropic-model, /business#land-trust —
  ProjectPage slugifies section titles, no page change needed), and the
  land-trust ROLES: Andrea passes stewardship to the Place entity,
  Audacity Lab = education partner, Bree stewards the mustangs' Current-cy,
  open seats marked. Equine focus is rescued-and-gentled MUSTANGS; pilot focus widened
  2026-09-01 to include PLANT MEDICINE, stated as legal via Colorado's
  regulated Natural Medicine program (licensed facilitators, lawful
  settings — never a bare "it's legal").
  Pipeline facts from Andrea (2026-08-31): Steve's two teams committed to
  Four Winds as a permanent venue ("second Global Lab for nature-based
  experiential research"); Steve is introducing Lichen+Andrea to an
  international "Mycelium Network" group (his email — founder to read);
  Linda (Bree's volunteer) moved onsite, Bree to follow when Andrea
  leaves for Sedona; Andrea has asked Galyn for a candid
  commitment conversation (100% in / toe-in-water / stepping out).
- **Gaia, Inc.** — founding media partner framing ("New Earth Living
  Resonance Site"); Four Winds approved for Gaia's Partnership Program
  2026-06-12 (contact: Sierra Samuel). Separate retreat-property proposal
  brief awaits the founder's answers to five questions (gaia-retreat
  memory).
- **Hero's Journey Center × Mons Sana** — three-way sovereign-partnership
  deck exists (Jan 2026, pptx in Drive): veterans/first-responders trauma
  model, $6M–$13.3M blended capital need, client-to-donor pipeline. Status
  since January: unknown — ask the founder before reusing numbers.
- **Alpha cohort** = existing network invited as members who "translate
  into contributors to the commons."

## Deck & materials inventory

| Asset | Where | Notes |
|---|---|---|
| Founder's vision deck (14pp PDF) | `~/Desktop/Lichen Health — Deck.pdf` | UVA, per-entity AI, Shadow Clause; mockups are the per-entity-assistant spec |
| "Lichen Pitch Deck" outline | gdoc `1UHzP444yd8FLqpL7qcvJvQ7kee_jphUWRUTuP5KO-8I` | July 2026, 8 slides → merges into Gaia/Four Winds brief |
| "Lichen Weave" narrative | gdoc `1BDCkQSiz3HyWS1z3ZlfIkCEHDgcoCPXE3XMOTB-j4j8` | The general weave-deck script; data-ownership + economy slides |
| WeavePitch deck system | `lichen-health` repo (`WeavePitch.astro` + `EcosystemStack.astro`) | Same opening every deck (literal /about copy), `slot="weave"` for the partner half; alpha badges; struck-seat pattern; no financial claims without founder's explicit go-ahead |
| Four Winds circle deck (canonical) | lichen.health/4winds | Supersedes /weave/audacitylabs-4winds (308) — orientation for the steward coalition, no financials |
| Four Winds deck gdoc mirror | gdoc `1PL1p5lgKzu3TJRALG807qeni2hJmaXtjAVr1827lhBw` | Words-only mirror of /4winds for Andrea collab (2026-09-02, Andrea liked the deck; recreated same day for the role-bullet rewording — Drive connector can't edit doc bodies, only replace); founder shares; sync edits back to the page by hand. Note: founder's 09-02 trim cut the 8,700-veterans/breathing-time passage from the deck |
| HJC × Mons Sana deck | Drive pptx `1unYR0OP01yNbCkmwu729FPAzDuGxA5L3` | Jan 2026; verify currency before reuse |
| Figma pitch deck | Figma | Narratives: Founder Burnout, Platte County FD, "a member profile of her own" |
| Audited public narrative | lichen.health /about /care /business /platform /economy | Safe source for public claims |
| Subsidy policy | lichen.health/subsidy-policy | DRAFT banner until review lands |
| Privacy/AI 101 | lichen.health/privacy-and-ai | The deck's "dive deeper" link per the Weave script |

## Honesty rules for every deck (standing)

1. Claims about the platform come from the audited website or APP_OVERVIEW.md
   — alpha badges on, "what's built" never inflated. All five ecosystem
   cards read ALPHA as of 2026-09-01 (Business graduated from In
   Development on the strength of the donation/subsidy policy work) (the State-of-Platform
   slide framing: full backend-supported Community and Concierge v1; basic
   algorithm for the new economy; a container alpha users inform).
2. No financial figures without the founder's explicit go-ahead, per deck.
3. Policy commitments in flight (subsidy mechanics, gift layer, cash-out)
   are described as commitments, never as shipped.
4. Data stance: the commons owns aggregate; individuals control their data
   and every AI door (default-on, opt-out — the consent doctrine).
5. Deck + its shared gdoc mirror stay in sync by hand; edits verified live.

- **Guest checkout currency (2026-11-06):** buyers off Lichen pay card DOLLARS by default (minted 1:1 to the seller as Current-cy); a seller may mark a listing Current-cy only, which makes joining Lichen the guest's door to buy — a recruiting path, not a paywall.
6. **HIPAA (2026-11-12): Lichen is NOT a HIPAA platform yet — never say or imply it is.** Licensed providers keep clinical communication and records in their own HIPAA tool (their "clinical home"); Lichen points there. Becoming HIPAA-ready means Supabase Team ($599/mo) + its HIPAA add-on (unpublished; ~$350/mo cited by third parties) + BAAs with every vendor touching PHI (Supabase, the mail provider, Anthropic) — roughly $900+/mo, deferred until revenue or Concierge clients justify it. The founder's own private practice is cash-pay + superbills (no electronic insurance transactions), so it's likely not a HIPAA covered entity — to be confirmed with a healthcare attorney, along with Lichen's own status once Concierge subsidies flow. State law (CA CMIA, WA My Health My Data Act) applies regardless. **UPDATE same day — LICHEN'S EIN IS ON THE MEDI-CAL CONTRACTS** (Daniela bills under it; she runs everything in SimplePractice, nothing touches the platform): that very likely makes Lichen the ORGANIZATION a HIPAA covered entity now, whatever the platform holds. Honest wording from here: "Lichen's platform doesn't hold clinical records; Lichen's clinical program runs on a HIPAA-compliant system" — never a bare "Lichen isn't HIPAA". Plan (attorney to confirm): (1) a written HYBRID-ENTITY designation — the clinical program is the covered component, the platform/community/marketplace sit outside it with a real firewall; (2) a privacy+security officer (Galyn for now), risk assessment, policies, Notice of Privacy Practices, breach plan; (3) SimplePractice BAA in LICHEN's name; Google Workspace HIPAA BAA accepted (free, Admin console) if Medi-Cal remittances land in any lichen.health inbox — and keep that mail away from Claude's connectors; (4) covered providers keep scheduling, treatment planning, billing and notes OFF the platform; (5) Daniela's own entity + EIN + Medi-Cal enrollment as a PLANNED transition, never abrupt (re-enrollment takes months; no gap in client care). Attorney questions: covered-entity status + hybrid fit; Daniela's transition order; whether a covered provider on a client's Lichen care team (non-clinical presence only) is fine; whether provider-submitted "covered elsewhere" subsidy asks are a permitted payment disclosure; and Medi-Cal supplementation — topping up a COVERED service is likely barred, so subsidies only ever fund what Medi-Cal doesn't cover (private/out-of-network gaps are different: a client at 70% OON coverage who could manage at 90% may apply for the gap).

- **Ivy Pay vs Stripe (2026-11-12):** the founder's practice keeps Ivy Pay for card processing (flat 2.75%, deposits straight to her bank) — Stripe would be 2.9%+30¢ ($4.65 vs $4.13 on $150; Stripe ACH 0.8% capped $5 is cheaper for bank payers). Lichen does the bookkeeping + superbills on top. Running her practice THROUGH the nonprofit was advised against (founder = disqualified person, private-inurement/excess-benefit risk); she stays a sole proprietor/PLLC using Lichen at arm's length like any provider. Current-cy session income is NOT tax-free — barter/community-currency income is income at fair value when received; Lichen may have barter-exchange (1099-B) reporting questions — both for tax counsel.


## Founder reimbursement, 2026-11-15
Business expenses paid personally since the July payback (audit sheet in the
founder's Lichen Drive, "Business expenses to reimburse — since July 13,
2026"): **$1,794.77** (+ WP Engine's 9/26 renewal, amount TBD). Funded as
**$1,500.00 = 15% operating share of Mark's $10K DAF grant (held in Relay)** + **$294.77 from
the $6,802 retreat revenue** (WP Engine also from revenue). If the 6/19
Claude charge proves already reimbursed in June: $1,685.57 → $185.57 from
revenue. Paid out via Relay.
