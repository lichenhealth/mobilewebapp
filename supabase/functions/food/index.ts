// Supabase Edge Function: food
//
// THE PANTRY'S READERS (founder 2026-12-05: "maybe they scan the QR code of
// the product in their carts… so you know what's in their fridge… where they
// can get food most cheaply"). Three jobs, all for the signed-in member:
//
//   receipt — a photo of a grocery receipt → Claude vision reads the store,
//             date, total and every line as a plain food name, a category,
//             a price and how many days it usually keeps. NOTHING is saved
//             here: the member checks the reading and keeps it through their
//             own session (the coupons fn's posture). Base64 from the browser.
//   barcode — a scanned barcode → Open Food Facts (the free, open, nonprofit
//             product database) for the product's name, brand and size.
//             Fetched here, not from the browser, so a member's IP never
//             reaches a third party.
//   prices  — the items on a shopping list → Kroger's public product API
//             (King Soopers, Fred Meyer, Ralphs… share it) for the nearest
//             store's price. Needs KROGER_CLIENT_ID / KROGER_CLIENT_SECRET in
//             edge secrets; without them it answers { set_up:false } and the
//             app says so plainly. Location = coordinates the device offered,
//             else the member's saved home.
//
// Raw fetch (repo convention). Secrets: ANTHROPIC_API_KEY, SUPABASE_SERVICE_ROLE_KEY,
// optional KROGER_CLIENT_ID/KROGER_CLIENT_SECRET. Model: FOOD_MODEL.

const KEY = (Deno.env.get('ANTHROPIC_API_KEY') ?? '').replace(/[^\x21-\x7E]/g, '');
const MODEL = Deno.env.get('FOOD_MODEL') ?? 'claude-sonnet-5-5';
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const DAILY_CAP = Number(Deno.env.get('FOOD_SCAN_CAP') ?? '40');
const KROGER_ID = (Deno.env.get('KROGER_CLIENT_ID') ?? '').replace(/[^\x21-\x7E]/g, '');
const KROGER_SECRET = (Deno.env.get('KROGER_CLIENT_SECRET') ?? '').replace(/[^\x21-\x7E]/g, '');

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const svc = (path: string, init: RequestInit = {}) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
});

const CATEGORIES = ['produce', 'dairy', 'meat', 'seafood', 'bakery', 'pantry', 'frozen', 'drinks', 'household', 'other'];

const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['store', 'bought_on', 'total', 'items', 'note'],
  properties: {
    store: { type: 'string', description: 'The store name as printed, e.g. "King Soopers". "" if unreadable.' },
    bought_on: { type: 'string', description: 'YYYY-MM-DD of the purchase, or "" if not printed.' },
    total: { type: 'number', description: 'The grand total paid in dollars (after discounts, with tax). 0 if unreadable.' },
    items: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['name', 'qty', 'price', 'category', 'keeps_days'],
        properties: {
          name: { type: 'string', description: 'A plain everyday name a person would write on a list — expand receipt abbreviations ("KS LG BRN EGG 12CT" → "Eggs, large brown, dozen"; "BNLS SKNLS CHKN BRST" → "Chicken breast, boneless"). No store codes.' },
          qty: { type: 'string', description: 'How much, short ("2", "1.4 lb", "dozen"), or "".' },
          price: { type: 'number', description: 'The line price in dollars after any item discount, 0 if unclear.' },
          category: { type: 'string', enum: CATEGORIES },
          keeps_days: { type: 'number', description: 'Typical days it stays good stored the usual way after purchase (fresh berries 5, milk 7, eggs 30, chicken 2, bread 6, dry rice 365, canned 730; household items 0 = does not spoil).' },
        },
      },
    },
    note: { type: 'string', description: 'Anything unreadable or guessed, or "".' },
  },
};

async function caller(req: Request): Promise<string | null> {
  const auth = req.headers.get('authorization') ?? '';
  const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY || SERVICE_KEY, Authorization: auth } });
  if (!who.ok) return null;
  return ((await who.json())?.id as string | undefined) ?? null;
}

async function underCap(me: string): Promise<boolean> {
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const used = await svc(`assistant_queries?profile_id=eq.${me}&context=eq.food&created_at=gte.${since.toISOString()}&select=id`, { headers: { Prefer: 'count=exact', Range: '0-0' } });
  return Number((used.headers.get('content-range') ?? '').split('/')[1] ?? 0) < DAILY_CAP;
}

