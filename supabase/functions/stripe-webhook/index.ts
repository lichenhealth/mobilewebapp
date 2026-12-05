// Supabase Edge Function: stripe-webhook
//
// Keeps `subscriptions` in sync with Stripe. On each subscription event it
// re-fetches the subscription's CURRENT status from Stripe (authoritative) so
// out-of-order or early "incomplete" events can't leave a stale status.
//
// Deploy with `--no-verify-jwt` (config.toml handles this). Stripe can't send a
// Supabase JWT — the request is authenticated by the Stripe signature instead.
//
// Secrets/env: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET. SUPABASE_URL /
// SUPABASE_SERVICE_ROLE_KEY are injected.

import Stripe from 'npm:stripe@^17';
import { createClient } from 'npm:@supabase/supabase-js@^2';

const STRIPE_KEY = (Deno.env.get('STRIPE_SECRET_KEY') ?? '').replace(/[^\x21-\x7E]/g, '');
const WEBHOOK_SECRET = (Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '').replace(/[^\x21-\x7E]/g, '');
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const RECEIPT_FROM = Deno.env.get('INVITE_SENDER_FROM') ?? 'Lichen <hello@lichen.health>';
const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

// ── Donation tax receipt (the PROPER 501c3 acknowledgment — carries the EIN
//    and the IRS "no goods or services" language Stripe's receipt lacks).
//    Sponsorships (donor chooses who benefits — the IRS conduit rule) get a
//    GIFT ACKNOWLEDGMENT instead: explicitly NOT a contribution receipt. ────
async function sendDonationReceipt(d: {
  email: string; amountCents: number; designation: string; frequency: string; sessionId: string;
  kind: 'donation' | 'sponsorship';
  /** The operating rate the donor was shown (5–15). Null = the setting isn't
   *  live yet (pre-migration) — the legacy 95/5 wording stands. */
  ratePct: number | null;
}): Promise<void> {
  if (!RESEND_API_KEY) return;
  const usd = (d.amountCents / 100).toLocaleString(undefined, { minimumFractionDigits: 2 });
  const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const recurring = d.frequency !== 'one-time' ? ` (${d.frequency})` : '';
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Human receipt number, derived from the Stripe session id so webhook
  // retries reproduce the same number. The full machine id stays in the DB.
  const refNo = `LCH-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${d.sessionId.slice(-6).toUpperCase()}`;
  const sponsorship = d.kind === 'sponsorship';
  const docTitle = sponsorship ? 'Gift acknowledgment' : 'Donation receipt';
  // The split line follows the admin-set operating rate the donor was shown
  // at gift time (founder 2026-10-01); legacy wording when the rate isn't live.
  const splitLine = d.ratePct === null
    ? `95% of directed gifts flow to their named recipient as Lichen
Current-cy; 5% sustains the operations that make the platform possible.`
    : `${100 - d.ratePct}% of your gift flows on as Lichen Current-cy to what
you've specified, if anything; ${d.ratePct}% funds the buildout of the
platform that makes it possible.`;

  const taxText = sponsorship
    ? `This payment is a personal gift you directed to specific people —
it is not a tax-deductible charitable contribution, and this is not
a contribution receipt. Lichen Health facilitates your generosity as
you directed it.`
    : `Lichen Health is a registered 501(c)(3) nonprofit organization,
EIN 73-1683375. Your contribution is tax-deductible to the fullest
extent allowed by law. No goods or services were provided in exchange
for this contribution. Designations are preferences; Lichen Health
retains full discretion and control over all donated funds, as the
IRS requires for tax-deductibility.

Please retain this receipt for your tax records.`;

  const text =
`Thank you for your gift to Lichen Health.

${docTitle.toUpperCase()}
Date: ${date}
Amount: $${usd}${recurring}
${d.designation ? `Directed: "${d.designation}"\n` : ''}Receipt no.: ${refNo}

${taxText}

${splitLine}

With gratitude,
Lichen Health · lichen.healthcare`;

  const html = `<!doctype html><html><body style="margin:0;background:#f3efe9;font-family:Archivo,Helvetica,Arial,sans-serif;color:#2b2b28">
  <div style="max-width:560px;margin:0 auto;padding:32px 24px">
    <img src="https://lichen.healthcare/icons/icon-192.png" width="56" height="56" alt="Lichen"
      style="display:block;border-radius:12px;margin:0 0 10px" />
    <p style="font-size:22px;font-weight:600;margin:0 0 4px">Lichen</p>
    <p style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#8a857c;margin:0 0 20px">${docTitle}</p>
    <p style="font-size:16px;line-height:1.6;margin:0 0 20px">Thank you for your gift — you're expanding access to holistic, community-based care.</p>
    <table style="font-size:14px;line-height:1.8;margin:0 0 20px">
      <tr><td style="color:#8a857c;padding-right:16px">Date</td><td>${date}</td></tr>
      <tr><td style="color:#8a857c;padding-right:16px">Amount</td><td><strong>$${usd}</strong>${recurring}</td></tr>
      ${d.designation ? `<tr><td style="color:#8a857c;padding-right:16px">Directed</td><td>&ldquo;${esc(d.designation)}&rdquo;</td></tr>` : ''}
      <tr><td style="color:#8a857c;padding-right:16px">Receipt no.</td><td>${refNo}</td></tr>
    </table>
    ${sponsorship
      ? `<p style="font-size:12px;color:#6b665e;line-height:1.6;margin:0 0 16px">
      This payment is a personal gift you directed to specific people —
      <strong>it is not a tax-deductible charitable contribution, and this is not
      a contribution receipt.</strong> Lichen Health facilitates your generosity
      as you directed it.
    </p>`
      : `<p style="font-size:12px;color:#6b665e;line-height:1.6;margin:0 0 16px">
      Lichen Health is a registered 501(c)(3) nonprofit organization, EIN 73-1683375.
      Your contribution is tax-deductible to the fullest extent allowed by law.
      <strong>No goods or services were provided in exchange for this contribution.</strong>
      Designations are preferences; Lichen Health retains full discretion and control
      over all donated funds, as the IRS requires for tax-deductibility.
      Please retain this receipt for your tax records.
    </p>`}
    <p style="font-size:12px;color:#8a857c;line-height:1.6;margin:0">
      ${esc(splitLine.replace(/\n/g, ' '))}
    </p>
  </div></body></html>`;

  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: RECEIPT_FROM, to: [d.email],
      subject: `Your Lichen Health ${sponsorship ? 'gift acknowledgment' : 'donation receipt'} — $${usd}`,
      text, html,
    }),
  });
  if (!r.ok) console.error('donation receipt email failed:', await r.text());
}

