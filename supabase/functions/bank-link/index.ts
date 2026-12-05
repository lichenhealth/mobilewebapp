// Supabase Edge Function: bank-link
//
// BANKS AND CARDS, READ THROUGH PLAID (founder 2026-12-05: "it's worth having
// the bank account connection so that we don't have to manually, and, you
// know, obviously credit card bills"). The member signs into their bank on
// Plaid's own screen (Plaid Link, in the browser); this function trades the
// one-time public token for Plaid's access token, keeps that token in
// bank_secrets (no client can read it), and pulls balances + transactions.
// READ-ONLY: Lichen never moves money through a linked account.
//
// Modes (POST JSON {mode}):
//   status      — {available} : are Plaid keys set?            (JWT)
//   link_token  — a Link token; {item_id} = reconnect that bank  (JWT)
//   exchange    — {public_token, institution} → saves + syncs    (JWT)
//   sync        — re-read the caller's banks now                 (JWT)
//   disconnect  — {item_id} → removes it at Plaid and here       (JWT)
//   sync_all    — every bank, nightly (pg_cron, x-webhook-secret)
//
// Secrets: PLAID_CLIENT_ID, PLAID_SECRET, PLAID_ENV (production | sandbox;
// default production), PUSH_HOOK_SECRET, SUPABASE_SERVICE_ROLE_KEY.

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const WEBHOOK_SECRET = Deno.env.get('PUSH_HOOK_SECRET');
const clean = (s: string | undefined) => (s ?? '').replace(/[^\x21-\x7E]/g, '');
const PLAID_CLIENT_ID = clean(Deno.env.get('PLAID_CLIENT_ID'));
const PLAID_SECRET = clean(Deno.env.get('PLAID_SECRET'));
const PLAID_ENV = clean(Deno.env.get('PLAID_ENV')) || 'production';
const REDIRECT_URI = clean(Deno.env.get('PLAID_REDIRECT_URI')) || 'https://lichen.health/currentcy/bank-return';
const PLAID = `https://${PLAID_ENV === 'sandbox' ? 'sandbox' : 'production'}.plaid.com`;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const svc = (path: string, init: RequestInit = {}) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
});