async function receipt(me: string, body: { image?: string; media_type?: string }): Promise<Response> {
  if (!KEY) return json({ error: 'Reading photos is not set up yet.' }, 503);
  const image = (body.image ?? '').replace(/^data:[^,]+,/, '');
  const mediaType = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(String(body.media_type)) ? String(body.media_type) : 'image/jpeg';
  if (!image || image.length > 7_000_000) return json({ error: 'That photo is too large — try again.' }, 400);
  if (!(await underCap(me))) return json({ error: 'That’s a lot of receipts for one day — the daily limit is a cost guardrail. Add items by hand, or try tomorrow.' }, 429);

  const today = new Date().toISOString().slice(0, 10);
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 6000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
        { type: 'text', text: `Today is ${today}. This should be a grocery or food-store receipt (it may be several photos' worth, crumpled or partly cut off). Read every purchased line — skip subtotals, tax, coupons and payment lines (but use line discounts to lower that line's price). If it isn't a receipt at all, return an empty items list and say so in note.` },
      ] }],
    }),
  });
  const d = await r.json();
  if (!r.ok) { console.error('food receipt', d?.error?.message ?? r.status); return json({ error: 'I couldn’t read that receipt — try a flatter, brighter photo, or add items by hand.' }, 502); }
  await svc('assistant_queries', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
    profile_id: me, context: 'food', model: MODEL,
    input_tokens: d?.usage?.input_tokens ?? 0, output_tokens: d?.usage?.output_tokens ?? 0,
  }) }).catch(() => {});
  const text = ((d?.content ?? []) as { type: string; text?: string }[]).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
  let out: Record<string, unknown> = {};
  try { out = JSON.parse(text); } catch { /* unreadable answer = nothing read */ }
  const items = (Array.isArray(out.items) ? out.items : []).slice(0, 120).map((it: Record<string, unknown>) => ({
    name: String(it.name ?? '').trim().slice(0, 120),
    qty: String(it.qty ?? '').trim().slice(0, 40),
    price_cents: Number(it.price) > 0 ? Math.round(Number(it.price) * 100) : null,
    category: CATEGORIES.includes(String(it.category)) ? String(it.category) : 'other',
    keeps_days: Math.max(0, Math.min(1500, Math.round(Number(it.keeps_days) || 0))),
  })).filter((it: { name: string }) => it.name);
  return json({
    store: String(out.store ?? '').trim().slice(0, 120),
    bought_on: /^\d{4}-\d{2}-\d{2}$/.test(String(out.bought_on ?? '')) && String(out.bought_on) <= today ? String(out.bought_on) : today,
    total_cents: Number(out.total) > 0 ? Math.round(Number(out.total) * 100) : null,
    items,
    note: typeof out.note === 'string' ? out.note.slice(0, 300) : '',
  });
}

async function barcode(body: { code?: string }): Promise<Response> {
  const code = String(body.code ?? '').replace(/\D/g, '');
  if (code.length < 6 || code.length > 14) return json({ error: 'That doesn’t look like a barcode number.' }, 400);
  const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,generic_name,brands,quantity,categories_tags`, {
    headers: { 'User-Agent': 'Lichen/1.0 (https://lichen.health)' },
  }).catch(() => null);
  if (!r || !r.ok) return json({ found: false, code });
  const d = await r.json().catch(() => ({}));
  const p = d?.product;
  if (!p || d?.status === 0) return json({ found: false, code });
  const tags: string[] = Array.isArray(p.categories_tags) ? p.categories_tags : [];
  const has = (...w: string[]) => tags.some((t) => w.some((x) => t.includes(x)));
  const category = has('dairies', 'milks', 'cheeses', 'yogurt', 'eggs') ? 'dairy'
    : has('meats', 'poultry', 'sausages') ? 'meat'
    : has('seafood', 'fishes') ? 'seafood'
    : has('frozen') ? 'frozen'
    : has('beverages', 'drinks', 'waters', 'juices', 'coffees', 'teas') ? 'drinks'
    : has('breads', 'bakery', 'pastries') ? 'bakery'
    : has('fruits', 'vegetables', 'fresh') ? 'produce'
    : 'pantry';
  return json({
    found: true, code,
    name: String(p.product_name || p.generic_name || '').trim().slice(0, 120),
    brand: String(p.brands ?? '').split(',')[0].trim().slice(0, 80),
    qty: String(p.quantity ?? '').trim().slice(0, 40),
    category,
  });
}

let krogerToken: { token: string; until: number } | null = null;
async function kroger(path: string): Promise<Record<string, unknown> | null> {
  if (!krogerToken || krogerToken.until < Date.now()) {
    const t = await fetch('https://api.kroger.com/v1/connect/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${btoa(`${KROGER_ID}:${KROGER_SECRET}`)}` },
      body: 'grant_type=client_credentials&scope=product.compact',
    });
    const td = await t.json().catch(() => ({}));
    if (!t.ok || !td.access_token) { console.error('kroger token', t.status, JSON.stringify(td).slice(0, 200)); return null; }
    krogerToken = { token: td.access_token, until: Date.now() + (Number(td.expires_in ?? 1800) - 60) * 1000 };
  }
  const r = await fetch(`https://api.kroger.com/v1/${path}`, { headers: { Authorization: `Bearer ${krogerToken.token}`, Accept: 'application/json' } });
  if (!r.ok) { console.error('kroger', path.split('?')[0], r.status); return null; }
  return await r.json().catch(() => null);
}

