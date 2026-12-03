// Supabase Edge Function: speech-token
//
// LICHEN HEARS YOU THROUGH DEEPGRAM (founder 2026-12-03: the voice ticker
// was "just for show" on her phone and words lagged — "that's a big
// priority"). The phone records the microphone itself and streams it
// straight to Deepgram's live speech-to-text; words come back as you talk.
// This function is the only place the Deepgram key lives: it hands the
// signed-in member a 30-second pass (Deepgram's /v1/auth/grant) that is
// good only for opening one connection. The audio never passes through
// Lichen, and Lichen stores no audio — only the words the member sends.
//
// Body: { mode?: 'status' | 'token' }.
//   status → { available } (no pass minted — the app asks once per sign-in)
//   token  → { available, token, expires_in } or { available:false, reason }
// Auth: verify_jwt (members only). Without DEEPGRAM_API_KEY set it answers
// available:false and the app keeps the browser's own speech engine.
// Daily cap per member: SPEECH_DAILY_CAP passes (default 300), logged as
// assistant_queries context 'speech'.

const DG = (Deno.env.get('DEEPGRAM_API_KEY') ?? '').replace(/[^\x21-\x7E]/g, '');
const CAP = Number(Deno.env.get('SPEECH_DAILY_CAP') ?? '300');
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const sb = (path: string, init: RequestInit = {}) => fetch(`${URL_}/rest/v1/${path}`, {
  ...init, headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
});

function callerId(req: Request): string | null {
  const tok = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const part = tok.split('.')[1];
  if (!part) return null;
  try {
    const p = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof p?.sub === 'string' && p.role === 'authenticated' ? p.sub : null;
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const me = callerId(req);
  if (!me) return json({ error: 'Sign in first' }, 401);
  let body: { mode?: string } = {};
  try { body = await req.json(); } catch { /* status */ }
  if (!DG) return json({ available: false, reason: 'not_set_up' });
  if (body.mode !== 'token') {
    // Only say yes when the key can really mint a pass — a key with too
    // little access must leave the browser's own engine in charge.
    const ok = await fetch('https://api.deepgram.com/v1/auth/grant', {
      method: 'POST', headers: { Authorization: `Token ${DG}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl_seconds: 1 }),
    }).then((r) => r.ok).catch(() => false);
    return json(ok ? { available: true } : { available: false, reason: 'provider' });
  }

  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const used = await sb(`assistant_queries?profile_id=eq.${me}&context=eq.speech&created_at=gte.${since.toISOString()}&select=id`, {
    method: 'HEAD', headers: { Prefer: 'count=exact' },
  }).then((r) => Number((r.headers.get('content-range') ?? '').split('/')[1] ?? 0)).catch(() => 0);
  if (used >= CAP) return json({ available: false, reason: 'capped' });

  const r = await fetch('https://api.deepgram.com/v1/auth/grant', {
    method: 'POST',
    headers: { Authorization: `Token ${DG}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl_seconds: 30 }),
  }).catch(() => null);
  if (!r || !r.ok) {
    const why = (await r?.text().catch(() => '') ?? '').slice(0, 300);
    console.error('grant failed', r?.status, why);
    return json({ available: false, reason: 'provider', status: r?.status ?? 0, detail: why });
  }
  const d = await r.json().catch(() => ({}));
  if (!d?.access_token) return json({ available: false, reason: 'provider' });
  await sb('assistant_queries', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
    profile_id: me, context: 'speech', model: 'deepgram-nova-3',
  }) }).catch(() => {});
  return json({ available: true, token: d.access_token, expires_in: d.expires_in ?? 30 });
});
