import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { LichenMark } from '../components/LichenMark';
import AddToCal from '../components/AddToCal';
import DocReader from '../components/office/DocReader';
import { FileMedia, NO_TAKE_NOTE } from '../components/LessonMaterials';
import type { FolderFile } from '../lib/collectionsApi';
import {
  loadCourseByLink, joinCourseAsGuest, loadGuestCourse, acceptGuestCourse, tickGuestLesson, startGuestCheckout,
  openGuestDoc, openGuestFile, claimGuestPayment, saveGuestNote, askGuestPartner, openCourseRoom, type CoursePublic, type GuestCourseInfo, type GuestLesson, type GuestDoc, type GuestFile,
} from '../lib/courseGuestApi';
import { PAY_METHOD_KINDS, payMethodDoor } from '../lib/bookingApi';
import GuestSignIn from '../components/GuestSignIn';
import './GuestEvent.css';
import './GuestCourse.css';

const COURSE_KEY = '_course';
const dollars = (c: number) => '$' + (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2));
const ordinal = (n: number) => (['', '1st', '2nd', '3rd'][n] ?? `${n}th`);
const clock = (t: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(t); if (!m) return t; const h = +m[1]; return `${h % 12 || 12}${m[2] === '00' ? '' : ':' + m[2]}${h < 12 ? 'am' : 'pm'}`; };
const minLabel = (m: number) => (m >= 60 ? `~${Math.round(m / 6) / 10} hr` : `~${m} min`);

