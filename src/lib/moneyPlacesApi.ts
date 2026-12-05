import { supabase } from './supabase';

/** WHERE YOUR MONEY LIVES (founder 2026-12-05: "manage all of your financial
 *  partners in one place. So PayPal, Venmo, Stripe, your bank account…").
 *  Handles and nicknames only — Lichen never holds a login, an account
 *  number or a routing number, and never reads a balance outside Lichen.
 *  One place can be where cash-outs should go. */
export type MoneyPlaceKind = 'venmo' | 'paypal' | 'cashapp' | 'zelle' | 'bank' | 'other';
export interface MoneyPlace {
  id: string;
  kind: MoneyPlaceKind;
  label: string | null;
  handle: string | null;
  last4: string | null;
  is_payout: boolean;
}

export const PLACE_KINDS: { kind: MoneyPlaceKind; label: string; placeholder: string }[] = [
  { kind: 'venmo', label: 'Venmo', placeholder: '@your-handle' },
  { kind: 'paypal', label: 'PayPal', placeholder: 'paypal.me link or email' },
  { kind: 'cashapp', label: 'Cash App', placeholder: '$yourcashtag' },
  { kind: 'zelle', label: 'Zelle', placeholder: 'The email or phone people pay' },
  { kind: 'bank', label: 'Bank account', placeholder: 'A nickname, e.g. Chase checking' },
  { kind: 'other', label: 'Other', placeholder: 'e.g. Ivy Pay, cash' },
];

export async function listMoneyPlaces(me: string): Promise<MoneyPlace[]> {
  const { data, error } = await supabase.from('money_places')
    .select('id, kind, label, handle, last4, is_payout').eq('profile_id', me).order('created_at');
  if (error) { console.warn('listMoneyPlaces:', error.message); return []; }
  return (data ?? []) as MoneyPlace[];
}

export async function addMoneyPlace(me: string, p: { kind: MoneyPlaceKind; label?: string; handle?: string; last4?: string }): Promise<void> {
  const bank = p.kind === 'bank';
  const last4 = (p.last4 ?? '').replace(/\D/g, '').slice(-4);
  if (bank && last4 && last4.length !== 4) throw new Error('The last four digits, please — nothing more.');
  const handle = bank ? null : (p.handle ?? '').trim();
  if (!bank && !handle) throw new Error('What do people use to pay you there?');
  const label = (p.label ?? '').trim() || null;
  if (bank && !label) throw new Error('Give the account a nickname, like "Chase checking".');
  const { error } = await supabase.from('money_places').insert({
    profile_id: me, kind: p.kind, label, handle, last4: bank ? (last4 || null) : null,
  });
  if (error) throw new Error(error.message);
}

export async function removeMoneyPlace(id: string): Promise<void> {
  const { error } = await supabase.from('money_places').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Make one place where cash-outs go (null = none). */
export async function setPayoutPlace(me: string, id: string | null): Promise<void> {
  const { error: e1 } = await supabase.from('money_places').update({ is_payout: false }).eq('profile_id', me).eq('is_payout', true);
  if (e1) throw new Error(e1.message);
  if (id) {
    const { error } = await supabase.from('money_places').update({ is_payout: true }).eq('id', id);
    if (error) throw new Error(error.message);
  }
}

/** How a place reads in one line. */
export function placeLine(p: Pick<MoneyPlace, 'kind' | 'label' | 'handle' | 'last4'>): string {
  const k = PLACE_KINDS.find((x) => x.kind === p.kind)?.label ?? 'Other';
  if (p.kind === 'bank') return `${p.label ?? 'Bank account'}${p.last4 ? ` ··${p.last4}` : ''}`;
  return `${k} ${p.handle ?? ''}`.trim();
}

/** Admin desk only: where a member asked their cash-outs to go. */
export async function loadPayoutDestination(profileId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('payout_destination', { p_profile: profileId });
  if (error || !data || !(data as unknown[]).length) return null;
  return placeLine((data as MoneyPlace[])[0]);
}
