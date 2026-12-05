import { supabase } from './supabase';

// ─── Budget (founder 2026-10-02) ────────────────────────────────────────────
// "Like a bank account, but also like budgeting software": balance, energy
// in and out per month or year from the REAL ledger, a procure list whose
// platform items pull their price live from the listing (by reference — it
// can't go stale), and manual lines for life outside Lichen (the mortgage).
// Strictly private (owner-only RLS, the saved_items doctrine) and planning
// only — nothing here ever moves a Current.

export type BudgetDirection = 'in' | 'out';
export type BudgetCadence = 'once' | 'monthly' | 'yearly';
/** Four buckets (founder 2026-10-02, superseding the energy vocabulary):
 *  expense — what life asks of you and you pay (incl. the procure list);
 *  income — what you provide expecting Current back; gift — offered freely,
 *  no reciprocal compensation; need — what you need but can't fund (the
 *  acupuncture case: not an expense, because the funds aren't there — its
 *  door is "Ask the network", the gift/ISO matcher). `direction` stays
 *  underneath (expense/need out, income/gift in). */
export type BudgetBucket = 'expense' | 'income' | 'gift' | 'need' | 'want';
export const bucketDirection = (b: BudgetBucket): BudgetDirection =>
  b === 'income' || b === 'gift' ? 'in' : 'out';

export interface BudgetItem {
  id: string;
  post_id: string | null;
  label: string | null;
  amount_cents: number | null;
  direction: BudgetDirection;
  bucket: BudgetBucket;
  cadence: BudgetCadence;
  /** One-time lines may carry a date — the Month/Year view nests them into
   *  that month and year (founder 2026-10-02); null = standing (shows in
   *  every view — legacy rows and bolt-added listings). */
  on_date: string | null;
  created_at: string;
  /** A WANT's shape (bucket 'want' — founder 2026-12-05, docs/WANTS_AND_REWARDS.md). */
  want?: WantShape | null;
  /** A paid subscription line (Subscriptions card) — groups under Subscriptions. */
  is_subscription?: boolean | null;
  /** THE GIFT ECONOMY (founder 2026-11-16: "Gifts flow to need. Giving earns
   *  no claim on receiving."): a NEED may say what its holder can offer for
   *  it, and whether Lichen's matcher may see it (off by default — a budget
   *  is private until its owner shares a line). */
  offer_kind?: 'pay' | 'trade' | 'none' | null;
  offer_cents?: number | null;
  offer_trade?: string | null;
  matchable?: boolean;
  gift_offered_post_id?: string | null;
  gift_offered_at?: string | null;
  /** WHO provides what's needed (founder 2026-11-16: "as specific as an
   *  organization's good… or service (body work with cherlynn)") — a member,
   *  a space, or just a name for someone off Lichen. */
  provider_profile_id?: string | null;
  provider_space_id?: string | null;
  provider_name?: string | null;
  /** Set only by a Lichen steward (approve_need_funding) — the donation
   *  wells will fund this much of it. */
  funded_cents?: number | null;
  funded_at?: string | null;
  /** Resolved for post-linked rows at render. */
  postTitle?: string;
  /** Null = the listing names no number (gift, trade, unpriced). */
  postPriceCents?: number | null;
  /** The listing is gone or no longer visible to this member. */
  postGone?: boolean;
}

/** The exchange freeze's own rule: the FIRST number in the price text
 *  ("sliding $10–$25" reads as 10, never 1025). */
export function priceCents(text: string | undefined | null): number | null {
  const m = (text ?? '').match(/[0-9]+\.?[0-9]*/);
  return m ? Math.round(parseFloat(m[0]) * 100) : null;
}