function sessionCal(name: string, s: { date: string; time?: string; durationMin?: number; title?: string }) {
  const m = /^(\d{1,2}):(\d{2})/.exec(s.time ?? '');
  const start = m ? +m[1] * 60 + +m[2] : null;
  return {
    title: s.title ? `${name} — ${s.title}` : name,
    start_date: s.date, end_date: s.date, all_day: start == null,
    start_min: start, end_min: start == null ? null : Math.min(1439, start + (s.durationMin ?? 60)),
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

/** Pay the teacher their own way — Venmo, PayPal, Cash App, Zelle or their words. */
function DirectPay({ methods, teacher, price, busy, onSent }: {
  methods: { kind: 'venmo' | 'paypal' | 'cashapp' | 'zelle' | 'other'; value: string }[];
  teacher: string; price: number | null; busy: boolean; onSent: (kind: string, note: string) => void;
}) {
  const [pick, setPick] = useState(methods[0]?.kind ?? '');
  const [note, setNote] = useState('');
  const m = methods.find((x) => x.kind === pick) ?? methods[0];
  const door = m ? payMethodDoor(m) : null;
  return (
    <div className="gcrs__direct">
      <div className="gev__label">Or pay {teacher} directly</div>
      <div className="gcrs__directpills">
        {methods.map((x) => (
          <button key={x.kind} type="button" className={'gcrs__pill' + (x.kind === pick ? ' is-on' : '')} aria-pressed={x.kind === pick}
            onClick={() => setPick(x.kind)}>{PAY_METHOD_KINDS.find((k) => k.kind === x.kind)?.label ?? 'Other'}</button>
        ))}
      </div>
      {m && (
        <p className="gev__muted">
          {m.kind === 'other' ? m.value : <>Send {price ? dollars(price) : 'the price'} to{' '}
            {door?.href ? <a className="gev__joinlink" href={door.href} target="_blank" rel="noopener noreferrer">{m.value}</a> : <b>{m.value}</b>}</>}
          {' '}— then tell {teacher} below. They&rsquo;ll confirm they got it, and you&rsquo;re in.
        </p>
      )}
      <textarea className="gcrs__notebox" rows={2} value={note} maxLength={500} placeholder="Anything they should know (optional) — e.g. the name on your Venmo"
        onChange={(e) => setNote(e.target.value)} />
      <button type="button" className="gev__btn" disabled={busy || !m} onClick={() => m && onSent(m.kind, note)}>
        I&rsquo;ve sent {price ? dollars(price) : 'it'}
      </button>
    </div>
  );
}

/** A private note beside a lesson — saved when you step away from the box. */
function GuestNote({ token, post, initial, label }: { token: string; post: string | null; initial: string; label: string }) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [state, setState] = useState<'' | 'saving' | 'saved' | 'error'>('');
  async function save() {
    if (text.trim() === saved.trim()) return;
    setState('saving');
    try { await saveGuestNote(token, post, text); setSaved(text); setState('saved'); }
    catch { setState('error'); }
  }
  return (
    <div className="gcrs__note">
      <label className="gcrs__notelabel">{label} <span className="gcrs__notehint">only you see these</span></label>
      <textarea className="gcrs__notebox" rows={3} value={text} placeholder="Jot a thought, a question, what to try…"
        onChange={(e) => { setText(e.target.value); setState(''); }} onBlur={() => void save()} />
      {state === 'saving' && <span className="gcrs__notestate">Saving…</span>}
      {state === 'saved' && <span className="gcrs__notestate">Saved ✓</span>}
      {state === 'error' && <span className="gcrs__notestate gcrs__err">Didn’t save — try again.</span>}
    </div>
  );
}

/** The AI Partner for a guest: questions answered from the course itself. */
function GuestPartner({ token, open, teacher }: { token: string; open: boolean; teacher: string }) {
  const [q, setQ] = useState('');
  const [turns, setTurns] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!open) return (
    <section className="gcrs__panel">
      <div className="gev__label">Your AI Partner</div>
      <p className="gev__muted">{teacher} keeps this course out of AI, so your AI Partner doesn&rsquo;t read it.</p>
    </section>
  );
  async function ask() {
    const text = q.trim();
    if (!text || busy) return;
    setBusy(true); setErr('');
    const history = turns.slice(-6);
    setTurns((t) => [...t, { role: 'user', text }]); setQ('');
    try { const a = await askGuestPartner(token, text, history); setTurns((t) => [...t, { role: 'assistant', text: a }]); }
    catch (e) { setErr((e as Error).message); setTurns((t) => t.slice(0, -1)); setQ(text); }
    finally { setBusy(false); }
  }
  return (
    <section className="gcrs__panel">
      <div className="gev__label">Ask your AI Partner</div>
      <p className="gev__muted">It reads this course and answers from it — a step you missed, what a word means, how something applies to you.</p>
      {turns.length > 0 && (
        <div className="gcrs__chat">
          {turns.map((t, i) => <p key={i} className={'gcrs__turn gcrs__turn--' + t.role}>{t.text}</p>)}
          {busy && <p className="gcrs__turn gcrs__turn--assistant gcrs__thinking">Thinking…</p>}
        </div>
      )}
      <div className="gcrs__askrow">
        <textarea className="gcrs__notebox" rows={2} value={q} placeholder="Ask anything about the course…"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(); } }} />
        <button type="button" className="gev__btn" disabled={busy || !q.trim()} onClick={() => void ask()}>Ask</button>
      </div>
      {err && <p className="gev__muted gcrs__err">{err}</p>}
      <p className="gev__muted gcrs__fine">Nothing you ask is kept.</p>
    </section>
  );
}

/** The course's face — cover, title, teacher, facts, description. */
function CourseHead({ c, eyebrow }: { c: CoursePublic | GuestCourseInfo; eyebrow: string }) {
  const facts = [c.level, c.format, c.length].filter(Boolean).join(' · ');
  return (
    <div className="gev__card gcrs__card">
      {c.cover && <div className="gev__hero"><img src={c.cover} alt="" /></div>}
      <div className="gev__card-body">
        <div className="gev__eyebrow">{eyebrow}</div>
        <h1 className="gev__title">{c.name}</h1>
        <p className="gcrs__by">with <span className="nobr">{c.teacher}</span></p>
        {facts && <p className="gcrs__facts">{facts}{c.price_cents ? ` · ${dollars(c.price_cents)}` : c.price_words ? ` · ${c.price_words}` : ' · Free'}</p>}
        {!facts && <p className="gcrs__facts">{c.price_cents ? dollars(c.price_cents) : c.price_words || 'Free'}</p>}
        {c.description && <p className="gev__desc">{c.description}</p>}
      </div>
    </div>
  );
}