// SDK is used ONLY for local signature verification (no network call).
const stripe = new Stripe(STRIPE_KEY, { apiVersion: '2024-12-18.acacia', httpClient: Stripe.createFetchHttpClient() });
const cryptoProvider = Stripe.createSubtleCryptoProvider();

const PRODUCT_TIER: Record<string, 'community' | 'concierge'> = {
  [Deno.env.get('STRIPE_PRODUCT_COMMUNITY') ?? 'prod_SHphERWwRzXVak']: 'community',
  [Deno.env.get('STRIPE_PRODUCT_CONCIERGE') ?? 'prod_SHpjCV2Jcfkeuo']: 'concierge',
};

// Collapse Stripe's many statuses into our CHECK-constrained set.
function mapStatus(s: string): 'active' | 'past_due' | 'canceled' {
  if (s === 'active' || s === 'trialing') return 'active';
  if (s === 'past_due' || s === 'unpaid' || s === 'incomplete') return 'past_due';
  return 'canceled';
}

// deno-lint-ignore no-explicit-any
function tierFromSubscription(sub: any): 'community' | 'concierge' {
  return PRODUCT_TIER[sub.items?.data?.[0]?.price?.product as string] ?? 'community';
}

async function fetchSubscription(id: string) {
  const r = await fetch(`https://api.stripe.com/v1/subscriptions/${id}`, {
    headers: { Authorization: `Bearer ${STRIPE_KEY}` },
  });
  if (!r.ok) throw new Error(`Stripe ${r.status}`);
  return r.json();
}