class PlaidError extends Error { code: string; constructor(code: string, msg: string) { super(msg); this.code = code; } }
async function plaid(path: string, body: Record<string, unknown>) {
  const r = await fetch(`${PLAID}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: PLAID_CLIENT_ID, secret: PLAID_SECRET, ...body }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new PlaidError(d.error_code ?? 'PLAID', d.display_message || d.error_message || 'The bank connection had trouble.');
  return d;
}

async function caller(req: Request): Promise<string | null> {
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: auth } });
  if (!r.ok) return null;
  return (await r.json())?.id ?? null;
}

const cents = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 100) : null);

/** Pull everything new for one bank (transactions/sync), store it, keep the cursor. */
async function syncItem(itemId: string, profileId: string): Promise<{ added: number }> {
  const sr = await (await svc(`bank_secrets?item_id=eq.${itemId}&select=access_token,cursor`)).json();
  const sec = Array.isArray(sr) ? sr[0] : null;
  if (!sec) return { added: 0 };
  let cursor: string | null = sec.cursor ?? null;
  let added = 0;
  try {
    for (let page = 0; page < 20; page++) {
      const d = await plaid('/transactions/sync', { access_token: sec.access_token, cursor: cursor ?? undefined, count: 500 });
      // Accounts (with balances) ride every page.
      const accts = (d.accounts ?? []) as Record<string, any>[];
      if (accts.length) {
        await svc('bank_accounts?on_conflict=plaid_account_id', {
          method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(accts.map((a) => ({
            item_id: itemId, profile_id: profileId, plaid_account_id: a.account_id,
            name: a.name ?? null, official_name: a.official_name ?? null, mask: a.mask ?? null,
            type: a.type ?? null, subtype: a.subtype ?? null,
            balance_current_cents: cents(a.balances?.current), balance_available_cents: cents(a.balances?.available),
            credit_limit_cents: cents(a.balances?.limit), currency: a.balances?.iso_currency_code ?? 'USD',
            updated_at: new Date().toISOString(),
          }))),
        });
      }
      const amap = new Map<string, string>();
      const ar = await (await svc(`bank_accounts?item_id=eq.${itemId}&select=id,plaid_account_id`)).json();
      for (const a of (Array.isArray(ar) ? ar : [])) amap.set(a.plaid_account_id, a.id);
      const rows = [...(d.added ?? []), ...(d.modified ?? [])]
        .filter((t: any) => amap.has(t.account_id))
        .map((t: any) => ({
          profile_id: profileId, account_id: amap.get(t.account_id), plaid_txn_id: t.transaction_id,
          on_date: t.authorized_date || t.date, name: (t.name ?? '').slice(0, 200) || null,
          merchant: (t.merchant_name ?? '').slice(0, 120) || null,
          amount_cents: Math.round(Number(t.amount ?? 0) * 100),
          category: t.personal_finance_category?.primary ?? null, detailed: t.personal_finance_category?.detailed ?? null,
          pending: !!t.pending,
        }));
      if (rows.length) {
        // merge-duplicates keeps the member's own sorting (budget_item_id, ignored) — they're not in the payload.
        await svc('bank_transactions?on_conflict=plaid_txn_id', {
          method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows),
        });
        added += (d.added ?? []).length;
      }
      const removed = ((d.removed ?? []) as { transaction_id: string }[]).map((x) => x.transaction_id);
      if (removed.length) await svc(`bank_transactions?plaid_txn_id=in.(${removed.map(encodeURIComponent).join(',')})`, { method: 'DELETE' });
      cursor = d.next_cursor ?? cursor;
      if (!d.has_more) break;
    }
    await svc(`bank_secrets?item_id=eq.${itemId}`, { method: 'PATCH', body: JSON.stringify({ cursor }) });
    await svc(`bank_items?id=eq.${itemId}`, { method: 'PATCH', body: JSON.stringify({ status: 'ok', last_error: null, last_synced_at: new Date().toISOString() }) });
  } catch (e) {
    const relink = e instanceof PlaidError && ['ITEM_LOGIN_REQUIRED', 'PENDING_EXPIRATION', 'ITEM_LOCKED'].includes(e.code);
    await svc(`bank_items?id=eq.${itemId}`, { method: 'PATCH', body: JSON.stringify({
      status: relink ? 'needs_reconnect' : 'error', last_error: ((e as Error).message ?? '').slice(0, 300),
    }) });
    if (cursor !== sec.cursor) await svc(`bank_secrets?item_id=eq.${itemId}`, { method: 'PATCH', body: JSON.stringify({ cursor }) });
    if (relink) {
      await svc('rpc/notify', { method: 'POST', body: JSON.stringify({
        p_recipient: profileId, p_section: 'currentcy', p_space: null, p_type: 'bank_reconnect',
        p_title: 'Your bank needs you to sign in again', p_body: 'Banks ask now and then — one tap on your Exchange page.',
        p_link: '/currentcy#money-places', p_actor: null,
      }) }).catch(() => {});
    }
    throw e;
  }
  return { added };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch { /* empty */ }
  const mode = String(body.mode ?? '');
  const ready = !!(PLAID_CLIENT_ID && PLAID_SECRET);

  if (mode === 'sync_all') {
    if (!WEBHOOK_SECRET || req.headers.get('x-webhook-secret') !== WEBHOOK_SECRET) return json({ error: 'Unauthorized' }, 401);
    if (!ready) return json({ ok: true, skipped: 'not set up' });
    const items = await (await svc('bank_items?status=eq.ok&select=id,profile_id&limit=500')).json();
    let n = 0;
    for (const it of (Array.isArray(items) ? items : [])) { try { await syncItem(it.id, it.profile_id); n++; } catch { /* recorded on the row */ } }
    return json({ ok: true, synced: n });
  }

  const me = await caller(req);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  if (mode === 'status') return json({ available: ready });
  if (!ready) return json({ error: 'Bank linking isn’t switched on yet — Lichen is finishing setting it up.' }, 503);

  try {
    if (mode === 'link_token') {
      let access_token: string | undefined;
      if (body.item_id) {
        const own = await (await svc(`bank_items?id=eq.${encodeURIComponent(body.item_id)}&profile_id=eq.${me}&select=id`)).json();
        if (!Array.isArray(own) || !own.length) return json({ error: 'That bank isn’t yours.' }, 403);
        const s = await (await svc(`bank_secrets?item_id=eq.${encodeURIComponent(body.item_id)}&select=access_token`)).json();
        access_token = s?.[0]?.access_token;
      }
      const base = {
        user: { client_user_id: me }, client_name: 'Lichen', language: 'en', country_codes: ['US'],
        ...(access_token ? { access_token } : { products: ['transactions'], transactions: { days_requested: 365 } }),
      };
      // Big banks (Chase, Wells Fargo, Bank of America, Capital One…) sign
      // you in on their own site and send you back here. Plaid only accepts a
      // return address registered in its dashboard (Developers → API →
      // Allowed redirect URIs); until it is, open Link without one so every
      // other bank still works.
      try {
        const d = await plaid('/link/token/create', { ...base, redirect_uri: REDIRECT_URI });
        return json({ link_token: d.link_token, oauth: true });
      } catch (e) {
        if (!(e instanceof PlaidError) || !/INVALID_FIELD|redirect/i.test(`${e.code} ${e.message}`)) throw e;
        console.warn('bank-link: redirect_uri not registered in Plaid yet —', e.message);
        const d = await plaid('/link/token/create', base);
        return json({ link_token: d.link_token, oauth: false });
      }
    }

    if (mode === 'exchange') {
      const pt = String(body.public_token ?? '');
      if (!pt) return json({ error: 'Missing the bank’s answer — try linking again.' }, 400);
      const d = await plaid('/item/public_token/exchange', { public_token: pt });
      const existing = await (await svc(`bank_secrets?plaid_item_id=eq.${encodeURIComponent(d.item_id)}&select=item_id`)).json();
      let itemId: string;
      if (Array.isArray(existing) && existing.length) {
        itemId = existing[0].item_id;
        await svc(`bank_secrets?item_id=eq.${itemId}`, { method: 'PATCH', body: JSON.stringify({ access_token: d.access_token }) });
      } else {
        const ins = await (await svc('bank_items', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({
          profile_id: me, institution_name: String(body.institution?.name ?? '').slice(0, 120) || null,
          institution_id: String(body.institution?.institution_id ?? '').slice(0, 60) || null,
        }) })).json();
        itemId = ins[0].id;
        await svc('bank_secrets', { method: 'POST', body: JSON.stringify({ item_id: itemId, plaid_item_id: d.item_id, access_token: d.access_token }) });
      }
      let added = 0;
      try { added = (await syncItem(itemId, me)).added; } catch { /* first pull can lag; nightly sync retries */ }
      return json({ ok: true, item_id: itemId, added });
    }

    if (mode === 'sync') {
      const items = await (await svc(`bank_items?profile_id=eq.${me}&select=id`)).json();
      let added = 0; const problems: string[] = [];
      for (const it of (Array.isArray(items) ? items : [])) {
        try { added += (await syncItem(it.id, me)).added; } catch (e) { problems.push((e as Error).message); }
      }
      return json({ ok: true, added, problems });
    }

    if (mode === 'disconnect') {
      const id = String(body.item_id ?? '');
      const own = await (await svc(`bank_items?id=eq.${encodeURIComponent(id)}&profile_id=eq.${me}&select=id`)).json();
      if (!Array.isArray(own) || !own.length) return json({ error: 'That bank isn’t yours.' }, 403);
      const s = await (await svc(`bank_secrets?item_id=eq.${encodeURIComponent(id)}&select=access_token`)).json();
      if (s?.[0]?.access_token) { try { await plaid('/item/remove', { access_token: s[0].access_token }); } catch { /* remove here regardless */ } }
      await svc(`bank_items?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
      return json({ ok: true });
    }
    return json({ error: 'Unknown mode.' }, 400);
  } catch (e) {
    console.error('bank-link', mode, e);
    return json({ error: (e as Error).message || 'The bank connection had trouble — try again.' }, 502);
  }
});
