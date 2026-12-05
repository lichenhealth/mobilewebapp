// THE PARITY LADDER, RUNG 1 — private writes (founder 2026-11-08: "Complete
// parity for what can be built via the assistant or the admin side for all
// features and locations on lichen.health"). Each tool writes the SAME rows
// the manual screen writes (the shared-state rule), only the sender's own,
// and resolves every target by EXACT name against a server-side candidate
// set (the no-invented-targets rule). Nothing here reaches another person or
// moves money — those are rungs 2 and 3. Every tool also bows to its
// section's AI switch (`offSections`), checked before any read or write.

type SbFn = (path: string, init?: RequestInit) => Promise<Response>;

/** Share a task with people by name (2026-11-27). The reminder_recipient_added
 *  trigger bells each newly added person; RLS + set_task_item_done already let
 *  anyone on the task tick its items. Names resolve through findMember — a
 *  near-miss spelling is reported so the model says the real name back. */
export async function shareReminderByName(sb: SbFn, me: string, reminderId: string, names: string[]): Promise<{ added: string[]; notes: string[] }> {
  const added: string[] = []; const notes: string[] = [];
  for (const raw of names.map((x) => String(x).trim()).filter(Boolean).slice(0, 12)) {
    const found = await findMember(sb, me, raw);
    if (found.kind === 'several') { notes.push(`"${raw}" could be ${found.candidates.map((c) => c.name).join(' or ')} — ask which`); continue; }
    if (found.kind === 'none') { notes.push(`no Lichen member matches "${raw}" (offer to invite them to Lichen)`); continue; }
    const res = await sb('reminder_recipients', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ reminder_id: reminderId, recipient_type: 'profile', recipient_id: found.member.id }) });
    if (!res.ok) { notes.push(`couldn't share with ${found.member.name}`); continue; }
    added.push(found.member.name + (found.exact ? '' : ` (read "${raw}" as ${found.member.name})`));
  }
  return { added, notes };
}
type Out = { ok: boolean; change?: string; error?: string; [k: string]: unknown };

import { findMember } from './findMember.ts';
import { occursOn, type Recurrence } from './recurrence.ts';
import { parseTravelQuery, isRouteQuery, matchesTravel, describeTravelQuery, postTravelKind } from './travelRoute.ts';
import { myFolders, resolveMyFolder, type MyFolder } from './driveFolders.ts';

export const LIFE_TOOLS = [
  {
    name: 'undo_ai_changes',
    description: 'UNDO — like Ctrl+Z for anything you (the AI) changed for them in the last 30 days: calendar items, session types, hours, tasks, budget lines, folders, docs, contacts, guest lists, drafts, posts, events, coupons, care entries and more. A "step" is everything one of your replies changed. action list = your recent changes, newest first (step 1 = the most recent). action undo = put back the most recent `steps` (1–3) not yet undone, or one specific `step` from the list. Use it whenever they say "undo that", "go back", "put it back how it was", "go back two changes". Their public page has its own history (list_space_page_versions / the page builder) — use those for page wording. Say plainly what you put back.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'undo'] },
        steps: { type: 'number', description: 'undo only: how many recent steps to put back, 1–3 (default 1).' },
        step: { type: 'number', description: 'undo only: one specific step number from the list instead.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'my_lists',
    description: 'Read their own lists before changing one: which = tasks (open to-dos and upcoming reminders), budget (their budget lines), folders (their Drive folders), rsvps (events they are invited to or going to, upcoming). Use the exact names it returns.',
    input_schema: { type: 'object', properties: { which: { type: 'string', enum: ['tasks', 'budget', 'folders', 'rsvps'] } }, required: ['which'] },
  },
  {
    name: 'change_task',
    description: 'Change one of THEIR OWN tasks/reminders/to-dos by its exact title (from my_lists tasks): mark it done (or not done), rename it, move its date or time, or delete it — work its CHECKLIST: add_items, remove_items (exact item texts), check_items / uncheck_items (exact item texts) — and SHARE it: share_with / unshare people by name, so they can tick items off together (a checklist is shareable like a Drive file; you CAN do this). To ADD a task use add_task (which can carry a checklist from the start).',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        done: { type: 'boolean', description: 'true = done (today\'s occurrence for a reminder), false = reopen.' },
        new_title: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD — reminders only.' },
        time_min: { type: 'integer', description: 'Minutes after midnight; -1 makes it untimed. Reminders only.' },
        delete: { type: 'boolean' },
        add_items: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, group: { type: 'string' } }, required: ['text'] }, description: 'Checklist items to add (optional group heading).' },
        remove_items: { type: 'array', items: { type: 'string' }, description: 'Exact texts of checklist items to remove.' },
        check_items: { type: 'array', items: { type: 'string' }, description: 'Exact texts of checklist items to tick off.' },
        uncheck_items: { type: 'array', items: { type: 'string' }, description: 'Exact texts of checklist items to untick.' },
        share_with: { type: 'array', items: { type: 'string' }, description: 'People to SHARE the task/checklist with, by name as the member said it ("Gabe Miltner"). They get a bell, it shows on their calendar, and they can check items off too. Only when the member asked to share it.' },
        unshare: { type: 'array', items: { type: 'string' }, description: 'Names of people to take off the task.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'budget_line',
    description: 'Add or remove a line on their private Budget (Current-cy page — planning only, no money ever moves). add: label + amount + bucket (expense, income, gift = offered freely, need = something they cannot fund) + cadence (once, monthly, yearly; once may carry a date). remove: by exact label from my_lists budget. log: record what happened against a monthly line — kind=met when the network covered it (a gift, trade, loan or Current-cy; amount = what it would have cost at the store where they shop, their number or a fair guess you SAY out loud) or kind=spent when they bought it; label = the line (exact, from my_lists budget, e.g. Groceries; empty = not on a line), what = the thing ("Apples from June"). "June gave me a bag of apples" -> log met gift on Groceries. The money it frees shows on their Budget as Met by the network. standing: something that KEEPS coming ("June brings us a produce box every week until February") — label = the line, what, manner, amount = each delivery at the store price, repeat = weekly|biweekly|monthly, date = the first one (default today), until = last date or empty, from = who; every delivery then counts as met in its month. stop: end a standing one by its what (from my_lists budget) as of today.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'remove', 'log', 'standing', 'stop'] },
        repeat: { type: 'string', enum: ['weekly', 'biweekly', 'monthly'], description: 'standing only.' },
        until: { type: 'string', description: 'standing only: YYYY-MM-DD of the last delivery, or empty for no end yet.' },
        from: { type: 'string', description: 'standing only: who it comes from, in their words.' },
        kind: { type: 'string', enum: ['met', 'spent'], description: 'log only.' },
        manner: { type: 'string', enum: ['gift', 'trade', 'lend', 'currentcy', 'other'], description: 'log + met only: how the network covered it.' },
        what: { type: 'string', description: 'log only: what it was, in their words.' },
        label: { type: 'string' },
        amount: { type: 'number', description: 'In Current/dollars, e.g. 120.5. 0 is fine for gift or need.' },
        bucket: { type: 'string', enum: ['expense', 'income', 'gift', 'need'] },
        cadence: { type: 'string', enum: ['once', 'monthly', 'yearly'] },
        date: { type: 'string', description: 'YYYY-MM-DD, one-time lines only.' },
      },
      required: ['action', 'label'],
    },
  },
  {
    // LINKED BANKS & CARDS (founder 2026-12-05) — read-only, through Plaid.
    name: 'my_bank',
    description: 'Read their LINKED bank and credit-card accounts (Exchange page → Where your money lives; linked through Plaid, read-only). Returns each account\'s balance (credit cards: what they owe) and their transactions from the last N days (default 30): date, merchant, amount (positive = money out, negative = money in), Plaid category. Card bills and moves between their own accounts are transfers, not spending. Use it to answer "what did I spend on groceries", "how much is in checking", or to help them budget. You can\'t move money or link a bank — linking is their tap on Plaid\'s own screen.',
    input_schema: { type: 'object', properties: { days: { type: 'number', description: '1–365, default 30.' }, words: { type: 'string', description: 'Optional: only transactions whose merchant/name contains these words.' } } },
  },
  {
    // DELIVERIES ALONG ROUTES (founder 2026-12-05, "DoorDash, but for everything").
    name: 'deliveries',
    description: 'Deliveries on Lichen: something carried town to town by a member already heading that way, paid in Current-cy by the requester\'s own tap when it arrives. list: their requests (and offers waiting), what they\'re carrying, and open requests that fit THEIR travel posts\' routes. ask: post a request — what, from (a town), to (a town), by (YYYY-MM-DD, optional), pay (Current-cy, optional), note; towns only, never a street address. Choosing a carrier, offering to carry and paying stay their taps on the Exchange page (#deliveries) — hand them that door.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'ask'] },
        what: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' },
        by: { type: 'string' }, pay: { type: 'number' }, note: { type: 'string' },
      },
      required: ['action'],
    },
  },
  {
    // SUBSCRIPTIONS (founder 2026-11-24: "manage subscriptions better… a lot
    // of wasted money with auto renews"). Each is an expense line on their
    // Budget that also knows when it renews and where to manage it; a bell
    // rings 3 days before each renewal.
    name: 'subscriptions',
    description: 'Their paid SUBSCRIPTIONS, kept as monthly/yearly expense lines on their private Budget (Current-cy page) that also know the next renewal date and where to manage or cancel — Lichen bells them 3 days before each renewal. list: what they have, the monthly total, what renews in the next 30 days. add: service (the name), amount (the price per renewal, in dollars), cadence (monthly|yearly), renews_on (YYYY-MM-DD, the NEXT charge date — from the latest receipt plus one period), manage_url (an https link from the receipt, or leave empty and Lichen fills Apple\'s or Google Play\'s own page when billed_via says Apple / Google Play), billed_via (who charges them: "Apple", "Google Play", "PayPal", the card, or the inbox it bills). A same-named subscription is updated, never doubled. update: by service, any of those fields. cancelled: by service — removes the line once THEY say they cancelled (offer a watch_for mail watch on that sender\'s receipts so you notice if it charges again). TO AUDIT: search every inbox with my_mail for receipts and renewals from the last ~13 months (e.g. "subscription OR renews OR renewal OR receipt OR \'your plan\' newer_than:400d", plus from:no_reply@email.apple.com for App Store), read_mail when the price or date isn\'t in the preview, then add each real recurring charge — never a one-time purchase, never invented numbers; say which you couldn\'t price. You can\'t cancel for them (their login); give the manage link and offer to draft a cancellation email when a company takes those.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'update', 'cancelled'] },
        service: { type: 'string' },
        amount: { type: 'number' },
        cadence: { type: 'string', enum: ['monthly', 'yearly'] },
        renews_on: { type: 'string', description: 'YYYY-MM-DD' },
        manage_url: { type: 'string' },
        billed_via: { type: 'string' },
      },
      required: ['action'],
    },
  },
  {
    name: 'coupons',
    description: 'Their saved COUPONS (Current-cy page → Coupons): store, the deal, the code, minimum spend, expiry, where it works, the fine print. Lichen bells 3 days before one expires and deletes it once it has. list: everything saved, soonest to expire first. add: from a coupon photo they shared in THIS message (read it yourself — copy the code character for character and say so when a character is unclear) or from their words; merchant + offer required; expires_on YYYY-MM-DD (a two-digit year 12/31/26 means 2026). A photo shared here is not kept with the coupon — say they can snap it on the Coupons card to keep the picture. update: by merchant (add offer words when they hold several from one store). remove: once they used it or no longer want it. WHEN THEY MENTION SHOPPING, ordering from or visiting a store, check list first and tell them about any coupon for that store (code, minimum, expiry) — that is the point of keeping them.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'update', 'remove'] },
        merchant: { type: 'string' },
        offer: { type: 'string', description: 'The deal in a short line; on update/remove, words from it pick between several coupons from one store.' },
        code: { type: 'string' },
        min_spend: { type: 'number', description: 'Minimum purchase in dollars.' },
        expires_on: { type: 'string', description: 'YYYY-MM-DD' },
        where_valid: { type: 'string', enum: ['online', 'in_store', 'both'] },
        url: { type: 'string', description: 'https link to use it at.' },
        category: { type: 'string' },
        terms: { type: 'string', description: 'The fine print, condensed.' },
      },
      required: ['action'],
    },
  },
  {
    // WANTS (founder 2026-12-05, docs/WANTS_AND_REWARDS.md: "I want to go on
    // a trip to Hawaii, you can put in the max budget for hotel and airfare").
    name: 'wants',
    description: 'What they are SAVING UP FOR — budget lines for something not yet affordable (Exchange → Budget → Saving up for), each with ceilings and watched by their AI Partner by default (a standing watch rings when a stay, ride, trade or gift could bring it under the ceilings; Lichen Mail also reads promotions against it). Never spent from; nothing books or pays. list: each want with its ceilings, window and whether it is watched. add: label ("Trip to Hawaii") + parts [{label, amount (dollars, the most they\'d pay), per: total|night}] OR total (one ceiling); nights_min/nights_max; window_start/window_end (YYYY-MM-DD — a flexible window, or the exact dates); from (home airport or town) and to; watch (default true). "I want to go to Hawaii, max $700 airfare and $180 a night for 5–7 nights in Feb–Apr" -> add with two parts. Use only numbers they said; ask for a ceiling if they gave none. update: by exact label — any field (parts replace the old parts). remove: by exact label. watch: by label + on true/false.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'update', 'remove', 'watch'] },
        label: { type: 'string' },
        new_label: { type: 'string' },
        parts: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, amount: { type: 'number' }, per: { type: 'string', enum: ['total', 'night'] } }, required: ['label', 'amount'] } },
        total: { type: 'number', description: 'One ceiling in dollars, when there are no parts.' },
        nights_min: { type: 'number' }, nights_max: { type: 'number' },
        window_start: { type: 'string' }, window_end: { type: 'string' },
        from: { type: 'string' }, to: { type: 'string' },
        on: { type: 'boolean', description: 'watch only.' },
      },
      required: ['action'],
    },
  },
  {
    // THE TAX PICTURE (founder 2026-12-05: "a CPA section that reads all the
    // information in exchange and gives people feedback… disclaimered rough
    // estimates"). Read-only; one SQL source with the Exchange card.
    name: 'my_tax_picture',
    description: 'A ROUGH tax picture of one year from what passed through Lichen (Exchange → Taxes): every completed exchange, paid session, listing sold, gifted stay, donation and in-kind gift to Lichen, delivery carried, Current-cy sent/received, need funded, loads and cash-outs — each sorted into might_be_income / might_be_deductible / worth_asking / usually_neither with a plain-word note. Use it whenever they ask about taxes, write-offs, deductions, a 1099, or "what do I owe". You are NOT an accountant and must say so once: general US federal rules of thumb only, their situation and state can change the answer, check with a tax professional before filing. Give feedback like a careful friend who knows the basics: what looks like income and roughly how much, what looks deductible (and that most deductions only help if they itemize), what to keep receipts for, what to ask their tax person, and what Lichen can\'t see (outside income, other expenses). Never state what they owe, never promise a deduction, never name a tax rate as theirs. Gift rules to explain when they come up: a gift straight to a person is never deductible, even when offered to a group like veterans or first responders — giving it to Lichen to route can be; donated goods may be deductible at fair market value, time and services are not; giving the use of a home or space generally is not; trades are generally taxable for both people at fair value.',
    input_schema: {
      type: 'object',
      properties: { year: { type: 'number', description: 'Defaults to this year.' } },
    },
  },
  {
    // REWARDS & POINTS (founder 2026-12-05, same spec).
    name: 'rewards',
    description: 'Their REWARDS programs (Exchange → Rewards & points): airline miles, hotel/card points, cash back, status. Lichen bells 30 and 7 days before points expire. list: each program with balance, as-of date, expiry and status. add: program ("United MileagePlus") + kind (miles|points|cashback|status) + balance + as_of (YYYY-MM-DD the balance was true; default today) + expires_on + last4 (ONLY the last 4 characters of the member number — never store the whole number, never a password) + status_level + url (the program\'s https site); from a statement email you read, a photo they shared, or their words — numbers never invented. A same-named program is updated, never doubled. update: by program — any field. remove: by program. When points are close to expiring, tell them the simplest way to keep them (usually any earning or spending activity — check the program\'s own site). When they plan a trip or a want, mention points that could cover part of it.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'update', 'remove'] },
        program: { type: 'string' },
        kind: { type: 'string', enum: ['miles', 'points', 'cashback', 'status'] },
        balance: { type: 'number' },
        as_of: { type: 'string' },
        expires_on: { type: 'string' },
        last4: { type: 'string' },
        status_level: { type: 'string' },
        url: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['action'],
    },
  },
  {
    name: 'drive_folder',
    description: 'Their private Drive folders, which NEST (a folder can sit inside another, like Google Drive). Name a folder by its name, or by its path ("Photos / Lisa\'s Farm") when names repeat. create (name; inside = an existing folder to put it in), rename (new_name), move (folder into another folder named by into, or into "" for the top of Drive), add a post (by its exact title — one of their own posts, a post they saved, or the post shared into this conversation), or remove a post, or add/remove an uploaded Drive FILE (a photo, video, audio, PDF or Word file they uploaded or imported) named by file_title. Folders hold posts and files by reference — to put a document, spreadsheet or presentation in a folder use drive_doc op add_to_folder. my_lists folders shows each folder with its path.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'rename', 'move', 'add', 'remove'] },
        folder: { type: 'string', description: 'The folder — its name, or its path when names repeat ("Photos / Lisa\'s Farm"), from my_lists folders. When creating, the new folder\'s name.' },
        inside: { type: 'string', description: 'create only: the folder (name or path) to make it inside.' },
        into: { type: 'string', description: 'move only: the folder (name or path) to move it into; empty = the top of Drive.' },
        new_name: { type: 'string', description: 'rename only: the new name.' },
        post_title: { type: 'string' },
        file_title: { type: 'string', description: 'add/remove only: the exact title of one of their own uploaded Drive files (instead of post_title). Only the name is read, never the contents.' },
      },
      required: ['action', 'folder'],
    },
  },
  {
    name: 'save_or_hide_post',
    description: 'Save a post to their Drive, unsave it, or hide it from their feeds — the post named by its exact title (a post they can see that is public on Lichen, one of their own, or the one shared into this conversation).',
    input_schema: {
      type: 'object',
      properties: { post_title: { type: 'string' }, action: { type: 'string', enum: ['save', 'unsave', 'hide'] } },
      required: ['post_title', 'action'],
    },
  },
  {
    name: 'my_shelf',
    description: 'Their private Library shelf (Want to · In progress · Finished — only they ever see it). action list = what is on it, newest first; set = put a Library piece on it in a state, by its exact title; remove = take it off. A piece is a post in the Library section they can see.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'set', 'remove'] },
        post_title: { type: 'string', description: 'set/remove: the piece\'s exact title.' },
        status: { type: 'string', enum: ['want', 'reading', 'done'], description: 'set: want = Want to, reading = In progress, done = Finished.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'find_travel',
    description: 'Look for open rides, flights and stays on Lichen — route-aware, like BlaBlaCar. query is their own words ("ride to Santa Fe", "from Denver to Taos", "stay in Taos", "Denver → Santa Fe"); optional date (YYYY-MM-DD) keeps offers available that day. Reads public travel posts (offers and asks — an ask is someone headed there), never their own. Returns each match with who, the route, dates, manner/price and a door. Nothing is booked — offer to message the person or open the post; if nothing matches, offer to draft a "headed there" ask with draft_post (areas travel) so matching offers bell them. GIFTED NIGHTS: some hosts give unbooked nights to identities (veterans, first responders…) or anyone in need — a stay the member qualifies for (by THEIR OWN identities) comes back marked "GIFTED NIGHTS — free for them", with the window and limit; gifted_for_me=true keeps only those (query may then be just a place, or "anywhere"). Gifted nights wait for the host\'s yes unless the host turned on instant booking (the match says which) — never call them booked before; they ask or book on the stay\'s own page.',
    input_schema: { type: 'object', properties: { query: { type: 'string' }, date: { type: 'string' }, gifted_for_me: { type: 'boolean' } }, required: ['query'] },
  },
  {
    name: 'find_art',
    description: 'Look through the Art room for pieces members made — images, sound, words, crafts. query is their own words (a medium, a subject, a maker\'s name; may be empty to browse the newest); available=true keeps only pieces offered in an exchange manner (for sale, trade, gift, lend…); commissions=true keeps only makers open to commissions. Reads public art posts, never their own. Returns each match with title, maker, medium/size/year, manner/price, whether the maker takes commissions, and a door. Nothing is bought — offer to open the piece (its exchange door) or message the maker.',
    input_schema: { type: 'object', properties: { query: { type: 'string' }, available: { type: 'boolean' }, commissions: { type: 'boolean' } } },
  },
  {
    name: 'find_food',
    description: 'Look through the Food room — recipes members shared and food someone is sharing now (a harvest, a meal, surplus). query is their own words (an ingredient, a dish, a grower\'s name; may be empty for the newest); recipes=true keeps only recipes with an ingredients list (an ingredient word also matches the ingredients); to_share=true keeps only food offered in an exchange manner (gift, trade, sale…) whose pick-up-by date hasn\'t passed. Reads public food posts, never their own. Returns each match with title, who, serves/time, ingredients for recipes, manner/price + pick-up-by for food to share, and a door. Nothing is taken — offer to open it (a recipe page has Add to a shopping list; shared food has its exchange door) or message the cook; or build the shopping list yourself with add_task items.',
    input_schema: { type: 'object', properties: { query: { type: 'string' }, recipes: { type: 'boolean' }, to_share: { type: 'boolean' } } },
  },
  {
    // THE PANTRY (founder 2026-12-05: "recipes that use what they have in the
    // fridge based on when they got it… the budgeting piece"). The member's
    // OWN pantry_items + food_receipts — the same rows Food → My pantry shows.
    name: 'pantry',
    description: 'Their own pantry/fridge (Food → My pantry): what they have and WHEN they got it, plus this month\'s grocery spend against their grocery budget. action=list returns every open item oldest first with its age and "good until" date (cook from the oldest first; say which items are near or past their date). action=add puts items in — from their words, or a photo of their fridge/groceries/receipt they shared in this message (read it yourself; one item per thing; category one of produce|dairy|meat|seafood|bakery|pantry|frozen|drinks|household|other; got_on YYYY-MM-DD if they said when, else today; use_by only if known — otherwise it\'s guessed from the category). action=used marks items used up by name (when they say they finished or cooked with something); action=remove takes out items added by mistake. action=grocery_month reads this month\'s receipts total vs their monthly "Groceries" budget line (in Exchange). action=set_grocery_budget sets that monthly amount (budget_usd). When building a shopping list from a recipe, check list first and leave off what they already have (say so). A receipt is best snapped in Food → My pantry (that also records the spend); a receipt photo shared here can be added as items, but only the pantry screen records the spend.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'used', 'remove', 'grocery_month', 'set_grocery_budget'] },
        items: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, qty: { type: 'string' }, category: { type: 'string' }, got_on: { type: 'string' }, use_by: { type: 'string' } }, required: ['name'] } },
        names: { type: 'array', items: { type: 'string' }, description: 'For used/remove: item names as they appear in the pantry.' },
        budget_usd: { type: 'number' },
      },
      required: ['action'],
    },
  },
  {
    name: 'find_work',
    description: 'Look through the Work room — help wanted and help offered (hourly jobs, projects, ongoing roles, apprenticeships, volunteering). query is their own words (a skill, a kind of work, a place, a person\'s name; may be empty for the newest); wanted=true keeps only help wanted (posts In search of help), offering=true keeps only people/places offering their work; kind = hourly|project|ongoing|apprenticeship|volunteer; remote=true keeps work that can be done remotely; pay = gift|salary|hourly|trade keeps work paid that way (Gifted = offered freely, e.g. free piano lessons). Reads public work posts, never their own. Returns each match with title, who, kind, where, when, skills, manner/pay and a door. Nothing is applied for — offer to open the post (its I can help / Ask about it door opens a chat) or draft a message; if nothing matches, offer to draft a help-wanted or offering post with draft_post (areas work).',
    input_schema: { type: 'object', properties: { query: { type: 'string' }, wanted: { type: 'boolean' }, offering: { type: 'boolean' }, kind: { type: 'string', enum: ['hourly', 'project', 'ongoing', 'apprenticeship', 'volunteer'] }, remote: { type: 'boolean' }, pay: { type: 'string', enum: ['gift', 'salary', 'hourly', 'trade'] } } },
  },
  {
    name: 'rsvp',
    description: 'RSVP for them to an event by its exact title: going, maybe, can\'t (declined), or remove their RSVP. Only events they were invited to or that are open to everyone on Lichen. Hosts see the change.',
    input_schema: {
      type: 'object',
      properties: { event_title: { type: 'string' }, status: { type: 'string', enum: ['going', 'maybe', 'declined', 'remove'] } },
      required: ['event_title', 'status'],
    },
  },
  {
    // PER-KIND NOTIFICATION SETTINGS (founder 2026-12-01: "so I can say things
    // like 'turn off email notifications for calendar invite acceptances'").
    // Writes the SAME notification_prefs rows Profile → Notifications reads.
    name: 'notification_settings',
    description: 'Read or change WHERE each kind of notification reaches them: in app (the bell), email, and phone (lock-screen push). action=read lists every kind with its current switches. action=set flips the named channel(s) for the named kind(s) — kinds are these keys: messages (direct messages & conversations) · event_invites (event & calendar invitations, co-host) · event_rsvps (RSVPs to THEIR events — people accepting, declining or saying maybe to their invitations, i.e. "calendar invite acceptances") · event_requests (people asking to come to their events) · event_updates (host messages, time polls) · event_reminders · reminders (their own & shared reminders) · bookings · resource_bookings (bookable areas & things) · shared (tasks/plans/docs/posts shared with them) · doc_comments · trades (marketplace trades & orders) · currentcy (Current-cy received) · budget (budget pacing) · giving (gifts & needs) · brain (Brain watches, errands, wish-list hits) · space_invites · space_updates (membership updates) · steward_desk (join requests for spaces they steward) · lichen_invites (their Lichen invitations, contacts joining) · connections · care (care team) · membership (membership & renewals) · suggestions (category/identity/lineage/library suggestions) · other — or "all". Only change the channels they named; leave the rest. action=reset puts every kind back to following their overall choice. overall = off | in_app | both sets the overall default (both = in app + email) — only when they ask about notifications as a whole.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['read', 'set', 'reset'] },
        kinds: { type: 'array', items: { type: 'string' }, description: 'Kind keys from the list, or ["all"]' },
        in_app: { type: 'boolean' },
        email: { type: 'boolean' },
        phone: { type: 'boolean' },
        overall: { type: 'string', enum: ['off', 'in_app', 'both'] },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_candle',
    description: 'Light or snuff their presence candle (whether they show as present to their network). lit=true lights it for `hours` (default 4); lit=false snuffs it.',
    input_schema: { type: 'object', properties: { lit: { type: 'boolean' }, hours: { type: 'number' } }, required: ['lit'] },
  },
  {
    name: 'my_event',
    description: 'Look up one of their events — one they host, co-host, or are invited to/attending — and get what they need to act: when (with time zone), where, the event\'s OWN Zoom join link (only to hosts and invitees), the friendly event address, whether a shareable link exists and who it lets in, and (hosts only) the guest list with each person\'s status and whether they opened their invitation. Leave event_title empty for their soonest upcoming event (today first). Hosts may also act: make_link=true creates the shareable link if it is missing (it is how off-Lichen guests open the friendly address); link_access = anyone | invited (others may ask) | invited_only (ONLY the people they invited — everyone else is told it is not for them, no asking) | members | circles (with link_circles = the exact names of their own communities/groups) changes who that link lets in — ONLY when they explicitly asked to change who gets in (never widen it on your own; "fix it" means create a missing link, not open it to anyone); zoom_room=true gives the event its own Zoom room when it has none (Lichen\'s Zoom serves only some hosts — a refusal is a capacity limit, say so plainly). Use this whenever they ask for their Zoom link, "the link", how a guest gets in, or who has replied — never send them hunting on the event page.',
    input_schema: {
      type: 'object',
      properties: {
        event_title: { type: 'string', description: 'Exact title, or empty for the soonest upcoming event' },
        make_link: { type: 'boolean' },
        link_access: { type: 'string', enum: ['anyone', 'invited', 'invited_only', 'members', 'circles'] },
        link_circles: { type: 'array', items: { type: 'string' }, description: 'With link_access=circles: the exact names of communities/groups they belong to' },
        zoom_room: { type: 'boolean' },
      },
    },
  },
  {
    name: 'add_calendar_event',
    description: 'Put an event on their OWN Lichen calendar (private to them until they invite people) — a dog\'s vet visit, a dinner, a shift. title + date (YYYY-MM-DD); start_min/end_min = minutes since midnight in their time zone, or all_day=true. location and description only as they said them. A REPEATING event is ONE event with repeat (never one event per date): repeat.freq daily|weekly|monthly|yearly, interval (every N), weekdays for weekly (0=Mon … 6=Sun, several allowed; default the date\'s weekday), monthly_by date|weekday, and an end — until (YYYY-MM-DD), count, or neither for forever. Then invite_to_event can invite people, and my_event (make_link) can make an invite link. Hands a door to the event.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' }, date: { type: 'string' }, end_date: { type: 'string' },
        start_min: { type: 'number' }, end_min: { type: 'number' }, all_day: { type: 'boolean' },
        location: { type: 'string' }, description: { type: 'string' },
        repeat: {
          type: 'object',
          properties: {
            freq: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'yearly'] },
            interval: { type: 'number' },
            weekdays: { type: 'array', items: { type: 'number' } },
            monthly_by: { type: 'string', enum: ['date', 'weekday'] },
            until: { type: 'string' }, count: { type: 'number' },
          },
          required: ['freq'],
        },
      },
      required: ['title', 'date'],
    },
  },
  {
    name: 'delete_calendar_event',
    description: 'Remove one of THEIR OWN private calendar events (one add_calendar_event made, or any plain personal entry on their Lichen calendar) by its exact title. Never a formal Event with its own page/guests (RSVP, payments, a shareable link) — that\'s cancelled from the event page, not here; this tool refuses those and says so. date (YYYY-MM-DD) picks one occurrence when several share a title (e.g. leftover single-date copies made before a repeat option existed). all=true removes every NON-repeating match sharing that title in one go, but always leaves a true repeating series alone (say so) — to remove a repeating series itself, it must be the ONLY match. If several matches remain ambiguous, lists them by date and asks which rather than guessing.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD — picks one occurrence among several sharing the title' },
        all: { type: 'boolean', description: 'Remove every non-repeating match sharing the title; a repeating series is never swept up by this' },
      },
      required: ['title'],
    },
  },
  {
    name: 'my_imported_calendar',
    description: 'Read the events imported into their Lichen calendar from Google Calendar or an ICS link (their own calendars only) — what Lichen holds covers about 30 days back and 180 days ahead. query = words from the event title (e.g. "Morgan Weekly"), empty to list everything in the range; from/to = YYYY-MM-DD to narrow it. Returns each match by date with weekday, time and which calendar it came from, plus a pattern line when a title repeats on the same weekday and time (e.g. weekly, Tuesdays 3pm–4pm, 50 min). Use it BEFORE asking the member when or how long an outside event runs — never say you can\'t see their imported calendar. If nothing matches, say what range you looked in.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words from the title; empty lists everything in the range' },
        from: { type: 'string', description: 'YYYY-MM-DD (default 30 days ago)' },
        to: { type: 'string', description: 'YYYY-MM-DD (default 180 days ahead)' },
      },
    },
  },
  {
    name: 'my_free_days',
    description: 'Find stretches of days with NOTHING on the member\'s calendar — for planning a trip or anything that needs whole days away. Reads their Lichen events (their own and ones they\'re going to, repeats included), confirmed bookings (either side) and the imported Google/ICS calendars that count as busy. from/to = YYYY-MM-DD (default: tomorrow to 120 days ahead, at most a year); min_days = the shortest stretch worth listing (default 3); days counts calendar days, so a 5-night trip needs 6 days (leave and come home). Returns clear stretches, and when few are clear, near-clear stretches naming exactly what would be missed ("Tue 2027-02-09: 3pm Morgan Weekly") so the member can choose. Tasks and to-dos never count as busy. Use it BEFORE suggesting trip dates — never guess when they are free.',
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string' }, to: { type: 'string' },
        min_days: { type: 'number', description: 'Shortest stretch to list, in days (default 3)' },
      },
    },
  },
  {
    name: 'trip_doable',
    description: 'Call this ONLY after you have built a trip plan from real searched prices (my_free_days for dates, web_search/read_website/find_travel for fares and stays) and at least one combination comes in at or under the ceiling of a want the member set (e.g. "Trip to Hawaii", max $700 airfare + $180/night). want = the want\'s name as they call it; total_usd = the cheapest fitting combination\'s total after any points; ceiling_usd = the want\'s whole ceiling; combos = how many combinations fit. It checks the numbers and, when the plan was built while they weren\'t looking (a watch turn), rings them ONE bell: "«want» looks doable". Never call it with an invented or estimated price, and never when nothing fits.',
    input_schema: {
      type: 'object',
      properties: {
        want: { type: 'string' }, total_usd: { type: 'number' }, ceiling_usd: { type: 'number' }, combos: { type: 'number' },
      },
      required: ['want', 'total_usd', 'ceiling_usd'],
    },
  },
  {
    name: 'my_calendar_drafts',
    description: 'Their DRAFT calendar events (unsaved calendar events, and event drafts from the event composer that sit on their calendar). Lists each with its date/time and whether it blocks their time (an unblocked draft is a dotted outline that helps them plan but never reads as busy; a blocked one holds the time like an event). Hands a door to open each (up to 4). title = exact title to pick one; block=true/false blocks or unblocks that draft (their own calendar — no confirm needed). Never claim a draft is live or that anyone was invited — nobody is until they open it and save.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Exact draft title, or empty to list them all' },
        block: { type: 'boolean', description: 'With title: true blocks the time, false unblocks it' },
      },
    },
  },
  {
    name: 'draft_message',
    description: 'Write a Lichen chat message to ONE person, ready for the member to send — a direct message in their own Lichen chat. person = the name they gave (spelling is forgiven; a member close to them wins); body = the message in their voice. It NEVER sends: a card under your reply shows the message with Send, and their tap sends it from them. Use this whenever they ask you to message, text on Lichen, tell or ping someone — never say you can\'t send Lichen messages. If the name could be several people, ask which.',
    input_schema: {
      type: 'object',
      properties: { person: { type: 'string' }, body: { type: 'string' } },
      required: ['person', 'body'],
    },
  },
  {
    name: 'invite_to_event',
    description: 'Invite people to an event they HOST (calendar event or formal event), by name and/or email. It never sends by itself: a card under your reply lists who will be invited and the MEMBER taps Send. people = names; each must match exactly one Lichen member (their invitation reaches them in Lichen and, if calendar=true, as a real calendar invitation at the email they signed up with — Lichen never shows that address) or a name on the member\'s own saved contacts/guest lists (that saved email is used). emails = addresses they typed in THIS conversation (others are refused). calendar=true (default) emails everyone a real Google/Apple/Outlook invitation with Yes/No/Maybe. Say plainly who could not be matched.',
    input_schema: {
      type: 'object',
      properties: {
        event_title: { type: 'string', description: 'Exact title, or empty for their soonest upcoming hosted event' },
        people: { type: 'array', items: { type: 'string' } },
        emails: { type: 'array', items: { type: 'string' } },
        calendar: { type: 'boolean' },
      },
    },
  },
  {
    name: 'share_calendar',
    description: 'Share the member\'s Lichen calendar with someone so it shows in THEIR Google/Apple/Outlook calendar. Each person gets their own private link that can be stopped alone. action=share (default): person = a name (exactly one Lichen member, or a name on their saved contacts), email/phone only as they typed them in THIS conversation; detail = "details" (titles, times, places, notes) or "busy" (times only). It never sends by itself: a card under your reply holds the message and the buttons (Lichen chat for members, text from their own phone, email) — say the card is waiting for their tap. ALWAYS tell them in plain words what that person will see (the result carries it), and if detail is "details" mention that session titles (client names) show too, and that "Only busy times" is one tap on the card. action=list shows who has a link; action=stop (person) ends one. Events they marked "Nothing" never appear and "Only that I\'m busy" events show as Busy either way; to-dos and the care plan never ride along.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['share', 'list', 'stop'] },
        person: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' },
        detail: { type: 'string', enum: ['details', 'busy'] },
      },
    },
  },
  {
    name: 'remove_duplicate_messages',
    description: 'In the member\'s direct chat with ONE person (by name — exactly one person they have a direct chat with), find messages THEY sent more than once with identical words (their own, or their Brain\'s on their behalf) and delete the later copies for everyone, keeping the first. Nothing unique is ever removed. Use it when they ask to clean up a doubled message ("Gabe got it twice"). Report how many copies went.',
    input_schema: { type: 'object', properties: { person: { type: 'string' } }, required: ['person'] },
  },
  {
    name: 'calendars_shared_with_me',
    description: 'Calendars OTHER members have shared with this member (each a private link made for them). action=list (default) names whose calendars they hold and attaches one-tap add buttons under your reply — Add to Google Calendar (opens Google\'s own "Add calendar?" screen, one more tap there), Add to Apple Calendar (iPhone/Mac subscribe sheet), Add to my Lichen calendar. action=add_to_lichen with owner (a name from the list) adds that calendar straight into their Lichen calendar now — DO it when they ask, then say it\'s in. You cannot press Google\'s or Apple\'s confirm for them — that one tap is theirs, on their own account\'s screen; never send them hunting through settings or pasting URLs.',
    input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'add_to_lichen'] }, owner: { type: 'string' } } },
  },
  {
    name: 'contact_privacy',
    description: 'Who in each of the member\'s groups/communities/organizations/places can see their email and phone. Levels: nobody (the default), stewards (the space\'s admins), members (everyone in it). action=list reads every space they belong to with its current levels. action=set changes one space (exact name) or ALL of their spaces (space = "all") — email_level and/or phone_level; a field left out stays as it is. Only act on what the member asked in their own words, and say back exactly what changed.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'set'] },
        space: { type: 'string' },
        email_level: { type: 'string', enum: ['nobody', 'stewards', 'members'] },
        phone_level: { type: 'string', enum: ['nobody', 'stewards', 'members'] },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_clinical_home',
    description: 'For licensed providers: name the HIPAA tool where their CLINICAL conversations and records live (SimplePractice, Spruce, Hushmail…), with an optional client-portal link and a short note for clients. Members see "For anything clinical, X uses …" on their profile and care team. Lichen is not a HIPAA platform yet — it points there and never holds clinical records. service empty clears it. A url only if they typed it in this conversation.',
    input_schema: { type: 'object', properties: { service: { type: 'string' }, url: { type: 'string' }, note: { type: 'string' } }, required: ['service'] },
  },
  {
    name: 'revenue_streams',
    description: 'For practitioners: read, add, change or remove their OWN revenue streams — per service, the rate that makes the work feasible for them, and each payer with what it covers (a dollar amount like "Medi-Cal pays $80", or a percentage like "out of network reimburses 70%"). The gap is what a client pays over coverage, or what a subsidy request asks the fund for; the care-plan payment box fills from these. action=list reads them. action=set adds or updates a payer row matched by service + payer label (case-insensitive) — rate_usd applies to the whole service. action=remove deletes one payer row. Business facts only, never client details. Use only numbers the member said.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'set', 'remove'] },
        service: { type: 'string' }, payer: { type: 'string' },
        kind: { type: 'string', enum: ['cash', 'sliding', 'insurance_in', 'insurance_out', 'public', 'contract', 'other'] },
        rate_usd: { type: 'number' }, covers_usd: { type: 'number' }, covers_pct: { type: 'number' }, note: { type: 'string' },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_care_funding',
    description: 'On the member\'s OWN care plan: say how one entry is paid — any of covered (paid some other way: insurance, Medi-Cal, a contract), subsidy (asks the subsidy fund), self (they pay it themselves) — each with an optional dollar amount, e.g. $80 covered + $40 subsidy. NEVER ask or record HOW something is covered, only that it is. Target the entry by its exact title on their plan. A subsidy ask goes to the entry\'s provider to confirm. Empty parts clears it. Use only amounts the member said.',
    input_schema: {
      type: 'object',
      properties: {
        entry_title: { type: 'string' },
        parts: { type: 'array', items: { type: 'string', enum: ['covered', 'subsidy', 'self'] } },
        covered_usd: { type: 'number' }, subsidy_usd: { type: 'number' }, self_usd: { type: 'number' },
      },
      required: ['entry_title', 'parts'],
    },
  },
  {
    name: 'drive_doc',
    description: 'Their PERSONAL Drive files — Lichen\'s own Docs, Sheets and Slides (the same files Drive\'s + makes, private to them). op: list, read (one by exact title), create, update, add_to_folder (put the file in one of their Drive folders by exact folder name — created if missing). kind: doc (body = the words; light markdown works: # Heading, ## Subheading, **bold**, *italic*, - bullets, 1. numbered, - [ ] checklist, > quote) | sheet (rows = an array of rows, each an array of cell strings; the first row is usually headers; cells may hold real FORMULAS like =SUM(B2:B9), =AVERAGE(C:C), =B2*C2, =IF(D2>100,"over","ok"), =VLOOKUP(...), =SUMIF(...), cross-tab refs like =Expenses!B10 — prefer a formula over a number you computed yourself) | slides (slides = [{title, body, layout, notes}], body one point per line; layout one of title, bullets, text, two (uses body2 for the right column), section, quote, big; theme one of paper, ink, moss, peach, sky, clay, mono). Sheets can have several tabs: pass tab (a tab name) with rows/append_rows to write that tab (created if missing); read returns every tab. A sheet can also carry charts ([{type: column|bar|line|pie, range like "A1:B6" — first column labels, first row headers, title}]) and color rules ([{range, op: gt|lt|gte|lte|eq|neq|between|contains|empty|notempty|scale, value, value2, style: green|red|yellow|peach|bold}]) on create or update (they add to that tab). For a pivot-style summary write a new tab with one row per group and =SUMIFS/=COUNTIFS/=AVERAGEIFS/=MAXIFS/=MINIFS formulas over the source — it stays live. update by exact title: new_title, body (replaces), append_text, rows (replaces that tab), append_rows, slides (replaces), append_slides, edit_slides (change chosen slides by number — e.g. speaker notes under slide 1, including notes read off a photo they shared), theme. folder on create also files it. Use this to BUILD what they ask for — an expense sheet from their mail receipts, a plan, a deck — then hand the Open door. Read before updating; never invent figures — only what they said or what you read (their mail, their Lichen data).',
    input_schema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['list', 'read', 'create', 'update', 'add_to_folder'] },
        kind: { type: 'string', enum: ['doc', 'sheet', 'slides'] },
        title: { type: 'string' },
        new_title: { type: 'string' },
        folder: { type: 'string', description: 'Exact name of one of their Drive folders (created if missing).' },
        body: { type: 'string' },
        append_text: { type: 'string' },
        tab: { type: 'string', description: 'Sheet tab name for rows/append_rows.' },
        rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
        append_rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
        theme: { type: 'string', enum: ['paper', 'ink', 'moss', 'peach', 'sky', 'clay', 'mono'] },
        slides: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' }, body2: { type: 'string' }, layout: { type: 'string' }, notes: { type: 'string' } } } },
        charts: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['column', 'bar', 'line', 'pie'] }, range: { type: 'string' }, title: { type: 'string' } } } },
        rules: { type: 'array', items: { type: 'object', properties: { range: { type: 'string' }, op: { type: 'string' }, value: { type: 'string' }, value2: { type: 'string' }, style: { type: 'string', enum: ['green', 'red', 'yellow', 'peach', 'bold'] } } } },
        append_slides: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' }, body2: { type: 'string' }, layout: { type: 'string' }, notes: { type: 'string' } } } },
        photos: { type: 'array', items: { type: 'number' }, description: 'DOCS only (create or update): put photos the member attached to THIS message into the doc, by their number (1 = the first photo they sent) — or a photo_number from bring_in_image, for a picture you found on the web. The photo is stored privately with the doc. Use with body/append_text when they ask to keep the photo, e.g. a scanned certificate turned into a doc. Photos cannot be edited (no shadow removal or cleanup) — say so if asked.' },
        photo_place: { type: 'string', enum: ['top', 'end'], description: 'Where the photos go: top (above the words — the default) or end.' },
        edit_slides: { type: 'array', description: 'Change SOME slides of a presentation in place, by slide number (1 = the first): title, body, notes (replace) or append_notes (adds under what is there — "put these notes under slide 1"). Only the fields you pass change; every other slide stays as it is. Read first.', items: { type: 'object', properties: { slide: { type: 'number' }, title: { type: 'string' }, body: { type: 'string' }, notes: { type: 'string' }, append_notes: { type: 'string' } }, required: ['slide'] } },
      },
      required: ['op'],
    },
  },
  {
    name: 'contacts',
    description: 'Their PRIVATE contact cards in Drive → Contacts — people (personal, professional or both), organizations (which can run places), places, communities, groups. A card is GRAY until that person/organization is on Lichen and PEACH once it links (Lichen links them by email/phone/website when they join, and on save if they already are). op: list (optional query/kind filter), read (one card by exact name), create, update (by exact name: new_name, add_emails, add_phones, website, address, notes [replaces], roles, kind, run_by), delete (by exact name — only when they asked), add_to_list (put the card on one of their guest lists by exact list name — created if missing). For a place an organization runs, create the place with run_by = the organization card\'s exact name. Emails, phones, websites and addresses ONLY as the member typed them in THIS conversation, as read from a photo/flyer they shared, or as found for a business this exchange (its own website, a web search, one of their emails or calendar entries) — never invent one. A card with an address is pinned on their private "My contacts" Maps layer automatically, so "Add to Maps and Contacts" is ONE create with the address (plus add_to_list for the list it belongs on, e.g. "Beauty & Wellness"). A business card that is not on Lichen yet links and turns peach by itself if its owner later makes her page (same website, email, phone, or same name at the same address) — the Contacts card also carries an "Invite them to claim their page" door; the owner never learns who saved her. Sharing a list stays theirs to set on the Contacts screen (hand the drive door).',
    input_schema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['list', 'read', 'create', 'update', 'delete', 'add_to_list'] },
        name: { type: 'string' },
        new_name: { type: 'string' },
        kind: { type: 'string', enum: ['person', 'organization', 'place', 'community', 'group'] },
        roles: { type: 'array', items: { type: 'string', enum: ['personal', 'professional'] } },
        emails: { type: 'array', items: { type: 'string' } },
        phones: { type: 'array', items: { type: 'string' } },
        add_emails: { type: 'array', items: { type: 'string' } },
        add_phones: { type: 'array', items: { type: 'string' } },
        website: { type: 'string' },
        address: { type: 'string' },
        notes: { type: 'string' },
        run_by: { type: 'string', description: 'Exact name of the organization card that runs this place.' },
        list: { type: 'string', description: 'Exact guest list name for add_to_list.' },
        query: { type: 'string' },
      },
      required: ['op'],
    },
  },
  {
    // DRIVE TIME, WITHOUT OPENING A MAP (founder 2026-11-17: "is there a way
    // for claude to use google maps, or the maps we use to put in the address
    // and tell me current drive time without me needing to open google
    // maps?"). Mapbox — the engine Lichen's own Maps runs on — with live
    // traffic, from their saved home (or any address they name).
    name: 'drive_time',
    description: 'How long it takes to get somewhere right now — like asking Google Maps. Driving uses current traffic. to / from can each be ANY street address (on Lichen or not), "home" (their saved home), or the NAME of a place on Lichen: an organization/community/group/place, one of their events, one of their contact cards, or one of their own goods & services locations — those resolve to the address Lichen holds. If a business address is unknown, find it first (their calendar entry, emails, the business site) — never guess one. mode: driving (default), walking or cycling. from empty = where their device is right now (when it shared its location with this message), else their saved home — say which in the answer. Returns minutes, miles, the arrival time if they left now, and buttons into Lichen Maps, Apple Maps and Google Maps. When they ask "when should I leave" for an appointment, give the drive time plus a little buffer for parking.',
    input_schema: { type: 'object', properties: { to: { type: 'string' }, from: { type: 'string' }, mode: { type: 'string', enum: ['driving', 'walking', 'cycling'] } }, required: ['to'] },
  },
];

