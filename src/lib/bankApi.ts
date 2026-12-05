import { supabase } from './supabase';
import type { BudgetEntry, BudgetItem } from './budgetApi';
import { envelopeKind, lineKindId, LIFE_ORDER } from './envelopes';

/** BANKS AND CARDS, READ THROUGH PLAID (founder 2026-12-05). The member signs
 *  into their bank on Plaid's own screen; Lichen reads balances and
 *  transactions — never moves money through them. The access token lives
 *  server-side only (bank-link edge function). */
export interface BankAccount {
  id: string; name: string | null; mask: string | null; type: string | null; subtype: string | null;
  balance_current_cents: number | null; balance_available_cents: number | null; credit_limit_cents: number | null; hidden: boolean;
}
export interface BankItem {
  id: string; institution_name: string | null; status: 'ok' | 'needs_reconnect' | 'error';
  last_error: string | null; last_synced_at: string | null; accounts: BankAccount[];
}
export interface BankTxn {
  id: string; account_id: string; on_date: string; name: string | null; merchant: string | null;
  amount_cents: number; category: string | null; detailed: string | null; pending: boolean;
  budget_item_id: string | null; ignored: boolean;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('bank-link', { body });
  if (error) {
    let msg = 'The bank connection had trouble — try again.';
    try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error; } catch { /* keep */ }
    throw new Error(msg);
  }
  return data as T;
}

let availCache: boolean | null = null;
export async function bankLinkAvailable(): Promise<boolean> {
  if (availCache !== null) return availCache;
  try { availCache = !!(await call<{ available: boolean }>({ mode: 'status' })).available; } catch { availCache = false; }
  return availCache;
}

export async function listBanks(me: string): Promise<BankItem[]> {
  const { data, error } = await supabase.from('bank_items')
    .select('id, institution_name, status, last_error, last_synced_at, accounts:bank_accounts(id, name, mask, type, subtype, balance_current_cents, balance_available_cents, credit_limit_cents, hidden)')
    .eq('profile_id', me).order('created_at');
  if (error) { console.warn('listBanks:', error.message); return []; }
  return (data ?? []) as unknown as BankItem[];
}

type PlaidHandler = { open: () => void; destroy: () => void };
declare global { interface Window { Plaid?: { create: (cfg: Record<string, unknown>) => PlaidHandler } } }

function loadPlaidScript(): Promise<void> {
  if (window.Plaid) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
    s.onload = () => res(); s.onerror = () => rej(new Error('Couldn’t reach Plaid — check your connection.'));
    document.head.appendChild(s);
  });
}

/** A big bank (Chase, Wells Fargo…) signs you in on its own site and sends
 *  you back to /currentcy/bank-return; what Link needs to carry on rides in
 *  localStorage across that trip (try/catch — storage can be off). */
const RESUME_KEY = 'lichen.plaidResume';
type Resume = { token: string; itemId?: string; at: number };
function saveResume(r: Resume) { try { localStorage.setItem(RESUME_KEY, JSON.stringify(r)); } catch { /* storage off */ } }
function readResume(): Resume | null {
  try {
    const r = JSON.parse(localStorage.getItem(RESUME_KEY) || 'null') as Resume | null;
    return r && Date.now() - r.at < 30 * 60_000 ? r : null;
  } catch { return null; }
}
function clearResume() { try { localStorage.removeItem(RESUME_KEY); } catch { /* storage off */ } }

function runLink(token: string, itemId: string | undefined, receivedRedirectUri?: string): Promise<'linked' | 'closed'> {
  return new Promise((resolve, reject) => {
    const h = window.Plaid!.create({
      token,
      ...(receivedRedirectUri ? { receivedRedirectUri } : {}),
      onSuccess: async (public_token: string, meta: { institution?: { name?: string; institution_id?: string } }) => {
        clearResume();
        try {
          if (itemId) await call({ mode: 'sync' });
          else await call({ mode: 'exchange', public_token, institution: meta?.institution ?? null });
          resolve('linked');
        } catch (e) { reject(e); } finally { h.destroy(); }
      },
      onExit: (err: { display_message?: string } | null) => {
        clearResume(); h.destroy();
        if (err?.display_message) reject(new Error(err.display_message)); else resolve('closed');
      },
    });
    h.open();
  });
}

/** Open Plaid's own bank sign-in. Resolves 'linked' | 'closed'. Pass an item
 *  id to sign back into a bank that needs reconnecting. */
