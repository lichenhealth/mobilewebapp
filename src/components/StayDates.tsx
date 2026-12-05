import { useCallback, useEffect, useMemo, useState } from 'react';
import DateRangeCalendar, { type DateRange } from './DateRangeCalendar';
import { Icon } from './Icon';
import { loadResource, resourceBusy, requestResourceBooking, decideResourceBooking, type ResourceRow, type ResourceBusySpan } from '../lib/resourcesApi';
import { todayISO, localDate } from '../lib/conciergeApi';
import {
  readStayGift, giftQualifies, giftWindow, giftAudience, nightsWord, myIdentityTags,
  requestGiftedStay, listStayRequests, myPendingGift, type StayRequestRow,
} from '../lib/giftStayApi';
import './StayDates.css';

const short = (iso: string) => localDate(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const span = (a: string, b: string) => (a === b ? short(a) : `${short(a)} – ${short(b)}`);
const nightsIn = (a: string, b: string) => Math.round((localDate(b).getTime() - localDate(a).getTime()) / 86400000) + 1;

/** DATES THAT ARE REAL (builder shift 2026-12-04, Travel build d — Airbnb's
 *  open-nights-only calendar): a stay linked to a bookable room shows its
 *  calendar with taken nights struck through, and asking for dates goes
 *  through the room's own booking flow (request or instant, the steward's
 *  call). Who holds the taken nights is never shown.
 *
 *  GIFTED NIGHTS (founder 2026-12-05): when the host gives unbooked nights
 *  away (details.gift), a member whose own identities match sees those
 *  nights marked "free for you" and can ask for them — always a request,
 *  the host's yes is the check. Everyone else sees the ordinary listing.
 *  The host sees every waiting ask here, gifted ones labeled. */
export default function StayDates({ resourceId, isHost, postId, details, me, hostName }: {
  resourceId: string; isHost: boolean;
  postId?: string; details?: Record<string, unknown> | null; me?: string | null; hostName?: string | null;
}) {
  const [res, setRes] = useState<ResourceRow | null | undefined>(undefined);
  const [busy, setBusy] = useState<ResourceBusySpan[]>([]);
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<DateRange>({ start: null, end: null });
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');
  const [tags, setTags] = useState<string[] | null>(null);
  const [pending, setPending] = useState<StayRequestRow | null>(null);
  const [queue, setQueue] = useState<StayRequestRow[]>([]);
  const [deciding, setDeciding] = useState<string | null>(null);

  const gift = useMemo(() => readStayGift(details), [details]);

  useEffect(() => {
    let live = true;
    void loadResource(resourceId).then((r) => { if (live) setRes(r); });
    void resourceBusy(resourceId).then((b) => { if (live) setBusy(b); });
    return () => { live = false; };
  }, [resourceId]);

  useEffect(() => {
    if (!gift || !me || isHost || !postId) return;
    let live = true;
    void myIdentityTags(me).then((t) => { if (live) setTags(t); });
    void myPendingGift(postId, me).then((p) => { if (live) setPending(p); });
    return () => { live = false; };
  }, [gift, me, isHost, postId]);

  const loadQueue = useCallback(() => {
    if (!isHost) return;
    void listStayRequests(resourceId).then(setQueue);
  }, [isHost, resourceId]);
  useEffect(() => { loadQueue(); }, [loadQueue]);

  // A bell's "#gifted" lands here with the calendar open.
  useEffect(() => {
    if (window.location.hash === '#gifted') setOpen(true);
  }, []);

  const today = todayISO();
  const blocked = useMemo(() => (iso: string) =>
    iso < today || busy.some((b) => iso >= b.start_date && iso <= b.end_date), [busy, today]);

  const qualifies = !isHost && giftQualifies(gift, tags);
  const win = gift ? giftWindow(gift) : null;
  const marked = useMemo(() => (iso: string) =>
    !!(qualifies && win && iso >= win.from && iso <= win.to && !blocked(iso)), [qualifies, win?.from, win?.to, blocked]);

  if (!res || !res.bookable) return null;

  const end = range.end ?? range.start;
  const giftFit = !!(qualifies && gift && win && range.start && end
    && range.start >= win.from && end <= win.to && nightsIn(range.start, end) <= gift.maxNights);
  const giftWhyNot = qualifies && gift && win && range.start && end && !giftFit
    ? (end > win.to ? `Gifted nights run through ${short(win.to)} — paying guests come first before that.`
      : `This host gives up to ${nightsWord(gift.maxNights)} per stay.`)
    : '';

  const send = async (asGift: boolean) => {
    if (!range.start || !end) return;
    setSending(true); setMsg('');
    try {
      if (asGift && postId) {
        await requestGiftedStay(postId, range.start, end, note);
        setMsg(gift?.instant ? 'Booked — these gifted nights are yours, and they’re on your calendar.' : 'Asked for gifted nights — the host will answer, and you’ll get a bell.');
        if (me) setPending(await myPendingGift(postId, me));
      } else {
        await requestResourceBooking(res.id, range.start, end, note);
        setMsg(res.approval === 'instant' ? 'Booked — it’s on your calendar.' : 'Asked — the host will confirm, and you’ll get a bell.');
      }
      setBusy(await resourceBusy(res.id));
      setRange({ start: null, end: null }); setNote('');
    } catch (e) { setMsg((e as Error).message || 'That didn’t go through — try again.'); }
    finally { setSending(false); }
  };

  const decide = async (id: string, yes: boolean) => {
    setDeciding(id);
    try {
      await decideResourceBooking(id, yes);
      setQueue((q) => q.filter((r) => r.id !== id));
      setBusy(await resourceBusy(res.id));
    } catch (e) { setMsg((e as Error).message || 'That didn’t go through — try again.'); }
    finally { setDeciding(null); }
  };

  const giftLine = gift && (
    <>Gives unbooked nights to <strong>{giftAudience(gift)}</strong> — nights still open {gift.leadDays === 0 ? 'today' : `within ${gift.leadDays} days`}, up to {nightsWord(gift.maxNights)} a stay{gift.instant ? ', booked instantly' : ', each one your yes'}.</>
  );

  return (
    <section className="staydates" id="gifted" aria-label="Open dates">
      <div className="staydates__head">
        <div>
          <h2 className="staydates__title">Open dates</h2>
          <p className="staydates__sub">Booked through {res.name} — taken nights are crossed out.</p>
        </div>
        <button className="btn" onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'See open dates'}</button>
      </div>

      {qualifies && gift && win && (
        <div className="staydates__gift">
          <Icon name="gift" size={18} />
          <div>
            <p className="staydates__gift-title">Free for you</p>
            <p className="staydates__gift-text">
              {hostName ? <span className="nobr">{hostName}</span> : 'The host'} gives unbooked nights to {giftAudience(gift)}.
              Open nights through {short(win.to)} are yours to {gift.instant ? 'book' : 'ask for'}, up to {nightsWord(gift.maxNights)} — they’re marked on the calendar.
            </p>
            {gift.note && <p className="staydates__gift-note">“{gift.note}”</p>}
            {pending && <p className="staydates__gift-pending">You asked for {span(pending.start_date, pending.end_date)} — waiting on the host.</p>}
          </div>
        </div>
      )}

      {isHost && gift && (
        <p className="staydates__note staydates__note--gift"><Icon name="gift" size={14} /><span>{giftLine}</span></p>
      )}

      {open && (
        <div className="staydates__body">
          <DateRangeCalendar value={range} onChange={setRange} blocked={blocked} marked={marked} />
          {qualifies && <p className="staydates__legend"><span className="staydates__dot" aria-hidden /> free for you</p>}
          {isHost ? (
            <p className="staydates__note">This is how guests see your open dates. Requests wait below for your answer.</p>
          ) : (<>
            <input className="prof__input" value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="A line to the host (optional)" />
            <div className="staydates__row">
              {qualifies && (
                <button className="btn btn-primary" disabled={!giftFit || sending || !!pending} onClick={() => void send(true)}>
                  {sending ? 'Sending…' : gift?.instant ? 'Book these gifted nights' : 'Ask for these as gifted nights'}
                </button>
              )}
              <button className={qualifies ? 'btn' : 'btn btn-primary'} disabled={!range.start || sending} onClick={() => void send(false)}>
                {sending ? 'Sending…' : res.approval === 'instant' ? 'Book these dates' : 'Ask for these dates'}
              </button>
              {range.start && end && <span className="staydates__pick">{span(range.start, end)}</span>}
            </div>
            {giftWhyNot && <p className="staydates__note">{giftWhyNot}</p>}
            {pending && qualifies && <p className="staydates__note">One gifted ask at a time — your earlier ask is still waiting.</p>}
          </>)}
          {msg && <p className="staydates__msg">{msg}</p>}
        </div>
      )}

      {isHost && queue.length > 0 && (
        <div className="staydates__queue">
          <p className="staydates__qtitle">Waiting on your answer</p>
          {queue.map((r) => (
            <div key={r.id} className={'staydates__req' + (r.gift_post_id ? ' is-gift' : '')}>
              <p className="staydates__req-who">
                <strong>{r.requester?.full_name ?? 'A member'}</strong> · {span(r.start_date, r.end_date)}
                {r.gift_post_id && <span className="staydates__req-tag"><Icon name="gift" size={12} /> gifted nights</span>}
              </p>
              {r.note && <p className="staydates__req-note">“{r.note}”</p>}
              <div className="staydates__req-actions">
                <button className="btn" disabled={deciding === r.id} onClick={() => void decide(r.id, false)}>Not this time</button>
                <button className="btn btn-primary" disabled={deciding === r.id} onClick={() => void decide(r.id, true)}>Say yes</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