/** Lessons in their modules (titles only, or the guest's full lessons). */
function groupLessons<T extends { id: string }>(lessons: T[], modules: { title: string; ids: string[] }[]): { title: string | null; items: T[] }[] {
  if (!modules?.length) return [{ title: null, items: lessons }];
  const byId = new Map(lessons.map((l) => [l.id, l]));
  const used = new Set<string>();
  const groups = modules.map((m) => ({ title: m.title, items: (m.ids ?? []).map((id) => { used.add(id); return byId.get(id); }).filter(Boolean) as T[] }));
  const rest = lessons.filter((l) => !used.has(l.id));
  if (rest.length) groups.push({ title: groups.length ? 'More' : null, items: rest } as { title: string; items: T[] });
  return groups.filter((g) => g.items.length);
}

/** The course's own group chat — open to a guest once they sign in with their guest login. */
function CourseRoom({ collection, teacher, signedIn, hasEmail }: { collection: string; teacher: string; signedIn: boolean; hasEmail: boolean }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const open = async () => {
    setBusy(true); setErr('');
    try { navigate(`/chat/${await openCourseRoom(collection)}`); }
    catch (e) { setErr(e instanceof Error ? e.message : 'The room didn’t open just now — please try again.'); setBusy(false); }
  };
  return (
    <section className="gcrs__panel">
      <div className="gev__label">The course room</div>
      <p className="gev__muted">A group chat with <span className="nobr">{teacher}</span> and everyone taking this course.</p>
      {signedIn
        ? <button type="button" className="gev__btn" disabled={busy} onClick={() => void open()}>{busy ? 'Opening…' : 'Open the course room'}</button>
        : hasEmail
          ? <p className="gev__muted">To talk there, get a guest sign-in — we email you a one-tap link, no password. Use the link at the foot of this page.</p>
          : <p className="gev__muted">The room needs a guest sign-in, which goes to an email. Ask <span className="nobr">{teacher}</span> to add your email to your invitation.</p>}
      {err && <p className="gev__muted gcrs__err">{err}</p>}
    </section>
  );
}

function JoinFoot({ teacher, token }: { teacher: string; token?: string }) {
  return (
    <footer className="gev__join">
      <p>
        Lichen is a community network where people share, learn and take care of each other — <span className="nobr">{teacher}</span> teaches here.
        Membership is an investment in that shared utility, and it&rsquo;s free while Lichen is in alpha.{' '}
        <a className="gev__joinlink" href="/intro">Request to join Lichen</a>
      </p>
      <GuestSignIn kind="course" token={token} />
    </footer>
  );
}

