// Supabase Edge Function: guest-signin
//
// GUEST LOGIN (founder 2026-12-05). Someone who joined a course, an event, a
// booking or a purchase as a guest asks for one sign-in. Their guest TOKEN
// (the private link they already hold) names who they are; the sign-in link
// goes to the EMAIL on that guest row — never to an address the caller
// types — so only the person who owns the inbox can open it.
//
// First time: a passwordless auth user is made and marked as a guest
// (_mark_guest_profile: not findable, not onboarded — unless an invitation
// already claimed them). An address that already belongs to a member is not
// touched: the answer says to sign in normally.
//
// verify_jwt = false (the token is the authorization). Env: RESEND_API_KEY,
// APP_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const APP_URL = (Deno.env.get('APP_URL') ?? 'https://lichen.health').replace(/\/$/, '');

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const H = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' };
const rest = (path: string, init?: RequestInit) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...H, ...(init?.headers ?? {}) } });
const one = async (path: string) => { const r = await rest(path); const a = r.ok ? await r.json() : []; return Array.isArray(a) ? a[0] ?? null : null; };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

type Found = { email: string | null; name: string; what: string; back: string };

async function findGuest(kind: string, token: string): Promise<Found | null> {
  const t = encodeURIComponent(token);
  if (kind === 'course') {
    const g = await one(`course_guests?token=eq.${t}&select=email,name,collection:collections(name)`);
    return g ? { email: g.email, name: g.name ?? '', what: g.collection?.name ?? 'your course', back: `/c/${token}` } : null;
  }
  if (kind === 'event') {
    const g = await one(`event_guests?token=eq.${t}&select=email,name,event:events(title)`);
    return g ? { email: g.email, name: g.name ?? '', what: g.event?.title ?? 'your invitation', back: `/e/${token}` } : null;
  }
  if (kind === 'booking') {
    const g = await one(`bookings?guest_token=eq.${t}&select=guest_email,guest_name,type:booking_types(title)`);
    return g ? { email: g.guest_email, name: g.guest_name ?? '', what: g.type?.title ?? 'your booking', back: `/b/${token}` } : null;
  }
  if (kind === 'post') {
    const g = await one(`post_guests?token=eq.${t}&select=email,name,post:posts(title)`);
    return g ? { email: g.email, name: g.name ?? '', what: g.post?.title ?? 'a listing', back: `/p/${token}` } : null;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let body: { kind?: string; token?: string };
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const kind = String(body.kind ?? ''); const token = String(body.token ?? '').trim();
  if (!['course', 'event', 'booking', 'post'].includes(kind) || token.length < 8 || token.length > 200) return json({ error: 'Bad request' }, 400);

  const g = await findGuest(kind, token);
  if (!g) return json({ error: 'That link isn’t one we recognise.' }, 404);
  const email = (g.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Guest sign-in needs an email address — your invitation came by text. Your link above keeps working without one.' }, 400);
  }

  // A few links an hour, per address.
  const since = new Date(Date.now() - 3600_000).toISOString();
  const cnt = await rest(`guest_signin_log?email=eq.${encodeURIComponent(email)}&at=gte.${since}&select=email`, { headers: { Prefer: 'count=exact' } });
  if (Number(cnt.headers.get('content-range')?.split('/')[1] ?? '0') >= 3) {
    return json({ error: 'We’ve sent a few sign-in links already — check your inbox, or try again in an hour.' }, 429);
  }

  const existing = await one(`profiles?email=ilike.${encodeURIComponent(email)}&select=id,is_guest`);
  if (existing && !existing.is_guest) return json({ ok: true, member: true });

  if (!existing) {
    const cr = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
      method: 'POST', headers: H,
      body: JSON.stringify({ email, email_confirm: true, user_metadata: { full_name: g.name.slice(0, 120) }, app_metadata: { lichen_guest: true } }),
    });
    const u = await cr.json().catch(() => null) as { id?: string; msg?: string } | null;
    if (!cr.ok || !u?.id) {
      console.error('guest-signin create', cr.status, JSON.stringify(u).slice(0, 300));
      return json({ error: 'We couldn’t set up your guest sign-in just now. Your link keeps working.' }, 502);
    }
    await rest('rpc/_mark_guest_profile', { method: 'POST', body: JSON.stringify({ p_id: u.id, p_name: g.name }) });
  }

  const gl = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
    method: 'POST', headers: H,
    body: JSON.stringify({ type: 'magiclink', email, redirect_to: `${APP_URL}/guest` }),
  });
  const link = await gl.json().catch(() => null) as { action_link?: string; properties?: { action_link?: string } } | null;
  const action = link?.action_link ?? link?.properties?.action_link;
  if (!gl.ok || !action) {
    console.error('guest-signin link', gl.status);
    return json({ error: 'We couldn’t make your sign-in link just now.' }, 502);
  }
  if (!RESEND_API_KEY) return json({ error: 'Email isn’t configured.' }, 500);

  const first = (g.name.split(/\s+/)[0] || 'there');
  const html = `<div style="font-family:Georgia,serif;max-width:520px;margin:0 auto;padding:24px;color:#22292d">
<p style="font-size:18px">Hi ${esc(first)},</p>
<p style="font-size:16px;line-height:1.5">Here’s your guest sign-in to Lichen. One tap and you’re in — everything you’ve joined as a guest (${esc(g.what)} and anything else) is in one place, no password needed.</p>
<p style="margin:28px 0"><a href="${action}" style="background:#e08a5c;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-family:Arial,sans-serif;font-size:15px">Sign in as a guest</a></p>
<p style="font-size:13px;color:#6b7378;line-height:1.5">The button works once, for about an hour. If you didn’t ask for this, you can ignore it. If you decide to join Lichen later, this same sign-in becomes your membership.</p>
<p style="font-size:12px;color:#9aa1a5">Sent ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC</p></div>`;
  const text = `Hi ${first},\n\nHere's your guest sign-in to Lichen (one tap, no password):\n${action}\n\nThe link works once, for about an hour.`;
  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Lichen <hello@lichen.health>', to: [email], reply_to: 'connect@lichen.health', subject: 'Your guest sign-in to Lichen', html, text }),
  });
  if (!sent.ok) { console.error('guest-signin resend', sent.status, (await sent.text()).slice(0, 200)); return json({ error: 'The email didn’t go out — please try again.' }, 502); }
  await rest('guest_signin_log', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ email }) });
  const masked = email.replace(/^(.)[^@]*(@.*)$/, '$1•••$2');
  return json({ ok: true, sent_to: masked });
});
