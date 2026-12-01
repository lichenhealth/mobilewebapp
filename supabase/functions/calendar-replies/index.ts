// Supabase Edge Function: calendar-replies
//
// AN RSVP COUNTS WHEREVER IT'S GIVEN (founder 2026-12-01). An invitee may say
// yes in Lichen, in Google/Apple/Outlook (which mails an "Accepted: …" reply,
// often with a METHOD:REPLY calendar part, to the organizer = the host), or by
// typing a reply ("Yes, I'll be there"). pg_cron 'tick-calendar-replies' calls
// this every 10 minutes. For every recent calendar invitation (event_calendar_
// sends) and emailed event invitation (event_guests), it reads the HOST's
// connected Lichen Mail inboxes for mail FROM that invitee whose subject names
// the event, works out the answer — the calendar app's own word first, then a
// small model reading a typed reply — and records it through
// record_calendar_reply(), which moves the RSVP and bells the host.
//
// Only the host's own mail is read, only from people they invited, only
// subject lines naming the event; each message is read once.
//
// verify_jwt = false; gated by x-webhook-secret == PUSH_HOOK_SECRET.

import { mailAccountsOf, mailTester, searchMessages, readMessage, senderAddress } from '../_shared/gmail.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const WEBHOOK_SECRET = Deno.env.get('PUSH_HOOK_SECRET');
const ANTHROPIC_API_KEY = (Deno.env.get('ANTHROPIC_API_KEY') ?? '').replace(/[^\x21-\x7E]/g, '');
const MODEL = Deno.env.get('CALENDAR_REPLY_MODEL') ?? 'claude-haiku-5-5';
const MODEL_CAP = 40; // typed replies read by the model per run

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const svc = (path: string, init?: RequestInit) =>
  fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
const rows = async (path: string) => { const r = await (await svc(path)).json(); return Array.isArray(r) ? r : []; };

type Status = 'going' | 'tentative' | 'declined';
type Ev = { title: string | null; creator_id: string; end_date: string | null; recurrence: unknown };
type Cand = { event_id: string; title: string; since: string };

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The calendar app's own word: subject prefix, then an iTIP REPLY. */
function fromSubject(subject: string): Status | null {
  const s = subject.trim();
  if (/^(re|fwd?)\s*:/i.test(s)) return null;
  if (/^tentative(ly accepted)?\b[^:]*:/i.test(s) || /^maybe\b[^:]*:/i.test(s)) return 'tentative';
  if (/^accepted\b[^:]*:/i.test(s)) return 'going';
  if (/^declined\b[^:]*:/i.test(s)) return 'declined';
  return null;
}
function fromCalendar(ics: string | null): Status | null {
  if (!ics || !/METHOD:\s*REPLY/i.test(ics)) return null;
  const m = ics.replace(/\r?\n[ \t]/g, '').match(/PARTSTAT=([A-Z-]+)/i);
  const p = m?.[1]?.toUpperCase();
  return p === 'ACCEPTED' ? 'going' : p === 'DECLINED' ? 'declined' : p === 'TENTATIVE' ? 'tentative' : null;
}

/** The reply's own words, without the quoted invitation below it. */
function ownWords(body: string): string {
  const lines: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*On\s.{3,200}\b(wrote|writes):?\s*$/i.test(line)) break;
    if (/^\s*On\s.{3,200}$/i.test(line) && lines.length && /^\s*On\s/i.test(line) && /\d{4}|\d:\d\d/.test(line)) break; // "On Mon, 30 Nov 2026…" wrapped before "wrote:"
    if (/^-{2,}\s*Original Message/i.test(line) || (/^\s*From:\s.+/i.test(line) && lines.length > 0)) break;
    if (/^\s*>/.test(line)) continue;
    lines.push(line);
  }
  return lines.join('\n').trim().slice(0, 1500);
}

async function fromWords(title: string, words: string): Promise<{ status: Status | null; note: string }> {
  if (!ANTHROPIC_API_KEY || !words) return { status: null, note: '' };
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 60,
      system: 'You read one email reply to an event invitation and decide the invitee\'s RSVP. Answer with ONE word: going (a clear yes — they will attend), tentative (maybe, probably, will try, depends), declined (a clear no, can\'t make it), or none (a question, a reschedule request, unrelated, or unclear). Reply with just the word.',
      messages: [{ role: 'user', content: `Event: ${title}\n\nTheir reply:\n${words}` }],
    }),
  });
  if (!res.ok) { console.error('model', res.status, (await res.text()).slice(0, 200)); return { status: null, note: '' }; }
  const out = await res.json();
  const w = String((out?.content ?? []).find((b: { type: string }) => b.type === 'text')?.text ?? '').trim().toLowerCase();
  const status = w.startsWith('going') ? 'going' : w.startsWith('tentative') ? 'tentative' : w.startsWith('declined') ? 'declined' : null;
  return { status, note: words.slice(0, 200) };
}

