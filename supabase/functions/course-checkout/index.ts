// Supabase Edge Function: course-checkout
//
// PAID COURSES (founder 2026-12-04: "Paid courses now."). A signed-in
// member pays for a published course by card. The CHARGED AMOUNT is always
// the course's own details.priceCents read here, never caller input. The
// webhook mints the dollars 1:1 as Current to the teacher (or the space's
// treasury) and enrolls the learner via record_course_payment.
//
// verify_jwt = true. Secrets: STRIPE_SECRET_KEY.

import { createClient } from 'npm:@supabase/supabase-js@^2';

const STRIPE_KEY = (Deno.env.get('STRIPE_SECRET_KEY') ?? '').replace(/[^\x21-\x7E]/g, '');
const APP_URL = (Deno.env.get('APP_URL') ?? 'https://lichen.health').replace(/\/$/, '');
const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function formEncode(obj: Record<string, unknown>, pre = '', out: string[] = []): string {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = pre ? `${pre}[${k}]` : k;
    if (typeof v === 'object') formEncode(v as Record<string, unknown>, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.join('&');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!STRIPE_KEY) return json({ error: 'Payments are not configured yet.' }, 500);

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u } = await admin.auth.getUser(jwt);
  const me = u?.user;
  if (!me) return json({ error: 'Sign in to pay for a course.' }, 401);

  let body: { collection?: string };
  try { body = await req.json(); } catch { return json({ error: 'Invalid request body.' }, 400); }
  if (typeof body.collection !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.collection)) return json({ error: 'No such course.' }, 404);

  const { data: c } = await admin.from('collections')
    .select('id, name, kind, is_public, owner_id, details').eq('id', body.collection).maybeSingle();
  if (!c || !['course', 'path'].includes(c.kind)) return json({ error: 'No such course.' }, 404);
  if (!c.is_public) return json({ error: 'This course isn’t published yet.' }, 400);
  const raw = (c.details as Record<string, unknown> | null)?.priceCents;
  const price = typeof raw === 'number' ? Math.round(raw) : Number(raw);
  if (!Number.isFinite(price) || price < 100 || price > 500000) return json({ error: 'This course is free — just enroll.' }, 400);
  if (c.owner_id === me.id) return json({ error: 'It’s your own course.' }, 400);

  const { data: enr } = await admin.from('collection_enrollments').select('profile_id')
    .eq('collection_id', c.id).eq('profile_id', me.id).maybeSingle();
  if (enr) return json({ error: 'You’re already enrolled.' }, 400);
  const { data: pend } = await admin.from('course_payments').select('id')
    .eq('collection_id', c.id).eq('profile_id', me.id).eq('status', 'pending').eq('method', 'card').limit(1).maybeSingle();
  if (pend) return json({ error: 'A bank transfer for this course is already on its way — it usually clears within a few business days.' }, 400);

  const back = `${APP_URL}/collections/${c.id}`;
  try {
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${STRIPE_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        mode: 'payment',
        submit_type: 'pay',
        customer_email: me.email || undefined,
        metadata: { kind: 'course_payment', collection: c.id, profile: me.id },
        success_url: `${back}?paid=1`,
        cancel_url: back,
        line_items: { '0': { quantity: 1, price_data: {
          currency: 'usd', unit_amount: price,
          product_data: { name: String(c.name || 'A course on Lichen').slice(0, 200) },
        } } },
      }),
    });
    const session = await r.json();
    if (!r.ok) throw new Error(session?.error?.message ?? `Stripe error ${r.status}`);
    return json({ url: session.url });
  } catch (err) {
    console.error('course-checkout error:', err);
    return json({ error: 'Checkout failed', detail: String((err as Error)?.message ?? err) }, 500);
  }
});
