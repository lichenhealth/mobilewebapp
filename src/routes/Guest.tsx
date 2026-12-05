import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { LichenMark } from '../components/LichenMark';
import './GuestEvent.css';
import './Guest.css';

// A signed-in GUEST's home (founder 2026-12-05): everything they've joined as
// a guest — course passes, invitations, bookings, purchases — and the door to
// join Lichen, which turns this same sign-in into a membership.
type Item = { title: string; status?: string; date?: string; link: string };
type Trials = { courses: Item[]; events: Item[]; bookings: Item[]; purchases: Item[] };

const fmt = (d?: string) => (d ? new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');

export default function GuestHome() {
  const { user, isGuest } = useAuth();
  const [t, setT] = useState<Trials | null>(null);
  const [story, setStory] = useState('');
  const [asked, setAsked] = useState<'' | 'busy' | 'done' | 'err'>('');
  useEffect(() => {
    if (!user) return;
    void supabase.rpc('my_guest_trials').then(({ data }) => setT((data ?? { courses: [], events: [], bookings: [], purchases: [] }) as Trials));
  }, [user]);
  if (!user) {
    return (
      <div className="gev guesth">
        <div className="gev__brand"><LichenMark size={40} /><span>Lichen</span></div>
        <h1 className="gev__title">Your guest sign-in</h1>
        <p className="gev__sub">This link has expired or was already used. Open any of your guest links and tap “Get one sign-in” again, or <Link className="gev__joinlink" to="/login">sign in</Link>.</p>
      </div>
    );
  }
  if (!isGuest) {
    return (
      <div className="gev guesth">
        <div className="gev__brand"><LichenMark size={40} /><span>Lichen</span></div>
        <h1 className="gev__title">You’re a member</h1>
        <p className="gev__sub"><Link className="gev__joinlink" to="/home">Go to your Lichen</Link></p>
      </div>
    );
  }
  const name = (user.user_metadata?.full_name as string | undefined)?.split(/\s+/)[0] ?? '';
  const sec = (label: string, items: Item[] | undefined, show: (i: Item) => string) =>
    items && items.length > 0 ? (
      <section className="guesth__sec">
        <h2 className="guesth__h">{label}</h2>
        <ul className="guesth__list">
          {items.map((i) => (
            <li key={i.link}><Link className="guesth__row" to={i.link}><span className="guesth__title">{i.title}</span><span className="guesth__meta">{show(i)}</span></Link></li>
          ))}
        </ul>
      </section>
    ) : null;
  const empty = t && !t.courses.length && !t.events.length && !t.bookings.length && !t.purchases.length;
  const ask = async () => {
    setAsked('busy');
    const { error } = await supabase.functions.invoke('join-request', { body: { name: user.user_metadata?.full_name ?? '', email: user.email ?? '', story: story.trim() || 'Asked from my guest sign-in.' } });
    setAsked(error ? 'err' : 'done');
  };
  return (
    <div className="gev guesth">
      <div className="gev__brand"><LichenMark size={40} /><span>Lichen</span></div>
      <h1 className="gev__title">{name ? `Welcome, ${name}` : 'Welcome'}</h1>
      <p className="gev__sub">You’re signed in as a guest. Here’s everything you’ve joined.</p>
      {t === null ? <p className="gev__sub">Loading…</p> : empty ? <p className="gev__sub">Nothing here yet.</p> : null}
      {sec('Courses', t?.courses, (i) => (i.status === 'enrolled' ? 'Taking it' : i.status === 'awaiting_payment' ? 'Waiting on payment' : i.status === 'requested' ? 'Asked to join' : i.status ?? ''))}
      {sec('Events', t?.events, (i) => [fmt(i.date), i.status === 'going' ? 'Going' : i.status === 'tentative' ? 'Maybe' : i.status === 'declined' ? 'Can’t go' : i.status === 'requested' ? 'Asked to come' : 'Invited'].filter(Boolean).join(' · '))}
      {sec('Bookings', t?.bookings, (i) => [fmt(i.date), i.status === 'confirmed' ? 'Confirmed' : i.status === 'pending' ? 'Waiting for a yes' : i.status ?? ''].filter(Boolean).join(' · '))}
      {sec('Purchases', t?.purchases, () => 'Open')}
      <section className="guesth__join">
        <h2 className="guesth__h">Join the collaborative</h2>
        <p>Lichen is a shared utility for care and exchange, built by the people who use it. Membership opens every corner of it — your own page, groups, messages, your AI Partner — and this sign-in becomes your membership.</p>
        {asked === 'done' ? <p><b>Thank you — your request is in.</b> When it’s answered, you’ll get an invitation by email.</p> : (
          <>
            <textarea className="guesth__story" rows={3} placeholder="What draws you to Lichen? (optional)" value={story} onChange={(e) => setStory(e.target.value)} />
            <button type="button" className="btn btn-primary" disabled={asked === 'busy'} onClick={() => void ask()}>{asked === 'busy' ? 'Sending…' : 'Ask to join Lichen'}</button>
            {asked === 'err' && <p className="gev__sub">That didn’t go through — please try again.</p>}
          </>
        )}
      </section>
      <p className="guesth__foot">
        <button type="button" className="gev__joinlink gev__linkbtn" onClick={() => void supabase.auth.signOut().then(() => window.location.assign('/'))}>Sign out</button>
        {' · '}Guest sign-ins that go quiet are deleted, along with what they hold.
      </p>
    </div>
  );
}