export const LIFE_TOOL_SECTION: Record<string, string> = {
  my_lists: 'calendar', change_task: 'calendar', budget_line: 'currentcy', subscriptions: 'currentcy', my_bank: 'currentcy', deliveries: 'currentcy', coupons: 'currentcy', wants: 'currentcy', rewards: 'currentcy', my_tax_picture: 'currentcy',
  drive_folder: 'saved', drive_doc: 'saved', contacts: 'saved', save_or_hide_post: 'saved', my_shelf: 'library', find_travel: 'market', find_art: 'art', find_food: 'food', pantry: 'food', find_work: 'work', rsvp: 'events', set_candle: 'home', notification_settings: 'profile', my_event: 'events', add_calendar_event: 'calendar', delete_calendar_event: 'calendar', my_calendar_drafts: 'calendar', my_imported_calendar: 'calendar', my_free_days: 'calendar', trip_doable: 'currentcy', invite_to_event: 'calendar', draft_message: 'chat', share_calendar: 'calendar', calendars_shared_with_me: 'calendar', remove_duplicate_messages: 'chat', set_clinical_home: 'profile', contact_privacy: 'profile', drive_time: 'maps', set_care_funding: 'concierge', revenue_streams: 'concierge',
};

const enc = encodeURIComponent;
const today = () => new Date().toISOString().slice(0, 10);

/** A post the member may act on, by exact title: their own, one they saved,
 *  the one shared into this exchange, or (for save/hide) a public one. */
async function findPost(sb: SbFn, me: string, title: string, sharedPostId: string | null, allowPublic: boolean) {
  const t = enc(title.trim());
  const pick = (rows: unknown) => (Array.isArray(rows) ? rows : []) as { id: string; title: string }[];
  const own = pick(await (await sb(`posts?author_id=eq.${me}&title=ilike.${t}&select=id,title&limit=3`)).json());
  if (own.length === 1) return own[0];
  if (sharedPostId) {
    const sh = pick(await (await sb(`posts?id=eq.${sharedPostId}&title=ilike.${t}&select=id,title`)).json());
    if (sh.length) return sh[0];
  }
  const saved = pick(await (await sb(`saved_items?profile_id=eq.${me}&target_type=eq.post&select=target_id`)).json())
    .map((r) => (r as unknown as { target_id: string }).target_id);
  if (saved.length) {
    const sv = pick(await (await sb(`posts?id=in.(${saved.slice(0, 200).join(',')})&title=ilike.${t}&select=id,title&limit=3`)).json());
    if (sv.length === 1) return sv[0];
  }
  if (allowPublic) {
    const pub = pick(await (await sb(`posts?is_public=eq.true&title=ilike.${t}&select=id,title&limit=3`)).json());
    if (pub.length === 1) return pub[0];
    if (pub.length > 1) return 'many' as const;
  }
  return own.length > 1 ? 'many' as const : null;
}

