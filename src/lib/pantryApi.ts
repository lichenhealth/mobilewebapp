import { supabase } from './supabase';
import { downscaleImage } from './avatarApi';
import { listCoupons, type Coupon } from './couponsApi';

// ─── The pantry + groceries (founder 2026-12-05) ─────────────────────────────
// "Recipes that use what they have in the fridge based on when they got it…
// scan the product… the budgeting piece… coupons for the stuff they need…
// local alternatives to buying at the grocery store." One private pantry
// (owner-only RLS), filled three ways — a receipt photo (dated, and its total
// becomes grocery spend in Exchange's budget), a barcode (Open Food Facts),
// or by hand / by the AI Partner. Shopping lists stay the calendar's checklist
// tasks; this file only HELPS them (what you already have, what's local, a
// coupon, a price).

export type PantryCategory = 'produce' | 'dairy' | 'meat' | 'seafood' | 'bakery' | 'pantry' | 'frozen' | 'drinks' | 'household' | 'other';
export const PANTRY_CATEGORIES: { v: PantryCategory; label: string }[] = [
  { v: 'produce', label: 'Produce' }, { v: 'dairy', label: 'Dairy & eggs' }, { v: 'meat', label: 'Meat' },
  { v: 'seafood', label: 'Seafood' }, { v: 'bakery', label: 'Bread & bakery' }, { v: 'pantry', label: 'Pantry' },
  { v: 'frozen', label: 'Frozen' }, { v: 'drinks', label: 'Drinks' }, { v: 'household', label: 'Household' },
  { v: 'other', label: 'Other' },
];
/** Typical days a category keeps once home — a starting guess the member can change. */
const KEEPS: Record<PantryCategory, number> = {
  produce: 6, dairy: 10, meat: 3, seafood: 2, bakery: 6, pantry: 240, frozen: 120, drinks: 60, household: 0, other: 30,
};

export interface PantryItem {
  id: string;
  name: string;
  qty: string | null;
  category: PantryCategory | null;
  brand: string | null;
  barcode: string | null;
  got_on: string;
  use_by: string | null;
  price_cents: number | null;
  store: string | null;
  source: 'hand' | 'receipt' | 'barcode' | 'ai' | 'list';
  used_at: string | null;
  created_at: string;
}
export type PantryDraft = { name: string; qty?: string | null; category?: PantryCategory | null; brand?: string | null; barcode?: string | null;
  got_on?: string; use_by?: string | null; price_cents?: number | null; store?: string | null; source?: PantryItem['source']; receipt_id?: string | null };

const COLS = 'id, name, qty, category, brand, barcode, got_on, use_by, price_cents, store, source, used_at, created_at';

export const isoDay = (d = new Date()) => d.toLocaleDateString('en-CA');
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return isoDay(d);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400000);
}
/** A guessed use-by from the category (null for things that don't spoil). */
export function guessUseBy(category: PantryCategory | null | undefined, gotOn: string, keepsDays?: number): string | null {
  const n = keepsDays ?? KEEPS[category ?? 'other'];
  return n > 0 ? addDays(gotOn, n) : null;
}

/** Open (not used-up) items, oldest first by use-by. */
export async function listPantry(): Promise<PantryItem[]> {
  const { data, error } = await supabase.from('pantry_items').select(COLS)
    .is('used_at', null).order('use_by', { ascending: true, nullsFirst: false }).order('got_on', { ascending: true }).limit(500);
  if (error) { console.warn('listPantry:', error.message); return []; }
  return (data as PantryItem[] | null) ?? [];
}

