import { supabase } from './supabase';
import type { BudgetEntry, BudgetItem } from './budgetApi';
import { envelopeKind } from './envelopes';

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

/** Open Plaid's own bank sign-in. Resolves 'linked' | 'closed'. Pass an item
 *  id to sign back into a bank that needs reconnecting. */
export async function linkBank(itemId?: string): Promise<'linked' | 'closed'> {
  const [{ link_token }] = await Promise.all([call<{ link_token: string }>({ mode: 'link_token', item_id: itemId }), loadPlaidScript()]);
  return new Promise((resolve, reject) => {
    const h = window.Plaid!.create({
      token: link_token,
      onSuccess: async (public_token: string, meta: { institution?: { name?: string; institution_id?: string } }) => {
        try {
          if (itemId) await call({ mode: 'sync' });
          else await call({ mode: 'exchange', public_token, institution: meta?.institution ?? null });
          resolve('linked');
        } catch (e) { reject(e); } finally { h.destroy(); }
      },
      onExit: (err: { display_message?: string } | null) => {
        h.destroy();
        if (err?.display_message) reject(new Error(err.display_message)); else resolve('closed');
      },
    });
    h.open();
  });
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
/** The member files a transaction on a line (null = back to automatic). */
export async function sortTxn(id: string, budgetItemId: string | null): Promise<void> {
  const { error } = await supabase.from('bank_transactions').update({ budget_item_id: budgetItemId, ignored: false }).eq('id', id);
  if (error) throw new Error(error.message);
}
export async function ignoreTxn(id: string, ignored: boolean): Promise<void> {
  const { error } = await supabase.from('bank_transactions').update({ ignored }).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Moving money between your own accounts, or paying a card bill, isn't
 *  spending — the card's own purchases already are (no double counting). */
const NOT_SPENDING = new Set(['TRANSFER_IN', 'TRANSFER_OUT', 'LOAN_PAYMENTS']);
export const isTransfer = (t: Pick<BankTxn, 'category'>) => NOT_SPENDING.has(t.category ?? '');
export const isIncome = (t: Pick<BankTxn, 'category' | 'amount_cents'>) =>
  t.amount_cents < 0 && !isTransfer(t);

// Plaid's spending categories → an envelope kind (src/lib/envelopes.ts).
const DETAIL_KIND: [RegExp, string][] = [
  [/GROCERIES/, 'groceries'],
  [/^TRANSPORTATION_(GAS|PARKING|PUBLIC_TRANSIT|TAXIS|TOLLS)/, 'transport'],
  [/^RENT_AND_UTILITIES_RENT/, 'housing'],
  [/^RENT_AND_UTILITIES_/, 'utilities'],
  [/PET/, 'pets'],
  [/CLOTHING/, 'clothing'],
  [/^MEDICAL_|^PERSONAL_CARE_(GYMS|HAIR)/, 'health'],
  [/EDUCATION|BOOKS/, 'learning'],
  [/^ENTERTAINMENT_|RESTAURANT|COFFEE|FAST_FOOD|BEER_WINE/, 'fun'],
  [/^HOME_IMPROVEMENT_|FURNITURE|HARDWARE/, 'household'],
  [/CHILD/, 'kids'],
];

/** Which of the member's lines a transaction belongs on: their own choice,
 *  else Plaid's category, else the merchant's words. */
export function lineForTxn(t: BankTxn, envelopes: BudgetItem[]): string | null {
  if (t.budget_item_id) return t.budget_item_id;
  const d = t.detailed ?? '';
  const kind = DETAIL_KIND.find(([re]) => re.test(d))?.[1]
    ?? envelopeKind(`${t.merchant ?? ''} ${t.name ?? ''}`)?.id;
  if (!kind) return null;
  return envelopes.find((e) => envelopeKind(e.label)?.id === kind)?.id ?? null;
}

/** Spending transactions as read-only SPENT entries on the lines they fit. */
export function txnsAsEntries(txns: BankTxn[], envelopes: BudgetItem[], hiddenAccounts: Set<string>): BudgetEntry[] {
  const out: BudgetEntry[] = [];
  for (const t of txns) {
    if (t.ignored || t.amount_cents <= 0 || isTransfer(t) || hiddenAccounts.has(t.account_id)) continue;
    const line = lineForTxn(t, envelopes);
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
