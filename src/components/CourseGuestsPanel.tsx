import { useCallback, useEffect, useState } from 'react';
import {
  loadCourseLink, setCourseLink, listCourseGuests, inviteCourseGuest, decideCourseGuest, removeCourseGuest,
  mailCourseGuest, courseJoinUrl, guestCourseUrl, courseGuestSmsHref,
  type LinkAccess, type CourseGuestRow,
} from '../lib/courseGuestApi';
import './CourseGuestsPanel.css';

const TIERS: { v: LinkAccess; label: string; hint: string }[] = [
  { v: 'off', label: 'Off', hint: 'Only Lichen members can take this course.' },
  { v: 'anyone', label: 'Anyone with the link', hint: 'They join with a name and an email or phone — and pay first if it’s priced.' },
  { v: 'invited', label: 'Only people I invite', hint: 'The link opens only for the emails and phones you add below.' },
  { v: 'ask', label: 'Anyone can ask', hint: 'They ask with the link; you say yes or not this time.' },
];
const STATUS: Record<CourseGuestRow['status'], string> = {
  invited: 'invited · hasn’t started', requested: 'asking to join', awaiting_payment: 'waiting to pay', enrolled: 'taking it', declined: 'not this time',
};

/** Manage view → "People outside Lichen" (founder 2026-12-04/05: off-Lichen
 *  learners, free or paid). One shared course link with its tier, a box to
 *  invite by email or phone, and everyone who's come in that way. */
export default function CourseGuestsPanel({ collectionId, courseName, teacher, published, lessonCount, onCount }: {
  collectionId: string; courseName: string; teacher: string; published: boolean; lessonCount: number;
  onCount?: (waiting: number, total: number) => void;
}) {
  const [link, setLink] = useState<{ token: string; access: LinkAccess } | null>(null);
  const [guests, setGuests] = useState<CourseGuestRow[]>([]);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [l, g] = await Promise.all([loadCourseLink(collectionId), listCourseGuests(collectionId)]);
    setLink(l); setGuests(g);
    onCount?.(g.filter((x) => x.status === 'requested').length, g.length);
  }, [collectionId, onCount]);
  useEffect(() => { void reload(); }, [reload]);

  async function act(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setMsg('');
    try { await fn(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }
  async function copy(text: string, key: string) {
    try { await navigator.clipboard.writeText(text); setCopied(key); window.setTimeout(() => setCopied(null), 2200); }
    catch { window.prompt('Copy this link', text); }
  }
  const access = link?.access ?? 'off';
  const url = link && access !== 'off' ? courseJoinUrl(link.token) : null;

  return (
    <div className="cgst">
      {!published && <p className="colp__addhint">Publish the course first — guests can only open a published course.</p>}
      <span className="colp__charge-label">Who the course link lets in</span>
      <div className="cgst__tiers" role="radiogroup">
        {TIERS.map((t) => (
          <label key={t.v} className={'cgst__tier' + (access === t.v ? ' is-on' : '')}>
            <input type="radio" name={`cgst-${collectionId}`} checked={access === t.v}
              onChange={() => void act(async () => { await setCourseLink(collectionId, t.v); await reload(); })} />
            <span><b>{t.label}</b><span className="cgst__hint">{t.hint}</span></span>
          </label>
        ))}
      </div>
      {url && (
        <div className="cgst__link">
          <code className="cgst__url">{url}</code>
          <span className="cgst__linkbtns">
            <button type="button" className="btn" onClick={() => void copy(url, 'link')}>{copied === 'link' ? 'Copied ✓' : 'Copy link'}</button>
            {'share' in navigator && <button type="button" className="btn" onClick={() => void navigator.share({ title: courseName, url }).catch(() => undefined)}>Send it…</button>}
            <button type="button" className="cgst__quiet" disabled={busy}
              onClick={() => void act(async () => { await setCourseLink(collectionId, access, true); await reload(); })}>New link</button>
          </span>
        </div>
      )}

      <span className="colp__charge-label cgst__gap">Invite someone</span>
      <div className="cgst__invite">
        <input className="prof__input" placeholder="Their name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="prof__input" placeholder="Email or phone" value={contact} onChange={(e) => setContact(e.target.value)}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <button type="button" className="btn btn-primary" disabled={busy || !contact.trim()}
          onClick={() => void act(async () => {
            const row = await inviteCourseGuest(collectionId, name, contact);
            setName(''); setContact('');
            await reload();
            setMsg(row?.email ? `Emailed ${row.name} their invitation ✓` : row?.phone ? `Added ${row.name} — tap Text › below to send it from your phone.` : '');
          })}>Invite</button>
      </div>
      <p className="colp__addhint">An email gets the invitation from Lichen with your name on it; a phone number gets a text you send from your own phone.</p>
      {msg && <p className="colp__addhint cgst__msg">{msg}</p>}

      {guests.length > 0 && (
        <ul className="cgst__list">
          {guests.map((g) => (
            <li key={g.id} className={'cgst__row cgst__row--' + g.status}>
              <div className="cgst__who">
                <span className="cgst__name">{g.name}</span>
                <span className="cgst__meta">
                  {g.email ?? g.phone} · {STATUS[g.status]}
                  {g.status === 'enrolled' && lessonCount > 0 ? ` · ${g.done.length} of ${lessonCount} lessons` : ''}
                </span>
              </div>
              <div className="cgst__acts">
                {g.status === 'requested' && <>
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void act(async () => { await decideCourseGuest(g.id, true); await reload(); })}>Yes</button>
                  <button type="button" className="cgst__quiet" disabled={busy} onClick={() => void act(async () => { await decideCourseGuest(g.id, false); await reload(); })}>Not this time</button>
                </>}
                {g.phone && g.status !== 'declined' && <a className="cgst__quiet" href={courseGuestSmsHref(g.phone, courseName, g.token, teacher)}>Text ›</a>}
                {g.email && g.status === 'invited' && (
                  <button type="button" className="cgst__quiet" disabled={busy} onClick={() => void act(async () => { await mailCourseGuest(g.id, 'invite'); setMsg(`Sent ${g.name} the invitation again ✓`); })}>Email again</button>
                )}
                <button type="button" className="cgst__quiet" onClick={() => void copy(guestCourseUrl(g.token), g.id)}>{copied === g.id ? 'Copied ✓' : 'Their link'}</button>
                <button type="button" className="cgst__quiet cgst__remove" disabled={busy}
                  onClick={() => { if (window.confirm(`Take ${g.name} out of this course? Their link stops working.`)) void act(async () => { await removeCourseGuest(g.id); await reload(); }); }}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="colp__addhint">Guests get the whole course — lessons, materials, the schedule, private notes and their AI Partner — and can pay by card, bank or any way you list under Cost &amp; access. Each person gets three free courses as a guest, then an invitation to join Lichen; if they join, their course comes with them, and if they go quiet, their guest details are deleted.</p>
    </div>
  );
}