export async function listBudget(me: string): Promise<BudgetItem[]> {
  const { data, error } = await supabase.from('budget_items')
    .select('id, post_id, label, amount_cents, direction, bucket, cadence, on_date, created_at, want, is_subscription, offer_kind, offer_cents, offer_trade, matchable, gift_offered_post_id, gift_offered_at, provider_profile_id, provider_space_id, provider_name, funded_cents, funded_at')
    .eq('profile_id', me)
    .order('created_at', { ascending: false });
  if (error) { console.warn('listBudget:', error.message); return []; }
  const rows = ((data as BudgetItem[] | null) ?? []);
  const ids = rows.filter((r) => r.post_id).map((r) => r.post_id as string);
  if (ids.length) {
    const { data: posts } = await supabase.from('posts')
      .select('id, title, details').in('id', ids);
    const byId = new Map(
      ((posts as { id: string; title: string | null; details: { price?: string } | null }[] | null) ?? [])
        .map((p) => [p.id, p]),
    );
    for (const r of rows) {
      if (!r.post_id) continue;
      const p = byId.get(r.post_id);
      if (!p) { r.postGone = true; continue; }
      r.postTitle = p.title || 'Untitled listing';
      r.postPriceCents = priceCents(p.details?.price);
    }
  }
  return rows;
}

/** Which listings already sit on my budget — powers the PostPage toggle. */
export async function listBudgetPostIds(me: string): Promise<Set<string>> {
  const { data } = await supabase.from('budget_items')
    .select('post_id').eq('profile_id', me).not('post_id', 'is', null);
  return new Set(((data as { post_id: string }[] | null) ?? []).map((r) => r.post_id));
}

export async function addBudgetPost(me: string, postId: string): Promise<void> {
  const { error } = await supabase.from('budget_items')
    .insert({ profile_id: me, post_id: postId, direction: 'out', cadence: 'once' });
  // Already on the budget (the partial unique index) is a fine answer.
  if (error && error.code !== '23505') throw error;
}

export async function removeBudgetPost(me: string, postId: string): Promise<void> {
  const { error } = await supabase.from('budget_items')
    .delete().eq('profile_id', me).eq('post_id', postId);
  if (error) throw error;
}

export async function addBudgetManual(me: string, item: {
  label: string; amountCents: number; bucket: BudgetBucket; cadence: BudgetCadence;
  onDate?: string | null;
}): Promise<void> {
  const { error } = await supabase.from('budget_items').insert({
    profile_id: me, label: item.label, amount_cents: item.amountCents,
    bucket: item.bucket, direction: bucketDirection(item.bucket), cadence: item.cadence,
    on_date: item.cadence === 'once' ? (item.onDate || null) : null,
  });
  if (error) throw error;
}

