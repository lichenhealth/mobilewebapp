import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useAuth } from '../auth/AuthProvider';
import { LichenMark } from '../components/LichenMark';
import {
  loadGuestEvent, guestRsvp, loadOpenEvent, requestEventSpot, joinEventByLink, markGuestOpened, loadGuestMessages, loadGuestMeetingUrl,
  type GuestEventInfo, type GuestStatus, type OpenEventInfo,
} from '../lib/eventGuestsApi';
import { classifyCareContact } from '../lib/careTeamApi';
import AddToCal from '../components/AddToCal';
import { zoneAbbr } from '../lib/bookingApi';
import { InviteCard, InviteEnvelope, InviteBackdropLayer } from '../components/InviteCard';
import { readInvite, resolveInvite, formAsks } from '../lib/inviteDesign';
import { guestPoll, guestPollVote, type GuestPollRow } from '../lib/pollApi';
import { pollOptionLabel } from '../components/EventPoll';
import './GuestEvent.css';
import GuestPermitLine from '../components/GuestPermitLine';
import GuestSignIn from '../components/GuestSignIn';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function minLabel(min: number): string {
  const h = Math.floor(min / 60), m = min % 60, ap = h < 12 ? 'am' : 'pm', h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? ':' + String(m).padStart(2, '0') : ''}${ap}`;
}
function whenText(e: OpenEventInfo): string {
  const [y, m, d] = e.start_date.split('-').map(Number);
  const dow = WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const date = `${dow}, ${MONTHS[m - 1]} ${d}, ${y}`;
  if (e.all_day || e.start_min == null) return date;
  const end = e.end_min != null ? `–${minLabel(e.end_min)}` : '';
  const tz = zoneAbbr(e.event_tz, e.start_date, e.start_min);
  return `${date} · ${minLabel(e.start_min)}${end}${tz ? ' ' + tz : ''}`;
}

/** Public guest landing for an external event invite (/e/:token). No account:
 *  add it to your own calendar, RSVP as a guest, or make a Lichen account. */
export default function GuestEvent() {
  const { token = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [info, setInfo] = useState<GuestEventInfo | null>(null);
  // THE OPEN EVENT URL (founder 2026-11-04): /e/ answers the event's own
  // SHAREABLE token too — same page, same invitation card, but the RSVP is
  // an ASK: name + contact; someone already on the invite list is
  // recognized and handed to their real invitation, everyone else waits on
  // the host's yes.
  const [open, setOpen] = useState<OpenEventInfo | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<string>('invited');
  const permitNonce = status; // re-read the guest-permit line after they act
  const [busy, setBusy] = useState(false);
  const [oName, setOName] = useState('');
  const [oContact, setOContact] = useState('');
  const [oMsg, setOMsg] = useState('');
  // RSVP EXTRAS (the Paperless Post audit): plus-ones, a meal, the host's questions.
  const [plus, setPlus] = useState(0);
  const [meal, setMeal] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [xSaved, setXSaved] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [xErr, setXErr] = useState('');
  const [notes, setNotes] = useState<{ body: string; author_name: string; created_at: string }[]>([]);
  const [zoomUrl, setZoomUrl] = useState<string | null>(null);
  // TIME POLL (2026-11-09): a guest checks every time that works.
  const [poll, setPoll] = useState<GuestPollRow[]>([]);
  const [pollPick, setPollPick] = useState<Set<string>>(new Set());
  const [pollSaved, setPollSaved] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  useEffect(() => {
    let live = true;
    (async () => {
      const i = await loadGuestEvent(token);
      if (!live) return;
      if (i) {
        setInfo(i); setOpen(null); setStatus(i.guest_status ?? 'invited');
        setPlus(i.guest_plus_ones ?? 0); setMeal(i.guest_meal ?? '');
        setAnswers(Object.fromEntries((i.guest_answers ?? []).map((a) => [a.q, a.a])));
        setReady(true);
        void markGuestOpened(token);
        void loadGuestMessages(token).then((m) => { if (live) setNotes(m); });
        void loadGuestMeetingUrl(token).then((u) => { if (live) setZoomUrl(u); });
        void guestPoll(token).then((rows) => {
          if (!live) return;
          setPoll(rows);
          setPollPick(new Set(rows.filter((r) => r.picked).map((r) => r.option_id)));
          if (rows[0]?.voted) setPollSaved('saved');
        });
        return;
      }
      const o = await loadOpenEvent(token);
      if (!live) return;
      setInfo(null); setOpen(o); setReady(true);
    })();
    return () => { live = false; };
  }, [token]);

  async function askToCome() {
    const strict = open?.link_tier === 'invited_only';
    if (busy || (!strict && !oName.trim()) || !oContact.trim()) return;
    const c = classifyCareContact(oContact);
    if (c.kind !== 'email' && c.kind !== 'phone') {
      setOMsg('That doesn’t read as an email or a phone number.'); return;
    }
    setBusy(true); setOMsg('');
    try {
      const res = await requestEventSpot(token, oName.trim(),
        c.kind === 'email' ? { email: c.email } : { phone: c.sms });
      // "Only people I invited": no invitation under that contact → the
      // plain answer, nothing sent to the host.
      if (res.not_invited || !res.token) {
        setOMsg(`We couldn’t find an invitation for that ${c.kind === 'email' ? 'email' : 'number'} — this event is only for the people ${open?.host_name ?? 'the host'} invited.`);
        return;
      }
      // Their own token answers from here — recognized invitees land on
      // their standing invitation, new asks on the waiting state.
      navigate(`/e/${res.token}`, { replace: false });
    } catch (e) {
      setOMsg((e as Error).message || 'Could not send your request.');
    } finally { setBusy(false); }
  }

  const evSrc = info ?? open;
  const cal = useMemo(() => evSrc && ({
    title: evSrc.title, description: evSrc.description, location: evSrc.location,
    start_date: evSrc.start_date, end_date: evSrc.end_date, all_day: evSrc.all_day,
    start_min: evSrc.start_min, end_min: evSrc.end_min, tz: evSrc.event_tz ?? null,
  }), [evSrc]);

  async function saveExtras() {
    if (busy || (status !== 'going' && status !== 'tentative')) return;
    setXSaved('saving'); setXErr('');
    try {
      await guestRsvp(token, status as GuestStatus, {
        plus_ones: plus, meal: meal || null,
        answers: Object.entries(answers).filter(([, a]) => a.trim()).map(([q, a]) => ({ q, a: a.trim() })),
      });
      setXSaved('saved');
    } catch (e) { setXSaved('error'); setXErr((e as Error).message || 'Couldn’t save that.'); }
  }

  async function rsvp(s: GuestStatus) {
    if (busy) return;
    setBusy(true);
    const prev = status; setStatus(s);
    try { await guestRsvp(token, s); }
    catch { setStatus(prev); }
    finally { setBusy(false); }
  }

  if (!ready) return <div className="gev"><p className="gev__muted">Loading…</p></div>;
  if (!info && !open) return (
    <div className="gev">
      <div className="gev__brand"><LichenMark size={40} /><span>Lichen</span></div>
      <p className="gev__muted">This invitation link isn’t valid or has been withdrawn.</p>
    </div>
  );

  const ev = (info ?? open)!;
  const requested = !!info && status === 'requested';
  const design = readInvite(ev.invite);
  const rd = resolveInvite(design);
  const form = rd.form;
  const asks = formAsks(form);

  return (
    <div className="gev gev--card">
      <div className="gev__backdrop"><InviteBackdropLayer kind={rd.backdrop} accent={rd.accent} /></div>
      <div className="gev__brand"><LichenMark size={40} /><span>Lichen</span></div>

      {/* THE INVITATION, AS THE HOST DESIGNED IT (founder 2026-11-08, the
          Studio — Paperless Post parity): it arrives sealed in the host's
          envelope, the flap lifts, the card settles in. The card's own
          button walks down to the RSVP below. */}
      <InviteEnvelope design={design} peek={ev.title}>
        <InviteCard design={design}
          facts={{ title: ev.title, when: whenText(ev), where: ev.location || undefined, host: ev.host_name, photo: ev.photo_url, description: ev.description || undefined }}
          cta={requested ? <span className="gev__cardnote">Your request is with <span className="nobr">{ev.host_name}</span></span> : undefined}
          rsvpLabel={info ? undefined : 'Ask to come'}
          onRsvp={info ? undefined : () => document.getElementById('gev-act')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
          rsvp={info ? [{ key: 'going', label: 'Going' }, { key: 'tentative', label: 'Maybe' }, { key: 'declined', label: 'Can’t make it' }]
            .map((c) => ({ ...c, on: status === c.key })) : undefined}
          onPick={(k) => void rsvp(k as GuestStatus)}
          cal={info && cal ? { ...cal, url: zoomUrl ?? undefined } : null}
          joinUrl={info && !requested ? zoomUrl : null} />
      </InviteEnvelope>

      {/* FROM THE HOST (the host's messages to everyone) — newest first. */}
      {notes.length > 0 && (
        <div className="gev__section">
          <p className="gev__label">From the host</p>
          {notes.map((n, i) => (
            <div key={i} className="gev__note">
              <p className="gev__note-body">{n.body}</p>
              <p className="gev__note-by">{n.author_name} · {new Date(n.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>
            </div>
          ))}
        </div>
      )}

      {/* A MEMBER IS RECOGNIZED (founder 2026-11-04: "if you are [a
          member], it auto fills your info"): signed in, the real event
          page is one tap away — the RSVP there rides their own account,
          nothing to type. The guest paths below still work either way. */}
      {user && ev.post_id && (
        <p className="gev__member">
          You’re signed in to Lichen —{' '}
          <button className="gev__joinlink" onClick={() => navigate(`/events/${ev.post_id}`)}>
            open this event inside
          </button>{' '}
          and RSVP as yourself.
        </p>
      )}

      {info && !requested && zoomUrl && (
        <div className="gev__section">
          <p className="gev__label">Join online</p>
          <a className="btn gev__btn gev__zoom" href={zoomUrl} target="_blank" rel="noopener noreferrer">Join Zoom</a>
          <p className="gev__muted">This link is just for you and the host’s other guests — please don’t share it.</p>
        </div>
      )}


      {info && !requested && poll.length > 0 && poll[0].poll_status === 'open' && (
        <div className="gev__section gev__poll">
          <p className="gev__label">Which times work for you?</p>
          <p className="gev__muted">Check every time you can make it — {info.host_name} will set the one that works best{poll[0].poll_deadline ? ` after ${new Date(poll[0].poll_deadline).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}.</p>
          <div className="gev__pollopts">
            {poll.map((o) => (
              <label key={o.option_id} className={'gev__pollopt' + (pollPick.has(o.option_id) ? ' is-on' : '')}>
                <input type="checkbox" checked={pollPick.has(o.option_id)} onChange={() => {
                  setPollSaved('idle');
                  setPollPick((cur) => { const n = new Set(cur); if (n.has(o.option_id)) n.delete(o.option_id); else n.add(o.option_id); return n; });
                }} />
                <span>{pollOptionLabel(o, info.event_tz)}</span>
              </label>
            ))}
          </div>
          <button className="btn btn-primary gev__btn" disabled={pollSaved === 'saving'} onClick={async () => {
            setPollSaved('saving');
            try { await guestPollVote(token, [...pollPick]); setPollSaved('saved'); } catch { setPollSaved('error'); }
          }}>{pollSaved === 'saving' ? 'Saving…' : pollSaved === 'saved' ? 'Your times are in ✓' : pollPick.size ? 'Save my times' : 'None of these work'}</button>
          {pollSaved === 'error' && <p className="gev__muted">That didn&rsquo;t save — try again in a moment.</p>}
        </div>
      )}

      {/* The answer lives on the card's RSVP drop-down now; this section only
          asks the host's follow-ups once someone says yes or maybe. */}
      {info && !requested && asks && (status === 'going' || status === 'tentative') && (
        <div className="gev__section" id="gev-act">
          <p className="gev__label">A few details for <span className="nobr">{info.host_name}</span></p>
          {asks && (status === 'going' || status === 'tentative') && (
            <div className="gev__extras">
              {form.plusOnes > 0 && (
                <label className="gev__xfield">
                  <span>Bringing anyone?</span>
                  <select value={plus} onChange={(e) => { setPlus(Number(e.target.value)); setXSaved('idle'); }}>
                    {Array.from({ length: form.plusOnes + 1 }, (_, n) => (
                      <option key={n} value={n}>{n === 0 ? 'Just me' : `Me + ${n}`}</option>
                    ))}
                  </select>
                </label>
              )}
              {form.meals.length > 0 && (
                <div className="gev__xfield">
                  <span>Meal</span>
                  <div className="gev__meals">
                    {form.meals.map((m) => (
                      <button key={m} type="button" className={'gev__meal' + (meal === m ? ' is-on' : '')}
                        onClick={() => { setMeal(meal === m ? '' : m); setXSaved('idle'); }}>{m}</button>
                    ))}
                  </div>
                </div>
              )}
              {form.questions.map((q) => (
                <label className="gev__xfield" key={q}>
                  <span>{q}</span>
                  <textarea rows={2} maxLength={500} value={answers[q] ?? ''}
                    onChange={(e) => { setAnswers({ ...answers, [q]: e.target.value }); setXSaved('idle'); }} />
                </label>
              ))}
              <button className="btn gev__btn gev__xsave" onClick={() => void saveExtras()} disabled={xSaved === 'saving'}>
                {xSaved === 'saving' ? 'Saving…' : xSaved === 'saved' ? 'Saved ✓' : 'Send my answers'}
              </button>
              {xSaved === 'error' && <p className="gev__muted">{xErr}</p>}
            </div>
          )}
        </div>
      )}

      {/* The WAITING state (the open URL's approval gate): a request isn't
          an RSVP yet — the host's yes comes first, and the server refuses
          a self-serve RSVP on a requested row either way. */}
      {requested && (
        <div className="gev__section">
          <p className="gev__label">You asked to come</p>
          <p className="gev__muted">
            Your request is with <span className="nobr">{ev.host_name}</span> — once they say yes,
            this page opens up for your RSVP and calendar. Keep the link.
          </p>
        </div>
      )}

      {/* THE OPEN ASK (founder 2026-11-04: "if you're not also on an invite
          list, the request to attend prompts an approval from the host"):
          name + contact. A contact already on the invite list is handed
          straight to their own invitation. */}
      {!info && open && (
        <div className="gev__section" id="gev-act">
          <p className="gev__label">{open.link_tier === 'invited_only' ? 'Invitation only' : 'Want to come?'}</p>
          {/* WHO THE LINK LETS IN (2026-11-09): a members/circles link asks you to
              sign in and come as yourself; anyone/invited links keep the ask. */}
          {open.link_tier === 'invited_only' ? (
            /* "ONLY PEOPLE I INVITED" (founder 2026-12-01): invitees are
               recognized; everyone else is told plainly it isn't for them —
               no ask, no request, nothing reaches the host. */
            user && open.viewer_invited ? (<>
              <p className="gev__muted">You’re on <span className="nobr">{open.host_name}</span>’s guest list.</p>
              <button className="btn btn-primary gev__btn" disabled={busy} onClick={async () => {
                setBusy(true); setOMsg('');
                try { const pid = await joinEventByLink(token); navigate(pid ? `/events/${pid}` : `/calendar?d=${ev.start_date}`); }
                catch (e) { setOMsg((e as Error).message || 'That didn’t work.'); setBusy(false); }
              }}>{busy ? 'One moment…' : 'Open my invitation'}</button>
            </>) : (<>
              <p className="gev__muted">
                This event is just for the people <span className="nobr">{open.host_name}</span> invited.{' '}
                {user
                  ? 'You’re not on the guest list for this one. Invited under a different email or phone? Enter it below.'
                  : 'If you were invited, enter the email or phone number your invitation went to.'}
              </p>
              <div className="gev__ask">
                <input className="gev__ask-input" placeholder="Your email or phone"
                  autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  value={oContact} onChange={(e) => setOContact(e.target.value)} />
                <button className="btn gev__btn gev__ask-send" onClick={() => void askToCome()}
                  disabled={busy || !oContact.trim()}>
                  {busy ? 'Looking…' : 'Find my invitation'}
                </button>
              </div>
            </>)
          ) : (open.link_tier === 'members' || open.link_tier === 'circles') ? (
            user ? (<>
              <p className="gev__muted">{open.link_tier === 'circles'
                ? `This link is for members of ${open.host_name}’s chosen circles.`
                : 'This link is for Lichen members — come as yourself.'}</p>
              <button className="btn btn-primary gev__btn" disabled={busy} onClick={async () => {
                setBusy(true); setOMsg('');
                try { const pid = await joinEventByLink(token); navigate(pid ? `/events/${pid}` : `/calendar?d=${ev.start_date}`); }
                catch (e) { setOMsg((e as Error).message || 'That didn’t work.'); setBusy(false); }
              }}>{busy ? 'One moment…' : 'Come as myself'}</button>
            </>) : (<>
              <p className="gev__muted">This link is for {open.link_tier === 'circles' ? `members of ${open.host_name}’s chosen communities and groups` : 'Lichen members'}. Sign in to come as yourself.</p>
              <button className="btn btn-primary gev__btn" onClick={() => navigate(`/login?next=${encodeURIComponent(window.location.pathname)}`)}>Sign in</button>
            </>)
          ) : (<>
          <p className="gev__muted">
            {open.link_tier === 'anyone'
              ? <>Tell {open.host_name} who you are and you’re in.</>
              : <>Invited? Enter the phone number or email {open.host_name} invited you with — your invitation opens right away. Anyone else sends {open.host_name} a request.</>}
          </p>
          <div className="gev__ask">
            <input className="gev__ask-input" placeholder="Your name"
              value={oName} onChange={(e) => setOName(e.target.value)} />
            <input className="gev__ask-input" placeholder="Your email or phone"
              autoCapitalize="none" autoCorrect="off" spellCheck={false}
              value={oContact} onChange={(e) => setOContact(e.target.value)} />
            <button className="btn gev__btn gev__ask-send" onClick={() => void askToCome()}
              disabled={busy || !oName.trim() || !oContact.trim()}>
              {busy ? 'Sending…' : 'Ask to come'}
            </button>
          </div>
          </>)}
          {oMsg && <p className="gev__muted">{oMsg}</p>}
        </div>
      )}

      {/* The standard join footer (founder 2026-11-02 — one sentence, the
          host's name whole [.nobr], the CTA inline; "free to try" retired
          with the alpha-copy sweep). */}
      <footer className="gev__join">
        <GuestPermitLine kind="event" token={token} nonce={permitNonce} />
        <GuestSignIn kind="event" token={token} />
        <p>
          Lichen is a community for healing, growing and creating — <span className="nobr">{ev.host_name}</span> is a member.{' '}
          <a className="gev__joinlink" href="/signup">Request to join Lichen</a>
        </p>
      </footer>
    </div>
  );
}