export async function addPantryItems(rows: PantryDraft[]): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Sign in first.');
  const today = isoDay();
  const ins = rows.filter((r) => r.name.trim()).slice(0, 200).map((r) => {
    const got = r.got_on ?? today;
    return {
      profile_id: user.id, name: r.name.trim().slice(0, 120), qty: r.qty?.trim() || null,
      category: r.category ?? null, brand: r.brand?.trim() || null, barcode: r.barcode || null,
      got_on: got, use_by: r.use_by === undefined ? guessUseBy(r.category, got) : r.use_by,
      price_cents: r.price_cents ?? null, store: r.store?.trim() || null, source: r.source ?? 'hand', receipt_id: r.receipt_id ?? null,
    };
  });
  if (!ins.length) return;
  const { error } = await supabase.from('pantry_items').insert(ins);
  if (error) throw new Error(error.message);
}

export async function updatePantryItem(id: string, patch: Partial<Pick<PantryItem, 'name' | 'qty' | 'category' | 'use_by' | 'got_on'>>): Promise<void> {
  const { error } = await supabase.from('pantry_items').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}
/** Used it up — kept (hidden) so "buy again" can read it later. */
export async function markPantryUsed(id: string): Promise<void> {
  const { error } = await supabase.from('pantry_items').update({ used_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}
export async function deletePantryItem(id: string): Promise<void> {
  const { error } = await supabase.from('pantry_items').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Receipts ───────────────────────────────────────────────────────────────
export type ReceiptLine = { name: string; qty: string; price_cents: number | null; category: PantryCategory; keeps_days: number };
export type ReceiptReading = { store: string; bought_on: string; total_cents: number | null; items: ReceiptLine[]; note: string };

async function fnError(error: unknown, fallback: string): Promise<string> {
  try { return (await (error as { context?: Response }).context?.json())?.error ?? fallback; } catch { return fallback; }
}

/** Read a receipt photo. The photo is never stored — only what the member keeps. */
export async function scanReceipt(file: File): Promise<ReceiptReading> {
  const blob = await downscaleImage(file, 2200);
  const image = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).replace(/^data:[^,]+,/, ''));
    r.onerror = () => rej(new Error('Could not read the photo.'));
    r.readAsDataURL(blob);
  });
  const { data, error } = await supabase.functions.invoke('food', { body: { mode: 'receipt', image, media_type: 'image/jpeg' } });
  if (error) throw new Error(await fnError(error, 'I couldn’t read that receipt — add items by hand instead.'));
  return data as ReceiptReading;
}

/** Keep a receipt: the chosen lines go into the pantry dated the purchase day,
 *  and the total becomes this month's grocery spend. */
export async function saveReceipt(r: ReceiptReading, keep: ReceiptLine[]): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Sign in first.');
  const { data, error } = await supabase.from('food_receipts').insert({
    profile_id: user.id, store: r.store || null, bought_on: r.bought_on, total_cents: r.total_cents, item_count: keep.length,
  }).select('id').single();
  if (error) throw new Error(error.message);
  const rid = (data as { id: string }).id;
  const food = keep.filter((l) => l.category !== 'household');
  await addPantryItems(food.map((l) => ({
    name: l.name, qty: l.qty, category: l.category, got_on: r.bought_on,
    use_by: l.keeps_days > 0 ? addDays(r.bought_on, l.keeps_days) : null,
    price_cents: l.price_cents, store: r.store || null, source: 'receipt', receipt_id: rid,
  })));
}