/** A need's offer + its share with Lichen's matcher (owner RLS). */
export async function saveNeedOffer(id: string, patch: Partial<Pick<BudgetItem, 'offer_kind' | 'offer_cents' | 'offer_trade' | 'matchable'>>): Promise<void> {
  const { error } = await supabase.from('budget_items').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Name who provides a need — on Lichen (ids) or off (a name). */
export async function saveNeedProvider(id: string, p: { provider_profile_id: string | null; provider_space_id: string | null; provider_name: string | null }): Promise<void> {
  const { error } = await supabase.from('budget_items').update(p).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Members and organizations/places on Lichen who could provide a need. */
export async function searchProviders(q: string): Promise<{ type: 'profile' | 'space'; id: string; name: string; sub: string }[]> {
  const n = q.trim(); if (n.length < 2) return [];
  const [p, s] = await Promise.all([
    supabase.from('profiles').select('id, full_name').eq('findable', true).eq('kind', 'person').ilike('full_name', `%${n}%`).limit(4),
    supabase.from('spaces').select('id, name, kind').eq('findable', true).ilike('name', `%${n}%`).limit(4),
  ]);
  return [
    ...((p.data as { id: string; full_name: string }[] | null) ?? []).map((r) => ({ type: 'profile' as const, id: r.id, name: r.full_name, sub: 'member' })),
    ...((s.data as { id: string; name: string; kind: string }[] | null) ?? []).map((r) => ({ type: 'space' as const, id: r.id, name: r.name, sub: r.kind })),
  ];
}

export async function removeBudgetItem(id: string): Promise<void> {
  const { error } = await supabase.from('budget_items').delete().eq('id', id);
  if (error) throw error;
}

export interface LedgerFlows { inAmt: number; outAmt: number }

/** Income that is MONEY WORKING, not an offering — the List-on-Marketplace
 *  door stays silent for it (founder 2026-10-02: "I am living off of my
 *  investment assets right now… Can the platform be smart enough to know
 *  that isn't something I want to list on Marketplace? Versus my therapy
 *  practice is?"). Deterministic vocabulary, the smartSearch idiom — no AI
 *  call, the budget is private and the card must be instant. Word-bounded
 *  stems so "livestock" never reads as "stock" and "Kira" never as "IRA".
 *  Deliberately NOT here: rent/rental — renting things out IS a
 *  marketplace mode on Lichen. */
const PASSIVE_INCOME_RE = new RegExp(
  '\\b(invest\\w*|dividends?|interest|capital gains?|stocks?|bonds?|equit(y|ies)|'
  + 'crypto\\w*|bitcoin|401k|403b|ira|roth|pension\\w*|retirement|'
  + 'social security|ssdi|ssi|annuit\\w*|royalt\\w*|inherit\\w*|alimony|'
  + 'child support|settlements?|unemployment|disability|benefits?|'
  + 'salar(y|ies)|wages?|paychecks?|payroll|trust fund|savings|'
  + 'refunds?|rebates?|tax return)\\b',
);
export function passiveIncome(label: string | null | undefined): boolean {
  return PASSIVE_INCOME_RE.test((label ?? '').toLowerCase());
}

/** The member's own live Marketplace listings as lowercase text — the
 *  smart List door's source (founder 2026-10-02: "if you've already listed
 *  your service or goods on marketplace it says nothing, but has a 'list on
 *  marketplace' if you haven't yet"). Deterministic word matching, the
 *  smartSearch idiom — no AI call, the card must be instant. */
export async function listMyMarketplaceTexts(me: string): Promise<string[]> {
  const { data, error } = await supabase.from('posts')
    .select('title, body')
    .eq('author_id', me)
    .contains('service_areas', ['marketplace'])
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) { console.warn('listMyMarketplaceTexts:', error.message); return []; }
  return ((data ?? []) as { title: string | null; body: string | null }[])
    .map((p) => `${p.title ?? ''} ${p.body ?? ''}`.toLowerCase());
}

/** Real energy in / out for the member since `fromISO` — summed from the
 *  ledger itself, so the budget can never disagree with the statement. */
export async function ledgerFlows(me: string, fromISO: string, toISO?: string): Promise<LedgerFlows> {
  let q = supabase.from('ledger_entries')
    .select('amount, from_type, from_id, to_type, to_id')
    .or(`and(from_type.eq.profile,from_id.eq.${me}),and(to_type.eq.profile,to_id.eq.${me})`)
    .gte('created_at', fromISO);
  if (toISO) q = q.lt('created_at', toISO);
  const { data, error } = await q;
  if (error) { console.warn('ledgerFlows:', error.message); return { inAmt: 0, outAmt: 0 }; }
  let inAmt = 0, outAmt = 0;
  for (const e of (data as { amount: number; from_type: string | null; from_id: string | null; to_type: string | null; to_id: string | null }[] | null) ?? []) {
    if (e.to_type === 'profile' && e.to_id === me) inAmt += Number(e.amount);
    if (e.from_type === 'profile' && e.from_id === me) outAmt += Number(e.amount);
  }
  return { inAmt, outAmt };
}

// ─── Subscriptions (founder 2026-11-24: "manage subscriptions better… a lot
// of wasted money with auto renews") — expense lines that also know when they
// renew and where to manage them. A bell rings 3 days before each renewal.
export interface Subscription {
  id: string; label: string; amount_cents: number | null; cadence: 'monthly' | 'yearly';
  renews_on: string | null; manage_url: string | null; billed_via: string | null;
}
export async function listSubscriptions(me: string): Promise<Subscription[]> {
  const { data } = await supabase.from('budget_items')
    .select('id, label, amount_cents, cadence, renews_on, manage_url, billed_via')
    .eq('profile_id', me).eq('is_subscription', true).order('renews_on', { ascending: true, nullsFirst: false });
  return ((data ?? []) as Subscription[]);
}
/** Apple's and Google Play's own manage pages when that's who bills it. */
export function defaultManageUrl(billedVia: string): string | null {
  if (/apple|app store|itunes/i.test(billedVia)) return 'https://apps.apple.com/account/subscriptions';
  if (/google play/i.test(billedVia)) return 'https://play.google.com/store/account/subscriptions';
  return null;
}
export async function saveSubscription(me: string, s: Omit<Subscription, 'id'> & { id?: string }): Promise<void> {
  const url = s.manage_url?.trim() || (s.billed_via ? defaultManageUrl(s.billed_via) : null);
  if (url && !/^https:\/\/\S+$/.test(url)) throw new Error('The manage link has to start with https://');
  const row = {
    label: s.label.trim(), amount_cents: s.amount_cents, cadence: s.cadence, renews_on: s.renews_on || null,
    manage_url: url, billed_via: s.billed_via?.trim() || null, renew_nudged_for: null,
  };
  const { error } = s.id
    ? await supabase.from('budget_items').update(row).eq('id', s.id).eq('profile_id', me)
    : await supabase.from('budget_items').insert({ ...row, profile_id: me, bucket: 'expense', direction: 'out', is_subscription: true });
  if (error) throw new Error(error.message);
}

// ─── The tracker (founder 2026-12-04): what happened against each line ──────
// "Someone is gifting apples near you… it ticks that off… that apple you got
// for free. So you have $3 to spend elsewhere." An entry is either dollars I
// SPENT, or value the network MET (cents = what it would have cost at the
// store, the member's own number). 'skip' quiets a received exchange that
// isn't a budget thing. Owner-only; nothing here moves money.
export type EntryKind = 'spent' | 'met' | 'skip';
export type MetManner = 'gift' | 'trade' | 'lend' | 'currentcy' | 'other';
export interface BudgetEntry {
  id: string;
  budget_item_id: string | null;
  kind: EntryKind;
  manner: MetManner | null;
  label: string | null;
  cents: number;
  on_date: string;
  post_id: string | null;
  exchange_id: string | null;
  created_at: string;
}

export async function listEntries(me: string, fromDate: string, toDate: string): Promise<BudgetEntry[]> {
  const { data, error } = await supabase.from('budget_entries')
    .select('id, budget_item_id, kind, manner, label, cents, on_date, post_id, exchange_id, created_at')
    .eq('profile_id', me).neq('kind', 'skip')
    .gte('on_date', fromDate).lt('on_date', toDate)
    .order('on_date', { ascending: false });
  if (error) { console.warn('listEntries:', error.message); return []; }
  return (data ?? []) as BudgetEntry[];
}

export async function addEntry(me: string, e: {
  budgetItemId: string | null; kind: EntryKind; manner?: MetManner | null; label?: string | null;
  cents: number; onDate?: string; postId?: string | null; exchangeId?: string | null;
}): Promise<void> {
  const { error } = await supabase.from('budget_entries').insert({
    profile_id: me, budget_item_id: e.budgetItemId, kind: e.kind,
    manner: e.kind === 'met' ? (e.manner ?? 'gift') : null,
    label: e.label?.trim().slice(0, 160) || null, cents: Math.max(0, Math.round(e.cents)),
    on_date: e.onDate || new Date().toISOString().slice(0, 10),
    post_id: e.postId ?? null, exchange_id: e.exchangeId ?? null,
  });
  if (error && error.code !== '23505') throw new Error(error.message);
}

export async function removeEntry(id: string): Promise<void> {
  const { error } = await supabase.from('budget_entries').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Exchanges I RECEIVED (completed, as myself) that haven't been counted or
 *  skipped yet — the "count it toward your budget?" prompt. */
export interface Received {
  exchange_id: string; post_id: string | null; title: string; mode: string;
  amount: number | null; completed_at: string; from_name: string | null;
  /** The listing's own price, when it named one — a starting guess. */
  listed_cents: number | null;
}
export async function listUncountedReceived(me: string): Promise<Received[]> {
  const since = new Date(Date.now() - 60 * 86400_000).toISOString();
  const { data, error } = await supabase.from('exchanges')
    .select('id, post_id, mode, amount, completed_at, seller_id, seller_space_id, buyer_space_id, post:posts(title, body, details), seller:profiles!exchanges_seller_id_fkey(full_name), seller_space:spaces!exchanges_seller_space_id_fkey(name)')
    .eq('buyer_id', me).is('buyer_space_id', null).eq('status', 'completed')
    .gte('completed_at', since).order('completed_at', { ascending: false }).limit(20);
  if (error) { console.warn('listUncountedReceived:', error.message); return []; }
  type Row = { id: string; post_id: string | null; mode: string; amount: number | null; completed_at: string;
    post: { title: string | null; body: string | null; details: { price?: string } | null } | null;
    seller: { full_name: string | null } | null; seller_space: { name: string | null } | null };
  const rows = (data ?? []) as unknown as Row[];
  if (!rows.length) return [];
  const { data: done } = await supabase.from('budget_entries')
    .select('exchange_id').eq('profile_id', me).in('exchange_id', rows.map((r) => r.id));
  const counted = new Set(((done ?? []) as { exchange_id: string }[]).map((d) => d.exchange_id));
  return rows.filter((r) => !counted.has(r.id)).map((r) => ({
    exchange_id: r.id, post_id: r.post_id, mode: r.mode, amount: r.amount, completed_at: r.completed_at,
    title: r.post?.title?.trim() || (r.post?.body ?? '').trim().slice(0, 60) || 'Something from the network',
    from_name: r.seller_space?.name ?? r.seller?.full_name ?? null,
    listed_cents: priceCents(r.post?.details?.price),
  }));
}

/** How an exchange's mode reads as a way the network met a need. */
export function mannerOfMode(mode: string): MetManner {
  if (['gift', 'free', 'lichen'].includes(mode)) return 'gift';
  if (mode === 'trade') return 'trade';
  if (['lend', 'borrow', 'rent'].includes(mode)) return 'lend';
  return 'currentcy';
}

/** Offerings on Lichen that could fill an envelope — gifts, trades and loans,
 *  not mine, recent. Nearby first when both sides have a pin. */
export interface FitPost {
  id: string; title: string; body: string; service_areas: string[];
  modes: string[]; photo: string | null; miles: number | null; author: string | null;
}
export async function listOpenOfferings(me: string, home: { lat: number; lng: number } | null): Promise<FitPost[]> {
  const since = new Date(Date.now() - 75 * 86400_000).toISOString();
  const { data, error } = await supabase.from('posts')
    .select('id, title, body, service_areas, details, image_url, author_id, author:profiles!posts_author_id_fkey(full_name)')
    .overlaps('service_areas', ['marketplace', 'food', 'travel'])
    .neq('author_id', me).gte('created_at', since)
    .order('created_at', { ascending: false }).limit(160);
  if (error) { console.warn('listOpenOfferings:', error.message); return []; }
  type Row = { id: string; title: string | null; body: string | null; service_areas: string[] | null; image_url: string | null;
    details: { modes?: string[]; mode?: string; geo?: { lat: number; lng: number }; media?: { type?: string; url?: string }[]; quiet?: boolean } | null;
    author: { full_name: string | null } | null };
  const GIVE = ['gift', 'free', 'lichen', 'trade', 'lend'];
  const out: FitPost[] = [];
  for (const r of (data ?? []) as unknown as Row[]) {
    const d = r.details ?? {};
    const modes = d.modes ?? (d.mode ? [d.mode] : []);
    if (!modes.some((m) => GIVE.includes(m)) || modes.includes('iso')) continue;
    let miles: number | null = null;
    if (home && d.geo?.lat != null && d.geo?.lng != null) {
      const R = 3958.8, toR = (x: number) => x * Math.PI / 180;
      const dLat = toR(d.geo.lat - home.lat), dLng = toR(d.geo.lng - home.lng);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(home.lat)) * Math.cos(toR(d.geo.lat)) * Math.sin(dLng / 2) ** 2;
      miles = 2 * R * Math.asin(Math.sqrt(a));
      if (miles > 60) continue;
    }
    const photo = d.media?.find((m) => m.type === 'photo' && m.url)?.url ?? r.image_url ?? null;
    out.push({ id: r.id, title: r.title?.trim() || (r.body ?? '').trim().slice(0, 60) || 'An offering',
      body: r.body ?? '', service_areas: r.service_areas ?? [], modes, photo, miles, author: r.author?.full_name ?? null });
  }
  return out.sort((a, b) => (a.miles ?? 999) - (b.miles ?? 999));
}

// ─── Standing gifts & trades (founder 2026-12-05: "someone is giving you
// organic produce every month or every week for 2 months. It should be smart
// enough to know like, okay, that's off your grocery list") ──────────────────
// Each delivery counts as MET on its line at the store price, in whichever
// month it lands. Computed from the row, never copied into budget_entries.
export type StandingCadence = 'weekly' | 'biweekly' | 'monthly';
export interface Standing {
  id: string;
  budget_item_id: string | null;
  label: string;
  from_name: string | null;
  manner: MetManner;
  cents: number;
  cadence: StandingCadence;
  starts_on: string;
  ends_on: string | null;
  post_id: string | null;
  exchange_id: string | null;
}
const STANDING_COLS = 'id, budget_item_id, label, from_name, manner, cents, cadence, starts_on, ends_on, post_id, exchange_id';

export async function listStanding(me: string): Promise<Standing[]> {
  const { data, error } = await supabase.from('budget_standing').select(STANDING_COLS)
    .eq('profile_id', me).order('starts_on', { ascending: false });
  if (error) { console.warn('listStanding:', error.message); return []; }
  return (data ?? []) as Standing[];
}

export async function addStanding(me: string, s: Omit<Standing, 'id' | 'post_id' | 'exchange_id'> & { post_id?: string | null; exchange_id?: string | null }): Promise<void> {
  const { error } = await supabase.from('budget_standing').insert({
    profile_id: me, budget_item_id: s.budget_item_id, label: s.label.trim().slice(0, 160),
    from_name: s.from_name?.trim().slice(0, 120) || null, manner: s.manner,
    cents: Math.max(1, Math.round(s.cents)), cadence: s.cadence,
    starts_on: s.starts_on, ends_on: s.ends_on || null,
    post_id: s.post_id ?? null, exchange_id: s.exchange_id ?? null,
  });
  if (error) throw new Error(error.message);
}

/** It stopped coming — end it today (past months keep counting it). */
export async function endStanding(id: string, endsOn: string): Promise<void> {
  const { error } = await supabase.from('budget_standing').update({ ends_on: endsOn }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function removeStanding(id: string): Promise<void> {
  const { error } = await supabase.from('budget_standing').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

const toDay = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The delivery dates of a standing gift inside [from, to) — YYYY-MM-DD. */
export function standingDates(s: Pick<Standing, 'cadence' | 'starts_on' | 'ends_on'>, from: string, to: string): string[] {
  const start = toDay(s.starts_on);
  const last = s.ends_on ? toDay(s.ends_on) : null;
  const lo = toDay(from), hi = toDay(to);
  const out: string[] = [];
  if (s.cadence === 'monthly') {
    const day = start.getDate();
    for (let y = lo.getFullYear(), m = lo.getMonth(); new Date(y, m, 1) < hi && out.length < 400; m++) {
      const dim = new Date(y, m + 1, 0).getDate();
      const d = new Date(y, m, Math.min(day, dim));
      if (d >= start && d >= lo && d < hi && (!last || d <= last)) out.push(ymdOf(d));
    }
    return out;
  }
  const step = s.cadence === 'weekly' ? 7 : 14;
  let d = new Date(start);
  if (d < lo) { const k = Math.ceil((lo.getTime() - d.getTime()) / (step * 86400000) - 1e-9); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + k * step); }
  while (d < hi && out.length < 400) {
    if (last && d > last) break;
    if (d >= lo) out.push(ymdOf(d));
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + step);
  }
  return out;
}

/** A standing gift's deliveries in a period, as met entries (read-only, so the
 *  envelopes and the hero sum them exactly like logged ones). */
export function standingAsEntries(list: Standing[], from: string, to: string): BudgetEntry[] {
  const out: BudgetEntry[] = [];
  for (const s of list) {
    for (const d of standingDates(s, from, to)) {
      out.push({
        id: `standing:${s.id}:${d}`, budget_item_id: s.budget_item_id, kind: 'met', manner: s.manner,
        label: s.label + (s.from_name ? ` from ${s.from_name}` : ''), cents: s.cents, on_date: d,
        post_id: s.post_id, exchange_id: null, created_at: d,
      });
    }
  }
  return out;
}

export function cadenceWord(c: StandingCadence): string {
  return c === 'weekly' ? 'every week' : c === 'biweekly' ? 'every two weeks' : 'every month';
}

/** Store receipts snapped in Food → My pantry (food_receipts — the Food
 *  agent's table, owner-only). That spend happens off Lichen, so it never
 *  reaches the ledger; it counts as SPENT on the Groceries line. Read-only
 *  entries with ids `receipt:<id>`; they're managed in Food. */
export async function receiptsAsEntries(me: string, from: string, to: string, groceriesId: string | null): Promise<BudgetEntry[]> {
  if (!groceriesId) return [];
  const { data, error } = await supabase.from('food_receipts')
    .select('id, store, bought_on, total_cents').eq('profile_id', me)
    .gte('bought_on', from).lt('bought_on', to).order('bought_on', { ascending: false }).limit(100);
  if (error) return [];
  return ((data ?? []) as { id: string; store: string | null; bought_on: string; total_cents: number | null }[])
    .filter((r) => (r.total_cents ?? 0) > 0)
    .map((r) => ({
      id: `receipt:${r.id}`, budget_item_id: groceriesId, kind: 'spent' as const, manner: null,
      label: `Receipt${r.store ? ` · ${r.store}` : ''}`, cents: r.total_cents ?? 0, on_date: r.bought_on,
      post_id: null, exchange_id: null, created_at: r.bought_on,
    }));
}

/** Your AI Partner watches Lichen for things that would cover a line
 *  (a standing wish watch — assistant-watch rings on a fit). */
export async function watchBudgetLine(id: string, on: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('watch_budget_line', { p_item: id, p_on: on });
  if (error) throw new Error(error.message);
  return !!data;
}
export async function myWatchedLines(): Promise<Set<string>> {
  const { data } = await supabase.rpc('my_watched_budget_lines');
  return new Set(((data ?? []) as string[]).map((s) => s.toLowerCase()));
}

// ─── WANTS (founder 2026-12-05: "I want to go on a trip to Hawaii, you can
// put in the max budget for hotel and airfare… a promotion that makes it
// possible"). A want is a budget line for something not yet affordable:
// parts with ceilings, a flexible date window, from/to — watched by default
// (the insert trigger opens the wish watch). Never spent from; nothing moves.
export type WantPart = { label: string; cents: number; per: 'total' | 'night' };
export type WantShape = {
  parts?: WantPart[]; nights_min?: number | null; nights_max?: number | null;
  window_start?: string | null; window_end?: string | null; from?: string | null; to?: string | null;
  watch?: boolean;
};

/** The whole ceiling: totals plus nightly parts × the most nights. */
export function wantCeiling(w: WantShape, fallback = 0): number {
  const parts = w.parts ?? [];
  if (!parts.length) return fallback;
  const nights = w.nights_max ?? w.nights_min ?? 1;
  return parts.reduce((s, p) => s + (p.per === 'night' ? p.cents * nights : p.cents), 0);
}

/** "Airfare up to $700 · Hotel up to $180/night" */
export const usd = (c: number) => '$' + (c / 100).toLocaleString(undefined, { maximumFractionDigits: c % 100 ? 2 : 0 });
export function wantPartsLine(w: WantShape): string {
  return (w.parts ?? []).map((p) => `${p.label} up to ${usd(p.cents)}${p.per === 'night' ? '/night' : ''}`).join(' · ');
}
export function wantWhenLine(w: WantShape): string {
  const day = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const nights = w.nights_min || w.nights_max
    ? `${w.nights_min ?? w.nights_max}${w.nights_min && w.nights_max && w.nights_max !== w.nights_min ? '–' + w.nights_max : ''} nights` : '';
  const when = w.window_start || w.window_end
    ? `${w.window_start ? day(w.window_start) : 'now'} – ${w.window_end ? day(w.window_end) : 'whenever'}` : '';
  const where = [w.from && `from ${w.from}`, w.to && `to ${w.to}`].filter(Boolean).join(' ');
  return [nights, when, where].filter(Boolean).join(' · ');
}

export async function saveWant(me: string, label: string, w: WantShape, totalCents: number, id?: string): Promise<void> {
  const clean = label.trim().slice(0, 120);
  if (!clean) throw new Error('Name what you want.');
  const amount = wantCeiling(w, totalCents);
  if (amount <= 0) throw new Error('Give it a ceiling — one total, or a most-you\'d-pay for each part.');
  if (w.window_start && w.window_end && w.window_end < w.window_start) throw new Error('The window ends before it starts.');
  const row = { label: clean, amount_cents: amount, want: w, bucket: 'want', direction: 'out', cadence: 'once', on_date: null };
  const { error } = id
    ? await supabase.from('budget_items').update(row).eq('id', id).eq('profile_id', me)
    : await supabase.from('budget_items').insert({ ...row, profile_id: me });
  if (error) throw new Error(error.message);
}