export async function runLifeTool(
  sb: SbFn, me: string, name: string, input: Record<string, unknown>,
  offSections: Set<string>, sharedPostId: string | null, memberText = '',
  /** Where their device was when they sent the message (founder 2026-11-17:
   *  "ping your current location and give directions from that by default").
   *  Only ever their own phone/computer's answer, never stored. */
  here: [number, number] | null = null,
  /** Photos pasted into the member's message that started this reply (our own
   *  storage URLs), for drive_doc's `photos` (founder 2026-11-25 dev report
   *  46f8bcd0: "translate this photo into a document - keep the photo"). */
  photoUrls: string[] = [],
): Promise<Out> {
  const sec = LIFE_TOOL_SECTION[name];
  const which = name === 'my_lists' ? String(input.which ?? '') : '';
  const effSec = name === 'my_lists'
    ? ({ tasks: 'calendar', budget: 'currentcy', folders: 'saved', rsvps: 'events' } as Record<string, string>)[which]
    : sec;
  if (effSec && offSections.has(effSec)) {
    return { ok: false, error: `They have AI switched off for that part of Lichen (${effSec}) — it stays theirs to do by hand unless they turn it back on in Profile → Privacy.` };
  }

  if (name === 'my_lists') {
    if (which === 'tasks') {
      const rems = await (await sb(`reminders?profile_id=eq.${me}&end_date=gte.${today()}&select=id,title,start_date,at_min,recurrence,items&order=start_date.asc&limit=40`)).json();
      const rIds = (Array.isArray(rems) ? rems : []).map((r: { id: string }) => r.id);
      const recs = rIds.length ? await (await sb(`reminder_recipients?reminder_id=in.(${rIds.join(',')})&recipient_type=eq.profile&select=reminder_id,recipient_id`)).json() : [];
      const recIds = [...new Set((Array.isArray(recs) ? recs : []).map((x: { recipient_id: string }) => x.recipient_id))];
      const recNames = recIds.length ? await (await sb(`profiles?id=in.(${recIds.join(',')})&select=id,full_name`)).json() : [];
      const nm = new Map((Array.isArray(recNames) ? recNames : []).map((p: { id: string; full_name: string | null }) => [p.id, p.full_name ?? 'someone']));
      const withOf = (rid: string) => (Array.isArray(recs) ? recs : []).filter((x: { reminder_id: string }) => x.reminder_id === rid).map((x: { recipient_id: string }) => nm.get(x.recipient_id) ?? 'someone');
      const todos = await (await sb(`todos?profile_id=eq.${me}&done=eq.false&select=title&order=created_at.desc&limit=40`)).json();
      return {
        ok: true,
        reminders: (Array.isArray(rems) ? rems : []).map((r: { id: string; title: string; start_date: string; at_min: number | null; recurrence: unknown; items?: { text: string; group?: string | null; done?: boolean }[] }) => {
          const w = withOf(r.id);
          const head = `"${r.title}" ${r.start_date}${r.at_min != null ? ` at minute ${r.at_min}` : ''}${r.recurrence ? ' (repeats)' : ''}${w.length ? ` (shared with ${w.join(', ')})` : ''}`;
          const its = Array.isArray(r.items) ? r.items : [];
          return its.length ? `${head} — checklist: ${its.map((i) => `${i.done ? '[x]' : '[ ]'} ${i.group ? i.group + ': ' : ''}${i.text}`).join('; ')}` : head;
        }),
        todos: (Array.isArray(todos) ? todos : []).map((t: { title: string }) => `"${t.title}"`),
      };
    }
    if (which === 'budget') {
      const rows = await (await sb(`budget_items?profile_id=eq.${me}&post_id=is.null&select=id,label,amount_cents,bucket,cadence,on_date&order=created_at.asc`)).json();
      // This month's tracker: what they spent and what the network met per line.
      const now = new Date();
      const from = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
      const ents = await (await sb(`budget_entries?profile_id=eq.${me}&kind=neq.skip&on_date=gte.${from}&select=budget_item_id,kind,cents`)).json();
      const byLine = new Map<string, { spent: number; met: number }>();
      for (const e of (Array.isArray(ents) ? ents : []) as { budget_item_id: string | null; kind: string; cents: number }[]) {
        const k = e.budget_item_id ?? 'none'; const t = byLine.get(k) ?? { spent: 0, met: 0 };
        if (e.kind === 'met') t.met += e.cents; else t.spent += e.cents; byLine.set(k, t);
      }
      const money = (c: number) => (c / 100).toFixed(2);
      return { ok: true, lines: (Array.isArray(rows) ? rows : []).map((r: { id: string; label: string; amount_cents: number | null; bucket: string; cadence: string; on_date: string | null }) => {
        const t = byLine.get(r.id);
        const track = t && r.bucket === 'expense' && r.cadence !== 'once' ? ` · this month: ${money(t.spent)} spent, ${money(t.met)} met by the network` : '';
        return `"${r.label}" ${money(r.amount_cents ?? 0)} · ${r.bucket} · ${r.cadence}${r.on_date ? ` on ${r.on_date}` : ''}${track}`;
      }), keeps_coming: await (async () => {
        const st = await (await sb(`budget_standing?profile_id=eq.${me}&select=label,from_name,manner,cents,cadence,starts_on,ends_on,budget_item_id&order=starts_on.desc&limit=40`)).json();
        const names = new Map((Array.isArray(rows) ? rows : []).map((r: { id: string; label: string }) => [r.id, r.label]));
        return (Array.isArray(st) ? st : []).map((x: { label: string; from_name: string | null; manner: string; cents: number; cadence: string; starts_on: string; ends_on: string | null; budget_item_id: string | null }) =>
          `"${x.label}"${x.from_name ? ` from ${x.from_name}` : ''} · ${x.manner} · ${money(x.cents)} ${x.cadence} · from ${x.starts_on}${x.ends_on ? ` until ${x.ends_on}` : ' (no end yet)'}${x.budget_item_id && names.get(x.budget_item_id) ? ` · on ${names.get(x.budget_item_id)}` : ''}`);
      })() };
    }
    if (which === 'folders') {
      const rows = await (await sb(`collections?owner_id=eq.${me}&space_id=is.null&select=id,name,kind,is_public,parent_id&order=created_at.desc&limit=200`)).json();
      const all = (Array.isArray(rows) ? rows : []) as { id: string; name: string; kind: string; is_public: boolean; parent_id: string | null }[];
      const byId = new Map(all.map((r) => [r.id, r]));
      const pathOf = (r: { parent_id: string | null }) => {
        const up: string[] = []; let cur = r.parent_id; let g = 0;
        while (cur && g++ < 13) { const p = byId.get(cur); if (!p) break; up.unshift(p.name); cur = p.parent_id; }
        return up;
      };
      return { ok: true, folders: all.map((r) => {
        const up = pathOf(r);
        return `"${r.name}"${up.length ? ` (inside ${up.join(' / ')})` : ''}${r.kind !== 'collection' ? ` (${r.kind})` : ''}${r.is_public ? ' · published' : ''}`;
      }) };
    }
    if (which === 'rsvps') {
      const rows = await (await sb(`event_attendees?profile_id=eq.${me}&select=status,events(title,start_date)&limit=60`)).json();
      return { ok: true, events: (Array.isArray(rows) ? rows : [])
        .filter((r: { events: { start_date: string } | null }) => r.events && r.events.start_date >= today())
        .map((r: { status: string; events: { title: string; start_date: string } }) => `"${r.events.title}" ${r.events.start_date} — ${r.status}`) };
    }
    return { ok: false, error: 'which = tasks, budget, folders or rsvps.' };
  }

  if (name === 'change_task') {
    const title = String(input.title ?? '').trim();
    if (!title) return { ok: false, error: 'Which task? Use its exact title from my_lists tasks.' };
    const rems = await (await sb(`reminders?profile_id=eq.${me}&title=ilike.${enc(title)}&select=id,title,start_date,end_date,at_min,done_mode,items&limit=2`)).json();
    const todos = await (await sb(`todos?profile_id=eq.${me}&title=ilike.${enc(title)}&select=id,title,done&limit=2`)).json();
    const r = Array.isArray(rems) ? rems : []; const t = Array.isArray(todos) ? todos : [];
    if (r.length + t.length === 0) return { ok: false, error: `No task of theirs is titled "${title}" — read my_lists tasks.` };
    if (r.length + t.length > 1) return { ok: false, error: `More than one task is titled "${title}" — this one needs the To-Do screen.` };
    if (t.length) {
      const todo = t[0] as { id: string; title: string };
      if (input.delete) { await sb(`todos?id=eq.${todo.id}&profile_id=eq.${me}`, { method: 'DELETE' }); return { ok: true, change: `deleted the to-do "${todo.title}"` }; }
      const patch: Record<string, unknown> = {};
      if (typeof input.done === 'boolean') patch.done = input.done;
      if (input.new_title) patch.title = String(input.new_title).trim().slice(0, 140);
      if (!Object.keys(patch).length) return { ok: false, error: 'To-dos take done, new_title or delete.' };
      const res = await sb(`todos?id=eq.${todo.id}&profile_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
      if (!res.ok) return { ok: false, error: 'The to-do would not save.' };
      return { ok: true, change: `updated the to-do "${todo.title}" (${Object.keys(patch).join(', ')})` };
    }
    const rem = r[0] as { id: string; title: string; start_date: string; end_date: string };
    if (input.delete) { await sb(`reminders?id=eq.${rem.id}&profile_id=eq.${me}`, { method: 'DELETE' }); return { ok: true, change: `deleted the task "${rem.title}"` }; }
    const changes: string[] = [];
    if (typeof input.done === 'boolean') {
      const d = today();
      if (input.done) await sb('reminder_done', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ reminder_id: rem.id, profile_id: me, on_date: d }) });
      else await sb(`reminder_done?reminder_id=eq.${rem.id}&on_date=eq.${d}`, { method: 'DELETE' });
      changes.push(input.done ? 'marked done for today' : 'reopened for today');
    }
    const patch: Record<string, unknown> = {};
    if (input.new_title) { patch.title = String(input.new_title).trim().slice(0, 140); changes.push(`renamed (was "${rem.title}")`); }
    if (input.date && /^\d{4}-\d{2}-\d{2}$/.test(String(input.date))) {
      const nd = String(input.date);
      const span = Math.round((+new Date(rem.end_date) - +new Date(rem.start_date)) / 864e5);
      patch.start_date = nd; patch.end_date = new Date(+new Date(nd) + span * 864e5).toISOString().slice(0, 10);
      changes.push(`moved to ${nd} (was ${rem.start_date})`);
    }
    if (input.time_min !== undefined && Number.isInteger(input.time_min)) {
      const tm = input.time_min as number;
      patch.at_min = tm < 0 ? null : Math.min(1439, tm);
      changes.push(tm < 0 ? 'made untimed' : `set to minute ${tm}`);
    }
    // The checklist (2026-11-26) — exact item texts only, never a guess.
    const arr = (v: unknown) => (Array.isArray(v) ? v : []);
    if (arr(input.add_items).length || arr(input.remove_items).length || arr(input.check_items).length || arr(input.uncheck_items).length) {
      type Item = { id: string; text: string; group?: string | null; done?: boolean };
      let items: Item[] = Array.isArray((rem as { items?: unknown }).items) ? [...((rem as { items: Item[] }).items)] : [];
      const key = (x: string) => x.trim().toLowerCase();
      const missing: string[] = [];
      const pick = (texts: unknown[]) => texts.map((x) => String(x)).filter((x) => {
        const hit = items.some((i) => key(i.text) === key(x));
        if (!hit) missing.push(x);
        return hit;
      }).map(key);
      const rm = new Set(pick(arr(input.remove_items)));
      if (rm.size) { items = items.filter((i) => !rm.has(key(i.text))); changes.push(`removed ${rm.size} item${rm.size === 1 ? '' : 's'}`); }
      const ck = new Set(pick(arr(input.check_items)));
      const uck = new Set(pick(arr(input.uncheck_items)));
      if (ck.size || uck.size) {
        items = items.map((i) => ck.has(key(i.text)) ? { ...i, done: true } : uck.has(key(i.text)) ? { ...i, done: false } : i);
        if (ck.size) changes.push(`checked off ${ck.size}`);
        if (uck.size) changes.push(`unchecked ${uck.size}`);
      }
      const adds = arr(input.add_items).map((it) => ({
        id: crypto.randomUUID().slice(0, 8),
        text: String((it as { text?: unknown })?.text ?? '').trim().slice(0, 200),
        group: (it as { group?: unknown })?.group ? String((it as { group: unknown }).group).trim().slice(0, 60) : null,
        done: false,
      })).filter((it) => it.text);
      if (adds.length) { items = [...items, ...adds].slice(0, 300); changes.push(`added ${adds.length} item${adds.length === 1 ? '' : 's'}`); }
      patch.items = items;
      if (missing.length) changes.push(`couldn't find: ${missing.slice(0, 8).join(', ')}`);
    }
    if (arr(input.share_with).length) {
      const { added, notes } = await shareReminderByName(sb, me, rem.id, arr(input.share_with).map(String));
      if (added.length) changes.push(`shared with ${added.join(', ')} — they got a bell and can check items off too`);
      notes.forEach((n) => changes.push(n));
    }
    if (arr(input.unshare).length) {
      const on = await (await sb(`reminder_recipients?reminder_id=eq.${rem.id}&recipient_type=eq.profile&select=recipient_id`)).json();
      const ids = (Array.isArray(on) ? on : []).map((x: { recipient_id: string }) => x.recipient_id);
      const profs = ids.length ? await (await sb(`profiles?id=in.(${ids.join(',')})&select=id,full_name`)).json() : [];
      for (const raw of arr(input.unshare).map((x) => String(x).trim().toLowerCase())) {
        const hit = (Array.isArray(profs) ? profs : []).find((p: { full_name: string | null }) => (p.full_name ?? '').toLowerCase().includes(raw));
        if (!hit) { changes.push(`"${raw}" isn't on this task`); continue; }
        await sb(`reminder_recipients?reminder_id=eq.${rem.id}&recipient_type=eq.profile&recipient_id=eq.${hit.id}`, { method: 'DELETE' });
        changes.push(`took ${hit.full_name} off`);
      }
    }
    if (Object.keys(patch).length) {
      const res = await sb(`reminders?id=eq.${rem.id}&profile_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
      if (!res.ok) return { ok: false, error: 'The task would not save.' };
    }
    if (!changes.length) return { ok: false, error: 'Nothing to change — pass done, new_title, date, time_min, delete, checklist items, share_with or unshare.' };
    return { ok: true, change: `task "${rem.title}": ${changes.join('; ')}`, door: (patch.items || (rem as { items?: unknown[] }).items?.length || arr(input.share_with).length) ? { path: `/tasks/${rem.id}`, label: `Open the ${rem.title} checklist` } : undefined };
  }

  if (name === 'coupons') {
    const action = String(input.action ?? 'list');
    const door = { path: '/currentcy#coupons', label: 'Open your coupons' };
    const rows = await (await sb(`coupons?profile_id=eq.${me}&select=id,merchant,offer,code,min_spend_cents,expires_on,where_valid,url,terms,photo_path&order=expires_on.asc.nullslast`)).json();
    const list = (Array.isArray(rows) ? rows : []) as { id: string; merchant: string; offer: string; code: string | null; min_spend_cents: number | null; expires_on: string | null; where_valid: string | null; url: string | null; terms: string | null; photo_path: string | null }[];
    const view = (c: typeof list[number]) => ({ merchant: c.merchant, offer: c.offer, code: c.code, minimum: c.min_spend_cents == null ? null : c.min_spend_cents / 100, expires_on: c.expires_on, where: c.where_valid, url: c.url, fine_print: c.terms });
    if (action === 'list') return { ok: true, door, today: today(), coupons: list.map(view) };
    const merchant = String(input.merchant ?? '').trim().slice(0, 120);
    if (!merchant) return { ok: false, error: 'Name the store (merchant).' };
    const offerIn = String(input.offer ?? '').trim();
    const patch: Record<string, unknown> = {};
    if (input.code != null && String(input.code).trim()) patch.code = String(input.code).trim().slice(0, 80);
    if (input.min_spend != null && Number.isFinite(Number(input.min_spend))) patch.min_spend_cents = Math.max(0, Math.round(Number(input.min_spend) * 100));
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(input.expires_on ?? ''))) patch.expires_on = String(input.expires_on);
    if (['online', 'in_store', 'both'].includes(String(input.where_valid))) patch.where_valid = String(input.where_valid);
    const url = String(input.url ?? '').trim();
    if (url) { if (!/^https:\/\/\S+$/.test(url)) return { ok: false, error: 'url has to be an https link.' }; patch.url = url.slice(0, 600); }
    if (String(input.category ?? '').trim()) patch.category = String(input.category).trim().slice(0, 40);
    if (String(input.terms ?? '').trim()) patch.terms = String(input.terms).trim().slice(0, 2000);
    if (action === 'add') {
      if (!offerIn) return { ok: false, error: 'Say what the deal is (offer).' };
      const res = await sb('coupons', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ profile_id: me, merchant, offer: offerIn.slice(0, 240), ...patch }) });
      if (!res.ok) return { ok: false, error: `The coupon would not save: ${(await res.text()).slice(0, 120)}` };
      return { ok: true, change: `saved a ${merchant} coupon`, saved: { offer: offerIn, ...patch }, door };
    }
    let hits = list.filter((c) => c.merchant.toLowerCase() === merchant.toLowerCase());
    if (hits.length > 1 && offerIn) hits = hits.filter((c) => c.offer.toLowerCase().includes(offerIn.toLowerCase()));
    if (!hits.length) return { ok: false, error: `No saved coupon from "${merchant}" — list them first.`, coupons: list.map((c) => `${c.merchant}: ${c.offer}`) };
    if (hits.length > 1) return { ok: false, error: `They have ${hits.length} coupons from ${merchant} — add words from the offer to pick one.`, coupons: hits.map((c) => c.offer) };
    const hit = hits[0];
    if (action === 'remove') {
      await sb(`coupons?id=eq.${hit.id}&profile_id=eq.${me}`, { method: 'DELETE' });
      if (hit.photo_path) {
        await fetch(`${Deno.env.get('SUPABASE_URL')}/storage/v1/object/drive`, { method: 'DELETE', headers: { apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [hit.photo_path] }) }).catch(() => {});
      }
      return { ok: true, change: `removed the ${merchant} coupon (${hit.offer})`, door };
    }
    if (offerIn && hits.length === 1 && !hit.offer.toLowerCase().includes(offerIn.toLowerCase())) patch.offer = offerIn.slice(0, 240);
    if (!Object.keys(patch).length) return { ok: true, unchanged: merchant, door };
    await sb(`coupons?id=eq.${hit.id}&profile_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
    return { ok: true, change: `updated the ${merchant} coupon`, saved: patch, door };
  }
  if (name === 'wants') {
    const action = String(input.action ?? 'list');
    const door = { path: '/currentcy#wants', label: 'Open Saving up for' };
    const money = (c: number) => '$' + (c / 100).toFixed(c % 100 ? 2 : 0);
    const rows = await (await sb(`budget_items?profile_id=eq.${me}&bucket=eq.want&select=id,label,amount_cents,want&order=created_at.desc`)).json();
    const list = (Array.isArray(rows) ? rows : []) as { id: string; label: string; amount_cents: number | null; want: Record<string, unknown> | null }[];
    const watchesRes = await (await sb(`assistant_watches?profile_id=eq.${me}&kind=eq.wish&status=eq.active&label=like.${enc('Budget · *')}&select=label`)).json();
    const watched = new Set((Array.isArray(watchesRes) ? watchesRes : []).map((w: { label: string }) => w.label.toLowerCase()));
    const keyOf = (label: string) => `Budget · ${label}`.slice(0, 200);
    const view = (r: typeof list[number]) => {
      const w = (r.want ?? {}) as { parts?: { label: string; cents: number; per: string }[]; nights_min?: number; nights_max?: number; window_start?: string; window_end?: string; from?: string; to?: string };
      return {
        label: r.label, ceiling: money(r.amount_cents ?? 0),
        parts: (w.parts ?? []).map((p) => `${p.label} up to ${money(p.cents)}${p.per === 'night' ? '/night' : ''}`),
        nights: w.nights_min || w.nights_max ? `${w.nights_min ?? w.nights_max}${w.nights_max && w.nights_min && w.nights_max !== w.nights_min ? '–' + w.nights_max : ''}` : null,
        window: w.window_start || w.window_end ? `${w.window_start ?? 'now'} to ${w.window_end ?? 'whenever'}` : null,
        from: w.from ?? null, to: w.to ?? null,
        watched: watched.has(keyOf(r.label).toLowerCase()),
      };
    };
    if (action === 'list') return { ok: true, door, wants: list.map(view) };
    const label = String(input.label ?? '').trim().slice(0, 120);
    if (!label) return { ok: false, error: 'Name the want (label).' };
    const hit = list.find((r) => r.label.toLowerCase() === label.toLowerCase());
    const setWatch = async (lbl: string, on: boolean, query?: string) => {
      if (!on) { await sb(`assistant_watches?profile_id=eq.${me}&kind=eq.wish&status=eq.active&label=eq.${enc(keyOf(lbl))}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'cancelled' }) }); return; }
      if (watched.has(keyOf(lbl).toLowerCase())) return;
      await sb('assistant_watches', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
        profile_id: me, kind: 'wish', label: keyOf(lbl), query: (query ?? lbl).slice(0, 500),
        then_note: 'This is something I\'m saving up for, with ceilings on what each part may cost. Only ring when something could bring it under those ceilings — a stay, a ride, a trade or a gift. Say the price, the dates and how it compares to the ceiling.',
        expires_at: new Date(Date.now() + 365 * 86400_000).toISOString(),
      }) });
    };
    if (action === 'remove') {
      if (!hit) return { ok: false, error: `No want is labeled "${label}".`, wants: list.map((r) => r.label) };
      await setWatch(hit.label, false);
      await sb(`budget_items?id=eq.${hit.id}&profile_id=eq.${me}`, { method: 'DELETE' });
      return { ok: true, change: `removed "${hit.label}" from Saving up for`, door };
    }
    if (action === 'watch') {
      if (!hit) return { ok: false, error: `No want is labeled "${label}".`, wants: list.map((r) => r.label) };
      const on = input.on !== false;
      await setWatch(hit.label, on, hit.label);
      return { ok: true, change: on ? `your AI Partner is watching for a way to "${hit.label}"` : `stopped watching for "${hit.label}"`, door };
    }
    // add / update — build the shape from what was passed (update merges)
    const prev = (hit?.want ?? {}) as Record<string, unknown>;
    const w: Record<string, unknown> = action === 'update' ? { ...prev } : {};
    if (Array.isArray(input.parts)) {
      w.parts = (input.parts as { label?: string; amount?: number; per?: string }[])
        .filter((p) => String(p.label ?? '').trim() && Number(p.amount) > 0)
        .slice(0, 8)
        .map((p) => ({ label: String(p.label).trim().slice(0, 60), cents: Math.round(Number(p.amount) * 100), per: p.per === 'night' ? 'night' : 'total' }));
    }
    for (const k of ['nights_min', 'nights_max'] as const) if (input[k] != null && Number(input[k]) > 0) w[k] = Math.min(365, Math.round(Number(input[k])));
    for (const k of ['window_start', 'window_end'] as const) if (/^\d{4}-\d{2}-\d{2}$/.test(String(input[k] ?? ''))) w[k] = String(input[k]);
    for (const k of ['from', 'to'] as const) if (String(input[k] ?? '').trim()) w[k] = String(input[k]).trim().slice(0, 80);
    const parts = (w.parts ?? []) as { cents: number; per: string }[];
    const nights = Number(w.nights_max ?? w.nights_min ?? 1) || 1;
    const fromParts = parts.reduce((s2, p) => s2 + (p.per === 'night' ? p.cents * nights : p.cents), 0);
    const total = input.total != null && Number(input.total) > 0 ? Math.round(Number(input.total) * 100) : 0;
    if (total && !Array.isArray(input.parts)) w.parts = [];
    const amount = (w.parts as unknown[] | undefined)?.length ? fromParts : (total || (action === 'update' ? (hit?.amount_cents ?? 0) : 0));
    if (amount <= 0) return { ok: false, error: 'A want needs a ceiling — parts with a most-they\'d-pay each, or one total. Ask them for it.' };
    if (w.window_start && w.window_end && String(w.window_end) < String(w.window_start)) return { ok: false, error: 'The window ends before it starts.' };
    if (action === 'add') {
      if (hit) return { ok: false, error: `They already have a want called "${hit.label}" — update it instead.` };
      if (input.watch === false) w.watch = false;
      const res = await sb('budget_items', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
        profile_id: me, label, amount_cents: amount, want: w, bucket: 'want', direction: 'out', cadence: 'once', on_date: null,
      }) });
      if (!res.ok) return { ok: false, error: `It would not save: ${(await res.text()).slice(0, 120)}` };
      return { ok: true, change: `added "${label}" to Saving up for — ceiling ${money(amount)}${input.watch === false ? '' : ', and your AI Partner is watching for a way'}`, door };
    }
    if (!hit) return { ok: false, error: `No want is labeled "${label}".`, wants: list.map((r) => r.label) };
    const newLabel = String(input.new_label ?? '').trim().slice(0, 120);
    const wasWatched = watched.has(keyOf(hit.label).toLowerCase());
    if (newLabel && newLabel !== hit.label && wasWatched) await setWatch(hit.label, false);
    await sb(`budget_items?id=eq.${hit.id}&profile_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ amount_cents: amount, want: w, ...(newLabel ? { label: newLabel } : {}) }) });
    if (newLabel && newLabel !== hit.label && wasWatched) { watched.delete(keyOf(hit.label).toLowerCase()); await setWatch(newLabel, true, newLabel); }
    return { ok: true, change: `updated "${newLabel || hit.label}" — ceiling ${money(amount)}`, door };
  }

  if (name === 'my_tax_picture') {
    const thisYear = new Date().getUTCFullYear();
    const y = Math.round(Number(input.year ?? thisYear));
    const year = y >= 2020 && y <= thisYear ? y : thisYear;
    const r = await sb('rpc/_tax_picture', { method: 'POST', body: JSON.stringify({ p_profile: me, p_year: year }) });
    if (!r.ok) return { ok: false, error: 'Could not read the tax picture just now.' };
    const rows = (await r.json()) as { bucket: string; kind: string; label: string; other_name: string | null; cents: number | null; at: string | null; note: string }[];
    const names: Record<string, string> = { income: 'might_be_income', deduct: 'might_be_deductible', check: 'worth_asking', neither: 'usually_neither' };
    const groups: Record<string, { total_usd: number; without_value: number; items: unknown[] }> = {};
    for (const x of rows) {
      const g = (groups[names[x.bucket] ?? x.bucket] ??= { total_usd: 0, without_value: 0, items: [] });
      if (x.cents == null) g.without_value += 1; else g.total_usd += Number(x.cents) / 100;
      if (g.items.length < 25) g.items.push({ what: x.label, with: x.other_name, date: x.at?.slice(0, 10) ?? null, usd: x.cents == null ? null : Number(x.cents) / 100, kind: x.kind, note: x.note });
    }
    for (const g of Object.values(groups)) g.total_usd = Math.round(g.total_usd * 100) / 100;
    return {
      ok: true, year, groups, nothing: rows.length === 0,
      disclaimer: 'Rough, general US federal rules of thumb from what passed through Lichen only. Lichen is not an accountant; this is not tax advice.',
      door: { path: '/currentcy#taxes', label: 'Open your tax picture' },
    };
  }

  if (name === 'rewards') {
    const action = String(input.action ?? 'list');
    const door = { path: '/currentcy#rewards', label: 'Open Rewards & points' };
    const rows = await (await sb(`rewards_programs?profile_id=eq.${me}&select=id,program,kind,balance,balance_as_of,expires_on,member_last4,status_level,url,source&order=expires_on.asc.nullslast`)).json();
    const list = (Array.isArray(rows) ? rows : []) as { id: string; program: string; kind: string; balance: number | null; balance_as_of: string | null; expires_on: string | null; member_last4: string | null; status_level: string | null; url: string | null; source: string }[];
    const view = (r: typeof list[number]) => ({ program: r.program, kind: r.kind, balance: r.balance, as_of: r.balance_as_of, expires_on: r.expires_on, member_ending: r.member_last4, status: r.status_level, url: r.url, from_mail: r.source === 'mail' });
    if (action === 'list') return { ok: true, door, today: today(), rewards: list.map(view) };
    const program = String(input.program ?? '').trim().slice(0, 120);
    if (!program) return { ok: false, error: 'Name the program.' };
    const hit = list.find((r) => r.program.toLowerCase() === program.toLowerCase());
    if (action === 'remove') {
      if (!hit) return { ok: false, error: `No program named "${program}".`, rewards: list.map((r) => r.program) };
      await sb(`rewards_programs?id=eq.${hit.id}&profile_id=eq.${me}`, { method: 'DELETE' });
      return { ok: true, change: `removed ${hit.program}`, door };
    }
    const patch: Record<string, unknown> = {};
    if (['miles', 'points', 'cashback', 'status'].includes(String(input.kind))) patch.kind = String(input.kind);
    if (input.balance != null && Number.isFinite(Number(input.balance)) && Number(input.balance) >= 0) {
      patch.balance = Number(input.balance);
      patch.balance_as_of = /^\d{4}-\d{2}-\d{2}$/.test(String(input.as_of ?? '')) ? String(input.as_of) : today();
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(input.expires_on ?? ''))) patch.expires_on = String(input.expires_on);
    const last4 = String(input.last4 ?? '').replace(/[^0-9A-Za-z]/g, '').slice(-4);
    if (last4) patch.member_last4 = last4;
    if (String(input.status_level ?? '').trim()) patch.status_level = String(input.status_level).trim().slice(0, 60);
    const url = String(input.url ?? '').trim();
    if (url) { if (!/^https:\/\/\S+$/.test(url)) return { ok: false, error: 'url has to be an https link.' }; patch.url = url.slice(0, 600); }
    if (String(input.note ?? '').trim()) patch.note = String(input.note).trim().slice(0, 500);
    if (hit) {
      if (!Object.keys(patch).length) return { ok: true, unchanged: hit.program, door };
      await sb(`rewards_programs?id=eq.${hit.id}&profile_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
      return { ok: true, change: `updated ${hit.program}`, saved: patch, door };
    }
    if (action === 'update') return { ok: false, error: `No program named "${program}" — add it instead.`, rewards: list.map((r) => r.program) };
    const res = await sb('rewards_programs', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ profile_id: me, program, kind: 'points', source: 'ai', ...patch }) });
    if (!res.ok) return { ok: false, error: `It would not save: ${(await res.text()).slice(0, 120)}` };
    return { ok: true, change: `added ${program} to Rewards & points`, saved: patch, door };
  }

  if (name === 'my_bank') {
    const days = Math.max(1, Math.min(365, Math.round(Number(input.days ?? 30)) || 30));
    const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
    const [items, accts] = await Promise.all([
      (await sb(`bank_items?profile_id=eq.${me}&select=id,institution_name,status,last_synced_at`)).json(),
      (await sb(`bank_accounts?profile_id=eq.${me}&hidden=eq.false&select=id,item_id,name,mask,type,balance_current_cents,balance_available_cents`)).json(),
    ]);
    if (!Array.isArray(items) || !items.length) return { ok: true, linked: false, note: 'No bank or card is linked yet. They can link one on the Exchange page (Where your money lives → Link a bank or credit card) — Plaid\'s own sign-in, their tap.' };
    const words = String(input.words ?? '').trim().toLowerCase();
    const tx = await (await sb(`bank_transactions?profile_id=eq.${me}&ignored=eq.false&on_date=gte.${since}&select=on_date,merchant,name,amount_cents,category,pending,account_id&order=on_date.desc&limit=400`)).json();
    const m = (c: number | null) => c == null ? '?' : (c / 100).toFixed(2);
    const list = (Array.isArray(tx) ? tx : []).filter((t: { merchant: string | null; name: string | null }) => !words || `${t.merchant ?? ''} ${t.name ?? ''}`.toLowerCase().includes(words));
    return {
      ok: true,
      banks: items.map((b: { institution_name: string | null; status: string; last_synced_at: string | null }) => `${b.institution_name ?? 'Bank'} · ${b.status === 'ok' ? 'up to date ' + (b.last_synced_at ?? '').slice(0, 10) : 'needs them to sign in again'}`),
      accounts: (Array.isArray(accts) ? accts : []).map((a: { name: string | null; mask: string | null; type: string | null; balance_current_cents: number | null; balance_available_cents: number | null }) =>
        `${a.name ?? 'Account'}${a.mask ? ' ··' + a.mask : ''} (${a.type ?? 'account'}): ${a.type === 'credit' ? 'owes $' + m(a.balance_current_cents) : '$' + m(a.balance_available_cents ?? a.balance_current_cents)}`),
      transactions: list.slice(0, 200).map((t: { on_date: string; merchant: string | null; name: string | null; amount_cents: number; category: string | null; pending: boolean }) =>
        `${t.on_date} · ${t.merchant || t.name} · ${t.amount_cents > 0 ? '-' : '+'}$${m(Math.abs(t.amount_cents))}${t.category ? ' · ' + t.category : ''}${t.pending ? ' · pending' : ''}`),
    };
  }
  if (name === 'deliveries') {
    if (input.action === 'ask') {
      const what = String(input.what ?? '').trim().slice(0, 160), from = String(input.from ?? '').trim().slice(0, 80), to = String(input.to ?? '').trim().slice(0, 80);
      if (!what || from.length < 2 || to.length < 2) return { ok: false, error: 'A delivery needs what, a from town and a to town.' };
      const by = /^\d{4}-\d{2}-\d{2}$/.test(String(input.by ?? '')) ? String(input.by) : null;
      const pay = Math.round(Number(input.pay ?? 0) * 100);
      const res = await sb('delivery_requests', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
        requester_id: me, what, pickup_place: from, dropoff_place: to, by_date: by, pay_cents: pay > 0 ? pay : null,
        note: String(input.note ?? '').trim().slice(0, 500) || null,
      }) });
      if (!res.ok) return { ok: false, error: `It would not save: ${(await res.text()).slice(0, 120)}` };
      return { ok: true, change: `asked for ${what} to be carried ${from} → ${to}${by ? ` by ${by}` : ''}${pay > 0 ? `, paying ⚡${pay / 100}` : ''} — people with both towns on their route get a bell`, door: '/currentcy#deliveries' };
    }
    const mine = await (await sb(`delivery_requests?or=(requester_id.eq.${me},carrier_id.eq.${me})&status=neq.cancelled&select=id,what,pickup_place,dropoff_place,by_date,pay_cents,status,requester_id&order=created_at.desc&limit=30`)).json();
    const rows = Array.isArray(mine) ? mine : [];
    const asked = rows.filter((r: { requester_id: string }) => r.requester_id === me);
    const offers = asked.length ? await (await sb(`delivery_offers?request_id=in.(${asked.map((r: { id: string }) => r.id).join(',')})&status=eq.offered&select=request_id`)).json() : [];
    const nOff = (id: string) => (Array.isArray(offers) ? offers : []).filter((o: { request_id: string }) => o.request_id === id).length;
    const fmt = (r: { what: string; pickup_place: string; dropoff_place: string; by_date: string | null; pay_cents: number | null; status: string }) =>
      `${r.what} · ${r.pickup_place} → ${r.dropoff_place}${r.by_date ? ' by ' + r.by_date : ''}${r.pay_cents ? ' · ⚡' + r.pay_cents / 100 : ''} · ${r.status}`;
    // Routes: their own travel posts vs open requests (town words on the route).
    const posts = await (await sb(`posts?author_id=eq.${me}&service_areas=cs.{travel}&select=details,title&order=created_at.desc&limit=20`)).json();
    const routeWords = new Set<string>();
    for (const p of (Array.isArray(posts) ? posts : []) as { details: Record<string, string> | null; title: string | null }[]) {
      `${p.details?.routeFrom ?? ''} ${p.details?.routeTo ?? ''}`.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3).forEach((w) => routeWords.add(w));
    }
    let onRoute: string[] = [];
    if (routeWords.size) {
      const open = await (await sb(`delivery_requests?status=eq.open&requester_id=neq.${me}&select=what,pickup_place,dropoff_place,by_date,pay_cents,status&order=created_at.desc&limit=60`)).json();
      onRoute = (Array.isArray(open) ? open : []).filter((r: { pickup_place: string; dropoff_place: string }) =>
        `${r.pickup_place} ${r.dropoff_place}`.toLowerCase().split(/[^a-z0-9]+/).some((w) => routeWords.has(w))).slice(0, 10).map(fmt);
    }
    return {
      ok: true, door: '/currentcy#deliveries',
      asked: asked.map((r: { id: string; what: string; pickup_place: string; dropoff_place: string; by_date: string | null; pay_cents: number | null; status: string }) => fmt(r) + (r.status === 'open' ? ` · ${nOff(r.id)} offer(s)` : '')),
      carrying: rows.filter((r: { requester_id: string }) => r.requester_id !== me).map(fmt),
      on_your_routes: routeWords.size ? onRoute : 'They have no travel posts with a route — suggest posting their next trip in Travel.',
    };
  }
  if (name === 'subscriptions') {
    const action = String(input.action ?? 'list');
    const rows = await (await sb(`budget_items?profile_id=eq.${me}&is_subscription=eq.true&select=id,label,amount_cents,cadence,renews_on,manage_url,billed_via&order=renews_on.asc.nullslast`)).json();
    const subs = (Array.isArray(rows) ? rows : []) as { id: string; label: string; amount_cents: number | null; cadence: string; renews_on: string | null; manage_url: string | null; billed_via: string | null }[];
    const door = { path: '/currentcy#subscriptions', label: 'Open your subscriptions' };
    const usd = (c: number | null) => (c == null ? null : Math.round(c) / 100);
    if (action === 'list') {
      const monthly = subs.reduce((t, r) => t + (r.amount_cents ?? 0) / (r.cadence === 'yearly' ? 12 : 1), 0);
      const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
      return {
        ok: true, door,
        subscriptions: subs.map((r) => ({ service: r.label, amount: usd(r.amount_cents), cadence: r.cadence, renews_on: r.renews_on, billed_via: r.billed_via, manage_url: r.manage_url })),
        monthly_total: Math.round(monthly) / 100,
        renewing_in_30_days: subs.filter((r) => r.renews_on && r.renews_on <= soon).map((r) => r.label),
      };
    }
    const service = String(input.service ?? '').trim().slice(0, 120);
    if (!service) return { ok: false, error: 'Name the subscription (service).' };
    const hit = subs.filter((r) => r.label.toLowerCase() === service.toLowerCase());
    if (action === 'cancelled') {
      if (!hit.length) return { ok: false, error: `No subscription is named "${service}" — list them first.`, subscriptions: subs.map((r) => r.label) };
      await sb(`budget_items?id=eq.${hit[0].id}&profile_id=eq.${me}`, { method: 'DELETE' });
      return { ok: true, change: `took ${service} off their subscriptions`, door, note: 'Offer a watch_for mail watch on this sender\'s receipts, so you notice if it charges again.' };
    }
    const patch: Record<string, unknown> = {};
    if (input.amount != null && Number.isFinite(Number(input.amount))) patch.amount_cents = Math.max(0, Math.round(Number(input.amount) * 100));
    if (['monthly', 'yearly'].includes(String(input.cadence))) patch.cadence = String(input.cadence);
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(input.renews_on ?? ''))) { patch.renews_on = String(input.renews_on); patch.renew_nudged_for = null; }
    const billed = String(input.billed_via ?? '').trim().slice(0, 120);
    if (billed) patch.billed_via = billed;
    let url = String(input.manage_url ?? '').trim();
    if (url && !/^https:\/\/\S+$/.test(url)) return { ok: false, error: 'manage_url has to be an https link.' };
    if (!url && billed) {
      if (/apple|app store|itunes/i.test(billed)) url = 'https://apps.apple.com/account/subscriptions';
      else if (/google play/i.test(billed)) url = 'https://play.google.com/store/account/subscriptions';
    }
    if (url) patch.manage_url = url.slice(0, 600);
    if (hit.length) {
      if (!Object.keys(patch).length) return { ok: true, unchanged: service, door };
      await sb(`budget_items?id=eq.${hit[0].id}&profile_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
      return { ok: true, change: `updated ${service}`, saved: patch, door };
    }
    if (action === 'update') return { ok: false, error: `No subscription is named "${service}" yet — add it.` };
    const res = await sb('budget_items', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
      profile_id: me, label: service, bucket: 'expense', direction: 'out', is_subscription: true,
      cadence: patch.cadence ?? 'monthly', amount_cents: patch.amount_cents ?? null, renews_on: patch.renews_on ?? null,
      manage_url: patch.manage_url ?? null, billed_via: patch.billed_via ?? null,
    }) });
    if (!res.ok) return { ok: false, error: 'Couldn’t add it — try again.' };
    return { ok: true, change: `added ${service} to their subscriptions`, saved: { ...patch, cadence: patch.cadence ?? 'monthly' }, door };
  }
  if (name === 'budget_line' && input.action === 'stop') {
    const what = String(input.what ?? input.label ?? '').trim().slice(0, 160);
    if (!what) return { ok: false, error: 'Which one stopped? Name it as my_lists budget shows it.' };
    const rows = await (await sb(`budget_standing?profile_id=eq.${me}&ends_on=is.null&label=ilike.${enc(what)}&select=id,label&limit=2`)).json();
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) return { ok: false, error: `Nothing open that keeps coming is called "${what}" — read my_lists budget.` };
    if (list.length > 1) return { ok: false, error: `Several are called "${what}".` };
    const today = new Date().toISOString().slice(0, 10);
    await sb(`budget_standing?id=eq.${list[0].id}&profile_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ends_on: today }) });
    return { ok: true, change: `ended "${list[0].label}" as of today — past months still count it` };
  }
  if (name === 'budget_line' && input.action === 'standing') {
    const label = String(input.label ?? '').trim().slice(0, 120);
    const what = String(input.what ?? '').trim().slice(0, 160);
    if (!what) return { ok: false, error: 'What keeps coming? e.g. "Organic produce box".' };
    const manner = ['gift', 'trade', 'lend', 'currentcy', 'other'].includes(String(input.manner)) ? String(input.manner) : 'gift';
    const repeat = ['weekly', 'biweekly', 'monthly'].includes(String(input.repeat)) ? String(input.repeat) : 'weekly';
    const cents = Math.round(Number(input.amount ?? 0) * 100);
    if (!(cents > 0)) return { ok: false, error: 'What would each one cost at the store? Ask, or give a fair guess and say so.' };
    let itemId: string | null = null;
    if (label) {
      const rows = await (await sb(`budget_items?profile_id=eq.${me}&post_id=is.null&bucket=eq.expense&label=ilike.${enc(label)}&select=id&limit=2`)).json();
      const list = Array.isArray(rows) ? rows : [];
      if (!list.length) return { ok: false, error: `No expense line is labeled "${label}" — read my_lists budget, or leave the label empty.` };
      if (list.length > 1) return { ok: false, error: `Several lines are labeled "${label}".` };
      itemId = list[0].id;
    }
    const starts = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date ?? '')) ? String(input.date) : new Date().toISOString().slice(0, 10);
    const until = /^\d{4}-\d{2}-\d{2}$/.test(String(input.until ?? '')) ? String(input.until) : null;
    if (until && until < starts) return { ok: false, error: 'It can\'t end before it starts.' };
    const from = String(input.from ?? '').trim().slice(0, 120) || null;
    const res = await sb('budget_standing', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
      profile_id: me, budget_item_id: itemId, label: what, from_name: from, manner, cents, cadence: repeat, starts_on: starts, ends_on: until,
    }) });
    if (!res.ok) return { ok: false, error: `It would not save: ${(await res.text()).slice(0, 120)}` };
    return { ok: true, change: `${what}${from ? ` from ${from}` : ''} now counts $${(cents / 100).toFixed(2)} ${repeat === 'weekly' ? 'every week' : repeat === 'biweekly' ? 'every two weeks' : 'every month'} as met${label ? ` on ${label}` : ''}, from ${starts}${until ? ` until ${until}` : ' with no end yet'}` };
  }
  if (name === 'budget_line' && input.action === 'log') {
    const label = String(input.label ?? '').trim().slice(0, 120);
    const kind = input.kind === 'spent' ? 'spent' : 'met';
    const manner = ['gift', 'trade', 'lend', 'currentcy', 'other'].includes(String(input.manner)) ? String(input.manner) : 'gift';
    const cents = Math.round(Number(input.amount ?? 0) * 100);
    if (!(cents > 0)) return { ok: false, error: kind === 'met' ? 'What would it have cost at the store? Ask, or give a fair guess and say so.' : 'How much did it cost?' };
    let itemId: string | null = null;
    if (label) {
      const rows = await (await sb(`budget_items?profile_id=eq.${me}&post_id=is.null&bucket=eq.expense&label=ilike.${enc(label)}&select=id&limit=2`)).json();
      const list = Array.isArray(rows) ? rows : [];
      if (!list.length) return { ok: false, error: `No expense line is labeled "${label}" — read my_lists budget, or log it with no label (not on a line).` };
      if (list.length > 1) return { ok: false, error: `Several lines are labeled "${label}".` };
      itemId = list[0].id;
    }
    const onDate = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date ?? '')) ? String(input.date) : undefined;
    const what = String(input.what ?? '').trim().slice(0, 160) || null;
    const res = await sb('budget_entries', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
      profile_id: me, budget_item_id: itemId, kind, manner: kind === 'met' ? manner : null, label: what, cents, ...(onDate ? { on_date: onDate } : {}),
    }) });
    if (!res.ok) return { ok: false, error: `It would not save: ${(await res.text()).slice(0, 120)}` };
    return { ok: true, change: `logged ${kind === 'met' ? `$${(cents / 100).toFixed(2)} met by the network (${manner})` : `$${(cents / 100).toFixed(2)} spent`}${label ? ` on ${label}` : ''}${what ? ` — ${what}` : ''}` };
  }
  if (name === 'budget_line') {
    const label = String(input.label ?? '').trim().slice(0, 120);
    if (!label) return { ok: false, error: 'A budget line needs a label.' };
    if (input.action === 'remove') {
      const rows = await (await sb(`budget_items?profile_id=eq.${me}&post_id=is.null&label=ilike.${enc(label)}&select=id&limit=2`)).json();
      const list = Array.isArray(rows) ? rows : [];
      if (!list.length) return { ok: false, error: `No budget line is labeled "${label}" — read my_lists budget.` };
      if (list.length > 1) return { ok: false, error: `Several lines are labeled "${label}" — remove it on the Budget card.` };
      await sb(`budget_items?id=eq.${list[0].id}&profile_id=eq.${me}`, { method: 'DELETE' });
      return { ok: true, change: `removed the budget line "${label}"` };
    }
    const bucket = ['expense', 'income', 'gift', 'need'].includes(String(input.bucket)) ? String(input.bucket) : 'expense';
    const cadence = ['once', 'monthly', 'yearly'].includes(String(input.cadence)) ? String(input.cadence) : 'monthly';
    const amt = Math.max(0, Math.round(Number(input.amount ?? 0) * 100));
    const onDate = cadence === 'once' && /^\d{4}-\d{2}-\d{2}$/.test(String(input.date ?? '')) ? String(input.date) : null;
    const res = await sb('budget_items', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
      profile_id: me, label, amount_cents: amt, bucket, direction: bucket === 'income' || bucket === 'gift' ? 'in' : 'out', cadence, on_date: onDate,
    }) });
    if (!res.ok) return { ok: false, error: `The line would not save: ${(await res.text()).slice(0, 120)}` };
    return { ok: true, change: `added "${label}" to their budget (${bucket}, ${(amt / 100).toFixed(2)}, ${cadence}${onDate ? ` on ${onDate}` : ''})` };
  }

  if (name === 'drive_folder') {
    const folder = String(input.folder ?? '').trim().slice(0, 240);
    if (!folder) return { ok: false, error: 'Name the folder.' };
    const flist = await myFolders(me);
    const pick = async (nm: string) => resolveMyFolder(me, nm, flist);
    if (input.action === 'create') {
      let parent: MyFolder | null = null;
      const inside = String(input.inside ?? '').trim();
      if (inside) {
        const p = await pick(inside);
        if (!p.folder) return { ok: false, error: p.error };
        parent = p.folder;
      }
      const nm = folder.slice(0, 120);
      const res = await sb('collections', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ owner_id: me, name: nm, kind: 'collection', ...(parent ? { parent_id: parent.id } : {}) }) });
      if (!res.ok) return { ok: false, error: 'The folder would not save.' };
      return { ok: true, change: `created the private folder "${nm}"${parent ? ` inside "${parent.path}"` : ' at the top of their Drive'}` };
    }
    const r1 = await pick(folder);
    if (!r1.folder) return { ok: false, error: r1.error };
    const f1 = r1.folder;
    const fl = [f1];
    if (input.action === 'rename') {
      const nn = String(input.new_name ?? '').trim().slice(0, 120);
      if (!nn) return { ok: false, error: 'What should it be called? Give new_name.' };
      const res = await sb(`collections?id=eq.${f1.id}&owner_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ name: nn }) });
      if (!res.ok) return { ok: false, error: 'It would not rename.' };
      return { ok: true, change: `renamed the folder "${f1.path}" to "${nn}"` };
    }
    if (input.action === 'move') {
      const into = String(input.into ?? '').trim();
      let target: MyFolder | null = null;
      if (into) {
        const t = await pick(into);
        if (!t.folder) return { ok: false, error: t.error };
        target = t.folder;
      }
      const res = await sb(`collections?id=eq.${f1.id}&owner_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ parent_id: target ? target.id : null }) });
      if (!res.ok) {
        const txt = await res.text();
        const m = /"message"\s*:\s*"([^"]+)"/.exec(txt)?.[1];
        return { ok: false, error: m ?? 'It would not move.' };
      }
      return { ok: true, change: target ? `moved the folder "${f1.name}" inside "${target.path}"` : `moved the folder "${f1.name}" to the top of their Drive` };
    }
    const ft = String(input.file_title ?? '').trim();
    if (ft && (input.action === 'add' || input.action === 'remove')) {
      // An uploaded Drive file, by its exact title among the member's OWN
      // files (founder parity ask 2026-11-19: KJ's .docx superbills). Only
      // the title is read — never the file's contents.
      const fr = await sb(`drive_files?profile_id=eq.${me}&title=ilike.${encodeURIComponent(ft.replace(/[%_*]/g, ''))}&select=id,title&limit=5`);
      const files = fr.ok ? await fr.json() as { id: string; title: string }[] : [];
      if (!files.length) return { ok: false, error: `No uploaded file titled "${ft}" in their Drive.` };
      if (files.length > 1) return { ok: false, error: `Several uploaded files are titled "${ft}" — do this one from Drive.` };
      const file = files[0];
      if (input.action === 'remove') {
        await sb(`collection_items?collection_id=eq.${fl[0].id}&target_type=eq.file&target_id=eq.${file.id}`, { method: 'DELETE' });
        return { ok: true, change: `took the file "${file.title}" out of "${fl[0].name}"` };
      }
      const cntf = await sb(`collection_items?collection_id=eq.${fl[0].id}&select=target_id`, { headers: { Prefer: 'count=exact' } });
      const posf = Number(cntf.headers.get('content-range')?.split('/')[1] ?? '0');
      const resf = await sb('collection_items', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ collection_id: fl[0].id, target_type: 'file', target_id: file.id, position: posf }) });
      if (!resf.ok) return { ok: false, error: `It would not add: ${(await resf.text()).slice(0, 100)}` };
      return { ok: true, change: `filed "${file.title}" in the folder "${fl[0].name}"` };
    }
    const pt = String(input.post_title ?? '').trim();
    if (!pt) return { ok: false, error: 'Which post (post_title) or uploaded file (file_title)? Give its exact title.' };
    const post = await findPost(sb, me, pt, sharedPostId, false);
    if (post === 'many') return { ok: false, error: `Several posts are titled "${pt}" — do this one from the post's own page.` };
    if (!post) return { ok: false, error: `No post titled "${pt}" among their own, their saved, or the one shared here.` };
    if (input.action === 'remove') {
      await sb(`collection_items?collection_id=eq.${fl[0].id}&target_type=eq.post&target_id=eq.${post.id}`, { method: 'DELETE' });
      return { ok: true, change: `took "${post.title}" out of "${fl[0].name}"` };
    }
    const cnt = await sb(`collection_items?collection_id=eq.${fl[0].id}&select=target_id`, { headers: { Prefer: 'count=exact' } });
    const pos = Number(cnt.headers.get('content-range')?.split('/')[1] ?? '0');
    const res = await sb('collection_items', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ collection_id: fl[0].id, target_type: 'post', target_id: post.id, position: pos }) });
    if (!res.ok) {
      const txt = await res.text();
      return { ok: false, error: /weav/i.test(txt) ? 'Its author keeps that piece out of other people\'s collections.' : `It would not add: ${txt.slice(0, 100)}` };
    }
    return { ok: true, change: `added "${post.title}" to the folder "${fl[0].name}"` };
  }

  if (name === 'drive_doc') {
    let photoNote = '';
    type Tab = { name: string; cells: string[][]; fmt?: Record<string, unknown>; frozen?: number; charts?: unknown[]; cond?: unknown[] };
    // Charts and color rules (founder 2026-11-14 — Sheets' second floor), the
    // same shapes the sheet editor stores.
    const RANGE = /^\$?[A-Z]{1,3}\$?\d{1,6}(:\$?[A-Z]{1,3}\$?\d{1,6})?$/;
    const rid = () => Math.random().toString(36).slice(2, 10);
    const cleanCharts = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 6).flatMap((c: { type?: string; range?: string; title?: string }) => {
      const range = String(c?.range ?? '').toUpperCase().replace(/\s/g, '');
      if (!RANGE.test(range)) return [];
      const type = ['column', 'bar', 'line', 'pie'].includes(String(c.type)) ? c.type : 'column';
      return [{ id: rid(), type, range, title: String(c.title ?? '').slice(0, 80) }];
    });
    const STY: Record<string, Record<string, unknown>> = {
      green: { bg: '#dcefd9', color: '#24572c' }, red: { bg: '#f8dcd6', color: '#8c2a1e' }, yellow: { bg: '#fbefc4', color: '#6b5310' },
      peach: { bg: '#fde3cf', color: '#8a4517' }, bold: { bold: true },
    };
    const OPS = ['gt', 'lt', 'gte', 'lte', 'eq', 'neq', 'between', 'contains', 'empty', 'notempty', 'scale'];
    const cleanRules = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 10).flatMap((r: { range?: string; op?: string; value?: string; value2?: string; style?: string }) => {
      const range = String(r?.range ?? '').toUpperCase().replace(/\s/g, '');
      if (!RANGE.test(range) || !OPS.includes(String(r.op))) return [];
      if (r.op === 'scale') return [{ id: rid(), range, op: 'scale', lo: '#ffffff', hi: r.style === 'red' ? '#e8866d' : '#7fb685' }];
      return [{ id: rid(), range, op: r.op, a: r.value != null ? String(r.value).slice(0, 60) : undefined, b: r.value2 != null ? String(r.value2).slice(0, 60) : undefined, ...(STY[String(r.style)] ?? STY.green) }];
    });
    // Photos from the member's own message, copied into their private Drive
    // storage and placed as <img data-store="drive/…"> — the doc editor's own
    // image shape (src/lib/officeMedia.ts), signed for whoever may open the doc.
    const photoHtml = async (): Promise<{ html: string; n: number; note?: string }> => {
      const nums = (Array.isArray(input.photos) ? input.photos : []).map(Number).filter((x) => x >= 1 && x <= 20);
      if (!nums.length) return { html: '', n: 0 };
      const base = Deno.env.get('SUPABASE_URL') ?? ''; const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
      const out: string[] = []; let missing = 0;
      for (const k of [...new Set(nums)].slice(0, 8)) {
        const url = photoUrls[k - 1];
        if (!url || !url.startsWith(`${base}/storage/v1/object/`)) { missing++; continue; }
        try {
          const r = await fetch(url);
          if (!r.ok) { missing++; continue; }
          const type = r.headers.get('content-type') ?? 'image/jpeg';
          if (!/^image\//.test(type)) { missing++; continue; }
          const bytes = new Uint8Array(await r.arrayBuffer());
          if (bytes.length > 12_000_000) { missing++; continue; }
          const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
          const path = `${me}/office-ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
          const up = await fetch(`${base}/storage/v1/object/drive/${path}`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': type }, body: bytes });
          if (!up.ok) { missing++; continue; }
          out.push(`<p><img data-store="drive/${path}" alt="Photo ${k}" style="width: 100%"></p>`);
        } catch { missing++; }
      }
      return { html: out.join(''), n: out.length, ...(missing ? { note: `${missing} photo${missing === 1 ? '' : 's'} could not be placed (only photos attached to this very message can be).` } : {}) };
    };
    type SlideT = { title: string; body: string; body2?: string; layout?: string; notes?: string };
    type DocRow = { id: string; kind: string; title: string; body: string | null; data: { cells?: string[][]; sheets?: Tab[]; slides?: SlideT[]; html?: string; theme?: string } | null; updated_at: string };
    const KIND_WORD: Record<string, string> = { doc: 'doc', sheet: 'spreadsheet', slides: 'presentation' };
    const LAYOUTS = ['title', 'bullets', 'text', 'two', 'section', 'quote', 'big'];
    const THEMES = ['paper', 'ink', 'moss', 'peach', 'sky', 'clay', 'mono'];
    const cleanRows = (v: unknown): string[][] => (Array.isArray(v) ? v : []).slice(0, 1000)
      .map((r) => (Array.isArray(r) ? r : [r]).slice(0, 52).map((c) => String(c ?? '').slice(0, 1000)));
    const cleanSlides = (v: unknown): SlideT[] => (Array.isArray(v) ? v : []).slice(0, 80).map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      const sl: SlideT = { title: String(o.title ?? '').slice(0, 200), body: String(o.body ?? '').slice(0, 3000) };
      if (o.body2) sl.body2 = String(o.body2).slice(0, 3000);
      if (typeof o.layout === 'string' && LAYOUTS.includes(o.layout)) sl.layout = o.layout;
      if (o.notes) sl.notes = String(o.notes).slice(0, 3000);
      return sl;
    });
    const tabsOf = (d: DocRow['data']): Tab[] => (d?.sheets?.length ? d.sheets : [{ name: 'Sheet1', cells: d?.cells ?? [['']] }]);
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inl = (t: string) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>').replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
    const mdToHtml = (md: string) => {
      const out: string[] = []; let list = '';
      const close = () => { if (list) { out.push(list === 'ol' ? '</ol>' : '</ul>'); list = ''; } };
      for (const l of md.replace(/\r/g, '').split('\n')) {
        let m: RegExpExecArray | null;
        if ((m = /^(#{1,3})\s+(.*)$/.exec(l))) { close(); out.push(`<h${m[1].length}>${inl(m[2])}</h${m[1].length}>`); continue; }
        if ((m = /^\s*[-*•]\s+\[( |x)\]\s+(.*)$/i.exec(l))) { if (list !== 'chk') { close(); out.push('<ul class="chk">'); list = 'chk'; } out.push(`<li data-checked="${m[1].toLowerCase() === 'x'}">${inl(m[2])}</li>`); continue; }
        if ((m = /^\s*[-*•]\s+(.*)$/.exec(l))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inl(m[1])}</li>`); continue; }
        if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(l))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inl(m[1])}</li>`); continue; }
        if (/^\s*(---|\*\*\*)\s*$/.test(l)) { close(); out.push('<hr>'); continue; }
        if ((m = /^>\s?(.*)$/.exec(l))) { close(); out.push(`<blockquote>${inl(m[1])}</blockquote>`); continue; }
        close(); out.push(l.trim() ? `<p>${inl(l)}</p>` : '<p><br></p>');
      }
      close(); return out.join('');
    };
    const plain = (md: string) => md.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,3}\s+/gm, '');
    const door = (d: { id: string; title: string }) => ({ path: `/docs/${d.id}`, label: `Open ${d.title.slice(0, 40)} →` });
    const toFolder = async (docId: string, folderName: string): Promise<string | null> => {
      const fn = folderName.trim().slice(0, 80);
      if (!fn) return null;
      let col = ((await (await sb(`collections?owner_id=eq.${me}&space_id=is.null&name=ilike.${enc(fn)}&select=id,name&limit=2`)).json()) ?? []) as { id: string; name: string }[];
      if (col.length > 1) return `Several folders are named "${fn}" — skipped the folder.`;
      if (!col.length) {
        const r = await sb('collections', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ owner_id: me, name: fn, is_public: false, kind: 'collection' }) });
        col = ((await r.json().catch(() => null)) ?? []) as { id: string; name: string }[];
        if (!col[0]) return 'couldn\'t make that folder';
      }
      const cnt = ((await (await sb(`collection_items?collection_id=eq.${col[0].id}&select=target_id`)).json()) ?? []) as unknown[];
      await sb('collection_items', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ collection_id: col[0].id, target_type: 'doc', target_id: docId, position: cnt.length }) });
      return `filed it in the folder "${col[0].name}"`;
    };
    const op = String(input.op ?? '');
    if (op === 'list') {
      const rows = ((await (await sb(`chat_docs?created_by=eq.${me}&chat_id=is.null&select=title,kind,updated_at&order=updated_at.desc&limit=60`)).json()) ?? []) as DocRow[];
      return { ok: true, files: rows.map((r) => `"${r.title}" · ${KIND_WORD[r.kind] ?? r.kind} · edited ${r.updated_at.slice(0, 10)}`) };
    }
    if (op === 'create') {
      const kind = String(input.kind ?? 'doc');
      if (!['doc', 'sheet', 'slides'].includes(kind)) return { ok: false, error: 'kind is doc, sheet or slides.' };
      const title = String(input.title ?? '').trim().slice(0, 120) || `Untitled ${KIND_WORD[kind]}`;
      let data: Record<string, unknown> = {};
      let body: string | null = null;
      if (kind === 'sheet') {
        const rows = cleanRows(input.rows).length ? cleanRows(input.rows) : [['']];
        const tabName = String(input.tab ?? '').trim().slice(0, 40) || 'Sheet1';
        const fmt: Record<string, unknown> = {};
        if (rows.length > 1) rows[0].forEach((_, c) => { fmt[`0,${c}`] = { b: true }; });
        const t: Tab = { name: tabName, cells: rows, fmt, frozen: rows.length > 1 ? 1 : 0 };
        const ch = cleanCharts(input.charts), cr = cleanRules(input.rules);
        if (ch.length) t.charts = ch;
        if (cr.length) t.cond = cr;
        data = { sheets: [t], cells: rows };
      } else if (kind === 'slides') {
        const sl = cleanSlides(input.slides);
        data = { theme: THEMES.includes(String(input.theme)) ? input.theme : 'paper', slides: sl.length ? sl : [{ title, body: '', layout: 'title' }] };
      } else {
        const md = String(input.body ?? '').slice(0, 60000);
        const ph = await photoHtml();
        body = plain(md); data = { html: input.photo_place === 'end' ? mdToHtml(md) + ph.html : ph.html + mdToHtml(md) };
        if (ph.n) photoNote = `with ${ph.n} photo${ph.n === 1 ? '' : 's'} placed`;
        if (ph.note) photoNote = [photoNote, ph.note].filter(Boolean).join('; ');
      }
      const r = await sb('chat_docs', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
        chat_id: null, kind, title, body, data, created_by: me, updated_by: me,
      }) });
      const row = (await r.json().catch(() => null)) as DocRow[] | null;
      if (!r.ok || !row?.[0]) return { ok: false, error: 'Drive didn\'t take it — try again.' };
      const filed = input.folder ? await toFolder(row[0].id, String(input.folder)) : null;
      return { ok: true, change: `created the ${KIND_WORD[kind]} "${title}" in their Drive${photoNote ? ` (${photoNote})` : ''}${filed ? `, ${filed}` : ''}`, door: door(row[0]) };
    }
    const t0 = String(input.title ?? '').trim();
    if (!t0) return { ok: false, error: 'Which file? Give its exact title (op list shows them).' };
    const found = ((await (await sb(`chat_docs?created_by=eq.${me}&chat_id=is.null&title=ilike.${enc(t0)}&select=id,kind,title,body,data,updated_at&limit=3`)).json()) ?? []) as DocRow[];
    if (found.length !== 1) return { ok: false, error: found.length ? `Several of their files are titled "${t0}".` : `No file of theirs is titled "${t0}" — op list shows them.` };
    const d = found[0];
    if (op === 'read') {
      return {
        ok: true, title: d.title, kind: KIND_WORD[d.kind] ?? d.kind,
        ...(d.kind === 'doc' ? { body: (d.body ?? '').slice(0, 20000) } : {}),
        ...(d.kind === 'sheet' ? { tabs: tabsOf(d.data).map((t) => ({ name: t.name, rows: t.cells.slice(0, 300) })) } : {}),
        ...(d.kind === 'slides' ? { theme: d.data?.theme ?? 'paper', slides: d.data?.slides ?? [] } : {}),
        door: door(d),
      };
    }
    if (op === 'add_to_folder') {
      const filed = await toFolder(d.id, String(input.folder ?? ''));
      if (!filed) return { ok: false, error: 'Which folder? Give its name.' };
      return { ok: true, change: `${filed} — "${d.title}"`, door: door(d) };
    }
    if (op !== 'update') return { ok: false, error: 'op is list, read, create, update or add_to_folder.' };
    const patch: Record<string, unknown> = { updated_by: me, updated_at: new Date().toISOString() };
    const did: string[] = [];
    const newTitle = String(input.new_title ?? '').trim().slice(0, 120);
    if (newTitle) { patch.title = newTitle; did.push(`renamed it "${newTitle}"`); }
    if (d.kind === 'doc') {
      const html0 = d.data?.html ?? mdToHtml(d.body ?? '');
      if (typeof input.body === 'string') { patch.body = plain(input.body).slice(0, 60000); patch.data = { ...(d.data ?? {}), html: mdToHtml(input.body) }; did.push('rewrote its words'); }
      else if (typeof input.append_text === 'string' && input.append_text.trim()) {
        patch.body = `${(d.body ?? '').trimEnd()}\n\n${plain(input.append_text)}`.trimStart().slice(0, 60000);
        patch.data = { ...(d.data ?? {}), html: html0 + mdToHtml(input.append_text) };
        did.push('added to the end');
      }
      if (Array.isArray(input.photos) && input.photos.length) {
        const ph = await photoHtml();
        if (ph.n) {
          const cur = ((patch.data as { html?: string } | undefined)?.html) ?? html0;
          patch.data = { ...(d.data ?? {}), ...((patch.data as object) ?? {}), html: input.photo_place === 'end' ? cur + ph.html : ph.html + cur };
          did.push(`placed ${ph.n} photo${ph.n === 1 ? '' : 's'}`);
        }
        if (ph.note) did.push(ph.note);
      }
    } else if (d.kind === 'sheet') {
      const tabs = tabsOf(d.data).map((t) => ({ ...t, cells: t.cells.map((r) => [...r]) }));
      const tabName = String(input.tab ?? '').trim().slice(0, 40);
      let ti = tabName ? tabs.findIndex((t) => t.name.toLowerCase() === tabName.toLowerCase()) : 0;
      if (ti < 0 && (input.rows || input.append_rows)) { tabs.push({ name: tabName, cells: [['']] }); ti = tabs.length - 1; did.push(`added the tab "${tabName}"`); }
      if (ti >= 0) {
        let cells = tabs[ti].cells;
        if (cleanRows(input.rows).length) { cells = cleanRows(input.rows); did.push(`set ${cells.length} rows`); }
        const add = cleanRows(input.append_rows);
        if (add.length) {
          const blank = (r: string[]) => r.every((c) => !String(c).trim());
          while (cells.length && blank(cells[cells.length - 1])) cells = cells.slice(0, -1);
          cells = [...cells, ...add]; did.push(`added ${add.length} row${add.length === 1 ? '' : 's'}`);
        }
        tabs[ti] = { ...tabs[ti], cells: cells.slice(0, 2000) };
        const ch = cleanCharts(input.charts), cr = cleanRules(input.rules);
        if (ch.length) { tabs[ti].charts = [...(tabs[ti].charts ?? []), ...ch]; did.push(`added ${ch.length} chart${ch.length === 1 ? '' : 's'}`); }
        if (cr.length) { tabs[ti].cond = [...(tabs[ti].cond ?? []), ...cr]; did.push(`added ${cr.length} color rule${cr.length === 1 ? '' : 's'}`); }
        if (input.rows || input.append_rows || ch.length || cr.length) patch.data = { ...(d.data ?? {}), sheets: tabs, cells: tabs[0].cells };
      }
    } else if (d.kind === 'slides') {
      let sl = d.data?.slides ?? [];
      if (cleanSlides(input.slides).length) { sl = cleanSlides(input.slides); did.push(`set ${sl.length} slides`); }
      const add = cleanSlides(input.append_slides);
      if (add.length) { sl = [...sl.filter((x) => x.title.trim() || x.body.trim()), ...add]; did.push(`added ${add.length} slide${add.length === 1 ? '' : 's'}`); }
      // EDIT IN PLACE (2026-12-04, Courses: "put these notes under slide 1").
      const edits = (Array.isArray(input.edit_slides) ? input.edit_slides : []) as { slide?: unknown; title?: unknown; body?: unknown; notes?: unknown; append_notes?: unknown }[];
      const missed: number[] = []; let edited = 0;
      if (edits.length) {
        sl = sl.map((x) => ({ ...x }));
        for (const e of edits.slice(0, 60)) {
          const n = Math.round(Number(e?.slide));
          if (!(n >= 1 && n <= sl.length)) { missed.push(n); continue; }
          const t = sl[n - 1] as Record<string, unknown>;
          if (e.title !== undefined) t.title = String(e.title).slice(0, 300);
          if (e.body !== undefined) t.body = String(e.body).slice(0, 5000);
          if (e.notes !== undefined) t.notes = String(e.notes).slice(0, 5000);
          if (e.append_notes !== undefined && String(e.append_notes).trim()) {
            const cur = String(t.notes ?? '').trim();
            t.notes = (cur ? cur + '\n\n' : '') + String(e.append_notes).trim().slice(0, 5000);
          }
          edited++;
        }
        if (edited) did.push(`edited ${edited} slide${edited === 1 ? '' : 's'}`);
        if (missed.length) did.push(`skipped slide number${missed.length === 1 ? '' : 's'} ${missed.join(', ')} (the deck has ${sl.length})`);
      }
      const theme = THEMES.includes(String(input.theme)) ? String(input.theme) : null;
      if (theme) did.push(`switched the theme to ${theme}`);
      if (input.slides || input.append_slides || theme || edited) patch.data = { ...(d.data ?? {}), slides: sl.slice(0, 120), ...(theme ? { theme } : {}) };
    }
    const filed = input.folder ? await toFolder(d.id, String(input.folder)) : null;
    if (!did.length && !filed) return { ok: false, error: 'Nothing to change — pass body/append_text, rows/append_rows (+tab), slides/append_slides/theme, new_title or folder.' };
    if (did.length) {
      const r = await sb(`chat_docs?id=eq.${d.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
      if (!r.ok) return { ok: false, error: 'Drive didn\'t save that — try again.' };
    }
    return { ok: true, change: `${[...did, ...(filed ? [filed] : [])].join(', ')} in "${newTitle || d.title}"`, door: door({ id: d.id, title: newTitle || d.title }) };
  }

  if (name === 'save_or_hide_post') {
    const pt = String(input.post_title ?? '').trim();
    const post = await findPost(sb, me, pt, sharedPostId, true);
    if (post === 'many') return { ok: false, error: `Several posts are titled "${pt}" — do this from the post itself.` };
    if (!post) return { ok: false, error: `No post titled "${pt}" that they can see.` };
    if (input.action === 'hide') {
      await sb('hidden_posts', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ profile_id: me, post_id: post.id }) });
      return { ok: true, change: `hid "${post.title}" from their feeds` };
    }
    if (input.action === 'unsave') {
      await sb(`saved_items?profile_id=eq.${me}&target_type=eq.post&target_id=eq.${post.id}`, { method: 'DELETE' });
      return { ok: true, change: `took "${post.title}" out of their Drive` };
    }
    await sb('saved_items', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ profile_id: me, target_type: 'post', target_id: post.id }) });
    return { ok: true, change: `saved "${post.title}" to their Drive` };
  }

  if (name === 'my_shelf') {
    const LABEL: Record<string, string> = { want: 'Want to', reading: 'In progress', done: 'Finished' };
    if (input.action === 'list') {
      const rows = await (await sb(`library_shelf?profile_id=eq.${me}&select=post_id,status,updated_at&order=updated_at.desc&limit=60`)).json();
      const list = (Array.isArray(rows) ? rows : []) as { post_id: string; status: string; updated_at: string }[];
      if (!list.length) return { ok: true, shelf: [], note: 'Their shelf is empty.' };
      const posts = await (await sb(`posts?id=in.(${list.map((r) => r.post_id).join(',')})&select=id,title,body,details`)).json();
      const byId = new Map((Array.isArray(posts) ? posts : []).map((p: { id: string; title: string | null; body: string | null; details: Record<string, unknown> | null }) => [p.id, p]));
      return {
        ok: true,
        shelf: list.flatMap((r) => {
          const p = byId.get(r.post_id) as { id: string; title: string | null; body: string | null; details: Record<string, unknown> | null } | undefined;
          if (!p) return [];
          if (p.details?.aiExcluded) return [`(a piece its author keeps out of every assistant's reach) · ${LABEL[r.status]}`];
          return [`"${p.title || (p.body ?? '').slice(0, 60)}" · ${LABEL[r.status]} · since ${r.updated_at.slice(0, 10)} · /posts/${p.id}`];
        }),
      };
    }
    const pt = String(input.post_title ?? '').trim();
    if (!pt) return { ok: false, error: 'Name the piece by its exact title.' };
    const libs = await (await sb(`posts?title=ilike.${enc(pt)}&service_areas=cs.{library}&or=(is_public.eq.true,author_id.eq.${me})&select=id,title&limit=3`)).json();
    const cands = (Array.isArray(libs) ? libs : []) as { id: string; title: string }[];
    if (!cands.length) return { ok: false, error: `No Library piece titled "${pt}" that they can see.` };
    if (cands.length > 1) return { ok: false, error: `Several Library pieces are titled "${pt}" — use the shelf buttons on the piece itself.` };
    const post = cands[0];
    if (input.action === 'remove') {
      await sb(`library_shelf?profile_id=eq.${me}&post_id=eq.${post.id}`, { method: 'DELETE' });
      return { ok: true, change: `took "${post.title}" off their shelf` };
    }
    const status = ['want', 'reading', 'done'].includes(String(input.status)) ? String(input.status) : 'want';
    const res = await sb('library_shelf?on_conflict=profile_id,post_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ profile_id: me, post_id: post.id, status, updated_at: new Date().toISOString() }) });
    if (!res.ok) return { ok: false, error: 'The shelf didn\'t save that — try again.' };
    return { ok: true, change: `put "${post.title}" on their shelf as ${LABEL[status]}`, door: { label: 'Open your shelf', path: '/library?view=shelf' } };
  }

  if (name === 'find_travel') {
    const giftedOnly = input.gifted_for_me === true;
    const q = String(input.query ?? '').trim() || (giftedOnly ? 'stay' : '');
    if (!q) return { ok: false, error: 'Say where they are headed — e.g. "ride to Santa Fe".' };
    const t = parseTravelQuery(q);
    // Gifted nights (founder 2026-12-05): marked only for a member whose OWN
    // identities the host named (or anyone-in-need gifts).
    const myTags = await (async () => {
      const r = await (await sb(`profiles?id=eq.${me}&select=identity_tags`)).json();
      const t0 = Array.isArray(r) && r[0] && Array.isArray(r[0].identity_tags) ? r[0].identity_tags as string[] : [];
      return new Set(t0.map((x) => String(x).trim().toLowerCase()));
    })();
    const giftFor = (d: Record<string, unknown> | null): { who: string; lead: number; max: number; instant: boolean } | null => {
      const g = d?.gift as { on?: boolean; forIdentities?: unknown; anyone?: boolean; leadDays?: number; maxNights?: number; instant?: boolean } | undefined;
      if (!g || g.on !== true || typeof d?.resourceId !== 'string') return null;
      const names = Array.isArray(g.forIdentities) ? (g.forIdentities as unknown[]).filter((n): n is string => typeof n === 'string') : [];
      if (!(g.anyone === true || names.some((n) => myTags.has(n.trim().toLowerCase())))) return null;
      return { who: g.anyone === true ? 'anyone in need' : names.join(', '), lead: Number(g.leadDays ?? 14), max: Number(g.maxNights ?? 7), instant: g.instant === true };
    };
    const rows = await (await sb(`posts?service_areas=cs.{travel}&is_public=eq.true&author_id=neq.${me}&select=id,title,body,details,created_at,author:profiles!posts_author_id_fkey(full_name),author_space:spaces!posts_author_space_id_fkey(name)&order=created_at.desc&limit=200`)).json();
    const list = (Array.isArray(rows) ? rows : []) as { id: string; title: string | null; body: string | null; location?: string | null; details: Record<string, unknown> | null; author?: { full_name?: string } | null; author_space?: { name?: string } | null }[];
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date ?? '')) ? String(input.date) : null;
    const hits = list.filter((p) => {
      if (p.details?.demo) return false;
      if (giftedOnly) {
        if (!giftFor(p.details)) return false;
        if (/\b(anywhere|stay|stays|free|gift|gifted)\b/i.test(q) && !isRouteQuery(t)) return true;
      }
      if (isRouteQuery(t) ? !matchesTravel(p, t) : !matchesTravel(p, { ...t, words: t.words })) return false;
      if (day) {
        const from = typeof p.details?.availFrom === 'string' ? p.details.availFrom as string : null;
        const to = typeof p.details?.availTo === 'string' ? p.details.availTo as string : from;
        if (from && (day < from || (to && day > to))) return false;
      }
      return true;
    }).slice(0, 8);
    const read = describeTravelQuery(t);
    if (!hits.length && giftedOnly) return { ok: true, reading: read, matches: [], note: 'No stay is giving nights to them right now — gifts follow the identities on their profile, so if one fits that isn\'t there yet, they can add it. Ordinary stays may still match without gifted_for_me.' };
    if (!hits.length) return { ok: true, reading: read, matches: [], note: 'Nothing open on Lichen matches yet. Offer to post a "headed there" ask (draft_post, areas travel, modes iso) — the matcher bells them when a matching ride or stay is posted.' };
    return {
      ok: true, reading: read,
      matches: hits.map((p) => {
        const d = p.details ?? {};
        const route = [d.routeFrom, d.routeTo].filter((x) => typeof x === 'string' && x).join(' → ');
        const modes = Array.isArray(d.modes) ? (d.modes as string[]).join('/') : (typeof d.mode === 'string' ? d.mode : '');
        return [
          `"${p.title || (p.body ?? '').slice(0, 60)}"`,
          `by ${p.author_space?.name ?? p.author?.full_name ?? 'a member'}`,
          postTravelKind(p) ?? '', route, typeof d.location === 'string' && !route ? d.location : '',
          typeof d.availFrom === 'string' ? `${d.availFrom}${typeof d.availTo === 'string' ? '–' + d.availTo : ''}` : '',
          modes === 'iso' || (Array.isArray(d.modes) && (d.modes as string[]).includes('iso')) ? 'an ASK (someone headed there)' : modes,
          typeof d.price === 'string' ? d.price : '', typeof d.seats === 'number' ? `${d.seats} seats` : '', typeof d.sleeps === 'number' ? `sleeps ${d.sleeps}` : '',
          (() => { const g = giftFor(p.details); return g ? `GIFTED NIGHTS — free for them (host gives to ${g.who}; nights still open within ${g.lead} days, up to ${g.max} a stay; ${g.instant ? 'the host lets them book instantly' : 'by request, the host says yes'})` : ''; })(),
          `/posts/${p.id}`,
        ].filter(Boolean).join(' · ');
      }),
      door: { label: 'Open Travel', path: '/travel' },
    };
  }

  if (name === 'find_art') {
    const q = String(input.query ?? '').trim().toLowerCase();
    const words = q.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
    const rows = await (await sb(`posts?service_areas=cs.{art}&is_public=eq.true&author_id=neq.${me}&linked_event_id=is.null&select=id,title,body,details,author:profiles!posts_author_id_fkey(full_name),author_space:spaces!posts_author_space_id_fkey(name)&order=created_at.desc&limit=200`)).json();
    const MANNERS = ['gift', 'free', 'trade', 'lend', 'borrow', 'rent', 'sale', 'paid', 'sliding'];
    type ArtRow = { id: string; title: string | null; body: string | null; details: Record<string, unknown> | null; author?: { full_name?: string } | null; author_space?: { name?: string } | null };
    const list = (Array.isArray(rows) ? rows : []) as ArtRow[];
    const hits = list.filter((p) => {
      const d = p.details ?? {};
      if (d.demo || d.aiExcluded) return false;
      const modes = Array.isArray(d.modes) ? d.modes as string[] : [];
      if (input.available === true && !modes.some((m) => MANNERS.includes(m))) return false;
      if (input.commissions === true && d.commissions !== true) return false;
      if (!words.length) return true;
      const hay = [p.title, p.body, d.artMedium, d.artSize, p.author_space?.name, p.author?.full_name].filter((x) => typeof x === 'string').join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    }).slice(0, 8);
    if (!hits.length) return { ok: true, matches: [], note: 'Nothing in the Art room matches yet.', door: { label: 'Open Art', path: '/art' } };
    return {
      ok: true,
      matches: hits.map((p) => {
        const d = p.details ?? {};
        const modes = Array.isArray(d.modes) ? (d.modes as string[]).filter((m) => MANNERS.includes(m)).join('/') : '';
        return [
          `"${p.title || (p.body ?? '').slice(0, 60)}"`,
          `by ${p.author_space?.name ?? p.author?.full_name ?? 'a member'}`,
          [d.artMedium, d.artSize, d.artYear].filter((x) => typeof x === 'string' && x).join(', '),
          modes, typeof d.price === 'string' ? d.price : '',
          d.commissions === true ? 'open to commissions' : '',
          `/posts/${p.id}`,
        ].filter(Boolean).join(' · ');
      }),
      door: { label: 'Open Art', path: '/art' },
    };
  }

  if (name === 'find_work') {
    const q = String(input.query ?? '').trim().toLowerCase();
    const words = q.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
    const rows = await (await sb(`posts?service_areas=cs.{work}&is_public=eq.true&author_id=neq.${me}&linked_event_id=is.null&select=id,title,body,details,author:profiles!posts_author_id_fkey(full_name),author_space:spaces!posts_author_space_id_fkey(name)&order=created_at.desc&limit=200`)).json();
    const KIND: Record<string, string> = { hourly: 'Hourly', project: 'Project', ongoing: 'Ongoing', apprenticeship: 'Apprenticeship', volunteer: 'Volunteer' };
    const WHERE: Record<string, string> = { remote: 'Remote', in_person: 'In person', either: 'Remote or in person' };
    type WorkRow = { id: string; title: string | null; body: string | null; details: Record<string, unknown> | null; author?: { full_name?: string } | null; author_space?: { name?: string } | null };
    const wantedOf = (d: Record<string, unknown>) => (Array.isArray(d.modes) && (d.modes as string[]).includes('iso')) || d.mode === 'iso';
    const skillsOf = (d: Record<string, unknown>) => Array.isArray(d.workSkills) ? (d.workSkills as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    // How it's paid (founder 2026-12-04) — the client's workPayOf, mirrored.
    const PAY: Record<string, string> = { gift: 'Gifted', salary: 'Salaried', hourly: 'Hourly', trade: 'Trade' };
    const payOf = (d: Record<string, unknown>) => {
      const out = new Set<string>(Array.isArray(d.workPay) ? (d.workPay as unknown[]).filter((x): x is string => typeof x === 'string' && x in PAY) : []);
      const m = Array.isArray(d.modes) ? d.modes as unknown[] : [];
      if (m.includes('gift') || m.includes('free') || d.mode === 'gift' || d.mode === 'free') out.add('gift');
      if (m.includes('trade') || d.mode === 'trade') out.add('trade');
      if (d.workKind === 'hourly') out.add('hourly');
      return [...out];
    };
    const list = (Array.isArray(rows) ? rows : []) as WorkRow[];
    const hits = list.filter((p) => {
      const d = p.details ?? {};
      if (d.demo || d.aiExcluded) return false;
      const wanted = wantedOf(d);
      if (input.wanted === true && !wanted) return false;
      if (input.offering === true && wanted) return false;
      if (typeof input.kind === 'string' && input.kind && d.workKind !== input.kind) return false;
      if (typeof input.pay === 'string' && input.pay && !payOf(d).includes(input.pay)) return false;
      if (input.remote === true && !(d.workWhere === 'remote' || d.workWhere === 'either' || d.online === true)) return false;
      if (!words.length) return true;
      const hay = [p.title, p.body, ...skillsOf(d), typeof d.workWhen === 'string' ? d.workWhen : '', typeof d.location === 'string' ? d.location : '', p.author_space?.name, p.author?.full_name].filter((x) => typeof x === 'string').join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    }).slice(0, 8);
    if (!hits.length) return { ok: true, matches: [], note: 'Nothing in the Work room matches yet.', door: { label: 'Open Work', path: '/work' } };
    return {
      ok: true,
      matches: hits.map((p) => {
        const d = p.details ?? {};
        const skills = skillsOf(d);
        return [
          wantedOf(d) ? 'HELP WANTED' : 'offering',
          `"${p.title || (p.body ?? '').slice(0, 60)}"`,
          `by ${p.author_space?.name ?? p.author?.full_name ?? 'a member'}`,
          typeof d.workKind === 'string' ? KIND[d.workKind] ?? '' : '',
          typeof d.workWhere === 'string' ? WHERE[d.workWhere] ?? '' : '',
          typeof d.location === 'string' ? d.location : '',
          typeof d.workWhen === 'string' ? d.workWhen : '',
          skills.length ? `skills: ${skills.join(', ')}` : '',
          payOf(d).length ? `paid: ${payOf(d).map((x) => PAY[x]).join(', ')}` : '',
          typeof d.price === 'string' ? d.price : '',
          `/posts/${p.id}`,
        ].filter(Boolean).join(' · ');
      }),
      door: { label: 'Open Work', path: '/work' },
    };
  }

  if (name === 'find_food') {
    const q = String(input.query ?? '').trim().toLowerCase();
    const words = q.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
    const rows = await (await sb(`posts?service_areas=cs.{food}&is_public=eq.true&author_id=neq.${me}&linked_event_id=is.null&select=id,title,body,details,author:profiles!posts_author_id_fkey(full_name),author_space:spaces!posts_author_space_id_fkey(name)&order=created_at.desc&limit=200`)).json();
    const MANNERS = ['gift', 'free', 'trade', 'lend', 'borrow', 'rent', 'sale', 'paid', 'sliding'];
    const todayIso = today();
    type FoodRow = { id: string; title: string | null; body: string | null; details: Record<string, unknown> | null; author?: { full_name?: string } | null; author_space?: { name?: string } | null };
    const recipeOf = (d: Record<string, unknown>) => {
      const r = d.recipe as { serves?: unknown; time?: unknown; ingredients?: unknown } | undefined;
      if (!r || typeof r !== 'object') return null;
      const ingredients = Array.isArray(r.ingredients) ? (r.ingredients as unknown[]).filter((x): x is string => typeof x === 'string') : [];
      return { serves: typeof r.serves === 'string' ? r.serves : '', time: typeof r.time === 'string' ? r.time : '', ingredients };
    };
    const list = (Array.isArray(rows) ? rows : []) as FoodRow[];
    const hits = list.filter((p) => {
      const d = p.details ?? {};
      if (d.demo || d.aiExcluded) return false;
      const rec = recipeOf(d);
      const modes = Array.isArray(d.modes) ? d.modes as string[] : [];
      const sharing = modes.some((m) => MANNERS.includes(m)) && !(typeof d.pickupBy === 'string' && d.pickupBy < todayIso);
      if (input.recipes === true && !(rec && rec.ingredients.length)) return false;
      if (input.to_share === true && !sharing) return false;
      if (!words.length) return true;
      const hay = [p.title, p.body, ...(rec?.ingredients ?? []), p.author_space?.name, p.author?.full_name].filter((x) => typeof x === 'string').join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    }).slice(0, 8);
    if (!hits.length) return { ok: true, matches: [], note: 'Nothing in the Food room matches yet.', door: { label: 'Open Food', path: '/food' } };
    return {
      ok: true,
      matches: hits.map((p) => {
        const d = p.details ?? {};
        const rec = recipeOf(d);
        const modes = Array.isArray(d.modes) ? (d.modes as string[]).filter((m) => MANNERS.includes(m)).join('/') : '';
        return [
          `"${p.title || (p.body ?? '').slice(0, 60)}"`,
          `by ${p.author_space?.name ?? p.author?.full_name ?? 'a member'}`,
          rec?.serves ? `serves ${rec.serves}` : '', rec?.time ?? '',
          rec?.ingredients.length ? `ingredients: ${rec.ingredients.slice(0, 30).join('; ')}` : '',
          modes, typeof d.price === 'string' ? d.price : '',
          typeof d.pickupBy === 'string' ? `pick up by ${d.pickupBy}` : '',
          `/posts/${p.id}`,
        ].filter(Boolean).join(' · ');
      }),
      door: { label: 'Open Food', path: '/food' },
    };
  }

  if (name === 'pantry') {
    const action = String(input.action ?? 'list');
    const CATS = ['produce', 'dairy', 'meat', 'seafood', 'bakery', 'pantry', 'frozen', 'drinks', 'household', 'other'];
    const KEEP: Record<string, number> = { produce: 6, dairy: 10, meat: 3, seafood: 2, bakery: 6, pantry: 240, frozen: 120, drinks: 60, household: 0, other: 30 };
    const day = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const gap = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
    const door = { label: 'Open My pantry', path: '/food?view=pantry' };
    type PRow = { id: string; name: string; qty: string | null; category: string | null; got_on: string; use_by: string | null; store: string | null };
    const open = async (): Promise<PRow[]> => {
      const r = await (await sb(`pantry_items?profile_id=eq.${me}&used_at=is.null&select=id,name,qty,category,got_on,use_by,store&order=use_by.asc.nullslast,got_on.asc&limit=300`)).json();
      return Array.isArray(r) ? r as PRow[] : [];
    };
    const t = today();
    if (action === 'list') {
      const rows = await open();
      if (!rows.length) return { ok: true, items: [], note: 'Their pantry is empty in Lichen. Offer to add what they tell you, or suggest snapping their next grocery receipt in Food → My pantry.', door };
      return {
        ok: true,
        items: rows.map((r) => {
          const age = gap(r.got_on, t);
          const left = r.use_by ? gap(t, r.use_by) : null;
          return [r.name + (r.qty ? ` (${r.qty})` : ''), r.category ?? '', age <= 0 ? 'got today' : `got ${age} day${age === 1 ? '' : 's'} ago`,
            left == null ? 'keeps' : left < 0 ? `PAST its date by ${-left} day${left === -1 ? '' : 's'}` : left <= 2 ? `use within ${left} day${left === 1 ? '' : 's'}` : `good ~${left} more days`].filter(Boolean).join(' · ');
        }),
        door,
      };
    }
    if (action === 'add') {
      const raw = Array.isArray(input.items) ? input.items as Record<string, unknown>[] : [];
      const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''));
      const ins = raw.slice(0, 80).map((it) => {
        const nm = String(it.name ?? '').trim().slice(0, 120);
        const cat = CATS.includes(String(it.category)) ? String(it.category) : 'other';
        const got = isDate(it.got_on) && String(it.got_on) <= t ? String(it.got_on) : t;
        const useBy = isDate(it.use_by) ? String(it.use_by) : (KEEP[cat] > 0 ? day(got, KEEP[cat]) : null);
        return { profile_id: me, name: nm, qty: String(it.qty ?? '').trim().slice(0, 40) || null, category: cat, got_on: got, use_by: useBy, source: 'ai' };
      }).filter((r) => r.name);
      if (!ins.length) return { ok: false, error: 'No item names to add.' };
      const r = await sb('pantry_items', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(ins) });
      if (!r.ok) return { ok: false, error: 'Couldn’t add those to the pantry.' };
      return { ok: true, added: ins.map((x) => x.name), note: 'Each has a guessed "good until" date from its kind; they can change it in My pantry.', door };
    }
    if (action === 'used' || action === 'remove') {
      const names = (Array.isArray(input.names) ? input.names : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
      const rows = await open();
      const hit = rows.filter((r) => names.some((n) => r.name.toLowerCase() === n || r.name.toLowerCase().includes(n)));
      if (!hit.length) return { ok: false, error: `None of those are in their pantry. It holds: ${rows.slice(0, 40).map((r) => r.name).join(', ') || 'nothing yet'}.` };
      const ids = hit.map((r) => r.id).join(',');
      const verb = action === 'used' ? 'PATCH' : 'DEL' + 'ETE';
      const r = await sb(`pantry_items?id=in.(${ids})&profile_id=eq.${me}`, action === 'used'
        ? { method: verb, headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ used_at: new Date().toISOString() }) }
        : { method: verb });
      if (!r.ok) return { ok: false, error: 'Couldn’t change the pantry.' };
      return { ok: true, [action === 'used' ? 'used_up' : 'removed']: hit.map((x) => x.name), door };
    }
    if (action === 'grocery_month' || action === 'set_grocery_budget') {
      const first = `${t.slice(0, 8)}01`;
      const bl = await (await sb(`budget_items?profile_id=eq.${me}&bucket=eq.expense&cadence=eq.monthly&post_id=is.null&label=ilike.*grocer*&select=id,amount_cents&order=created_at&limit=1`)).json();
      const line = Array.isArray(bl) ? bl[0] as { id: string; amount_cents: number | null } | undefined : undefined;
      if (action === 'set_grocery_budget') {
        const cents = Math.round(Number(input.budget_usd) * 100);
        if (!(cents > 0)) return { ok: false, error: 'Give the monthly amount in dollars.' };
        const r = line
          ? await sb(`budget_items?id=eq.${line.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ amount_cents: cents }) })
          : await sb('budget_items', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ profile_id: me, label: 'Groceries', amount_cents: cents, bucket: 'expense', direction: 'out', cadence: 'monthly' }) });
        if (!r.ok) return { ok: false, error: 'Couldn’t save the grocery budget.' };
        return { ok: true, grocery_budget: `$${(cents / 100).toFixed(2)} a month`, previous: line?.amount_cents ? `$${(line.amount_cents / 100).toFixed(2)}` : 'none', door: { label: 'Open your budget in Exchange', path: '/currentcy#budget' } };
      }
      const rc = await (await sb(`food_receipts?profile_id=eq.${me}&bought_on=gte.${first}&select=store,bought_on,total_cents&order=bought_on.desc`)).json();
      const list = Array.isArray(rc) ? rc as { store: string | null; bought_on: string; total_cents: number | null }[] : [];
      const spent = list.reduce((a, r) => a + (r.total_cents ?? 0), 0);
      return {
        ok: true,
        spent_this_month: `$${(spent / 100).toFixed(2)} from ${list.length} receipt${list.length === 1 ? '' : 's'}`,
        receipts: list.map((r) => `${r.bought_on} · ${r.store ?? 'store'} · ${r.total_cents ? `$${(r.total_cents / 100).toFixed(2)}` : '?'}`),
        budget: line?.amount_cents ? `$${(line.amount_cents / 100).toFixed(2)} a month · $${((line.amount_cents - spent) / 100).toFixed(2)} left` : 'no monthly grocery budget yet (offer set_grocery_budget)',
        door,
      };
    }
    return { ok: false, error: 'Unknown pantry action.' };
  }

  if (name === 'rsvp') {
    const et = String(input.event_title ?? '').trim();
    const evs = await (await sb(`events?title=ilike.${enc(et)}&end_date=gte.${today()}&select=id,title,start_date&limit=5`)).json();
    const cands: { id: string; title: string; start_date: string }[] = [];
    for (const e of (Array.isArray(evs) ? evs : [])) {
      const att = await (await sb(`event_attendees?event_id=eq.${e.id}&profile_id=eq.${me}&select=status`)).json();
      const open = await (await sb(`posts?linked_event_id=eq.${e.id}&is_public=eq.true&select=id&limit=1`)).json();
      if ((Array.isArray(att) && att.length) || (Array.isArray(open) && open.length)) cands.push(e);
    }
    if (!cands.length) return { ok: false, error: `No upcoming event titled "${et}" that they're invited to or that is open on Lichen.` };
    if (cands.length > 1) return { ok: false, error: `Several upcoming events are titled "${et}" (${cands.map((c) => c.start_date).join(', ')}) — RSVP on the event page.` };
    const ev = cands[0];
    if (input.status === 'remove') {
      await sb(`event_attendees?event_id=eq.${ev.id}&profile_id=eq.${me}`, { method: 'DELETE' });
      return { ok: true, change: `removed their RSVP to "${ev.title}" (${ev.start_date})` };
    }
    const status = input.status === 'maybe' ? 'tentative' : input.status === 'declined' ? 'declined' : 'going';
    const res = await sb('event_attendees?on_conflict=event_id,profile_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ event_id: ev.id, profile_id: me, invited_by: me, status }) });
    if (!res.ok) return { ok: false, error: `The RSVP would not save: ${(await res.text()).slice(0, 100)}` };
    return { ok: true, change: `RSVP'd ${input.status === 'maybe' ? 'maybe' : status} to "${ev.title}" (${ev.start_date})` };
  }

  if (name === 'notification_settings') {
    const arr = <T,>(x: unknown) => (Array.isArray(x) ? x : []) as T[];
    type Row = { kind: string; grp: string; label: string; in_app: boolean; email: boolean; push: boolean };
    const readAll = async (): Promise<Row[]> => {
      const r = await sb('rpc/notification_settings_for', { method: 'POST', body: JSON.stringify({ p_profile: me }) });
      const rows = await r.json().catch(() => []);
      return Array.isArray(rows) ? rows as Row[] : [];
    };
    const onOff = (b: boolean) => (b ? 'on' : 'off');
    const describe = (rows: Row[]) => rows.map((x) => `${x.label} [${x.kind}]: in app ${onOff(x.in_app)}, email ${onOff(x.email)}, phone ${onOff(x.push)}`);
    const action = String(input.action ?? 'read');
    const changes: string[] = [];

    if (input.overall && ['off', 'in_app', 'both'].includes(String(input.overall))) {
      const r = await sb(`profiles?id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ notification_pref: input.overall }) });
      if (!r.ok) return { ok: false, error: 'The overall setting would not save.' };
      changes.push(`overall setting is now ${({ off: "don't notify", in_app: 'in app', both: 'in app + email' } as Record<string, string>)[String(input.overall)]}`);
    }

    if (action === 'reset') {
      const r = await sb(`notification_prefs?profile_id=eq.${me}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      if (!r.ok) return { ok: false, error: 'The reset would not save.' };
      changes.push('every kind follows their overall choice again');
    }

    if (action === 'set') {
      const all = await readAll();
      if (!all.length) return { ok: false, error: 'Notification settings are not available yet.' };
      const asked = (Array.isArray(input.kinds) ? input.kinds : []).map((k) => String(k).trim().toLowerCase()).filter(Boolean);
      const chans: [string, boolean][] = [];
      if (typeof input.in_app === 'boolean') chans.push(['in_app', input.in_app]);
      if (typeof input.email === 'boolean') chans.push(['email', input.email]);
      if (typeof input.phone === 'boolean') chans.push(['push', input.phone]);
      if (!asked.length || !chans.length) return { ok: false, error: 'Name the kind(s) and which channel to turn on or off (in_app, email, phone).' };
      const picked = asked.includes('all') ? all : all.filter((x) => asked.includes(x.kind) || asked.includes(x.label.toLowerCase()));
      const unknown = asked.filter((a) => a !== 'all' && !all.some((x) => x.kind === a || x.label.toLowerCase() === a));
      if (unknown.length) return { ok: false, error: `Unknown kind(s): ${unknown.join(', ')}. The kinds are: ${all.map((x) => x.kind).join(', ')}.` };
      const existing = arr<{ kind: string; in_app: boolean | null; email: boolean | null; push: boolean | null }>(
        await (await sb(`notification_prefs?profile_id=eq.${me}&select=kind,in_app,email,push`)).json());
      const have = new Map(existing.map((r) => [r.kind, r]));
      const rows = picked.map((x) => {
        const row: Record<string, unknown> = {
          profile_id: me, kind: x.kind,
          in_app: have.get(x.kind)?.in_app ?? null, email: have.get(x.kind)?.email ?? null, push: have.get(x.kind)?.push ?? null,
          updated_at: new Date().toISOString(),
        };
        for (const [c, v] of chans) row[c] = v;
        return row;
      });
      const r = await sb('notification_prefs?on_conflict=profile_id,kind', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
      if (!r.ok) return { ok: false, error: `The change would not save: ${(await r.text()).slice(0, 120)}` };
      const words = chans.map(([c, v]) => `${c === 'push' ? 'phone' : c === 'in_app' ? 'in app' : 'email'} ${onOff(v)}`).join(', ');
      changes.push(`${words} for ${asked.includes('all') ? 'every kind of notification' : picked.map((x) => x.label).join('; ')}`);
    }

    const now = await readAll();
    return {
      ok: true,
      ...(changes.length ? { change: changes.join('; ') } : {}),
      settings: describe(now),
      where_to_see: 'Profile → Notifications (/profile#notifications)',
      note: 'Phone alerts only reach devices where they turned on "On this device" in Profile → Notifications.',
    };
  }

  if (name === 'set_candle') {
    const lit = !!input.lit;
    const hours = Math.min(24, Math.max(0.5, Number(input.hours ?? 4)));
    const res = await sb(`profiles?id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
      presence_lit_until: lit ? new Date(Date.now() + hours * 3600_000).toISOString() : null,
      ...(lit ? {} : { presence_always_present: false }),
    }) });
    if (!res.ok) return { ok: false, error: 'The candle would not change.' };
    return { ok: true, change: lit ? `lit their candle for ${hours} hours` : 'snuffed their candle' };
  }

  if (name === 'add_calendar_event') {
    const title = String(input.title ?? '').trim().slice(0, 200);
    const date = String(input.date ?? '');
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'A title and a date (YYYY-MM-DD) are needed.' };
    const end = /^\d{4}-\d{2}-\d{2}$/.test(String(input.end_date ?? '')) && String(input.end_date) >= date ? String(input.end_date) : date;
    const allDay = !!input.all_day || typeof input.start_min !== 'number';
    const sm = allDay ? null : Math.max(0, Math.min(1439, Math.round(Number(input.start_min))));
    let em = allDay ? null : (typeof input.end_min === 'number' ? Math.round(Number(input.end_min)) : (sm! + 60));
    if (em != null) em = Math.max(sm! + 5, Math.min(1440, em));
    // One event carries the whole series (recurrence.ts's shape) — never a copy per date.
    let recurrence: Record<string, unknown> | null = null;
    const rp = input.repeat as Record<string, unknown> | undefined;
    if (rp && ['daily', 'weekly', 'monthly', 'yearly'].includes(String(rp.freq))) {
      const freq = String(rp.freq);
      const interval = Math.max(1, Math.min(99, Math.round(Number(rp.interval) || 1)));
      const until = /^\d{4}-\d{2}-\d{2}$/.test(String(rp.until ?? '')) && String(rp.until) >= date ? String(rp.until) : '';
      const count = Math.round(Number(rp.count) || 0);
      recurrence = { freq, interval, end: until ? { type: 'until', date: until } : count >= 1 ? { type: 'count', n: Math.min(count, 999) } : { type: 'never' } };
      if (freq === 'weekly') {
        const wd = (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7;
        const days = Array.isArray(rp.weekdays) ? [...new Set((rp.weekdays as unknown[]).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
        recurrence.byday = days.length ? days : [wd];
      }
      if (freq === 'monthly') recurrence.monthMode = rp.monthly_by === 'weekday' ? 'weekday' : 'date';
    }
    const r = await sb('events', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
      creator_id: me, owner_profile_id: me, title, start_date: date, end_date: recurrence ? date : end, all_day: allDay, recurrence,
      start_min: sm, end_min: em, location: String(input.location ?? '').trim(),
      description: String(input.description ?? '').trim(),
    }) });
    const row = (await r.json().catch(() => null)) as { id: string }[] | null;
    if (!r.ok || !row?.[0]) return { ok: false, error: 'The calendar didn\'t take it — try again.' };
    return { ok: true, change: `added "${title}" to their calendar on ${date}${allDay ? ' (all day)' : ''}${recurrence ? `, repeating ${recurrence.freq}${(recurrence.end as { type: string }).type === 'never' ? ' with no end date' : ''} — one event carrying the whole series` : ''}`, door: { path: `/calendar/edit/${row[0].id}`, label: `Open ${title} →` } };
  }

  if (name === 'delete_calendar_event') {
    const title = String(input.title ?? '').trim();
    if (!title) return { ok: false, error: 'A title is needed.' };
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date ?? '')) ? String(input.date) : '';
    const wantAll = !!input.all;
    type E = { id: string; title: string | null; start_date: string; recurrence: unknown };
    const rows = ((await (await sb(`events?creator_id=eq.${me}&is_draft=eq.false&select=id,title,start_date,recurrence&order=start_date.asc&limit=300`)).json().catch(() => [])) ?? []) as E[];
    const want = title.toLowerCase();
    let hits = rows.filter((e) => (e.title ?? '').trim().toLowerCase() === want);
    if (!hits.length) return { ok: false, error: `No calendar event of theirs titled "${title}".` };
    // Never a formal Event (its own page, guests, RSVPs) — that's cancelled from the event page.
    const ids = hits.map((e) => e.id);
    const linkedRows = ((await (await sb(`posts?linked_event_id=in.(${ids.join(',')})&select=linked_event_id`)).json().catch(() => [])) ?? []) as { linked_event_id: string }[];
    const linked = new Set(linkedRows.map((l) => l.linked_event_id));
    const formalCount = hits.filter((e) => linked.has(e.id)).length;
    hits = hits.filter((e) => !linked.has(e.id));
    if (!hits.length) return { ok: false, error: `"${title}" is a formal Event with its own page and guests — cancel it from the event page, not here.` };
    if (date) hits = hits.filter((e) => e.start_date === date);
    if (date && !hits.length) return { ok: false, error: `None of their "${title}" calendar events fall on ${date}.` };
    if (hits.length > 1) {
      const single = hits.filter((e) => !e.recurrence);
      if (!wantAll || !single.length) {
        return { ok: false, error: `${hits.length} of their calendar events are titled "${title}"${date ? ` on ${date}` : ''}: ${hits.map((e) => `${e.start_date}${e.recurrence ? ' (repeating series)' : ''}`).join(', ')}${formalCount ? ` (plus ${formalCount} formal Event${formalCount === 1 ? '' : 's'}, left alone)` : ''}. Say which one to remove, or ask to remove all the non-repeating ones.` };
      }
      hits = single; // an "all" sweep never takes a repeating series with it
    }
    let removed = 0;
    for (const e of hits) {
      const r = await sb(`events?id=eq.${e.id}&creator_id=eq.${me}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      if (r.ok) removed++;
    }
    if (!removed) return { ok: false, error: 'Nothing was removed — try again.' };
    const keptSeries = rows.some((e) => !linked.has(e.id) && (e.title ?? '').trim().toLowerCase() === want && !!e.recurrence && !hits.find((h) => h.id === e.id));
    return { ok: true, change: `removed ${removed} calendar event${removed === 1 ? '' : 's'} titled "${title}"${date ? ` on ${date}` : ''}${keptSeries ? ' (kept their repeating series as it stands)' : ''}${formalCount ? ` — left ${formalCount} formal Event${formalCount === 1 ? '' : 's'} of that name alone` : ''}` };
  }

  if (name === 'my_imported_calendar') {
    type X = { calendar_id: string; on_date: string; all_day: boolean; start_min: number | null; end_min: number | null; title: string | null; sub_cal: string | null; span_id: string | null; span_start: string | null; span_end: string | null };
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const okDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
    const from = okDate(input.from) || iso(new Date(Date.now() - 30 * 86400_000));
    const to = okDate(input.to) || iso(new Date(Date.now() + 180 * 86400_000));
    const words = String(input.query ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2).slice(0, 6);
    const cols = 'calendar_id,on_date,all_day,start_min,end_min,title,sub_cal,span_id,span_start,span_end';
    const titleFilter = words.length ? '&' + words.map((w) => `title=ilike.*${encodeURIComponent(w)}*`).join('&') : '';
    const q = (t: string) => `${t}?profile_id=eq.${me}&on_date=gte.${from}&on_date=lte.${to}${titleFilter}&select=${cols}&order=on_date.asc,start_min.asc&limit=400`;
    const [busy, show, cals] = await Promise.all([
      sb(q('external_busy')).then((r) => r.json()).catch(() => []),
      sb(q('external_show')).then((r) => r.json()).catch(() => []),
      sb(`external_calendars?profile_id=eq.${me}&select=id,name,sub_settings`).then((r) => r.json()).catch(() => []),
    ]);
    const calRows = (Array.isArray(cals) ? cals : []) as { id: string; name?: string | null; sub_settings?: Record<string, { name?: string }> | null }[];
    if (!calRows.length) return { ok: true, events: [], note: 'They have no outside calendar connected to Lichen yet (Calendar settings → bring in your Google or another calendar).' };
    const calName = (r: X) => {
      const c = calRows.find((x) => x.id === r.calendar_id);
      return (r.sub_cal && c?.sub_settings?.[r.sub_cal]?.name) || c?.name || 'an imported calendar';
    };
    const rows = [...(Array.isArray(busy) ? busy : []), ...(Array.isArray(show) ? show : [])] as X[];
    const seenSpan = new Set<string>();
    const hm = (m: number | null) => { if (m == null) return ''; const h = Math.floor(m / 60), mm = m % 60; const ap = h >= 12 ? 'pm' : 'am'; const h12 = ((h + 11) % 12) + 1; return mm ? `${h12}:${String(mm).padStart(2, '0')}${ap}` : `${h12}${ap}`; };
    const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dow = (d: string) => DOW[new Date(d + 'T12:00:00Z').getUTCDay()];
    const evs: { title: string; date: string; weekday: string; time: string; minutes: number | null; calendar: string; until?: string }[] = [];
    for (const r of rows.sort((a, b) => a.on_date.localeCompare(b.on_date) || (a.start_min ?? -1) - (b.start_min ?? -1))) {
      if (r.span_id) { if (seenSpan.has(r.span_id)) continue; seenSpan.add(r.span_id); }
      const multi = r.span_id && r.span_end && r.span_start && r.span_end !== r.span_start;
      evs.push({
        title: r.title || '(no title)', date: multi ? r.span_start! : r.on_date, weekday: dow(multi ? r.span_start! : r.on_date),
        time: r.all_day ? 'all day' : `${hm(r.start_min)} – ${hm(r.end_min)}`,
        minutes: !r.all_day && r.start_min != null && r.end_min != null ? r.end_min - r.start_min : null,
        calendar: calName(r), ...(multi ? { until: r.span_end! } : {}),
      });
    }
    // A title that repeats on the same weekday + time reads as a series.
    const groups = new Map<string, typeof evs>();
    for (const e of evs) { const k = `${e.title.toLowerCase()}|${e.weekday}|${e.time}`; groups.set(k, [...(groups.get(k) ?? []), e]); }
    const patterns = [...groups.values()].filter((g) => g.length >= 2).map((g) => {
      const gaps = g.slice(1).map((e, i) => Math.round((Date.parse(e.date) - Date.parse(g[i].date)) / 86400_000));
      const every = gaps.every((x) => x === 7) ? 'weekly' : gaps.every((x) => x === 14) ? 'every other week' : gaps.every((x) => x % 7 === 0) ? 'on some weeks' : 'repeating';
      return `"${g[0].title}" — ${every}, ${g[0].weekday}s ${g[0].time}${g[0].minutes ? ` (${g[0].minutes} min)` : ''}, ${g.length} times between ${g[0].date} and ${g[g.length - 1].date} (${g[0].calendar})`;
    });
    if (!evs.length) return { ok: true, events: [], note: `Nothing${words.length ? ` titled like "${input.query}"` : ''} on their imported calendars between ${from} and ${to}. Lichen only holds about 30 days back and 180 ahead from the last sync — older events would need the member to say when it ran.` };
    return { ok: true, looked: `${from} to ${to}`, patterns, events: evs.slice(0, 60), ...(evs.length > 60 ? { more: evs.length - 60 } : {}) };
  }

  if (name === 'my_free_days') {
    type Ev = { id: string; title: string | null; start_date: string; end_date: string | null; start_min: number | null; all_day: boolean; recurrence: Recurrence | null; is_draft: boolean | null; draft_blocks: boolean | null };
    const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
    const okDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
    const from = okDate(input.from) || iso(Date.now() + 86400_000);
    let to = okDate(input.to) || iso(Date.parse(from) + 120 * 86400_000);
    if (Date.parse(to) - Date.parse(from) > 366 * 86400_000) to = iso(Date.parse(from) + 366 * 86400_000);
    if (to < from) return { ok: false, error: 'The end date comes before the start.' };
    const minDays = Math.max(1, Math.min(60, Math.round(Number(input.min_days) || 3)));
    const evCols = 'id,title,start_date,end_date,start_min,all_day,recurrence,is_draft,draft_blocks';
    const get = (q: string): Promise<unknown[]> => sb(q).then((r) => r.json()).then((j) => Array.isArray(j) ? j : []).catch(() => []);
    const [own, going, bk, ext] = await Promise.all([
      get(`events?or=(creator_id.eq.${me},owner_profile_id.eq.${me})&start_date=lte.${to}&select=${evCols}&limit=800`),
      get(`event_attendees?profile_id=eq.${me}&status=in.(going,tentative)&select=event_id&limit=400`),
      get(`bookings?or=(provider_id.eq.${me},booker_id.eq.${me})&status=eq.confirmed&on_date=gte.${from}&on_date=lte.${to}&select=on_date,start_min&limit=800`),
      get(`external_busy?profile_id=eq.${me}&on_date=gte.${from}&on_date=lte.${to}&select=on_date,start_min,all_day,title&limit=1500`),
    ]);
    const ownEvs = own as Ev[];
    const goingIds = (going as { event_id: string }[]).map((g) => g.event_id).filter((id) => !ownEvs.some((e) => e.id === id));
    const attended = goingIds.length ? await get(`events?id=in.(${goingIds.slice(0, 300).join(',')})&select=${evCols}`) : [];
    const evs = [...ownEvs, ...(attended as Ev[])].filter((e) => !e.is_draft || e.draft_blocks)
      .filter((e) => e.recurrence || (e.end_date || e.start_date) >= from);
    const hm = (m: number | null) => { if (m == null) return ''; const h = Math.floor(m / 60), mm = m % 60; const ap = h >= 12 ? 'pm' : 'am'; const h12 = ((h + 11) % 12) + 1; return mm ? `${h12}:${String(mm).padStart(2, '0')}${ap}` : `${h12}${ap}`; };
    const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const label = (d: string) => `${DOW[new Date(d + 'T12:00:00Z').getUTCDay()]} ${d}`;
    const busy = new Map<string, string[]>();
    const add = (d: string, what: string) => { const l = busy.get(d) ?? []; if (l.length < 4 && !l.includes(what)) l.push(what); busy.set(d, l); };
    const days: string[] = [];
    for (let t = Date.parse(from); iso(t) <= to; t += 86400_000) days.push(iso(t));
    for (const d of days) for (const e of evs) if (occursOn(e, d)) add(d, `${e.all_day || e.start_min == null ? '' : hm(e.start_min) + ' '}${e.title || 'an event'}`.trim());
    for (const b of bk as { on_date: string; start_min: number | null }[]) add(b.on_date, `${hm(b.start_min)} a booked session`.trim());
    for (const x of ext as { on_date: string; start_min: number | null; all_day: boolean; title: string | null }[]) add(x.on_date, `${x.all_day ? '' : hm(x.start_min) + ' '}${x.title || 'busy (outside calendar)'}`.trim());
    // Clear runs first; near-clear runs (at most 2 busy days inside) only when few are clear.
    const clear: { from: string; to: string; days: number }[] = [];
    let start = -1;
    days.forEach((d, i) => {
      const free = !busy.has(d);
      if (free && start < 0) start = i;
      if ((!free || i === days.length - 1) && start >= 0) {
        const end = free ? i : i - 1;
        if (end - start + 1 >= minDays) clear.push({ from: days[start], to: days[end], days: end - start + 1 });
        start = -1;
      }
    });
    let near: { from: string; to: string; days: number; would_miss: string[] }[] = [];
    if (clear.length < 3) {
      const len = Math.max(minDays, 3);
      for (let i = 0; i + len <= days.length; i++) {
        const span = days.slice(i, i + len);
        const hit = span.filter((d) => busy.has(d));
        if (hit.length && hit.length <= 2) near.push({ from: span[0], to: span[len - 1], days: len, would_miss: hit.flatMap((d) => busy.get(d)!.map((w) => `${label(d)}: ${w}`)) });
      }
      near.sort((a, b) => a.would_miss.length - b.would_miss.length || a.from.localeCompare(b.from));
      const picked: typeof near = [];
      for (const n of near) if (!picked.some((p) => !(n.to < p.from || n.from > p.to))) picked.push(n);
      near = picked.slice(0, 6).sort((a, b) => a.from.localeCompare(b.from));
    }
    return {
      ok: true, looked: `${from} to ${to}`, min_days: minDays,
      clear: clear.slice(0, 12).map((c) => ({ ...c, from_label: label(c.from), to_label: label(c.to) })),
      ...(clear.length > 12 ? { more_clear: clear.length - 12 } : {}),
      ...(near.length ? { near_clear: near } : {}),
      note: 'Tasks never count as busy. Imported calendars count only where the member marked them busy; Lichen holds about 180 days of them.',
    };
  }

  if (name === 'trip_doable') {
    const want = String(input.want ?? '').trim().slice(0, 120);
    const total = Number(input.total_usd), ceiling = Number(input.ceiling_usd);
    if (!want || !(total > 0) || !(ceiling > 0)) return { ok: false, error: 'The want, its ceiling and the plan\'s total (from real searched prices) are all needed.' };
    if (total > ceiling) return { ok: true, fits: false, note: `$${Math.round(total)} is over the $${Math.round(ceiling)} ceiling — this plan doesn't fit yet, so no bell. Say so plainly only if they asked.` };
    return { ok: true, fits: true, want, total: Math.round(total), ceiling: Math.round(ceiling), combos: Math.max(1, Math.round(Number(input.combos) || 1)) };
  }

  if (name === 'my_calendar_drafts') {
    type D = { id: string; title: string; start_date: string; start_min: number | null; end_min: number | null; all_day: boolean; draft_id: string | null; draft_blocks: boolean };
    const rows = ((await (await sb(`events?creator_id=eq.${me}&is_draft=eq.true&select=id,title,start_date,start_min,end_min,all_day,draft_id,draft_blocks&order=start_date.asc&limit=30`)).json()) ?? []) as D[];
    const hm = (m: number | null) => { if (m == null) return ''; const h = Math.floor(m / 60), mm = m % 60; const ap = h >= 12 ? 'pm' : 'am'; const h12 = ((h + 11) % 12) + 1; return mm ? `${h12}:${String(mm).padStart(2, '0')}${ap}` : `${h12}${ap}`; };
    const pathOf = (d: D) => d.draft_id ? `/compose?draft=${d.draft_id}` : `/calendar/edit/${d.id}`;
    const describe = (d: D) => ({ title: d.title || '(untitled)', date: d.start_date, time: d.all_day ? 'all day' : `${hm(d.start_min)} – ${hm(d.end_min)}`,
      blocks_time: !!d.draft_blocks, kind: d.draft_id ? 'event-composer draft' : 'calendar draft' });
    const want = String(input.title ?? '').trim().toLowerCase();
    if (want) {
      const hits = rows.filter((d) => (d.title ?? '').trim().toLowerCase() === want);
      if (hits.length === 0) return { ok: false, error: `No draft titled "${input.title}". Their drafts: ${rows.map((d) => d.title).join(', ') || 'none'}.` };
      if (hits.length > 1 && typeof input.block === 'boolean') return { ok: false, error: `${hits.length} drafts share that title (${hits.map((d) => d.start_date).join(', ')}) — ask which one.` };
      const d = hits[0];
      if (typeof input.block === 'boolean') {
        const r = await sb(`events?id=eq.${d.id}&creator_id=eq.${me}&is_draft=eq.true`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ draft_blocks: input.block }) });
        if (!r.ok) return { ok: false, error: 'The draft would not change.' };
        return { ok: true, change: input.block ? `blocked the time for the draft "${d.title}" (${d.start_date}) — it now holds that time (still a dotted outline, now filled white)` : `unblocked the draft "${d.title}" — it no longer reads as busy (dotted outline, no fill)`,
          doors: [{ path: pathOf(d), label: `Open ${d.title || 'the draft'} →` }] };
      }
      return { ok: true, drafts: hits.map(describe), doors: hits.slice(0, 4).map((x) => ({ path: pathOf(x), label: `Open ${x.title || 'the draft'} →` })) };
    }
    if (!rows.length) return { ok: true, drafts: [], note: 'They have no draft calendar events.' };
    return { ok: true, drafts: rows.map(describe), doors: rows.slice(0, 4).map((x) => ({ path: pathOf(x), label: `Open ${x.title || 'the draft'} →` })) };
  }

  if (name === 'draft_message') {
    const person = String(input.person ?? '').trim();
    const body = String(input.body ?? '').trim().slice(0, 4000);
    if (!person || !body) return { ok: false, error: 'Who to message and what to say are both needed.' };
    const found = await findMember(sb, me, person);
    if (found.kind === 'several') return { ok: false, error: `"${person}" could be ${found.candidates.map((c) => c.name).join(' or ')} — ask which.` };
    if (found.kind === 'none') return { ok: false, error: `No Lichen member matches "${person}", even allowing for spelling. Ask for their full name, or offer to invite them to Lichen.` };
    return {
      ok: true,
      message: { type: 'chat_draft', profile_id: found.member.id, name: found.member.name, body },
      note: `A card under your reply holds the message to ${found.member.name} — it goes when they tap Send.${found.exact ? '' : ` ("${person}" read as ${found.member.name} — say the real name.)`}`,
    };
  }

  if (name === 'invite_to_event') {
    const arr = <T,>(x: unknown) => (Array.isArray(x) ? x : []) as T[];
    const since = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
    const coIds = arr<{ event_id: string }>(await (await sb(`event_cohosts?profile_id=eq.${me}&select=event_id`)).json()).map((r) => r.event_id);
    const cols = 'id,title,start_date,creator_id';
    const hosted = arr<{ id: string; title: string | null; start_date: string }>(await (await sb(`events?creator_id=eq.${me}&is_draft=eq.false&end_date=gte.${since}&select=${cols}&order=start_date.asc&limit=80`)).json());
    const co = coIds.length ? arr<{ id: string; title: string | null; start_date: string }>(await (await sb(`events?id=in.(${coIds.slice(0, 80).join(',')})&end_date=gte.${since}&select=${cols}`)).json()) : [];
    const all = [...hosted, ...co];
    const t = String(input.event_title ?? '').trim().toLowerCase();
    let ev = t ? all.find((e) => (e.title ?? '').trim().toLowerCase() === t) : all.find((e) => e.start_date >= today());
    if (!ev && t) {
      const loose = all.filter((e) => (e.title ?? '').toLowerCase().includes(t));
      if (loose.length > 1) return { ok: false, error: `Several of their events match: ${loose.slice(0, 6).map((e) => `"${e.title}" (${e.start_date})`).join(', ')}. Ask which.` };
      ev = loose[0];
    }
    if (!ev) return { ok: false, error: t ? `They don't host an upcoming event titled "${input.event_title}".` : 'They host no upcoming events.' };

    const members: { id: string; name: string }[] = [];
    const emails: { email: string; name: string }[] = [];
    const unplaced: string[] = [];
    const respelled: string[] = [];
    const lists = arr<{ entries: { kind: string; name?: string; value?: string }[] }>(await (await sb(`guest_lists?owner_id=eq.${me}&select=entries`)).json());
    const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');
    for (const raw of arr<string>(input.people).map((x) => String(x).trim()).filter(Boolean).slice(0, 25)) {
      const n = norm(raw);
      const found = await findMember(sb, me, raw);
      const saved = lists.flatMap((l) => l.entries).filter((e) => e.kind === 'email' && e.value && e.name
        && (norm(e.name) === n || norm(e.name).split(' ')[0] === n));
      if (found.kind === 'match') {
        if (!members.some((m) => m.id === found.member.id)) members.push({ id: found.member.id, name: found.member.name });
        if (!found.exact) respelled.push(`"${raw}" is ${found.member.name}`);
      } else if (found.kind === 'several') { unplaced.push(`${raw} (could be ${found.candidates.map((c) => c.name).join(' or ')} — ask which)`); continue; }
      for (const e of saved) if (!emails.some((x) => x.email === e.value)) emails.push({ email: e.value!.toLowerCase(), name: e.name! });
      if (found.kind === 'none' && !saved.length) unplaced.push(`${raw} (no member or saved contact by that name, even allowing for spelling — ask for their email)`);
    }
    const said = memberText.toLowerCase();
    for (const raw of arr<string>(input.emails).map((x) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 25)) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) { unplaced.push(`${raw} (not an email)`); continue; }
      if (!said.includes(raw)) { unplaced.push(`${raw} (only an address they typed in this conversation)`); continue; }
      if (!emails.some((x) => x.email === raw)) emails.push({ email: raw, name: raw.split('@')[0] });
    }
    if (!members.length && !emails.length) return { ok: false, error: 'Nobody could be matched: ' + (unplaced.join('; ') || 'no names or emails given') + '.' };
    const calendar = input.calendar !== false || emails.length > 0;
    return {
      ok: true,
      invite: { type: 'cal_invite', event_id: ev.id, title: ev.title ?? 'the event', members, emails, calendar },
      note: `A card under your reply lists who will be invited to "${ev.title}" — nothing is sent until they tap Send.${calendar ? ' Each person will also get a real calendar invitation by email.' : ''}${respelled.length ? ' Matched despite spelling: ' + respelled.join('; ') + ' — say the real name back to them.' : ''}${unplaced.length ? ' Could not match: ' + unplaced.join('; ') + '.' : ''}`,
    };
  }

  if (name === 'share_calendar') {
    const arr = <T,>(x: unknown) => (Array.isArray(x) ? x : []) as T[];
    type Sh = { id: string; recipient_name: string; recipient_email: string | null; recipient_phone: string | null; recipient_profile_id: string | null; detail: string; channel: string | null; sent_at: string | null };
    const shares = arr<Sh>(await (await sb(`calendar_feed_shares?owner_id=eq.${me}&revoked_at=is.null&select=id,recipient_name,recipient_email,recipient_phone,recipient_profile_id,detail,channel,sent_at&order=created_at.desc`)).json());
    const seen = (d: string) => d === 'busy' ? 'only when they\'re busy (times, no titles)' : 'titles, times, places and notes of their events';
    const action = String(input.action ?? 'share');
    if (action === 'list') return { ok: true, shared_with: shares.map((x) => ({ name: x.recipient_name, sees: seen(x.detail), sent: x.sent_at ? `${x.channel ?? ''} ${x.sent_at.slice(0, 10)}`.trim() : 'not sent yet' })),
      doors: [{ path: '/calendar/settings#shared', label: 'Open who you share with →' }] };
    const person = String(input.person ?? '').trim();
    const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');
    if (action === 'stop') {
      const hits = shares.filter((x) => norm(x.recipient_name) === norm(person) || norm(x.recipient_name).split(' ')[0] === norm(person));
      if (hits.length !== 1) return { ok: false, error: hits.length ? `Several shares match "${person}" — ask which: ${hits.map((h) => h.recipient_name).join(', ')}.` : `They don't share their calendar with "${person}". Shared with: ${shares.map((x) => x.recipient_name).join(', ') || 'nobody'}.` };
      await sb(`calendar_feed_shares?id=eq.${hits[0].id}&owner_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ revoked_at: new Date().toISOString() }) });
      return { ok: true, change: `stopped sharing with ${hits[0].recipient_name} — their link no longer works (their calendar app will just stop updating)` };
    }
    const said = memberText.toLowerCase();
    const saidDigits = said.replace(/[^\d]/g, ' ');
    let email = String(input.email ?? '').trim().toLowerCase();
    let phone = String(input.phone ?? '').trim();
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !said.includes(email))) return { ok: false, error: `Use only an email they typed in this conversation (${email} wasn't).` };
    const pd = phone.replace(/\D/g, '');
    if (phone && (pd.length < 7 || !saidDigits.replace(/\s/g, '').includes(pd.slice(-7)))) return { ok: false, error: 'Use only a phone number they typed in this conversation.' };
    let memberId: string | null = null; let name = person;
    if (person) {
      const found = await findMember(sb, me, person);
      if (found.kind === 'several') return { ok: false, error: `"${person}" could be ${found.candidates.map((c) => c.name).join(' or ')} — ask which.` };
      if (found.kind === 'match') { memberId = found.member.id; name = found.member.name; }
      if (!email || !phone) {
        const lists = arr<{ entries: { kind: string; name?: string; value?: string }[] }>(await (await sb(`guest_lists?owner_id=eq.${me}&select=entries`)).json());
        for (const e of lists.flatMap((l) => l.entries)) {
          if (!e.name || !e.value) continue;
          if (norm(e.name) !== norm(person) && norm(e.name).split(' ')[0] !== norm(person)) continue;
          if (e.kind === 'email' && !email) email = e.value.toLowerCase();
          if (e.kind === 'phone' && !phone) phone = e.value;
        }
      }
    }
    if (!name) name = email || phone;
    if (!memberId && !email && !phone) return { ok: false, error: `No member or saved contact called "${person}" — ask for their email or cell.` };
    const detail = input.detail === 'busy' ? 'busy' : 'details';
    const prior = shares.find((x) => (memberId && x.recipient_profile_id === memberId) || (email && x.recipient_email === email) || (phone && x.recipient_phone === phone));
    let id = prior?.id;
    if (prior) {
      await sb(`calendar_feed_shares?id=eq.${prior.id}&owner_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ detail, recipient_email: email || prior.recipient_email, recipient_phone: phone || prior.recipient_phone, recipient_profile_id: memberId || prior.recipient_profile_id }) });
    } else {
      const r = await sb('calendar_feed_shares', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
        owner_id: me, recipient_profile_id: memberId, recipient_name: name.slice(0, 120), recipient_email: email || null, recipient_phone: phone || null, detail,
      }) });
      id = ((await r.json().catch(() => null)) as { id: string }[] | null)?.[0]?.id;
    }
    if (!id) return { ok: false, error: 'The share didn\'t save — try again.' };
    const ways = [memberId ? 'Lichen chat' : '', phone ? `a text to ${phone}` : '', email ? `email to ${email}` : ''].filter(Boolean).join(', ');
    return {
      ok: true,
      share: { type: 'cal_share', share_id: id },
      sees: `${name} will see ${seen(detail)} — the events on their Lichen calendar plus ones they're going to or invited to. Events they marked "Nothing" never show, "Only that I'm busy" events show as Busy, and to-dos and the care plan are never included. It updates on Google's schedule (often every 12–24 hours).`,
      note: `${prior ? 'Reused their existing link. ' : ''}A card under your reply holds the message — nothing is sent until they tap ${ways || 'Copy'}.`,
    };
  }

  if (name === 'remove_duplicate_messages') {
    // DOUBLES OUT, NOTHING ELSE (founder 2026-11-17: "can my brain do that for
    // me?" — Gabe got the Brain's message twice). Only the member's own
    // messages, only exact repeats, only the later copies; the first stands.
    const arr = <T,>(x: unknown) => (Array.isArray(x) ? x : []) as T[];
    const person = String(input.person ?? '').trim().toLowerCase();
    if (!person) return { ok: false, error: 'Whose chat?' };
    const mine = arr<{ chat_id: string }>(await (await sb(`chat_members?profile_id=eq.${me}&select=chat_id`)).json()).map((r) => r.chat_id);
    if (!mine.length) return { ok: false, error: 'They have no chats yet.' };
    const direct = arr<{ id: string }>(await (await sb(`chats?id=in.(${mine.join(',')})&kind=eq.direct&select=id`)).json()).map((c) => c.id);
    if (!direct.length) return { ok: false, error: 'They have no direct chats.' };
    const others = arr<{ chat_id: string; profile_id: string; profiles: { full_name: string | null; first_name: string | null } | null }>(
      await (await sb(`chat_members?chat_id=in.(${direct.join(',')})&profile_id=neq.${me}&select=chat_id,profile_id,profiles(full_name,first_name)`)).json());
    const hits = others.filter((o) => {
      const full = (o.profiles?.full_name ?? '').toLowerCase(); const first = (o.profiles?.first_name || full.split(' ')[0] || '').toLowerCase();
      return full === person || first === person;
    });
    const chats = [...new Set(hits.map((h) => h.chat_id))];
    if (chats.length !== 1) return { ok: false, error: chats.length ? `More than one direct chat matches "${input.person}" — ask for the full name.` : `They have no direct chat with "${input.person}".` };
    const msgs = arr<{ id: string; body: string | null; created_at: string }>(await (await sb(`chat_messages?chat_id=eq.${chats[0]}&sender_id=eq.${me}&select=id,body,created_at&order=created_at.asc&limit=1000`)).json());
    const seen = new Set<string>(); const extra: string[] = [];
    for (const m of msgs) {
      const k = (m.body ?? '').trim();
      if (!k) continue;
      if (seen.has(k)) extra.push(m.id); else seen.add(k);
    }
    const who = hits[0].profiles?.full_name ?? String(input.person);
    if (!extra.length) return { ok: true, change: `no repeated messages in their chat with ${who} — nothing removed` };
    await sb(`chat_messages?id=in.(${extra.join(',')})&sender_id=eq.${me}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    return { ok: true, change: `removed ${extra.length} repeated ${extra.length === 1 ? 'copy' : 'copies'} from their chat with ${who} (for everyone); the first of each stays`,
      doors: [{ path: `/chat/${chats[0]}`, label: `Open your chat with ${who.split(' ')[0]} →` }] };
  }

  if (name === 'calendars_shared_with_me') {
    // ONE TAP, OR NONE (founder 2026-11-17: "can't we just have his assistant
    // do it for him?"). Reads shares made FOR this member (service read — the
    // table's RLS is owner-only), never anyone else's.
    const arr = <T,>(x: unknown) => (Array.isArray(x) ? x : []) as T[];
    type In = { token: string; detail: string; owner_id: string };
    const rows = arr<In>(await (await sb(`calendar_feed_shares?recipient_profile_id=eq.${me}&revoked_at=is.null&select=token,detail,owner_id&order=created_at.desc&limit=20`)).json());
    if (!rows.length) return { ok: true, shared_with_you: [], note: 'Nobody has shared a Lichen calendar with them yet.' };
    const owners = arr<{ id: string; full_name: string | null; first_name: string | null }>(await (await sb(`profiles?id=in.(${[...new Set(rows.map((r) => r.owner_id))].join(',')})&select=id,full_name,first_name`)).json());
    const BASE = 'https://mjqnaevertyzgjlpwynr.supabase.co/functions/v1/calendar-feed?t=';
    const list = rows.map((r) => {
      const o = owners.find((x) => x.id === r.owner_id);
      return { full: o?.full_name ?? 'A member', first: (o?.first_name || (o?.full_name ?? '').split(' ')[0] || 'A member').trim(), url: BASE + r.token, detail: r.detail };
    });
    const norm = (x: string) => x.trim().toLowerCase();
    const want = String(input.owner ?? '').trim();
    const pick = want ? list.filter((x) => norm(x.full) === norm(want) || norm(x.first) === norm(want)) : list;
    if (want && pick.length !== 1) return { ok: false, error: pick.length ? `Several match "${want}" — ask which: ${pick.map((p) => p.full).join(', ')}.` : `No calendar from "${want}". Shared with them: ${list.map((l) => l.full).join(', ')}.` };
    const feeds = pick.map((x) => ({ type: 'calfeed', url: x.url, name: x.first }));
    if (input.action === 'add_to_lichen') {
      const x = pick[0];
      if (!want && list.length > 1) return { ok: false, error: `Whose? ${list.map((l) => l.full).join(', ')}.` };
      const have = arr<{ id: string }>(await (await sb(`external_calendars?profile_id=eq.${me}&url=eq.${encodeURIComponent(x.url)}&select=id`)).json());
      if (!have.length) await sb('external_calendars', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ profile_id: me, name: `${x.first}'s calendar`, url: x.url }) });
      return { ok: true, feeds, change: have.length ? `${x.full}'s calendar was already in their Lichen calendar` : `added ${x.full}'s calendar to their Lichen calendar — it fills in the next time they open Calendar`,
        doors: [{ path: '/calendar', label: 'Open your calendar →' }] };
    }
    return { ok: true, shared_with_you: list.map((x) => ({ from: x.full, sees: x.detail === 'busy' ? 'only when they are busy' : 'their events with details' })), feeds,
      note: 'One-tap add buttons (Google, Apple, Lichen) are attached under your reply.' };
  }

  if (name === 'my_event') {
    const APP = 'https://lichen.health';
    type Ev = { id: string; title: string | null; start_date: string; start_min: number | null; end_min: number | null; all_day: boolean | null; timezone: string | null; location: string | null; creator_id: string; zoom_unique: boolean | null; guest_link_token: string | null; link_access: string | null; poll_status: string | null };
    const cols = 'id,title,start_date,start_min,end_min,all_day,timezone,location,creator_id,zoom_unique,guest_link_token,link_access,poll_status';
    const arr = <T,>(x: unknown) => (Array.isArray(x) ? x : []) as T[];
    const since = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
    // The candidate set: events they host, co-host, or hold an RSVP row for.
    const hosted = arr<Ev>(await (await sb(`events?creator_id=eq.${me}&is_draft=eq.false&start_date=gte.${since}&select=${cols}&order=start_date.asc&limit=60`)).json());
    const coIds = arr<{ event_id: string }>(await (await sb(`event_cohosts?profile_id=eq.${me}&select=event_id`)).json()).map((r) => r.event_id);
    const attIds = arr<{ event_id: string; status: string }>(await (await sb(`event_attendees?profile_id=eq.${me}&select=event_id,status`)).json());
    const otherIds = [...new Set([...coIds, ...attIds.map((a) => a.event_id)])].filter((id) => !hosted.some((h) => h.id === id));
    const others = otherIds.length
      ? arr<Ev>(await (await sb(`events?id=in.(${otherIds.slice(0, 150).join(',')})&is_draft=eq.false&start_date=gte.${since}&select=${cols}`)).json())
      : [];
    const all = [...hosted, ...others].sort((a, b) => (a.start_date + String(a.start_min ?? 0).padStart(4, '0')).localeCompare(b.start_date + String(b.start_min ?? 0).padStart(4, '0')));
    const title = String(input.event_title ?? '').trim().toLowerCase();
    let ev: Ev | undefined;
    if (title) {
      const hits = all.filter((e) => (e.title ?? '').trim().toLowerCase() === title);
      const loose = hits.length ? hits : all.filter((e) => (e.title ?? '').toLowerCase().includes(title));
      if (loose.length > 1 && !hits.length) return { ok: false, error: `Several of their events match "${input.event_title}": ${loose.slice(0, 6).map((e) => `"${e.title}" (${e.start_date})`).join(', ')}. Ask which.` };
      ev = loose[0];
    } else {
      ev = all.find((e) => e.start_date >= today()) ?? all[0];
    }
    if (!ev) return { ok: false, error: title ? `No upcoming event of theirs is titled "${input.event_title}".` : 'They have no upcoming events.' };
    const isHost = ev.creator_id === me || coIds.includes(ev.id);
    const mine = attIds.find((a) => a.event_id === ev!.id);
    const changes: string[] = [];

    if (isHost && input.make_link && !ev.guest_link_token) {
      const tok = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, '');
      const r = await sb(`events?id=eq.${ev.id}&guest_link_token=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ guest_link_token: tok }) });
      if (r.ok) { ev.guest_link_token = tok; changes.push('created the shareable link'); }
    } else if (!isHost && (input.make_link || input.link_access || input.zoom_room)) {
      return { ok: false, error: 'Only the event\'s hosts can make or change its shareable link.' };
    }
    if (isHost && input.link_access && ['anyone', 'invited', 'invited_only', 'members'].includes(String(input.link_access))) {
      const r = await sb(`events?id=eq.${ev.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ link_access: input.link_access, link_space_ids: [] }) });
      if (r.ok) { ev.link_access = String(input.link_access); changes.push(`set the link to let in: ${input.link_access}`); }
    } else if (isHost && input.link_access === 'circles') {
      // Circles by EXACT name, only ones they belong to (no invented targets).
      const wanted = (Array.isArray(input.link_circles) ? input.link_circles : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
      const mineSp = arr<{ space_id: string; spaces: { name: string } | null }>(await (await sb(`space_members?profile_id=eq.${me}&select=space_id,spaces(name)`)).json());
      const ids = mineSp.filter((m) => m.spaces && wanted.includes(m.spaces.name.trim().toLowerCase())).map((m) => m.space_id);
      if (!wanted.length || ids.length !== wanted.length) {
        return { ok: false, error: `Name the communities or groups exactly — theirs are: ${mineSp.map((m) => m.spaces?.name).filter(Boolean).slice(0, 20).join(', ') || '(none)'}.` };
      }
      const r = await sb(`events?id=eq.${ev.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ link_access: 'circles', link_space_ids: ids }) });
      if (r.ok) { ev.link_access = 'circles'; changes.push(`set the link to let in members of: ${wanted.join(', ')}`); }
    }

    if (isHost && input.zoom_room && !ev.zoom_unique) {
      const ps = arr<{ value: unknown }>(await (await sb(`platform_settings?key=eq.zoom_providers&select=value`)).json())[0];
      const allowed = Array.isArray(ps?.value) && (ps!.value as string[]).includes(me);
      if (!allowed) {
        changes.push('could NOT add a Zoom room — Lichen\'s one Zoom account only serves a few hosts for now (a capacity limit, not an outage); they can paste their own Zoom/Meet link as the event\'s place on its edit screen');
      } else {
        const r = await sb(`events?id=eq.${ev.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ zoom_unique: true, location: 'Zoom' }) });
        if (r.ok) { ev.zoom_unique = true; changes.push('gave the event its own Zoom room (the link appears within a minute — ask again to get it)'); }
      }
    }

    const fmt = (m: number | null) => m == null ? '' : `${((Math.floor(m / 60) + 11) % 12) + 1}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''}${m < 720 ? 'am' : 'pm'}`;
    const when = `${ev.start_date}${ev.all_day || ev.start_min == null ? ' (all day)' : ` ${fmt(ev.start_min)}${ev.end_min != null ? '–' + fmt(ev.end_min) : ''}`} ${ev.timezone ?? ''}`.trim();

    // The room: hosts and invitees only (event_meetings is never public).
    let zoom: string | null = null;
    if (isHost || mine) {
      const m = arr<{ join_url: string }>(await (await sb(`event_meetings?event_id=eq.${ev.id}&select=join_url`)).json())[0];
      zoom = m?.join_url ?? null;
    }
    const post = arr<{ id: string; slug: string | null; author_id: string; author_space_id: string | null }>(
      await (await sb(`posts?linked_event_id=eq.${ev.id}&select=id,slug,author_id,author_space_id&limit=1`)).json())[0];
    let address: string | null = null;
    if (post) {
      let handle: string | null = null;
      if (post.slug) {
        const h = post.author_space_id
          ? arr<{ handle: string | null }>(await (await sb(`spaces?id=eq.${post.author_space_id}&select=handle`)).json())[0]
          : arr<{ handle: string | null }>(await (await sb(`profiles?id=eq.${post.author_id}&select=handle`)).json())[0];
        handle = h?.handle ?? null;
      }
      address = handle && post.slug ? `${APP}/events/${handle}/${post.slug}` : `${APP}/events/${post.id}`;
    }
    const accessWords: Record<string, string> = {
      anyone: 'anyone with the link opens it straight away',
      invited: 'people on the invite list type the email or phone they were invited with and land on their own invitation; anyone else asks the host',
      invited_only: 'ONLY the people they invited — invitees are recognized (signed in, or by the email/phone their invitation went to); everyone else is told the event isn\'t for them, with no way to ask',
      members: 'Lichen members come in by signing in; people off Lichen are asked to sign in',
      circles: 'members of the chosen groups come in; everyone else is turned away',
    };
    const out: Out = {
      ok: true,
      title: ev.title, when, where: ev.zoom_unique ? 'Zoom (its own room)' : (ev.location || 'not set'),
      you_are: isHost ? 'host' : (mine ? `invited — ${mine.status}` : 'not on it'),
      zoom_join_link: zoom ?? (ev.zoom_unique ? (isHost || mine ? 'the room is still being made — try again in a minute' : 'only hosts and invitees see the room') : 'no Zoom room on this event'),
      event_address: address,
      shareable_link: ev.guest_link_token
        ? `exists — ${accessWords[ev.link_access ?? ''] ?? 'it follows the event\'s visibility'}`
        : (isHost ? 'NOT created yet — off-Lichen guests cannot open the event address until it is; offer to create it (make_link=true)' : 'not created'),
      guest_page_link: ev.guest_link_token && isHost ? `${APP}/e/${ev.guest_link_token}` : undefined,
      poll: ev.poll_status === 'open' ? 'a time poll is still open — the time is not final' : undefined,
    };
    if (changes.length) out.change = changes.join('; ');
    if (isHost) {
      const gs = arr<{ name: string | null; email: string | null; phone: string | null; status: string; opened_at: string | null }>(
        await (await sb(`event_guests?event_id=eq.${ev.id}&select=name,email,phone,status,opened_at&order=created_at.asc&limit=80`)).json());
      out.guests_off_lichen = gs.map((g) => `${g.name ?? '(no name)'} · ${g.email ? 'email' : 'phone'} · ${g.status}${g.opened_at ? ' · opened' : ' · not opened yet'}`);
      const att = arr<{ status: string; profiles: { full_name: string | null } | null }>(
        await (await sb(`event_attendees?event_id=eq.${ev.id}&select=status,profiles!event_attendees_profile_id_fkey(full_name)&limit=80`)).json());
      out.members = att.map((a) => `${a.profiles?.full_name ?? 'a member'} · ${a.status}`);
    }
    out.copies = [
      ...(zoom ? [{ text: zoom, label: 'Copy the Zoom link' }] : []),
      ...(address ? [{ text: address, label: 'Copy the event address' }]
        : (ev.guest_link_token && isHost ? [{ text: `${APP}/e/${ev.guest_link_token}`, label: 'Copy the shareable link' }] : [])),
    ];
    if (post) out.door = { path: `/events/${post.id}`, label: `Open ${ev.title ?? 'the event'} →` };
    out.note = out.copies && (out.copies as unknown[]).length
      ? 'These ride along as Copy buttons under your reply: ' + (out.copies as { label: string }[]).map((c) => c.label).join(', ') + '. Say they are there; do not paste long URLs. Speak the guest list in plain words.'
      : 'No Copy buttons ride along this time — do not promise any.';
    return out;
  }

  if (name === 'drive_time') {
    const tok = Deno.env.get('MAPBOX_TOKEN') || 'pk.eyJ1IjoibGljaGVuaGVhbHRoIiwiYSI6ImNtcmNmcmZndjAzaXMyem9rcWk3MXE2dzgifQ.sV8h6aqBw8HeCTTfBOVblQ';
    const toTxt = String(input.to ?? '').trim();
    if (!toTxt) return { ok: false, error: 'Find the destination address first (their calendar entry, emails or the business website).' };
    const fromTxt = String(input.from ?? '').trim();
    const homeRow = (await (await sb(`profiles?id=eq.${me}&select=home_location,home_lat,home_lng,timezone`)).json())?.[0] ?? {};
    const tz: string = homeRow.timezone || 'America/Denver';
    // NEAR FIRST (founder 2026-11-17: "Red Rocks Amphitheatre" geocoded to
    // Red Rocks, Australia — proximity alone is only a hint): search a box
    // ~2° around the starting point, and only then the whole world. When the
    // hit doesn't carry their words (a venue resolved to its road), the label
    // keeps their words first so the card says where they asked to go.
    const geocode = async (q: string, near?: [number, number]): Promise<{ at: [number, number]; label: string } | null> => {
      const look = async (extra: string) => {
        const r = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${enc(q)}.json?limit=1&types=address,poi,place,postcode${extra}&access_token=${tok}`);
        return r.ok ? (await r.json())?.features?.[0] ?? null : null;
      };
      const prox = near ? `&proximity=${near[0]},${near[1]}` : '';
      const box = near ? `&bbox=${near[0] - 2},${Math.max(-89, near[1] - 2)},${near[0] + 2},${Math.min(89, near[1] + 2)}` : '';
      const f = (near ? await look(box + prox) : null) ?? (await look(prox));
      if (!f) return null;
      const name = String(f.place_name ?? q);
      const word = q.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
      const label = /\d/.test(q) || !word || name.toLowerCase().includes(word) ? name : `${q.trim()} — ${name}`;
      return { at: f.center as [number, number], label };
    };
    type Pt = { at: [number, number]; label: string; via?: string };
    const home = async (): Promise<Pt | null> => {
      if (homeRow.home_lat != null && homeRow.home_lng != null) return { at: [Number(homeRow.home_lng), Number(homeRow.home_lat)], label: homeRow.home_location || 'home', via: 'their home' };
      if (homeRow.home_location) { const g = await geocode(String(homeRow.home_location)); return g && { ...g, via: 'their home' }; }
      return null;
    };
    // A PLACE ON LICHEN BY NAME (founder 2026-11-17: "how long is it to get
    // there from any place on the platform or off"): a space, one of their
    // events, a contact card, their own goods & services locations — the
    // address Lichen holds. Exactly one match, never a guess.
    const lichenPlace = async (q: string, near?: [number, number]): Promise<Pt | null> => {
      const t = enc(q.replace(/[%*,()]/g, ' ').trim());
      if (!t) return null;
      const one = <T,>(rows: unknown): T | null => (Array.isArray(rows) && rows.length === 1 ? rows[0] as T : null);
      const sp = one<{ name: string; lat: number | null; lng: number | null; location: string | null }>(await (await sb(`spaces?name=ilike.${t}&status=neq.offline&select=name,lat,lng,location&limit=2`)).json());
      if (sp) {
        if (sp.lat != null && sp.lng != null) return { at: [Number(sp.lng), Number(sp.lat)], label: sp.location || sp.name, via: sp.name };
        if (sp.location) { const g = await geocode(sp.location, near); if (g) return { ...g, via: sp.name }; }
      }
      const pl = one<{ label: string; location: string | null; lat: number | null; lng: number | null }>(await (await sb(`profile_locations?profile_id=eq.${me}&label=ilike.${t}&select=label,location,lat,lng&limit=2`)).json());
      if (pl) {
        if (pl.lat != null && pl.lng != null) return { at: [Number(pl.lng), Number(pl.lat)], label: pl.location || pl.label, via: pl.label };
        if (pl.location) { const g = await geocode(pl.location, near); if (g) return { ...g, via: pl.label }; }
      }
      const ct = one<{ name: string; address: string | null }>(await (await sb(`contacts?owner_id=eq.${me}&name=ilike.${t}&address=not.is.null&select=name,address&limit=2`)).json());
      if (ct?.address) { const g = await geocode(ct.address, near); if (g) return { ...g, via: ct.name }; }
      const att = await (await sb(`event_attendees?profile_id=eq.${me}&select=event_id&limit=300`)).json();
      const ids = (Array.isArray(att) ? att : []).map((a: { event_id: string }) => a.event_id);
      const evq = `events?title=ilike.${t}&location=not.is.null&start_date=gte.${today()}&select=title,location&order=start_date.asc&limit=1`;
      const ev = (await (await sb(`${evq}&creator_id=eq.${me}`)).json())?.[0]
        ?? (ids.length ? (await (await sb(`${evq}&id=in.(${ids.slice(0, 200).join(',')})`)).json())?.[0] : null);
      if (ev?.location && !/^https?:/i.test(ev.location)) { const g = await geocode(ev.location, near); if (g) return { ...g, via: ev.title }; }
      return null;
    };
    const hereMeant = (q: string) => /^(here|where i am|my (current )?location|current location|me|my phone)$/i.test(q.trim());
    const hereOrNull = (): Pt | null => (here ? { at: here, label: 'where you are now', via: 'where you are now' } : null);
    const resolve = async (q: string, near?: [number, number]): Promise<Pt | null> => {
      if (/^(home|my home|my house)$/i.test(q)) return home();
      if (hereMeant(q)) return hereOrNull();
      return (await lichenPlace(q, near)) ?? (await geocode(q, near));
    };
    const from: Pt | null = fromTxt ? await resolve(fromTxt) : (hereOrNull() ?? await home());
    if (!from && fromTxt && hereMeant(fromTxt)) return { ok: false, error: 'Their device did not share where it is with this message (location is off, or they said no). Ask where they are leaving from, or offer their saved home.' };
    if (!from) return { ok: false, error: fromTxt ? `Couldn't find "${fromTxt}" — check the address.` : 'There is no home address saved on Lichen and no starting address was given — ask where they are leaving from (or they can save a home address in Profile → Location).' };
    const to = await resolve(toTxt, from.at);
    if (!to) return { ok: false, error: `Couldn't find "${toTxt}" on the map — check the address.` };
    const mode = ['walking', 'cycling'].includes(String(input.mode)) ? String(input.mode) : 'driving';
    const profile = mode === 'driving' ? 'driving-traffic' : mode;
    // A place's pin can sit off any road (a park, a venue's centre) — let the
    // router snap to the nearest road, and fall back to plain driving once.
    const tryRoute = async (prof: string) => {
      const r = await fetch(`https://api.mapbox.com/directions/v5/mapbox/${prof}/${from.at[0]},${from.at[1]};${to.at[0]},${to.at[1]}?overview=false&radiuses=unlimited;unlimited&access_token=${tok}`);
      return r.ok ? (await r.json())?.routes?.[0] ?? null : null;
    };
    const route = (await tryRoute(profile)) ?? (profile === 'driving-traffic' ? await tryRoute('driving') : null);
    if (!route) return { ok: false, error: 'The route lookup did not answer just now — try again in a moment.' };
    const mins = Math.round(Number(route.duration) / 60);
    const miles = Math.round((Number(route.distance) / 1609.34) * 10) / 10;
    const arrive = new Date(Date.now() + Number(route.duration) * 1000)
      .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz });
    // Outside apps get a real ADDRESS when one is known (founder 2026-11-17:
    // the boxes showed coordinates), and "your location" is left for the app
    // itself to fill when the trip starts from where they stand.
    const fromHere = from.via === 'where you are now';
    const argOf = (pt: Pt) => (/\d/.test(pt.label) && !pt.label.includes(" — ") && !/^-?\d+\.\d+,/.test(pt.label) ? pt.label : `${pt.at[1]},${pt.at[0]}`);
    const gmaps = `https://www.google.com/maps/dir/?api=1${fromHere ? '' : `&origin=${enc(argOf(from))}`}&destination=${enc(argOf(to))}&travelmode=${mode === 'cycling' ? 'bicycling' : mode}`;
    const amaps = `https://maps.apple.com/?${fromHere ? '' : `saddr=${enc(argOf(from))}&`}daddr=${enc(argOf(to))}&dirflg=${mode === 'walking' ? 'w' : 'd'}`;
    const clean = (t: string) => t.replace(/\|/g, ' ').slice(0, 80);
    const fromName = fromHere ? 'Your location' : from.via === 'their home' ? 'Home' : (from.via || from.label);
    return {
      ok: true,
      from: from.via ? `${from.via} (${from.label})` : from.label,
      to: to.via ? `${to.via} (${to.label})` : to.label,
      mode,
      minutes_now: mins,
      miles,
      arrive_if_leaving_now: arrive,
      note: (mode === 'driving' ? 'Live traffic right now; it can change by the time they leave.' : `A ${mode} estimate.`) + ' Three buttons ride under your reply — "Directions in Lichen Maps" (the route with every turn), then Apple Maps and Google Maps for spoken turn-by-turn (ordered by what they used last on that device) — mention them, never paste a link. When they ask you to navigate or take them there, those buttons ARE the navigation.',
      map_link: gmaps,
      apple_link: amaps,
      map_door: `/maps?route=${from.at[0].toFixed(6)},${from.at[1].toFixed(6)};${to.at[0].toFixed(6)},${to.at[1].toFixed(6)}&names=${enc(clean(fromName) + '|' + clean(to.via || to.label))}&addrs=${enc(clean(fromHere ? '' : from.label) + '|' + clean(to.label))}${fromHere ? '&here=1' : ''}${mode !== 'driving' ? `&mode=${mode}` : ''}&start=lichen`,
    };
  }

  if (name === 'contact_privacy') {
    const mem = await (await sb(`space_members?profile_id=eq.${me}&select=space:spaces(id,name,status)`)).json();
    const spaces: { id: string; name: string }[] = (Array.isArray(mem) ? mem : [])
      .map((r: { space: { id: string; name: string; status?: string } | null }) => r.space)
      .filter((s: { status?: string } | null): s is { id: string; name: string } => !!s && s.status !== 'offline');
    const cur = await (await sb(`contact_shares?profile_id=eq.${me}&select=space_id,email_level,phone_level`)).json();
    const byId = new Map<string, { email_level: string; phone_level: string }>((Array.isArray(cur) ? cur : []).map((r: { space_id: string; email_level: string; phone_level: string }) => [r.space_id, r]));
    const word = (l: string) => (l === 'members' ? 'everyone in it' : l === 'stewards' ? 'its stewards' : 'nobody');
    const line = (s: { id: string; name: string }) => {
      const r = byId.get(s.id);
      return `${s.name}: email → ${word(r?.email_level ?? 'nobody')}, phone → ${word(r?.phone_level ?? 'nobody')}`;
    };
    if (String(input.action) !== 'set') {
      return { ok: true, spaces: spaces.map(line), door: '/profile#privacy', note: spaces.length ? undefined : 'They are not in any spaces yet.' };
    }
    const want = String(input.space ?? '').trim().toLowerCase();
    const targets = want === 'all' ? spaces : spaces.filter((s) => s.name.trim().toLowerCase() === want);
    if (!targets.length) return { ok: false, error: `No space of theirs is named "${input.space}". Theirs: ${spaces.map((s) => s.name).join(', ') || 'none'}.` };
    const lv = (v: unknown) => (v === 'nobody' || v === 'stewards' || v === 'members' ? v : null);
    const e = lv(input.email_level); const ph = lv(input.phone_level);
    if (!e && !ph) return { ok: false, error: 'Say who should see the email and/or the phone: nobody, stewards or members.' };
    const rows = targets.map((s) => {
      const r = byId.get(s.id);
      return { profile_id: me, space_id: s.id, email_level: e ?? r?.email_level ?? 'nobody', phone_level: ph ?? r?.phone_level ?? 'nobody', updated_at: new Date().toISOString() };
    });
    const res = await sb('contact_shares?on_conflict=profile_id,space_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
    if (!res.ok) return { ok: false, error: 'It would not save.' };
    rows.forEach((r) => byId.set(r.space_id, r));
    return { ok: true, change: targets.map(line).join('; '), door: '/profile#privacy' };
  }

  if (name === 'set_clinical_home') {
    const service = String(input.service ?? '').trim().slice(0, 60);
    if (!service) {
      await sb(`profiles?id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ clinical_home: null }) });
      return { ok: true, change: 'cleared their clinical home' };
    }
    let url = String(input.url ?? '').trim();
    if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    url = url.replace(/^http:\/\//i, 'https://');
    if (url && !/^https:\/\/[^\s]{3,400}$/.test(url)) return { ok: false, error: 'That link does not look like a web address.' };
    const note = String(input.note ?? '').trim().slice(0, 200);
    const value = { service, url: url || null, note: note || null };
    const res = await sb(`profiles?id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ clinical_home: value }) });
    if (!res.ok) return { ok: false, error: 'It would not save.' };
    return { ok: true, change: `set their clinical home to ${service}${url ? ` (${url})` : ''}`, note: 'Members now see it on their profile and care team. Remind them plainly: clinical details belong there, not in Lichen chat.' };
  }

  if (name === 'revenue_streams') {
    const action = String(input.action ?? 'list');
    const all = await (await sb(`practitioner_streams?owner_id=eq.${me}&select=id,service,rate_cents,label,kind,pays_cents,pays_pct,note&order=service,sort`)).json();
    const rows: { id: string; service: string; rate_cents: number; label: string; kind: string; pays_cents: number | null; pays_pct: number | null; note: string | null }[] = Array.isArray(all) ? all : [];
    const d = (c: number) => '$' + (c / 100).toFixed(2).replace(/\.00$/, '');
    const describe = (r: typeof rows[number]) => {
      const cov = r.kind === 'cash' || r.kind === 'sliding' ? 0 : r.pays_pct ? Math.round(r.rate_cents * r.pays_pct / 100) : Math.min(r.pays_cents ?? 0, r.rate_cents);
      return `${r.service} (rate ${d(r.rate_cents)}) · ${r.label}: ${r.kind === 'cash' ? 'client pays in full' : r.kind === 'sliding' ? 'sliding scale' : `covers ${r.pays_pct ? r.pays_pct + '%' : d(cov)} → gap ${d(Math.max(0, r.rate_cents - cov))}`}${r.note ? ` (${r.note})` : ''}`;
    };
    if (action === 'list') return { ok: true, streams: rows.map(describe), door: { path: '/practice#streams', label: 'Open your services & who pays →' } };
    const service = String(input.service ?? '').trim().slice(0, 80);
    const payer = String(input.payer ?? '').trim().slice(0, 60);
    if (!service || !payer) return { ok: false, error: 'Name both the service and the payer.' };
    const match = rows.find((r) => r.service.toLowerCase() === service.toLowerCase() && r.label.toLowerCase() === payer.toLowerCase());
    if (action === 'remove') {
      if (!match) return { ok: false, error: 'No payer row by that name for that service.', streams: rows.map(describe) };
      await sb(`practitioner_streams?id=eq.${match.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      return { ok: true, change: `removed ${payer} from ${service}` };
    }
    const cents = (v: unknown) => { const n = Number(v); return isFinite(n) && n > 0 ? Math.round(n * 100) : null; };
    const sibling = rows.find((r) => r.service.toLowerCase() === service.toLowerCase());
    const rate = cents(input.rate_usd) ?? match?.rate_cents ?? sibling?.rate_cents ?? null;
    if (!rate) return { ok: false, error: 'I need the rate that makes this service feasible for them.' };
    const kind = String(input.kind ?? match?.kind ?? 'other');
    const pct = Number(input.covers_pct) > 0 ? Math.min(100, Math.round(Number(input.covers_pct))) : null;
    const amt = pct ? null : cents(input.covers_usd);
    const needsPays = kind !== 'cash' && kind !== 'sliding';
    const row = {
      owner_id: me, service: sibling?.service ?? service, rate_cents: rate, label: match?.label ?? payer, kind,
      pays_cents: needsPays ? (amt ?? (pct ? null : match?.pays_cents ?? null)) : null,
      pays_pct: needsPays ? (pct ?? (amt ? null : match?.pays_pct ?? null)) : null,
      note: input.note != null ? (String(input.note).trim().slice(0, 200) || null) : (match?.note ?? null),
    };
    if (needsPays && !row.pays_cents && !row.pays_pct) return { ok: false, error: 'Say what this payer covers — a dollar amount or a percentage.' };
    const res = match
      ? await sb(`practitioner_streams?id=eq.${match.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) })
      : await sb('practitioner_streams', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });
    if (!res.ok) return { ok: false, error: 'It would not save.' };
    // The rate belongs to the whole service — keep its other payers in step.
    await sb(`practitioner_streams?owner_id=eq.${me}&service=eq.${encodeURIComponent(row.service)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ rate_cents: rate }) });
    return { ok: true, change: `${match ? 'updated' : 'added'} ${row.label} for ${row.service}`, door: { path: '/practice#streams', label: 'Open your services & who pays →' } };
  }

  if (name === 'set_care_funding') {
    const title = String(input.entry_title ?? '').trim();
    if (!title) return { ok: false, error: 'Name the care-plan entry by its title.' };
    const rows = await (await sb(`care_posts?patient_id=eq.${me}&kind=eq.koc&ai_omit=is.null&title=ilike.${encodeURIComponent(title.replace(/[%_*]/g, ''))}&select=id,title`)).json();
    const list = Array.isArray(rows) ? rows : [];
    if (list.length !== 1) {
      const all = await (await sb(`care_posts?patient_id=eq.${me}&kind=eq.koc&ai_omit=is.null&title=not.is.null&select=title&limit=30`)).json();
      return { ok: false, error: list.length ? 'Several entries share that title — ask which one.' : 'No entry on their care plan has that exact title.', titles: (Array.isArray(all) ? all : []).map((r: { title: string }) => r.title) };
    }
    const cents = (v: unknown) => { const n = Number(v); return isFinite(n) && n > 0 ? Math.round(n * 100) : null; };
    const parts = (Array.isArray(input.parts) ? input.parts : []).map(String).filter((x) => ['covered', 'subsidy', 'self'].includes(x));
    const res = await sb('rpc/_set_care_funding', { method: 'POST', body: JSON.stringify({
      p_actor: me, p_post: list[0].id, p_parts: parts,
      p_covered: cents(input.covered_usd), p_subsidy: cents(input.subsidy_usd), p_self: cents(input.self_usd),
    }) });
    if (!res.ok) { const t = await res.text(); return { ok: false, error: (t.match(/"message":"([^"]+)"/)?.[1]) || 'It would not save.' }; }
    const out = await res.json();
    return { ok: true, change: parts.length ? `marked «${list[0].title}» as ${parts.join(' + ')}` : `cleared how «${list[0].title}» is paid`,
      note: out?.review === 'pending' ? (out?.provider ? 'The provider will be asked to confirm the subsidy request.' : 'A coordinator reviews subsidy requests.') : undefined };
  }

  if (name === 'contacts') {
    type C = { id: string; kind: string; name: string; roles: string[]; parent_id: string | null; emails: string[]; phones: string[]; website: string | null; address: string | null; notes: string | null; linked_profile_id: string | null; linked_space_id: string | null };
    const cols = 'id,kind,name,roles,parent_id,emails,phones,website,address,notes,linked_profile_id,linked_space_id';
    const all = async () => { const r = await (await sb(`contacts?owner_id=eq.${me}&select=${cols}&order=name.asc&limit=500`)).json(); return (Array.isArray(r) ? r : []) as C[]; };
    const byName = (cs: C[], n: string) => cs.filter((c) => c.name.trim().toLowerCase() === n.trim().toLowerCase());
    const live = (c: C) => !!(c.linked_profile_id || c.linked_space_id);
    const line = (c: C, cs: C[]) => {
      const parent = c.parent_id ? cs.find((x) => x.id === c.parent_id)?.name : null;
      return `"${c.name}" · ${c.kind}${c.roles?.length ? ` (${c.roles.join(' & ')})` : ''}${parent ? ` · run by ${parent}` : ''}`
        + `${c.emails?.length ? ` · ${c.emails.join(', ')}` : ''}${c.phones?.length ? ` · ${c.phones.join(', ')}` : ''}`
        + `${c.website ? ` · ${c.website}` : ''} · ${live(c) ? 'ON LICHEN (peach)' : 'not on Lichen yet (gray)'}`;
    };
    const arr = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []);
    // ADD TO MAPS AND CONTACTS (founder 2026-11-19): an address carries its
    // pin, so the card rides their private "My contacts" layer on Maps — and
    // the pin is how the proprietor's own page finds it when she joins.
    const pin = async (addr: string | null): Promise<{ lat: number | null; lng: number | null }> => {
      if (!addr) return { lat: null, lng: null };
      try {
        const tok = Deno.env.get('MAPBOX_TOKEN') || 'pk.eyJ1IjoibGljaGVuaGVhbHRoIiwiYSI6ImNtcmNmcmZndjAzaXMyem9rcWk3MXE2dzgifQ.sV8h6aqBw8HeCTTfBOVblQ';
        const r = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${enc(addr)}.json?limit=1&types=address,poi,place,postcode&access_token=${tok}`);
        const c = r.ok ? (await r.json())?.features?.[0]?.center : null;
        return Array.isArray(c) ? { lng: Number(c[0]), lat: Number(c[1]) } : { lat: null, lng: null };
      } catch { return { lat: null, lng: null }; }
    };
    const mapNote = (lat: number | null) => (lat != null ? ' It is pinned on their private "My contacts" layer in Maps.' : '');
    const op = String(input.op ?? '');
    const cs = await all();
    const door = { app_door: '/contacts' };
    if (op === 'list') {
      const q = String(input.query ?? '').trim().toLowerCase(); const k = String(input.kind ?? '');
      const hits = cs.filter((c) => (!k || c.kind === k) && (!q || [c.name, ...(c.emails ?? []), ...(c.phones ?? []), c.website ?? '', c.notes ?? ''].join(' ').toLowerCase().includes(q)));
      return { ok: true, count: hits.length, cards: hits.slice(0, 60).map((c) => line(c, cs)) };
    }
    const nm = String(input.name ?? '').trim();
    if (!nm) return { ok: false, error: 'Which card? Give its exact name (op=list shows them).' };
    const found = byName(cs, nm);
    const parentId = async (): Promise<string | null | false> => {
      const rb = String(input.run_by ?? '').trim(); if (!rb) return null;
      const org = byName(cs, rb).filter((c) => c.kind === 'organization');
      return org.length === 1 ? org[0].id : false;
    };
    if (op === 'create') {
      if (found.length) return { ok: false, error: `They already have a card named "${nm}" — use op=update.` };
      const pid = await parentId(); if (pid === false) return { ok: false, error: `No single organization card named "${input.run_by}" — create it first.` };
      const kind = String(input.kind ?? 'person');
      const row = { owner_id: me, kind, name: nm.slice(0, 120), roles: kind === 'person' ? arr(input.roles) : [], parent_id: pid,
        emails: arr(input.emails), phones: arr(input.phones), website: input.website ? String(input.website).trim() : null,
        address: input.address ? String(input.address).trim() : null, notes: input.notes ? String(input.notes).slice(0, 4000) : null, source: 'assistant' };
      Object.assign(row, await pin(row.address));
      const res = await sb('contacts', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
      if (!res.ok) { const t = await res.text(); return { ok: false, error: (t.match(/"message":"([^"]+)"/)?.[1]) || 'The card would not save.' }; }
      const c = (await res.json())[0] as C;
      const linked = c.linked_space_id || c.linked_profile_id;
      return { ok: true, change: `made a ${kind} card for "${c.name}"${linked ? ' — they are on Lichen already, so it is peach' : ''}.${mapNote((row as { lat?: number | null }).lat ?? null)}`, card: line(c, [...cs, c]), ...door };
    }
    if (!found.length) return { ok: false, error: `No card named "${nm}" — op=list shows their cards.` };
    if (found.length > 1) return { ok: false, error: `More than one card is named "${nm}" — this one needs the Contacts screen.` };
    const c = found[0];
    if (op === 'read') return { ok: true, card: line(c, cs), address: c.address, notes: c.notes, ...door };
    if (op === 'delete') {
      await sb(`contacts?id=eq.${c.id}&owner_id=eq.${me}`, { method: 'DELETE' });
      return { ok: true, change: `deleted the card "${c.name}" (it also left any guest list it was on)` };
    }
    if (op === 'update') {
      const patch: Record<string, unknown> = {}; const what: string[] = [];
      if (input.new_name) { patch.name = String(input.new_name).trim().slice(0, 120); what.push(`renamed (was "${c.name}")`); }
      if (input.kind) { patch.kind = String(input.kind); what.push(`now a ${input.kind}`); }
      if (input.roles) { patch.roles = arr(input.roles); what.push('roles'); }
      const ae = arr(input.add_emails), ap = arr(input.add_phones);
      if (ae.length) { patch.emails = [...new Set([...(c.emails ?? []), ...ae])]; what.push(`added ${ae.join(', ')}`); }
      if (ap.length) { patch.phones = [...new Set([...(c.phones ?? []), ...ap])]; what.push(`added ${ap.join(', ')}`); }
      if (input.website !== undefined) { patch.website = String(input.website).trim() || null; what.push('website'); }
      if (input.address !== undefined) { patch.address = String(input.address).trim() || null; Object.assign(patch, await pin(patch.address as string | null)); what.push(patch.lat != null ? 'address (pinned on their map)' : 'address'); }
      if (input.notes !== undefined) { patch.notes = String(input.notes).slice(0, 4000) || null; what.push('notes'); }
      if (input.run_by !== undefined) { const pid = await parentId(); if (pid === false) return { ok: false, error: `No single organization card named "${input.run_by}".` }; patch.parent_id = pid; what.push(pid ? `run by ${input.run_by}` : 'no longer run by an organization'); }
      if (!what.length) return { ok: false, error: 'Nothing to change.' };
      const res = await sb(`contacts?id=eq.${c.id}&owner_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
      if (!res.ok) { const t = await res.text(); return { ok: false, error: (t.match(/"message":"([^"]+)"/)?.[1]) || 'The card would not save.' }; }
      const n = (await res.json())[0] as C;
      return { ok: true, change: `updated "${n.name}": ${what.join('; ')}`, card: line(n, cs), ...door };
    }
    if (op === 'add_to_list') {
      const ln = String(input.list ?? '').trim(); if (!ln) return { ok: false, error: 'Which list? Its exact name.' };
      const lists = await (await sb(`guest_lists?owner_id=eq.${me}&name=ilike.${enc(ln)}&select=id,name,entries`)).json() as { id: string; name: string; entries: Record<string, unknown>[] }[];
      const entry = c.linked_profile_id ? { kind: 'member', id: c.linked_profile_id, name: c.name, contact_id: c.id }
        : c.emails?.[0] ? { kind: 'email', value: c.emails[0], name: c.name, contact_id: c.id }
        : c.phones?.[0] ? { kind: 'phone', value: c.phones[0], sms: c.phones[0].replace(/[^\d+]/g, ''), name: c.name, contact_id: c.id }
        : null;
      if (!entry) return { ok: false, error: `"${c.name}" has no email or phone and isn't on Lichen yet — a list needs one of those to reach them.` };
      if (Array.isArray(lists) && lists.length === 1) {
        const L = lists[0];
        if ((L.entries ?? []).some((e) => e.contact_id === c.id)) return { ok: true, change: `"${c.name}" is already on ${L.name}` };
        await sb(`guest_lists?id=eq.${L.id}&owner_id=eq.${me}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ entries: [...(L.entries ?? []), entry] }) });
        return { ok: true, change: `added "${c.name}" to ${L.name}`, ...door };
      }
      const res = await sb('guest_lists', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ owner_id: me, name: ln.slice(0, 80), entries: [entry], space_ids: [] }) });
      if (!res.ok) return { ok: false, error: 'The list would not save.' };
      return { ok: true, change: `made the list "${ln}" with "${c.name}" on it`, ...door };
    }
    return { ok: false, error: 'op = list, read, create, update, delete or add_to_list.' };
  }

  return { ok: false, error: 'Unknown tool.' };
}