/** /c/join/:link — the course a teacher shared with the open web. */
export function GuestCourseJoin() {
  const { link = '' } = useParams();
  const { user, isGuest: guestAcct } = useAuth();
  const navigate = useNavigate();
  const [c, setC] = useState<CoursePublic | null>(null);
  const [ready, setReady] = useState(false);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => { void loadCourseByLink(link).then((x) => { setC(x); setReady(true); }).catch(() => setReady(true)); }, [link]);
  useEffect(() => { if (c) document.title = `${c.name} · Lichen`; }, [c]);

  if (!ready) return <div className="gev"><p className="gev__muted">Loading…</p></div>;
  if (!c) return (
    <div className="gev">
      <div className="gev__brand"><LichenMark size={40} /><span>Lichen</span></div>
      <p className="gev__muted">This course link isn&rsquo;t open right now — ask the teacher for a new one.</p>
    </div>
  );
  const invitedOnly = c.access === 'invited';
  const ask = c.access === 'ask';
  async function go() {
    if (busy) return;
    setBusy(true); setMsg('');
    try {
      const r = await joinCourseAsGuest(link, name.trim(), contact.trim());
      navigate(`/c/${r.token}${r.member ? '?member=1' : ''}`);
    } catch (e) { setMsg((e as Error).message); setBusy(false); }
  }
  const groups = groupLessons(c.lessons, c.modules);
  const totalMin = Object.values(c.lesson_min ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
  return (
    <div className="gev gcrs">
      <div className="gev__brand"><LichenMark size={40} /><span>Lichen</span></div>
      {user && !guestAcct && <p className="gev__member">You&rsquo;re signed in to Lichen — <button className="gev__joinlink" onClick={() => navigate(`/collections/${c.id}`)}>open this course inside</button> to take it as yourself.</p>}
      <CourseHead c={c} eyebrow="A course on Lichen" />

      <section className="gcrs__panel">
        <div className="gev__label">{invitedOnly ? 'Open your invitation' : ask ? 'Ask to take this course' : 'Take this course'}</div>
        <p className="gev__muted">
          {invitedOnly ? 'Type the email or phone number your invitation went to.'
            : ask ? `${c.teacher} will look at your request. No Lichen account needed.`
            : `No Lichen account needed${c.price_cents ? ` — you pay ${dollars(c.price_cents)} by card on the next step` : ''}.`}
        </p>
        <div className="gev__ask">
          {!invitedOnly && <input className="gev__ask-input" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}
          <input className="gev__ask-input" placeholder="Email or phone" value={contact} onChange={(e) => setContact(e.target.value)}
            autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          <button type="button" className="gev__btn gev__ask-send" disabled={busy || !contact.trim() || (!invitedOnly && !name.trim())} onClick={() => void go()}>
            {invitedOnly ? 'Open my invitation' : ask ? 'Ask to join' : c.price_cents ? `Continue to pay ${dollars(c.price_cents)}` : 'Start the course'}
          </button>
          {msg && <p className="gev__muted gcrs__err">{msg}</p>}
        </div>
      </section>

      {c.lessons.length > 0 && (
        <section className="gcrs__panel">
          <div className="gev__label">What&rsquo;s inside · {c.lessons.length} lesson{c.lessons.length === 1 ? '' : 's'}{totalMin ? ` · ${minLabel(totalMin)}` : ''}</div>
          {groups.map((g, i) => (
            <div key={i} className="gcrs__group">
              {g.title && <div className="gcrs__mod">{g.title}</div>}
              <ol className="gcrs__toc">{g.items.map((l) => <li key={l.id}>{l.title}{c.lesson_min?.[l.id] ? <span className="gcrs__min"> {minLabel(c.lesson_min[l.id])}</span> : null}</li>)}</ol>
            </div>
          ))}
        </section>
      )}
      <JoinFoot teacher={c.teacher} />
    </div>
  );
}