export async function linkBank(itemId?: string): Promise<'linked' | 'closed'> {
  const [{ link_token }] = await Promise.all([call<{ link_token: string }>({ mode: 'link_token', item_id: itemId }), loadPlaidScript()]);
  saveResume({ token: link_token, itemId, at: Date.now() });
  return runLink(link_token, itemId);
}

/** Back from a bank's own sign-in page: finish the same Link session.
 *  Returns null when there's nothing to resume (expired or another device). */
export async function resumeBankLink(receivedRedirectUri: string): Promise<'linked' | 'closed' | null> {
  const r = readResume();
  if (!r) return null;
  await loadPlaidScript();
  return runLink(r.token, r.itemId, receivedRedirectUri);
}

export async function syncBanks(): Promise<{ added: number; problems: string[] }> {
  return call({ mode: 'sync' });
}
export async function disconnectBank(itemId: string): Promise<void> {
  await call({ mode: 'disconnect', item_id: itemId });
}
export async function hideAccount(id: string, hidden: boolean): Promise<void> {
  const { error } = await supabase.from('bank_accounts').update({ hidden }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function listBankTxns(me: string, from: string, to: string): Promise<BankTxn[]> {
  const { data, error } = await supabase.from('bank_transactions')
    .select('id, account_id, on_date, name, merchant, amount_cents, category, detailed, pending, budget_item_id, ignored')
    .eq('profile_id', me).gte('on_date', from).lt('on_date', to).order('on_date', { ascending: false }).limit(1000);
  if (error) { console.warn('listBankTxns:', error.message); return []; }
  return (data ?? []) as BankTxn[];
}
/** A merchant's key — the same charge from the same place, whatever its
 *  reference number ("PG&E WEB ONLINE 0423" and "PG&E WEB ONLINE 0524"). */
export function merchantKey(t: Pick<BankTxn, 'merchant' | 'name'>): string {
  return (t.merchant || t.name || '').toLowerCase()
    .replace(/[#*]\s*\w*\d\w*/g, ' ').replace(/\b\w*\d\w*\b/g, ' ')
    .replace(/[^a-z&'+ ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** "A correction sticks" (WANTS_AND_REWARDS piece 6): what the member has
 *  said about each merchant — file it on this line, it isn't budget, or
 *  don't suggest it as a bill. */
export interface MerchantRule { merchant_key: string; budget_item_id: string | null; not_budget: boolean; no_suggest: boolean }
export type MerchantRules = Map<string, MerchantRule>;
export async function listMerchantRules(): Promise<MerchantRules> {
  const { data } = await supabase.from('bank_merchant_rules').select('merchant_key, budget_item_id, not_budget, no_suggest');
  return new Map(((data ?? []) as MerchantRule[]).map((r) => [r.merchant_key, r]));
}
async function setRule(key: string, patch: Partial<Omit<MerchantRule, 'merchant_key'>>): Promise<void> {
  if (!key) return;
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id; if (!me) return;
  const { error } = await supabase.from('bank_merchant_rules')
    .upsert({ profile_id: me, merchant_key: key, ...patch }, { onConflict: 'profile_id,merchant_key' });
  if (error) console.warn('setRule:', error.message);
}

/** The member files a transaction on a line (null = back to automatic) —
 *  and every later charge from that merchant follows. */
export async function sortTxn(id: string, budgetItemId: string | null, t?: Pick<BankTxn, 'merchant' | 'name'>): Promise<void> {
  const { error } = await supabase.from('bank_transactions').update({ budget_item_id: budgetItemId, ignored: false }).eq('id', id);
  if (error) throw new Error(error.message);
  if (t) await setRule(merchantKey(t), { budget_item_id: budgetItemId, not_budget: false });
}
export async function ignoreTxn(id: string, ignored: boolean, t?: Pick<BankTxn, 'merchant' | 'name'>): Promise<void> {
  const { error } = await supabase.from('bank_transactions').update({ ignored }).eq('id', id);
  if (error) throw new Error(error.message);
  if (t && ignored) await setRule(merchantKey(t), { budget_item_id: null, not_budget: true });
}

/** Moving money between your own accounts, or paying a card bill, isn't
 *  spending — the card's own purchases already are (no double counting). */
const NOT_SPENDING = new Set(['TRANSFER_IN', 'TRANSFER_OUT', 'LOAN_PAYMENTS']);
export const isTransfer = (t: Pick<BankTxn, 'category'>) => NOT_SPENDING.has(t.category ?? '');
export const isIncome = (t: Pick<BankTxn, 'category' | 'amount_cents'>) =>
  t.amount_cents < 0 && !isTransfer(t);

// Plaid's spending categories → envelope kinds, in preference order (a
// streaming charge files on Subscriptions when there's such a line, else Fun).
const DETAIL_KIND: [RegExp, string[]][] = [
  [/GROCERIES/, ['groceries']],
  [/^TRANSPORTATION_|^TRAVEL_(GAS|PARKING)/, ['transport']],
  [/^RENT_AND_UTILITIES_RENT/, ['housing']],
  [/^RENT_AND_UTILITIES_/, ['utilities']],
  [/^LOAN_PAYMENTS_MORTGAGE/, ['housing']],
  [/PET/, ['pets']],
  [/CLOTHING/, ['clothing']],
  [/^MEDICAL_|^PERSONAL_CARE_(GYMS|HAIR)/, ['health']],
  [/DONATIONS/, ['giving']],
  [/^ENTERTAINMENT_(TV_AND_MOVIES|MUSIC_AND_AUDIO)/, ['subscriptions', 'fun']],
  [/EDUCATION|BOOKS/, ['learning']],
  [/^ENTERTAINMENT_|RESTAURANT|COFFEE|FAST_FOOD|BEER_WINE/, ['fun']],
  [/^HOME_IMPROVEMENT_|FURNITURE|HARDWARE/, ['household']],
  [/CHILD/, ['kids']],
];
const STOPW = new Set(['the', 'and', 'bill', 'monthly', 'my', 'our', 'for', 'payment', 'auto', 'online', 'web',
  // a noticed bill's line carries its kind: "PG&E (utilities)" — the kind word isn't the merchant
  'utilities', 'food', 'groceries', 'housing', 'transport', 'health', 'kids', 'family', 'pets', 'subscriptions', 'fun', 'giving']);
/** A line named for the merchant ("PG&E", "Netflix") catches its charges. */
function lineNamedFor(key: string, envelopes: BudgetItem[]): string | null {
  if (!key) return null;
  for (const e of envelopes) {
    const words = (e.label ?? '').toLowerCase().split(/[^a-z0-9&'+]+/).filter((w) => w.length >= 3 && !STOPW.has(w));
    if (words.length && words.every((w) => new RegExp(`(^|[^a-z])${w.replace(/[+]/g, '\\+')}`).test(key))) return e.id;
  }
  return null;
}

/** Which of the member's lines a transaction belongs on: their choice for
 *  this charge, then their rule for this merchant, a line named for the
 *  merchant, Plaid's category, then the merchant's words. */
export function lineForTxn(t: BankTxn, envelopes: BudgetItem[], rules?: MerchantRules): string | null {
  if (t.budget_item_id) return t.budget_item_id;
  const key = merchantKey(t);
  const rule = rules?.get(key);
  if (rule?.budget_item_id && envelopes.some((e) => e.id === rule.budget_item_id)) return rule.budget_item_id;
  const named = lineNamedFor(key, envelopes);
  if (named) return named;
  const d = t.detailed ?? '';
  const kinds = DETAIL_KIND.find(([re]) => re.test(d))?.[1]
    ?? [envelopeKind(`${t.merchant ?? ''} ${t.name ?? ''}`)?.id].filter(Boolean) as string[];
  for (const k of kinds) {
    // A named subscription ("Canva") catches only its own charges, by name.
    const hit = envelopes.find((e) => !e.is_subscription && lineKindId(e) === k);
    if (hit) return hit.id;
  }
  return null;
}
/** The member said this merchant isn't part of their budget. */
export const ruledOut = (t: BankTxn, rules?: MerchantRules) => !!rules?.get(merchantKey(t))?.not_budget;

/** BILLS WE NOTICED (piece 6: "PG&E about $140/mo — add it?"): the same
 *  merchant charging in at least two different months, at a steady amount,
 *  that no line covers yet. A suggestion only — never added silently. */
export interface BillSuggestion { key: string; name: string; monthlyCents: number; months: number; kindId: string | null; last: string }
export function recurringBills(txns: BankTxn[], envelopes: BudgetItem[], rules: MerchantRules, hiddenAccounts: Set<string>): BillSuggestion[] {
  const groups = new Map<string, BankTxn[]>();
  for (const t of txns) {
    if (t.ignored || t.amount_cents <= 0 || isTransfer(t) || hiddenAccounts.has(t.account_id) || t.pending) continue;
    const key = merchantKey(t);
    if (!key) continue;
    const r = rules.get(key);
    if (r?.no_suggest || r?.not_budget) continue;
    if (lineForTxn(t, envelopes, rules)) continue;      // already fills a line — suggesting another would count it twice
    const g = groups.get(key) ?? []; g.push(t); groups.set(key, g);
  }
  const out: BillSuggestion[] = [];
  for (const [key, g] of groups) {
    const byMonth = new Map<string, number>();
    for (const t of g) { const m = t.on_date.slice(0, 7); byMonth.set(m, (byMonth.get(m) ?? 0) + t.amount_cents); }
    if (byMonth.size < 2) continue;
    // A bill comes about once a month: no month with more than two charges.
    const counts = new Map<string, number>();
    for (const t of g) counts.set(t.on_date.slice(0, 7), (counts.get(t.on_date.slice(0, 7)) ?? 0) + 1);
    if ([...counts.values()].some((c) => c > 2)) continue;
    const amts = [...byMonth.values()].sort((a, b) => a - b);
    if (amts[amts.length - 1] > amts[0] * 1.8) continue;   // too uneven to call a bill
    const median = amts[Math.floor(amts.length / 2)];
    if (median < 500) continue;                           // under $5 isn't worth a line
    const lastT = g.reduce((a, b) => (a.on_date > b.on_date ? a : b));
    const d = lastT.detailed ?? '';
    out.push({
      key, name: (lastT.merchant || lastT.name || key).replace(/\s+/g, ' ').trim().slice(0, 60),
      monthlyCents: median, months: byMonth.size, last: lastT.on_date,
      kindId: DETAIL_KIND.find(([re]) => re.test(d))?.[1][0] ?? envelopeKind(`${lastT.merchant ?? ''} ${lastT.name ?? ''}`)?.id ?? null,
    });
  }
  return out.sort((a, b) => b.monthlyCents - a.monthlyCents).slice(0, 6);
}
export async function dismissBill(key: string): Promise<void> { await setRule(key, { no_suggest: true }); }
/** Adding a noticed bill: a monthly line named for the merchant, and its rule. */
export async function adoptBill(me: string, b: BillSuggestion): Promise<void> {
  // The line says its kind so it groups there ("PG&E (utilities)"); a
  // subscription becomes a real subscription line (the Subscriptions card).
  const kind = LIFE_ORDER.find((k) => k.id === b.kindId);
  const sub = b.kindId === 'subscriptions';
  const label = (!kind || sub || envelopeKind(b.name)?.id === b.kindId ? b.name : `${b.name} (${kind.name.toLowerCase()})`).slice(0, 120);
  const { data, error } = await supabase.from('budget_items').insert({
    profile_id: me, label, amount_cents: b.monthlyCents, bucket: 'expense', direction: 'out', cadence: 'monthly',
    ...(sub ? { is_subscription: true } : {}),
  }).select('id').single();
  if (error) throw new Error(error.message);
  await setRule(b.key, { budget_item_id: (data as { id: string }).id, not_budget: false });
}
/** The last ~4 months of transactions (bills need history beyond one month). */
export async function listRecentTxns(me: string, days = 120): Promise<BankTxn[]> {
  const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const { data } = await supabase.from('bank_transactions')
    .select('id, account_id, on_date, name, merchant, amount_cents, category, detailed, pending, budget_item_id, ignored')
    .eq('profile_id', me).gte('on_date', from).order('on_date', { ascending: false }).limit(2000);
  return (data ?? []) as BankTxn[];
}

/** Spending transactions as read-only SPENT entries on the lines they fit. */
export function txnsAsEntries(txns: BankTxn[], envelopes: BudgetItem[], hiddenAccounts: Set<string>, rules?: MerchantRules): BudgetEntry[] {
  const out: BudgetEntry[] = [];
  for (const t of txns) {
    if (t.ignored || t.amount_cents <= 0 || isTransfer(t) || hiddenAccounts.has(t.account_id) || ruledOut(t, rules)) continue;
    const line = lineForTxn(t, envelopes, rules);
    if (!line) continue;
    out.push({
      id: `bank:${t.id}`, budget_item_id: line, kind: 'spent', manner: null,
      label: t.merchant || t.name || 'Bank', cents: t.amount_cents, on_date: t.on_date,
      post_id: null, exchange_id: null, created_at: t.on_date,
    });
  }
  return out;
}

export const money = (c: number | null) => c == null ? '—'
  : (c < 0 ? '−' : '') + '$' + (Math.abs(c) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
