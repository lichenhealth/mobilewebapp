import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createEvent } from '../lib/calendarApi';
import AddToCal from './AddToCal';
import type { FeedPost } from '../lib/postsApi';

/** THE TRIP ON YOUR CALENDAR (builder shift 2026-12-04, Travel build c — the
 *  Uber/Airbnb "your trip" moment): once a ride or stay's exchange is
 *  accepted, either party can put the trip's dates on their own Lichen
 *  calendar (a private all-day event across the dates — the multi-day top
 *  bar) or an outside one. Nothing is shared with anyone. */
/** THE WORK ON YOUR CALENDAR (builder shift 2026-12-04, Work next step):
 *  `work` mode — a Work post has no structured dates (its "when" is words), so
 *  the person picks the day (and, if they like, a time) themselves. Same
 *  private event, same outside-calendar doors. */
export default function TripToCalendar({ post, me, work = false }: { post: FeedPost; me: string; work?: boolean }) {
  const d = (post.details ?? {}) as Record<string, unknown>;
  const today = new Date().toLocaleDateString('en-CA');
  const [pickDate, setPickDate] = useState(typeof d.availFrom === 'string' ? d.availFrom : today);
  const [pickTime, setPickTime] = useState('');
  const from = work ? (pickDate || null) : typeof d.availFrom === 'string' ? d.availFrom : null;
  const to = work ? from : typeof d.availTo === 'string' && d.availTo >= (from ?? '') ? d.availTo : from;
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [other, setOther] = useState(false);
  const [err, setErr] = useState('');
  if (!work && (!from || !to)) return null;
  const kind = d.travelKind === 'stay' ? 'Stay' : d.travelKind === 'flight' ? 'Flight' : 'Ride';
  const route = [d.routeFrom, d.routeTo].filter((x) => typeof x === 'string' && x).join(' → ');
  const name = post.title?.trim() || (post.body ?? '').slice(0, 50);
  const title = work ? `Work: ${name}` : `${kind}: ${route || name}`;
  const tm = work && /^\d{2}:\d{2}$/.test(pickTime) ? Number(pickTime.slice(0, 2)) * 60 + Number(pickTime.slice(3)) : null;
  const timed = tm !== null;
  const place = typeof d.location === 'string' && !/^https?:/i.test(d.location) ? d.location
    : typeof d.routeFrom === 'string' ? d.routeFrom : '';
  const link = `${window.location.origin}/posts/${post.id}`;

  const add = async () => {
    setBusy(true); setErr('');
    if (!from || !to) { setErr('Pick a day first.'); setBusy(false); return; }
    try {
      await createEvent(me, { ownerProfileId: me, title, description: link, location: place,
        startDate: from, endDate: to, allDay: !timed,
        ...(timed ? { startMin: tm, endMin: Math.min(tm + 60, 1439) } : {}), inviteeIds: [] });
      setAdded(true);
    } catch { setErr('That didn’t save — try again.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="xch__trip">
      {work && !added && (
        <div className="xch__trip-pick">
          <label>Day <input type="date" value={pickDate} onChange={(e) => setPickDate(e.target.value)} /></label>
          <label>Time (optional) <input type="time" value={pickTime} onChange={(e) => setPickTime(e.target.value)} /></label>
        </div>
      )}
      {added ? (
        <p className="xch__trip-done">On your calendar ✓ · <Link className="link-cue" to={`/calendar?d=${from ?? ''}`}>Open it</Link></p>
      ) : (
        <button className="btn" disabled={busy} onClick={() => void add()}>
          {busy ? 'Adding…' : work ? 'Add the work to my calendar' : 'Add the trip to my calendar'}
        </button>
      )}
      <button className="xch__trip-other" onClick={() => setOther((o) => !o)}>
        {other ? 'Hide other calendars' : 'Or an outside calendar ›'}
      </button>
      {other && from && to && (
        <AddToCal file={work ? 'lichen-work.ics' : 'lichen-trip.ics'} ev={{ title, description: link, location: place,
          start_date: from, end_date: to, all_day: !timed, start_min: tm, end_min: tm === null ? null : Math.min(tm + 60, 1439) }} />
      )}
      {err && <p className="xch__msg">{err}</p>}
    </div>
  );
}
