import { useEffect, useMemo, useState } from 'react';
import DateRangeCalendar, { type DateRange } from './DateRangeCalendar';
import { loadResource, resourceBusy, requestResourceBooking, type ResourceRow, type ResourceBusySpan } from '../lib/resourcesApi';
import { todayISO } from '../lib/conciergeApi';
import './StayDates.css';

/** DATES THAT ARE REAL (builder shift 2026-12-04, Travel build d — Airbnb's
 *  open-nights-only calendar): a stay linked to a bookable room shows its
 *  calendar with taken nights struck through, and asking for dates goes
 *  through the room's own booking flow (request or instant, the steward's
 *  call). Who holds the taken nights is never shown. */
export default function StayDates({ resourceId, isHost }: { resourceId: string; isHost: boolean }) {
  const [res, setRes] = useState<ResourceRow | null | undefined>(undefined);
  const [busy, setBusy] = useState<ResourceBusySpan[]>([]);
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<DateRange>({ start: null, end: null });
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let live = true;
    void loadResource(resourceId).then((r) => { if (live) setRes(r); });
    void resourceBusy(resourceId).then((b) => { if (live) setBusy(b); });
    return () => { live = false; };
  }, [resourceId]);

  const today = todayISO();
  const blocked = useMemo(() => (iso: string) =>
    iso < today || busy.some((b) => iso >= b.start_date && iso <= b.end_date), [busy, today]);

  if (!res || !res.bookable) return null;

  const send = async () => {
    if (!range.start) return;
    setSending(true); setMsg('');
    try {
      await requestResourceBooking(res.id, range.start, range.end ?? range.start, note);
      setMsg(res.approval === 'instant' ? 'Booked — it’s on your calendar.' : 'Asked — the host will confirm, and you’ll get a bell.');
      setBusy(await resourceBusy(res.id));
      setRange({ start: null, end: null }); setNote('');
    } catch (e) { setMsg((e as Error).message || 'That didn’t go through — try again.'); }
    finally { setSending(false); }
  };

  return (
    <section className="staydates" aria-label="Open dates">
      <div className="staydates__head">
        <div>
          <h2 className="staydates__title">Open dates</h2>
          <p className="staydates__sub">Booked through {res.name} — taken nights are crossed out.</p>
        </div>
        <button className="btn" onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'See open dates'}</button>
      </div>
      {open && (
        <div className="staydates__body">
          <DateRangeCalendar value={range} onChange={setRange} blocked={blocked} />
          {isHost ? (
            <p className="staydates__note">This is how guests see your open dates. Requests land in your bookable area’s queue.</p>
          ) : (<>
            <input className="prof__input" value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="A line to the host (optional)" />
            <div className="staydates__row">
              <button className="btn btn-primary" disabled={!range.start || sending} onClick={() => void send()}>
                {sending ? 'Sending…' : res.approval === 'instant' ? 'Book these dates' : 'Ask for these dates'}
              </button>
              {range.start && <span className="staydates__pick">{range.start}{range.end && range.end !== range.start ? ` – ${range.end}` : ''}</span>}
            </div>
          </>)}
          {msg && <p className="staydates__msg">{msg}</p>}
        </div>
      )}
    </section>
  );
}
