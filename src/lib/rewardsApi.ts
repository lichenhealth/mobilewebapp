// REWARDS & POINTS (founder 2026-12-05, docs/WANTS_AND_REWARDS.md piece 2:
// "all of your subscriptions that have rewards points or promotions that we
// want to monitor"). Owner-only rows; the Inbox & Mail agent fills them from
// statements (source 'mail'), members by hand, the AI Partner by word. A bell
// 30 and 7 days before points expire. Never more than the last 4 of a
// member number.
import { supabase } from './supabase';

export type RewardKind = 'miles' | 'points' | 'cashback' | 'status';
export type Reward = {
  id: string; program: string; kind: RewardKind; balance: number | null; balance_as_of: string | null;
  expires_on: string | null; member_last4: string | null; status_level: string | null; url: string | null;
  note: string | null; source: 'hand' | 'mail' | 'ai'; mail_account_id: string | null; mail_thread_id: string | null;
};
export type RewardDraft = Omit<Reward, 'id' | 'source' | 'mail_account_id' | 'mail_thread_id'> & { id?: string };

const COLS = 'id, program, kind, balance, balance_as_of, expires_on, member_last4, status_level, url, note, source, mail_account_id, mail_thread_id';

export async function listRewards(): Promise<Reward[]> {
  const { data } = await supabase.from('rewards_programs').select(COLS).order('expires_on', { ascending: true, nullsFirst: false });
  return (data as Reward[] | null) ?? [];
}

export async function saveReward(r: RewardDraft): Promise<void> {
  const last4 = (r.member_last4 ?? '').replace(/[^0-9A-Za-z]/g, '').slice(-4) || null;
  const row = {
    program: r.program.trim().slice(0, 120), kind: r.kind, balance: r.balance, balance_as_of: r.balance_as_of || (r.balance != null ? new Date().toISOString().slice(0, 10) : null),
    expires_on: r.expires_on || null, member_last4: last4, status_level: r.status_level?.trim() || null,
    url: r.url?.trim() || null, note: r.note?.trim() || null,
  };
  if (!row.program) throw new Error('Name the program, e.g. United MileagePlus.');
  if (row.url && !/^https:\/\/\S+$/.test(row.url)) throw new Error('The website has to start with https://');
  const { error } = r.id
    ? await supabase.from('rewards_programs').update(row).eq('id', r.id)
    : await supabase.from('rewards_programs').insert(row);
  if (error) throw new Error(error.code === '23505' ? 'You already have that program — edit it instead.' : error.message);
}

export async function deleteReward(id: string): Promise<void> {
  const { error } = await supabase.from('rewards_programs').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export function rewardAmount(r: Pick<Reward, 'balance' | 'kind'>): string | null {
  if (r.balance == null) return null;
  if (r.kind === 'cashback') return '$' + r.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return Math.round(r.balance).toLocaleString() + (r.kind === 'miles' ? ' miles' : ' points');
}
