// Supabase Edge Function: speech-voice
//
// LICHEN'S NATURAL VOICE (founder 2026-12-04: "change the voice to be more
// realistic" → chose Orion (male, the default) and Thalia (female) from
// Deepgram's Aura-2 samples). The AI Partner's spoken replies are turned
// into sound here, through the same Deepgram key that hears members
// (DEEPGRAM_API_KEY, edge secrets only). Lichen keeps no audio — the words
// go to Deepgram, the sound comes straight back to the phone and plays.
//
// Body: { text, voice?: 'orion'|'thalia' } → audio/mpeg
//       { mode: 'status' }                → { available }
// Auth: verify_jwt (members only). Cap: SPEECH_VOICE_DAILY_CHARS per member
// per 24h (default 60,000 ≈ an hour of talking back), logged as
// assistant_queries context 'voice' with the characters in input_tokens.

const DG = (Deno.env.get('DEEPGRAM_API_KEY') ?? '').replace(/[^\x21-\x7E]/g, '');
const CAP = Number(Deno.env.get('SPEECH_VOICE_DAILY_CHARS') ?? '60000');
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const VOICES: Record<string, string> = { orion: 'aura-2-orion-en', thalia: 'aura-2-thalia-en' };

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
  let body: { mode?: string; text?: string; voice?: string } = {};
  try { body = await req.json(); } catch { /* */ }
  if (!DG) return json({ available: false, reason: 'not_set_up' }, body.mode === 'status' ? 200 : 503);
  if (body.mode === 'status') return json({ available: true });

  const text = String(body.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 1200);
  if (!text) return json({ error: 'Nothing to say' }, 400);
  const voice = VOICES[body.voice ?? ''] ? body.voice! : 'orion';

  // The limit check and Deepgram run side by side (founder 2026-12-04: the
  // gaps between sentences) — waiting on one before the other added a
  // database round trip to every sentence spoken.
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const usedP = sb(`assistant_queries?profile_id=eq.${me}&context=eq.voice&created_at=gte.${since}&select=input_tokens`)
    .then((r) => r.json()).then((rows: { input_tokens: number | null }[]) => rows.reduce((s, r) => s + (r.input_tokens ?? 0), 0))
    .catch(() => 0);
  const speakP = fetch(`https://api.deepgram.com/v1/speak?model=${VOICES[voice]}`, {
    method: 'POST',
    headers: { Authorization: `Token ${DG}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  }).catch(() => null);
  const [used, r] = await Promise.all([usedP, speakP]);
  if (used + text.length > CAP) { void r?.body?.cancel().catch(() => {}); return json({ available: false, reason: 'capped' }, 429); }
  if (!r || !r.ok) {
    console.error('speak failed', r?.status, await r?.text().catch(() => ''));
    return json({ available: false, reason: 'provider' }, 502);
  }
  const audio = await r.arrayBuffer();
  // Logged after the sound is on its way, not before.
  const log = sb('assistant_queries', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
    profile_id: me, context: 'voice', model: `deepgram-${VOICES[voice]}`, input_tokens: text.length,
  }) }).catch(() => {});
  const rt = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(log); else await log;
  return new Response(audio, { headers: { ...cors, 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
});