// deno-lint-ignore no-explicit-any
async function record(subFromEvent: any, isDeleted: boolean) {
  const profileId = subFromEvent.metadata?.profile_id;
  if (!profileId) return; // not one of ours

  // An admin gift-override outranks Stripe events (founder 2026-08-11:
  // "override a Stripe membership with a gifted one"). gift_subscription
  // nulls the row's stripe ids; if this event's subscription isn't the one
  // the row points at, the row was deliberately handed to a gift and this
  // event (a renewal, or the deleted event from the cancel that made room
  // for the override) must not claw it back.
  const { data: existing } = await admin.from('subscriptions')
    .select('source, status, stripe_subscription_id')
    .eq('profile_id', profileId)
    .maybeSingle();
  if (
    existing?.source === 'gift' && existing.status === 'active'
    && existing.stripe_subscription_id !== subFromEvent.id
  ) return;

  // For create/update, fetch the authoritative current state (avoids stale or
  // out-of-order event payloads). For delete, the sub is gone — use the event.
  let sub = subFromEvent;
  if (!isDeleted) {
    try { sub = await fetchSubscription(subFromEvent.id); } catch { /* fall back to event payload */ }
  }

  await admin.from('subscriptions').upsert({
    profile_id: profileId,
    tier: tierFromSubscription(sub),
    source: 'stripe',
    status: isDeleted ? 'canceled' : mapStatus(sub.status),
    stripe_customer_id: sub.customer,
    stripe_subscription_id: sub.id,
    current_period_end: sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'profile_id' });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const sig = req.headers.get('stripe-signature');
  if (!sig || !WEBHOOK_SECRET) return new Response('Missing signature', { status: 400 });

  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, sig, WEBHOOK_SECRET, undefined, cryptoProvider);
  } catch (err) {
    return new Response(`Webhook signature failed: ${(err as Error).message}`, { status: 400 });
  }

  try {
    if (event.type === 'customer.subscription.deleted') {
      await record(event.data.object, true);
    } else if (event.type === 'customer.subscription.created' || event.type === 'customer.subscription.updated') {
      await record(event.data.object, false);
    } else if (event.type === 'checkout.session.completed'
            || event.type === 'checkout.session.async_payment_succeeded') {
      // Donations land here (donate-checkout tags them kind=donation) and wait
      // on /admin/supporters for translation into Current-cy; LOADS (founder
      // 2026-10-01, load-checkout tags them kind=load) mint 1:1 to the member
      // the moment payment confirms — the only point Current is ever created
      // from a load, so every Current stays dollar-backed.
      // ⚠ BANK PAYMENTS ARE ASYNC (found live 2026-10-02 — the founder's own
      // $50 Chase load): an ACH/bank debit fires `completed` with
      // payment_status 'unpaid' (the paid guards below correctly do nothing —
      // never mint before funds land, the float rule), and the money confirms
      // DAYS later via `async_payment_succeeded`, which this handler used to
      // drop — charged at the bank, never minted. Both events now run the
      // same block: the paid guards + per-session idempotency (loads via
      // currentcy_loads' unique key, donations via the session upsert +
      // first-insert-only receipt) make double delivery harmless.
      // deno-lint-ignore no-explicit-any
      const s = event.data.object as any;

      if (s.metadata?.kind === 'load' && s.metadata?.profile) {
        if (s.payment_status === 'paid') {
          // Idempotent per session server-side; a thrown error here 500s so
          // Stripe retries until the mint lands — a paid load is never dropped.
          const { error } = await admin.rpc('record_currentcy_load', {
            p_profile: s.metadata.profile,
            p_amount_cents: s.amount_total ?? 0,
            p_session: s.id,
          });
          if (error) throw new Error(`record_currentcy_load: ${error.message}`);
          // Flip the Venmo-style pending row to landed — best-effort, the
          // mint above is the truth and never waits on display bookkeeping.
          try {
            const upd = await admin.from('pending_loads')
              .update({ status: 'landed', resolved_at: new Date().toISOString() })
              .eq('stripe_session_id', s.id).eq('status', 'pending').select('id');
            if (!upd.error && (upd.data?.length ?? 0) === 0) {
              // Fallback by profile+amount: covers rows recorded before
              // session ids were kept (the founder's backfilled $50).
              const { data: cand } = await admin.from('pending_loads').select('id')
                .eq('profile_id', s.metadata.profile)
                .eq('amount_cents', s.amount_total ?? 0)
                .eq('status', 'pending')
                .order('created_at').limit(1);
              if (cand?.length) {
                await admin.from('pending_loads')
                  .update({ status: 'landed', resolved_at: new Date().toISOString() })
                  .eq('id', cand[0].id);
              }
            }
          } catch (e) { console.error('pending_loads landed flip:', e); }
        } else {
          // A BANK payment completing checkout: money in transit (founder
          // 2026-10-02, "listed as a pending input… kinda like venmo").
          // Nothing mints until async_payment_succeeded — this row is the
          // wallet's honest display of the in-between. Best-effort: a
          // failure here must not 500 (nothing is lost; the mint path has
          // its own retries).
          try {
            await admin.from('pending_loads').upsert({
              profile_id: s.metadata.profile,
              stripe_session_id: s.id,
              amount_cents: s.amount_total ?? 0,
            }, { onConflict: 'stripe_session_id', ignoreDuplicates: true });
          } catch (e) { console.error('pending_loads insert:', e); }
        }
      }

      // BOOKING PAYMENTS (founder 2026-10-29 — "Let's do both"): the booker
      // paid dollars for a session; the provider accrues Current 1:1 (or an
      // auto cash-out, their payout_pref). record_booking_payment is
      // idempotent per session; a thrown error 500s so Stripe retries until
      // the mint lands — a paid session is never dropped. Bank debits ride
      // the same async_payment_succeeded path as loads (the 2026-10-02 rule:
      // nothing mints before funds land).
      if (s.metadata?.kind === 'booking_payment' && s.metadata?.booking) {
        if (s.payment_status === 'paid') {
          const { error } = await admin.rpc('record_booking_payment', {
            p_booking: s.metadata.booking,
            p_session: s.id,
            p_amount_cents: s.amount_total ?? 0,
          });
          if (error) throw new Error(`record_booking_payment: ${error.message}`);
          // A guest's receipt: re-send their booking mail, which now carries
          // the Paid ✓ state — best-effort, the mint above is the truth.
          try {
            const { data: bk } = await admin.from('bookings')
              .select('guest_token, guest_email').eq('id', s.metadata.booking).maybeSingle();
            if (bk?.guest_token && bk?.guest_email) {
              await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-booking-mail`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: bk.guest_token }),
              });
            }
          } catch (e) { console.error('booking paid mail:', e); }
        } else {
          // A BANK transfer completed checkout unpaid (founder 2026-10-29,
          // "bank transfer" among the payment options — the 2026-10-02 async
          // lesson): mark it in transit so the pay door closes while the
          // money rides. Nothing mints until async_payment_succeeded runs
          // the paid block above. Best-effort — a failure here loses only
          // the display, never money.
          try {
            await admin.from('bookings')
              .update({ payment_pending_at: new Date().toISOString() })
              .eq('id', s.metadata.booking).is('paid_at', null);
          } catch (e) { console.error('booking payment pending stamp:', e); }
        }
      }

      // GUEST LISTING PURCHASES (founder 2026-11-06 — someone off Lichen buys
      // a listing by card): the seller accrues Current 1:1 (a person, or a
      // space's treasury) via record_post_payment — idempotent per session;
      // a thrown error 500s so Stripe retries until the mint lands. Bank
      // debits ride async_payment_succeeded (nothing mints before funds land).
      if (s.metadata?.kind === 'post_purchase' && s.metadata?.order) {
        if (s.payment_status === 'paid') {
          const { error } = await admin.rpc('record_post_payment', {
            p_order: s.metadata.order,
            p_session: s.id,
            p_amount_cents: s.amount_total ?? 0,
          });
          if (error) throw new Error(`record_post_payment: ${error.message}`);
          try {
            await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-post-share`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ order_id: s.metadata.order }),
            });
          } catch (e) { console.error('post paid mail:', e); }
        } else {
          try {
            await admin.from('post_orders')
              .update({ payment_pending_at: new Date().toISOString() })
              .eq('id', s.metadata.order).is('paid_at', null);
          } catch (e) { console.error('post order pending stamp:', e); }
        }
      }

      // PAID COURSES (founder 2026-12-04): the teacher accrues Current 1:1
      // and the learner is enrolled, via record_course_payment — idempotent
      // per session; a thrown error 500s so Stripe retries until it lands.
      // A bank debit records a pending row; it lands on async success.
      if (s.metadata?.kind === 'course_payment' && s.metadata?.collection && s.metadata?.profile) {
        if (s.payment_status === 'paid') {
          const { error } = await admin.rpc('record_course_payment', {
            p_collection: s.metadata.collection,
            p_profile: s.metadata.profile,
            p_session: s.id,
            p_amount_cents: s.amount_total ?? 0,
          });
          if (error) throw new Error(`record_course_payment: ${error.message}`);
        } else {
          try {
            await admin.from('course_payments').upsert({
              collection_id: s.metadata.collection, profile_id: s.metadata.profile,
              amount_cents: s.amount_total ?? 0, method: 'card', status: 'pending', stripe_session_id: s.id,
            }, { onConflict: 'stripe_session_id', ignoreDuplicates: true });
          } catch (e) { console.error('course pending row:', e); }
        }
      }

      // GUEST LEARNERS (2026-12-05): someone off Lichen paid for a course.
      // Same 1:1 mint to the teacher; idempotent per session; a bank debit
      // records a pending row and lands on async success.
      if (s.metadata?.kind === 'course_guest_payment' && s.metadata?.guest) {
        if (s.payment_status === 'paid') {
          const { error } = await admin.rpc('record_course_guest_payment', {
            p_guest: s.metadata.guest, p_session: s.id, p_amount_cents: s.amount_total ?? 0,
          });
          if (error) throw new Error(`record_course_guest_payment: ${error.message}`);
          try {
            await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/course-guest`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}` },
              body: JSON.stringify({ guest: s.metadata.guest, mail: 'paid' }),
            });
          } catch (e) { console.error('course guest receipt:', e); }
        } else {
          try {
            await admin.from('course_payments').upsert({
              collection_id: s.metadata.collection ?? null, guest_id: s.metadata.guest,
              amount_cents: s.amount_total ?? 0, method: 'card', status: 'pending', stripe_session_id: s.id,
            }, { onConflict: 'stripe_session_id', ignoreDuplicates: true });
          } catch (e) { console.error('course guest pending row:', e); }
        }
      }

      const giveKind = s.metadata?.kind === 'sponsorship' ? 'sponsorship'
        : s.metadata?.kind === 'donation' ? 'donation' : null;
      if (giveKind && s.payment_status === 'paid') {
        // The operating rate is FROZEN onto the row at receipt — the rate the
        // donor read under the Donate button is the rate their gift keeps.
        // A failed read means the settings table isn't live yet (pre-
        // migration): stamp nothing, legacy 95/5 behavior stands.
        let ratePct: number | null = null;
        try {
          const { data: rateRow, error: rateErr } = await admin.from('platform_settings')
            .select('value').eq('key', 'operating_rate_pct').maybeSingle();
          if (!rateErr && rateRow) {
            const n = Number(rateRow.value);
            if (Number.isFinite(n)) ratePct = Math.max(5, Math.min(15, Math.round(n)));
          }
        } catch { /* settings not live yet */ }
        const FUNDS = ['operations', 'community', 'concierge', 'general'];
        const fund = FUNDS.includes(s.metadata?.fund ?? '') ? s.metadata.fund : null;

        const row: Record<string, unknown> = {
          stripe_session_id: s.id,
          amount_cents: s.amount_total ?? 0,
          currency: s.currency ?? 'usd',
          donor_email: s.customer_details?.email ?? null,
          donor_profile_id: s.metadata?.donor_profile || null,
          designation: s.metadata?.designation ?? '',
          frequency: s.metadata?.frequency ?? 'one-time',
          kind: giveKind,
        };
        if (ratePct !== null) { row.operating_rate_pct = ratePct; if (fund) row.fund = fund; }
        const { data: inserted, error: insErr } = await admin.from('donations')
          .upsert(row, { onConflict: 'stripe_session_id', ignoreDuplicates: true }).select('id');
        if (insErr) throw new Error(`donation insert: ${insErr.message}`);
        // Receipt rides only on FIRST insert — webhook retries never double-send.
        if ((inserted?.length ?? 0) > 0 && s.customer_details?.email) {
          await sendDonationReceipt({
            email: s.customer_details.email,
            amountCents: s.amount_total ?? 0,
            designation: s.metadata?.designation ?? '',
            frequency: s.metadata?.frequency ?? 'one-time',
            sessionId: s.id,
            kind: giveKind,
            ratePct,
          });
        }
      }
    } else if (event.type === 'checkout.session.async_payment_failed') {
      // The bank returned the debit — the pending row says so plainly and
      // nothing was ever minted, so there is nothing to undo.
      // deno-lint-ignore no-explicit-any
      const s = event.data.object as any;
      if (s.metadata?.kind === 'load') {
        await admin.from('pending_loads')
          .update({ status: 'failed', resolved_at: new Date().toISOString() })
          .eq('stripe_session_id', s.id).eq('status', 'pending');
      }
      // A course payment's bank transfer bounced: the pending row says so and
      // the pay door opens again.
      if (s.metadata?.kind === 'course_payment' || s.metadata?.kind === 'course_guest_payment') {
        await admin.from('course_payments').update({ status: 'failed' })
          .eq('stripe_session_id', s.id).eq('status', 'pending');
      }
      // A guest listing purchase's bank transfer bounced: reopen the pay door
      // and re-mail the buyer (the mail derives from the row — it asks again).
      if (s.metadata?.kind === 'post_purchase' && s.metadata?.order) {
        const { data: po } = await admin.from('post_orders')
          .update({ payment_pending_at: null })
          .eq('id', s.metadata.order).is('paid_at', null)
          .select('id').maybeSingle();
        if (po) {
          try {
            await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-post-share`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ order_id: s.metadata.order }),
            });
          } catch (e) { console.error('post bank-fail mail:', e); }
        }
      }
      // A booking's bank transfer bounced: reopen the pay door, tell the
      // provider, and re-mail the guest — the mail derives from the row, so
      // it honestly reads "pay at the link below" again.
      if (s.metadata?.kind === 'booking_payment' && s.metadata?.booking) {
        const { data: bk } = await admin.from('bookings')
          .update({ payment_pending_at: null })
          .eq('id', s.metadata.booking).is('paid_at', null)
          .select('provider_id, guest_token, guest_email, guest_name, price_cents').maybeSingle();
        if (bk) {
          try {
            await admin.from('notifications').insert({
              recipient_id: bk.provider_id, section: 'calendar', type: 'booking',
              title: `${bk.guest_name ?? 'A booker'}'s bank transfer didn't go through`,
              body: 'Their payment door is open again — they were emailed the link.',
              link: '/bookings',
            });
          } catch (e) { console.error('bank-fail bell:', e); }
          if (bk.guest_token && bk.guest_email) {
            try {
              await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-booking-mail`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: bk.guest_token }),
              });
            } catch (e) { console.error('bank-fail mail:', e); }
          }
        }
      }
    }
  } catch (err) {
    console.error('webhook handler error', err);
    return new Response('handler error', { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
});
