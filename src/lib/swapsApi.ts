import { supabase } from './supabase';
import type { BudgetItem } from './budgetApi';
import { fitScore } from './envelopes';

/** SWAP MATCHES (founder 2026-12-05: "when the Marketplace agent identifies,
 *  hey, you have this to give, and someone who has something you want wants
 *  what you're giving, so let's match you… so you don't have to browse").
 *  Deterministic, read-only, run for the member alone: their own open
 *  offerings and wants (in-search-of posts + budget lines) against everyone
 *  else's public Marketplace posts. A FULL SWAP = one person who wants what
 *  you offer AND offers what you want. Nothing is sent until the member taps
 *  to message them. */
export interface SwapPost { id: string; title: string; author_id: string; author_space_id: string | null; author: string | null }
export interface Swap {
  person: string; personId: string;
  /** Their in-search-of that my offering fits. */
  theyWant: SwapPost | null; myOffer: SwapPost | null;
  /** Their offering that fits something I want. */
  theyOffer: SwapPost | null; forWant: string | null;
}

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'this', 'that', 'some', 'any', 'have', 'need', 'looking', 'want', 'wanted',
  'search', 'iso', 'free', 'gift', 'trade', 'lend', 'borrow', 'sale', 'good', 'great', 'new', 'used', 'like', 'just', 'our', 'your', 'you', 'can', 'will']);
const stem = (w: string) => w.replace(/(ies)$/, 'y').replace(/(es|s)$/, '');
function words(t: string): Set<string> {
  return new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem));
}
const overlap = (a: Set<string>, b: Set<string>) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };

type Row = { id: string; title: string | null; body: string | null; author_id: string; author_space_id: string | null;
  details: { modes?: string[]; mode?: string; demo?: boolean } | null; author: { full_name: string | null } | null };
const isIso = (r: Row) => { const d = r.details ?? {}; return (d.modes ?? []).includes('iso') || d.mode === 'iso'; };
const isOffer = (r: Row) => { const d = r.details ?? {}; const m = d.modes ?? (d.mode ? [d.mode] : []); return m.length > 0 && !m.includes('iso'); };
const toPost = (r: Row): SwapPost => ({ id: r.id, title: (r.title ?? '').trim() || (r.body ?? '').trim().slice(0, 60) || 'A post',
  author_id: r.author_id, author_space_id: r.author_space_id, author: r.author?.full_name ?? null });

export async function findSwaps(me: string, lines: BudgetItem[]): Promise<{ full: Swap[]; wantYours: Swap[] }> {
  const since = new Date(Date.now() - 120 * 86400_000).toISOString();
  const cols = 'id, title, body, author_id, author_space_id, details, author:profiles!posts_author_id_fkey(full_name)';
  const [mineQ, theirsQ, takenQ] = await Promise.all([
    supabase.from('posts').select(cols).eq('author_id', me).contains('service_areas', ['marketplace']).gte('created_at', since).limit(100),
    supabase.from('posts').select(cols).neq('author_id', me).contains('service_areas', ['marketplace']).eq('is_public', true)
      .gte('created_at', since).order('created_at', { ascending: false }).limit(400),
    supabase.from('exchanges').select('post_id').in('status', ['accepted', 'completed']).gte('created_at', since).limit(1000),
  ]);
  const taken = new Set(((takenQ.data ?? []) as { post_id: string }[]).map((x) => x.post_id));
  const mine = ((mineQ.data ?? []) as unknown as Row[]).filter((r) => !taken.has(r.id));
  const theirs = ((theirsQ.data ?? []) as unknown as Row[]).filter((r) => !taken.has(r.id) && !r.details?.demo);
  const myOffers = mine.filter(isOffer).map((r) => ({ r, w: words(`${r.title ?? ''} ${r.body ?? ''}`) }));
  const myIsos = mine.filter(isIso).map((r) => ({ label: (r.title ?? '').replace(/^iso:?\s*/i, '') || 'something', w: words(`${r.title ?? ''} ${r.body ?? ''}`) }));
  const wantLines = lines.filter((l) => (l.bucket === 'expense' || l.bucket === 'need') && !l.post_id && l.label);

  // Per person: their best ISO that my offer fits, their best offer that fits my wants.
  const byPerson = new Map<string, Swap & { a: number; b: number }>();
  for (const r of theirs) {
    const w = words(`${r.title ?? ''} ${r.body ?? ''}`);
    const cur = byPerson.get(r.author_id) ?? { person: r.author?.full_name ?? 'Someone', personId: r.author_id, theyWant: null, myOffer: null, theyOffer: null, forWant: null, a: 0, b: 0 };
    if (isIso(r)) {
      for (const o of myOffers) {
        const n = overlap(w, o.w);
        if (n > cur.a) { cur.a = n; cur.theyWant = toPost(r); cur.myOffer = toPost(o.r); }
      }
    } else if (isOffer(r)) {
      for (const i of myIsos) {
        const n = overlap(w, i.w) * 2;
        if (n > cur.b) { cur.b = n; cur.theyOffer = toPost(r); cur.forWant = i.label; }
      }
      for (const l of wantLines) {
        const n = fitScore(l.label ?? '', { title: r.title, body: r.body });
        if (n >= 2 && n > cur.b) { cur.b = n; cur.theyOffer = toPost(r); cur.forWant = l.label; }
      }
    }
    byPerson.set(r.author_id, cur);
  }
  const all = [...byPerson.values()];
  const full = all.filter((s) => s.theyWant && s.theyOffer).sort((x, y) => (y.a + y.b) - (x.a + x.b)).slice(0, 8);
  const wantYours = all.filter((s) => s.theyWant && !s.theyOffer).sort((x, y) => y.a - x.a).slice(0, 6);
  return { full, wantYours };
}

/** The opening line of a swap proposal, for the member to edit and send. */
export function swapMessage(s: Swap): string {
  if (s.theyOffer && s.myOffer) {
    return `Hi ${s.person.split(' ')[0]} — I saw you're looking for ${s.theyWant?.title.replace(/^iso:?\s*/i, '').toLowerCase()}, and I have "${s.myOffer.title}". You're offering "${s.theyOffer.title}", which I could use. Want to swap?`;
  }
  return `Hi ${s.person.split(' ')[0]} — I saw you're looking for ${s.theyWant?.title.replace(/^iso:?\s*/i, '').toLowerCase()}. I have "${s.myOffer?.title}" — want to work something out?`;
}