async function prices(me: string, body: { items?: unknown; lat?: number; lng?: number }): Promise<Response> {
  if (!KROGER_ID || !KROGER_SECRET) return json({ set_up: false });
  const items = (Array.isArray(body.items) ? body.items : []).map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 25);
  if (!items.length) return json({ set_up: true, store: null, prices: [] });
  let lat = Number(body.lat), lng = Number(body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    const p = await (await svc(`profiles?id=eq.${me}&select=home_lat,home_lng`)).json().catch(() => []);
    lat = Number(p?.[0]?.home_lat); lng = Number(p?.[0]?.home_lng);
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return json({ set_up: true, need_location: true });
  const locs = await kroger(`locations?filter.lat.near=${lat}&filter.lon.near=${lng}&filter.radiusInMiles=25&filter.limit=1`);
  const loc = (locs?.data as Record<string, unknown>[] | undefined)?.[0];
  if (!loc) return json({ set_up: true, store: null, prices: [], note: 'No Kroger-family store within 25 miles.' });
  const locationId = String(loc.locationId);
  const addr = loc.address as Record<string, string> | undefined;
  const store = `${String(loc.name ?? loc.chain ?? 'Kroger')}${addr?.addressLine1 ? ` · ${addr.addressLine1}` : ''}`;
  // Strip quantities off a list line so "2 cups whole milk" searches "whole milk".
  const term = (t: string) => t.replace(/^[\d\s./½¼¾⅓⅔-]+/, '').replace(/\b(cups?|tbsp|tsp|tablespoons?|teaspoons?|lbs?|pounds?|oz|ounces?|cloves?|cans?|grams?|g|kg|ml|l|pinch|dash|large|medium|small|chopped|diced|minced|sliced|fresh|to taste)\b/gi, ' ').replace(/[(),]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const out = await Promise.all(items.map(async (item) => {
    const q = term(item);
    if (!q) return { item, price_cents: null };
    const d = await kroger(`products?filter.term=${encodeURIComponent(q)}&filter.locationId=${locationId}&filter.limit=5`);
    const rows = ((d?.data as Record<string, unknown>[] | undefined) ?? []).map((p) => {
      const it = (p.items as Record<string, unknown>[] | undefined)?.[0] ?? {};
      const pr = it.price as { regular?: number; promo?: number } | undefined;
      const now = pr?.promo && pr.promo > 0 ? pr.promo : pr?.regular;
      return { name: String(p.description ?? ''), size: String(it.size ?? ''), cents: now ? Math.round(now * 100) : null, sale: !!(pr?.promo && pr.promo > 0) };
    }).filter((r) => r.cents);
    rows.sort((a, b) => (a.cents ?? 0) - (b.cents ?? 0));
    const best = rows[0];
    return best ? { item, price_cents: best.cents, product: best.name, size: best.size, on_sale: best.sale } : { item, price_cents: null };
  }));
  return json({ set_up: true, store, prices: out });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const me = await caller(req);
    if (!me) return json({ error: 'Sign in first.' }, 401);
    let body: Record<string, unknown> = {};
    try { body = await req.json(); } catch { return json({ error: 'Invalid body' }, 400); }
    const mode = String(body.mode ?? '');
    if (mode === 'receipt') return await receipt(me, body);
    if (mode === 'barcode') return await barcode(body);
    if (mode === 'prices') return await prices(me, body);
    if (mode === 'status') return json({ prices: !!(KROGER_ID && KROGER_SECRET) });
    return json({ error: 'Unknown mode' }, 400);
  } catch (e) { console.error('food', e); return json({ error: 'Something went wrong — try again.' }, 500); }
});