/** /c/:token — a guest learner's own copy of the course. */
export default function GuestCourse() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const { user, isGuest: guestAcct } = useAuth();
  const navigate = useNavigate();
  const [info, setInfo] = useState<GuestCourseInfo | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [doc, setDoc] = useState<GuestDoc | null>(null);
  const [file, setFile] = useState<GuestFile | null>(null);
  const justPaid = params.get('paid') === '1';
  const member = params.get('member') === '1';

  async function reload() {
    try { setInfo(await loadGuestCourse(token)); } catch { setInfo(null); }
    setReady(true);
  }
  useEffect(() => { void reload(); }, [token]);
  useEffect(() => { if (info) document.title = `${info.name} · Lichen`; }, [info?.name]);
  // Back from Stripe: the webhook lands a breath after the redirect.
  useEffect(() => {
    if (!justPaid) return;
    let n = 0;
    const t = window.setInterval(() => {
      n += 1;
      void loadGuestCourse(token).then((i) => { if (i) setInfo(i); if (i?.status === 'enrolled' || i?.pay_pending || n >= 8) window.clearInterval(t); });
    }, 2000);
    return () => window.clearInterval(t);
  }, [justPaid, token]);

  const lessons = useMemo(() => ((info?.lessons ?? []) as GuestLesson[]), [info]);
  const items = info?.items ?? [];
  const matsFor = (key: string) => (info?.materials?.[key] ?? []).map((k) => items.find((x) => x.key === k)).filter(Boolean) as typeof items;
  const named = new Set(Object.values(info?.materials ?? {}).flat());
  const courseMats = [...matsFor(COURSE_KEY), ...items.filter((x) => !named.has(x.key))];

  async function act(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setMsg('');
    try { await fn(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }
  async function openItem(it: { type: 'doc' | 'file'; id: string }) {
    await act(async () => {
      if (it.type === 'doc') setDoc(await openGuestDoc(token, it.id));
      else setFile(await openGuestFile(token, it.id));
    });
  }

  if (!ready) return <div className="gev"><p className="gev__muted">Loading…</p></div>;
  if (!info) return (
    <div className="gev">
      <div className="gev__brand"><LichenMark size={40} /><span>Lichen</span></div>
      <p className="gev__muted">This link isn&rsquo;t valid, or the course has been taken down.</p>
    </div>
  );

  const done = new Set(info.done ?? []);
  const doneCount = lessons.filter((l) => done.has(l.id)).length;
  const allDone = lessons.length > 0 && doneCount === lessons.length;
  const nextLesson = lessons.find((l) => !done.has(l.id)) ?? null;
  const price = info.price_cents;
  const permits = info.permits;
  const upcoming = (info.sessions ?? []).filter((s) => s.date >= new Date().toISOString().slice(0, 10));

  const matRow = (it: (typeof items)[number]) => {
    const credit = info.credits?.[it.key];
    return (
      <li key={it.key} className="gcrs__mat">
        <button type="button" className="gcrs__matbtn" onClick={() => void openItem(it)}>
          <span className="gcrs__matkind">{it.type === 'doc' ? (it.kind === 'sheet' ? 'Sheet' : it.kind === 'slides' ? 'Slides' : 'Doc') : it.kind === 'photo' ? 'Photo' : it.kind === 'video' ? 'Video' : it.kind === 'audio' ? 'Audio' : 'File'}</span>
          <span className="gcrs__mattitle">{it.title || 'Untitled'}</span>
          {credit?.by && !credit.gone && <span className="gcrs__matby">by {credit.by}</span>}
        </button>
      </li>
    );
  };

  return (
    <div className="gev gcrs">
      <div className="gev__brand"><LichenMark size={40} /><span>Lichen</span></div>
      {user && !guestAcct && <p className="gev__member">You&rsquo;re signed in to Lichen — <button className="gev__joinlink" onClick={() => navigate(`/collections/${info.id}`)}>open this course inside</button>.</p>}
      {!user && member && (
        <p className="gev__member">That email already has a Lichen account — <a className="gev__joinlink" href={`/login?next=${encodeURIComponent(`/collections/${info.id}`)}`}>sign in</a> to keep this course with it. Taking it here works too.</p>
      )}
      <CourseHead c={info} eyebrow={info.status === 'enrolled' ? `Hi ${info.guest_name.split(' ')[0]} — you’re in` : 'A course on Lichen'} />

      {!info.published && <section className="gcrs__panel"><p className="gev__muted">The teacher has taken this course back to a draft for now. Your place is kept.</p></section>}

      {info.published && info.status === 'invited' && (
        <section className="gcrs__panel">
          <div className="gev__label">You&rsquo;re invited</div>
          <p className="gev__muted">{info.teacher} would like you to take this course. No Lichen account needed.</p>
          <button type="button" className="gev__btn gev__ask-send" disabled={busy}
            onClick={() => void act(async () => {
              await acceptGuestCourse(token); await reload();
            })}>
            {price ? `Continue — ${dollars(price)}` : 'Start the course'}
          </button>
        </section>
      )}
      {info.status === 'requested' && (
        <section className="gcrs__panel"><p className="gev__muted">You asked to take this course. {info.teacher} will answer here — keep this link, and if you gave an email, you&rsquo;ll hear by email too.</p></section>
      )}
      {info.status === 'declined' && (
        <section className="gcrs__panel"><p className="gev__muted">{info.teacher} isn&rsquo;t able to add you to this course this time. Thank you for asking.</p></section>
      )}
      {info.published && info.status === 'awaiting_payment' && (
        <section className="gcrs__panel">
          <div className="gev__label">{price ? `${dollars(price)} to enroll` : 'Enroll'}</div>
          {info.pay_pending ? (
            info.pay_pending_kind
              ? <p className="gev__muted">You said you paid by {PAY_METHOD_KINDS.find((k) => k.kind === info.pay_pending_kind)?.label ?? 'another way'}. {info.teacher} will confirm it, and this page opens the course then{info.has_email ? ' — you’ll get an email too' : ''}.</p>
              : <p className="gev__muted">Your bank transfer is on its way — it usually clears within a few business days. This page opens the course once it lands.</p>
          ) : (
            <>
              {info.pay_failed && <p className="gev__muted gcrs__err">Your last payment didn&rsquo;t go through, or {info.teacher} didn&rsquo;t see it — you can pay again below.</p>}
              {justPaid && <p className="gev__muted">Checking your payment…</p>}
              <button type="button" className="gev__btn gev__ask-send" disabled={busy}
                onClick={() => void act(async () => { window.location.href = await startGuestCheckout(token); })}>
                Pay {price ? dollars(price) : ''} by card or bank
              </button>
              <p className="gev__muted gcrs__fine">Card and bank payments go through Lichen&rsquo;s Stripe and reach {info.teacher} in full.</p>
              {(info.pay_methods ?? []).length > 0 && (
                <DirectPay methods={info.pay_methods ?? []} teacher={info.teacher} price={price}
                  busy={busy} onSent={(kind, note) => void act(async () => { await claimGuestPayment(token, kind, note); await reload(); })} />
              )}
            </>
          )}
        </section>
      )}

      {msg && <p className="gev__muted gcrs__err">{msg}</p>}

      {info.published && info.status === 'enrolled' && (
        <>
          {allDone ? (
            <section className="gcrs__woven">
              <div className="gev__eyebrow">Woven</div>
              <p className="gcrs__wovtitle">You finished {info.name}.</p>
              <p className="gev__muted">If it meant something to you, the people who made it — and the people learning beside you — are on Lichen. <a className="gev__joinlink" href="/intro">Come see what else we share</a>.</p>
            </section>
          ) : (
            <section className="gcrs__panel">
              <div className="gcrs__progress"><div className="gcrs__bar" style={{ width: `${lessons.length ? (doneCount / lessons.length) * 100 : 0}%` }} /></div>
              <p className="gev__muted">{doneCount} of {lessons.length} lessons{nextLesson ? <> · up next: <button className="gev__joinlink" onClick={() => setOpen(nextLesson.id)}>{nextLesson.title}</button></> : null}</p>
            </section>
          )}

          {upcoming.length > 0 && (
            <section className="gcrs__panel">
              <div className="gev__label">Live sessions</div>
              {upcoming.map((s, i) => (
                <div key={i} className="gcrs__sess">
                  <p className="gcrs__sessline">{new Date(s.date + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}{s.time ? ` · ${clock(s.time)}` : ''}{s.title ? ` · ${s.title}` : ''}</p>
                  <AddToCal ev={sessionCal(info.name, s)} file="lichen-course-session.ics" />
                </div>
              ))}
            </section>
          )}

          <section className="gcrs__panel">
            <div className="gev__label">Lessons</div>
            {groupLessons(lessons, info.modules).map((g, gi) => (
              <div key={gi} className="gcrs__group">
                {g.title && <div className="gcrs__mod">{g.title}</div>}
                <ul className="gcrs__lessons">
                  {g.items.map((l) => {
                    const isOpen = open === l.id;
                    const mats = matsFor(l.id);
                    return (
                      <li key={l.id} className={'gcrs__lesson' + (done.has(l.id) ? ' is-done' : '')}>
                        <div className="gcrs__lrow">
                          <input type="checkbox" className="gcrs__tick" aria-label={`Mark ${l.title} done`} checked={done.has(l.id)}
                            onChange={(e) => { const d = e.target.checked; void act(async () => { const next = await tickGuestLesson(token, l.id, d); setInfo((x) => x ? { ...x, done: next } : x); }); }} />
                          <button type="button" className="gcrs__ltitle" onClick={() => setOpen(isOpen ? null : l.id)} aria-expanded={isOpen}>
                            {l.title}{info.lesson_min?.[l.id] ? <span className="gcrs__min"> {minLabel(info.lesson_min[l.id])}</span> : null}
                          </button>
                        </div>
                        {isOpen && (
                          <div className="gcrs__lbody">
                            {(l.media ?? []).filter((m) => m.type === 'photo' && m.url).map((m) => <img key={m.url} className="gcrs__photo" src={m.url} alt="" />)}
                            {(l.media ?? []).filter((m) => m.type === 'video' && m.url).map((m) => <video key={m.url} className="gcrs__photo" src={m.url} controls playsInline />)}
                            {!l.media?.length && l.image && <img className="gcrs__photo" src={l.image} alt="" />}
                            {l.body && <p className="gev__desc">{l.body}</p>}
                            <GuestNote token={token} post={l.id} initial={info.notes?.[l.id] ?? ''} label="Your notes" />
                            {!done.has(l.id) && (
                              <button type="button" className="gev__btn" disabled={busy}
                                onClick={() => void act(async () => {
                                  const next = await tickGuestLesson(token, l.id, true);
                                  setInfo((x) => x ? { ...x, done: next } : x);
                                  setOpen(lessons.find((x) => !next.includes(x.id))?.id ?? null);
                                })}>Complete and continue</button>
                            )}
                          </div>
                        )}
                        {mats.length > 0 && <ul className="gcrs__mats">{mats.map(matRow)}</ul>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>

          {courseMats.length > 0 && (
            <section className="gcrs__panel">
              <div className="gev__label">Course materials</div>
              <ul className="gcrs__mats">{courseMats.map(matRow)}</ul>
            </section>
          )}

          <section className="gcrs__panel">
            <GuestNote token={token} post={null} initial={info.notes?._course ?? ''} label="Notes on the whole course" />
          </section>

          <GuestPartner token={token} open={info.ai_open !== false} teacher={info.teacher} />

          <CourseRoom collection={info.id} teacher={info.teacher} signedIn={!!user} hasEmail={!!info.has_email} />

          <section className="gcrs__panel gcrs__member">
            <p className="gev__muted">
              {permits?.used ? `This is your ${ordinal(Math.min(permits.used, 9))} of ${permits.of} free courses as a guest — everything here is open to you while you try Lichen. ` : 'Everything here is open to you while you try Lichen. '}
              If you join, this course, your progress and your notes come with you.
            </p>
            <p className="gev__muted gcrs__fine">
              We don&rsquo;t hold onto guest details we no longer need. If you don&rsquo;t open this course for {info.quiet_days ?? 90} days, we&rsquo;ll {info.has_email ? 'email you, then ' : ''}delete your name, contact details, notes and progress two weeks later.
            </p>
          </section>
        </>
      )}

      {doc && (
        <div className="gcrs__viewer" role="dialog" aria-label={doc.title}>
          <div className="gcrs__viewbar"><span>{doc.title}</span><button type="button" className="gcrs__x" aria-label="Close" onClick={() => setDoc(null)}>×</button></div>
          <div className={'gcrs__viewbody' + (doc.downloadable ? '' : ' cdocp--notake')} onContextMenu={doc.downloadable ? undefined : (e) => e.preventDefault()}>
            <DocReader kind={doc.kind}
              html={(doc.data?.html as string | undefined) ?? (doc.body ? doc.body.split('\n').map((l) => `<p>${l.replace(/[<>&]/g, '')}</p>`).join('') : '')}
              sheets={(doc.data?.sheets as never) ?? (doc.data?.cells ? [{ name: 'Sheet1', cells: doc.data.cells } as never] : [])}
              slides={doc.data?.slides as never} theme={doc.data?.theme as string | undefined} imgs={doc.imgs} />
            {!doc.downloadable && <p className="gev__muted gcrs__fine">{NO_TAKE_NOTE}</p>}
          </div>
        </div>
      )}
      {file && (
        <div className="gcrs__viewer" role="dialog" aria-label={file.title}>
          <div className="gcrs__viewbar"><span>{file.title}</span><button type="button" className="gcrs__x" aria-label="Close" onClick={() => setFile(null)}>×</button></div>
          <div className="gcrs__viewbody">
            <FileMedia file={{ type: 'file', id: file.path, title: file.title, kind: file.kind, updated_at: null, path: file.path } as FolderFile} url={file.url} noTake={!file.downloadable} />
            {file.downloadable
              ? <a className="gev__joinlink" href={file.url} target="_blank" rel="noopener noreferrer">Open full page ↗</a>
              : <p className="gev__muted gcrs__fine">{NO_TAKE_NOTE}</p>}
          </div>
        </div>
      )}

      <JoinFoot teacher={info.teacher} token={token} />
    </div>
  );
}