export type FoodReceipt = { id: string; store: string | null; bought_on: string; total_cents: number | null; item_count: number };
export async function listReceipts(sinceIso: string): Promise<FoodReceipt[]> {
  const { data } = await supabase.from('food_receipts').select('id, store, bought_on, total_cents, item_count')
    .gte('bought_on', sinceIso).order('bought_on', { ascending: false }).limit(100);
  return (data as FoodReceipt[] | null) ?? [];
}
export async function deleteReceipt(id: string): Promise<void> {
  const { error } = await supabase.from('food_receipts').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Barcodes ───────────────────────────────────────────────────────────────
export type BarcodeProduct = { found: boolean; code: string; name?: string; brand?: string; qty?: string; category?: PantryCategory };
export async function lookupBarcode(code: string): Promise<BarcodeProduct> {
  const { data, error } = await supabase.functions.invoke('food', { body: { mode: 'barcode', code } });
  if (error) throw new Error(await fnError(error, 'Couldn’t look that up — type the name instead.'));
  return data as BarcodeProduct;
}

// ─── Groceries in the Exchange budget ───────────────────────────────────────
// The plan is an ordinary monthly EXPENSE line labelled "Groceries" in the
// member's budget (budget_items — the same row Exchange's Budget card edits:
// one store, two doors); the spend is this month's kept receipts.
export type GroceryMonth = { spentCents: number; receipts: FoodReceipt[]; budgetCents: number | null; budgetId: string | null };
export async function groceryMonth(): Promise<GroceryMonth> {
  const first = isoDay(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [receipts, budget] = await Promise.all([
    listReceipts(first),
    supabase.from('budget_items').select('id, amount_cents').eq('bucket', 'expense').eq('cadence', 'monthly')
      .is('post_id', null).ilike('label', '%grocer%').order('created_at').limit(1),
  ]);
  const b = ((budget.data as { id: string; amount_cents: number | null }[] | null) ?? [])[0];
  return {
    receipts, spentCents: receipts.reduce((s, r) => s + (r.total_cents ?? 0), 0),
    budgetCents: b?.amount_cents ?? null, budgetId: b?.id ?? null,
  };
}
export async function setGroceriesBudget(cents: number, existingId: string | null): Promise<void> {
  if (existingId) {
    const { error } = await supabase.from('budget_items').update({ amount_cents: cents }).eq('id', existingId);
    if (error) throw new Error(error.message);
    return;
  }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Sign in first.');
  const { error } = await supabase.from('budget_items').insert({
    profile_id: user.id, label: 'Groceries', amount_cents: cents, bucket: 'expense', direction: 'out', cadence: 'monthly',
  });
  if (error) throw new Error(error.message);
}

// ─── Matching a list line to things ─────────────────────────────────────────
const UNITS = /\b(cups?|tbsps?|tsps?|tablespoons?|teaspoons?|lbs?|pounds?|oz|ounces?|cloves?|cans?|jars?|bunch(es)?|heads?|grams?|g|kg|ml|l|pinch|dash|large|medium|small|chopped|diced|minced|sliced|fresh|freshly|ground|to|taste|of|and|or|the|a|for|optional|dozen|packages?|pkg|whole|organic|plus|more|about)\b/g;
const stem = (w: string) => w.replace(/(ies)$/, 'y').replace(/(oes)$/, 'o').replace(/([^s])s$/, '$1');
/** The food words in a line: "2 cups whole milk, cold" → ["milk", "cold"]. */
export function foodWords(line: string): string[] {
  return line.toLowerCase().replace(/[\d½¼¾⅓⅔./-]+/g, ' ').replace(/[(),:;]/g, ' ')
    .replace(UNITS, ' ').split(/\s+/).filter((w) => w.length >= 3).map(stem);
}
/** Does this pantry item cover this list line? (every food word of the shorter side). */
export function sameFood(a: string, b: string): boolean {
  const wa = foodWords(a), wb = foodWords(b);
  if (!wa.length || !wb.length) return false;
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  // Two-word names need both words; longer ones need all but one.
  const need = short.length <= 2 ? short.length : short.length - 1;
  return short.filter((w) => long.includes(w)).length >= need;
}
export function inPantry(line: string, pantry: PantryItem[]): PantryItem | null {
  return pantry.find((p) => sameFood(line, p.name)) ?? null;
}

// ─── Local first: neighbours and growers sharing food ──────────────────────
const MANNERS = ['gift', 'free', 'trade', 'lend', 'sale', 'paid', 'sliding'];
export type LocalOffer = { id: string; title: string; who: string; manner: string; price: string | null; pickupBy: string | null; path: string };
/** Public food on offer right now (Food + Marketplace posts in an exchange
 *  manner whose pick-up date hasn't passed), not the member's own. */
export async function localFoodOffers(me: string | null): Promise<(LocalOffer & { words: string })[]> {
  const today = isoDay();
  let q = supabase.from('posts')
    .select('id, title, body, slug, details, service_areas, author_id, author:profiles!posts_author_id_fkey(full_name), author_space:spaces!posts_author_space_id_fkey(name)')
    .eq('is_public', true).overlaps('service_areas', ['food', 'marketplace']).is('linked_event_id', null)
    .order('created_at', { ascending: false }).limit(250);
  if (me) q = q.neq('author_id', me);
  const { data } = await q;
  type Row = { id: string; title: string | null; body: string | null; details: Record<string, unknown> | null; service_areas: string[] | null;
    author?: { full_name?: string } | null; author_space?: { name?: string } | null };
  return ((data as Row[] | null) ?? []).filter((p) => {
    const d = p.details ?? {};
    if (d.demo) return false;
    const modes = Array.isArray(d.modes) ? d.modes as string[] : [];
    if (!modes.some((m) => MANNERS.includes(m))) return false;
    if (typeof d.pickupBy === 'string' && d.pickupBy < today) return false;
    // Marketplace posts only count when they read as food.
    if (!(p.service_areas ?? []).includes('food')) {
      const cats = Array.isArray(d.categories) ? (d.categories as string[]).join(' ') : '';
      if (!/food|produce|farm|egg|meat|honey|bake|garden|grocer|veg|fruit|dairy|cheese/i.test(`${cats} ${p.title ?? ''}`)) return false;
    }
    return true;
  }).map((p) => {
    const d = p.details ?? {};
    const modes = (Array.isArray(d.modes) ? d.modes as string[] : []).filter((m) => MANNERS.includes(m));
    return {
      id: p.id, title: p.title || (p.body ?? '').slice(0, 60) || 'Food to share',
      who: p.author_space?.name ?? p.author?.full_name ?? 'A member',
      manner: modes.map((m) => (m === 'free' ? 'gift' : m === 'paid' ? 'for sale' : m)).join(' · '),
      price: typeof d.price === 'string' ? d.price : null,
      pickupBy: typeof d.pickupBy === 'string' ? d.pickupBy : null,
      path: `/posts/${p.id}`,
      words: `${p.title ?? ''} ${p.body ?? ''}`,
    };
  });
}
export function localFor(line: string, offers: (LocalOffer & { words: string })[]): LocalOffer[] {
  const w = foodWords(line);
  if (!w.length) return [];
  return offers.filter((o) => { const ow = foodWords(o.words); return w.every((x) => ow.includes(x)) || (w.length > 1 && w.filter((x) => ow.includes(x)).length >= w.length - 1 && w.length >= 3); }).slice(0, 2);
}

/** The member's grocery coupons worth bringing on this trip. */
export async function groceryCoupons(): Promise<Coupon[]> {
  const all = await listCoupons().catch(() => [] as Coupon[]);
  return all.filter((c) => /grocer|food|super|market|kroger|soopers|safeway|whole foods|trader|sprouts|walmart|target|costco|aldi|instacart|natural/i
    .test(`${c.category ?? ''} ${c.merchant} ${c.offer}`) && c.where_valid !== 'online');
}

// ─── Prices (Kroger family) ────────────────────────────────────────────────
export type PriceRow = { item: string; price_cents: number | null; product?: string; size?: string; on_sale?: boolean };
export type PriceAnswer = { set_up: boolean; need_location?: boolean; store?: string | null; prices?: PriceRow[]; note?: string };
export async function pricesFor(items: string[], here?: { lat: number; lng: number } | null): Promise<PriceAnswer> {
  const { data, error } = await supabase.functions.invoke('food', { body: { mode: 'prices', items, ...(here ?? {}) } });
  if (error) throw new Error(await fnError(error, 'Couldn’t check prices right now.'));
  return data as PriceAnswer;
}

export const money = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
