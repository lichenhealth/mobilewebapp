import { supabase } from './supabase';

/** THE TAX PICTURE — a rough, disclaimed sort of the member's year
 *  (my_tax_picture, migration 20261205250000). General US federal rules of
 *  thumb only; Lichen is not an accountant and never promises a treatment. */
export type TaxBucket = 'income' | 'deduct' | 'check' | 'neither';
export interface TaxRow {
  bucket: TaxBucket; kind: string; label: string; other_name: string | null;
  cents: number | null; at: string | null; note: string;
}

export async function loadTaxPicture(year: number): Promise<TaxRow[]> {
  const { data, error } = await supabase.rpc('my_tax_picture', { p_year: year });
  if (error) throw error;
  return ((data as TaxRow[] | null) ?? []).map((r) => ({ ...r, cents: r.cents == null ? null : Number(r.cents) }));
}

export const TAX_GROUPS: { id: TaxBucket; title: string; sub: string }[] = [
  { id: 'income', title: 'Might be taxable income', sub: 'Money or value that came to you for something you did, sold or traded.' },
  { id: 'deduct', title: 'Might be deductible', sub: 'Gifts to Lichen, a qualified charity — usually only if you itemize.' },
  { id: 'check', title: 'Worth asking about', sub: 'Depends on what it was for. Your tax person will know.' },
  { id: 'neither', title: 'Usually neither', sub: 'Gifts between people, lending, loads and cash-outs.' },
];

export function taxCsv(rows: TaxRow[], year: number): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const head = ['Group', 'What', 'With', 'Date', 'Amount (USD)', 'Note'];
  const g: Record<string, string> = Object.fromEntries(TAX_GROUPS.map((x) => [x.id, x.title]));
  const lines = rows.map((r) => [
    g[r.bucket] ?? r.bucket, r.label, r.other_name ?? '', r.at ? r.at.slice(0, 10) : '',
    r.cents == null ? '' : (r.cents / 100).toFixed(2), r.note,
  ].map((v) => esc(String(v))).join(','));
  return [`"Lichen — rough tax picture for ${year}. Not tax advice; Lichen is not an accountant. Only what passed through Lichen."`, head.join(','), ...lines].join('\n');
}
