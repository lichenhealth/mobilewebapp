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
export default function TripToCalendar({ post, me }: { post: FeedPost; me: string }) {
  const d = (post.details ?? {}) as Record<string, unknown>;
  const from = typeof d.availFrom === 'string' ? d.availFrom : null;
  const to = typeof d.availTo === 'string' && d.availTo >= (from ?? '') ? d.availTo : from;
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [other, setOther] = useState(false);
  const [err, setErr] = useState('');
  if (!from || !to) return null;
  const kind = d.travelKind === 'stay' ? 'Stay' : d.travelKind === 'flight' ? 'Flight' : 'Ride';
  const route = [d.routeFrom, d.routeTo].filter((x) => typeof x === 'string' && x).join(' → ');
  const title = `${kind}: ${route || post.title?.trim() || (post.body ?? '').slice(0, 50)}`;
  const place = typeof d.location === 'string' && !/^https?:/i.test(d.location) ? d.location
    : typeof d.routeFrom === 'string' ? d.routeFrom : '';
  const link = `${window.location.origin}/posts/${post.id}`;

  const add = async () => {
    setBusy(true); setErr('');
    try {
      await createEvent(me, { ownerProfileId: me, title, description: link, location: place,
        startDate: from, endDate: to, allDay: true, inviteeIds: [] });
      setAdded(true);
    } catch { setErr('That didn’t save — try again.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="xch__trip">
      {added ? (
        <p className="xch__trip-done">On your calendar ✓ · <Link className="link-cue" to={`/calendar?d=${from}`}>Open it</Link></p>
      ) : (
        <button className="btn" disabled={busy} onClick={() => void add()}>
          {busy ? 'Adding…' : 'Add the trip to my calendar'}
        </button>
      )}
      <button className="xch__trip-other" onClick={() => setOther((o) => !o)}>
        {other ? 'Hide other calendars' : 'Or an outside calendar ›'}
      </button>
      {other && (
        <AddToCal file="lichen-trip.ics" ev={{ title, description: link, location: place,
          start_date: from, end_date: to, all_day: true, start_min: null, end_min: null }} />
      )}
      {err && <p className="xch__msg">{err}</p>}
    </div>
  );
}