Deno.serve(async (req) => {
  if (!WEBHOOK_SECRET || req.headers.get('x-webhook-secret') !== WEBHOOK_SECRET) return json({ error: 'unauthorized' }, 401);

  const since60 = new Date(Date.now() - 60 * 864e5).toISOString();
  const today = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const evSel = 'event:events(title,creator_id,end_date,recurrence)';
  const sends = await rows(`event_calendar_sends?sent_at=gte.${since60}&select=event_id,email,sent_at,${evSel}`);
  const guests = await rows(`event_guests?email=not.is.null&status=neq.requested&created_at=gte.${since60}&select=event_id,email,created_at,emailed_at,${evSel}`);

  // host → invitee email → the events they were invited to
  const byHost = new Map<string, Map<string, Cand[]>>();
  const add = (ev: Ev | null, event_id: string, email: string, since: string) => {
    if (!ev?.title || !ev.creator_id || !email) return;
    if (!ev.recurrence && ev.end_date && ev.end_date < today) return; // long over
    const m = byHost.get(ev.creator_id) ?? new Map<string, Cand[]>();
    const k = email.trim().toLowerCase();
    const list = m.get(k) ?? [];
    if (!list.some((c) => c.event_id === event_id)) list.push({ event_id, title: ev.title, since });
    m.set(k, list); byHost.set(ev.creator_id, m);
  };
  for (const s of sends) add(s.event, s.event_id, s.email, s.sent_at);
  for (const g of guests) add(g.event, g.event_id, g.email, g.emailed_at ?? g.created_at);

  let modelCalls = 0;
  const results: { email: string; status: string; via: string; result: string }[] = [];

  for (const [host, invitees] of byHost) {
    if (!(await mailTester(host))) continue;
    const off = await rows(`assistant_consent?profile_id=eq.${host}&scope_type=eq.section&scope_id=eq.mail&enabled=eq.false&select=scope_id`);
    if (off.length) continue;
    const accounts = await mailAccountsOf(host);
    if (!accounts.length) continue;
    const emails = [...invitees.keys()];
    const earliest = Math.min(...[...invitees.values()].flat().map((c) => new Date(c.since).getTime()));
    const after = Math.floor(earliest / 1000) - 60;

    for (const acct of accounts) {
      for (let i = 0; i < emails.length; i += 20) {
        const chunk = emails.slice(i, i + 20);
        const q = `from:(${chunk.join(' OR ')}) after:${after} -in:sent -in:drafts`;
        const msgs = await searchMessages(host, acct.id, q, 40).catch((e) => { console.error('search', acct.email, String(e).slice(0, 160)); return []; });
        if (!msgs.length) continue;
        const seen = new Set((await rows(`calendar_replies?message_id=in.(${msgs.map((m) => `"${m.id}"`).join(',')})&select=message_id`)).map((r) => r.message_id));
        // Oldest first, so the newest answer is the one that stands.
        for (const m of msgs.sort((a, b) => a.date.localeCompare(b.date))) {
          if (seen.has(m.id)) continue;
          const from = senderAddress(m.from).toLowerCase();
          const cands = (invitees.get(from) ?? [])
            .filter((c) => norm(m.subject).includes(norm(c.title)) && m.date >= c.since)
            .sort((a, b) => b.title.length - a.title.length);
          const c = cands[0];
          if (!c) continue;

          let status = fromSubject(m.subject);
          let via: 'calendar' | 'email' = 'calendar';
          let note = '';
          if (!status) {
            const full = await readMessage(host, acct.id, m.id).catch(() => null);
            if (!full) continue;
            status = fromCalendar(full.calendar);
            if (!status) {
              if (modelCalls >= MODEL_CAP) continue;
              modelCalls++;
              via = 'email';
              const r = await fromWords(c.title, ownWords(full.body));
              status = r.status; note = r.note;
            }
          }
          // A read mail that wasn't an answer is still remembered ('none'), so
          // it is never read (or sent to the model) twice.
          const r = await svc('rpc/record_calendar_reply', {
            method: 'POST',
            body: JSON.stringify({ p_message_id: m.id, p_event: c.event_id, p_email: from, p_status: status ?? 'none', p_source: via, p_replied_at: m.date, p_note: note || null }),
          });
          results.push({ email: from, status: status ?? 'none', via, result: r.ok ? String(await r.json()) : `error ${r.status}` });
        }
      }
    }
  }
  return json({ checked_hosts: byHost.size, model_calls: modelCalls, results });
});
