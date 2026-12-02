import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { loadClinicalHomes, type ClinicalHome } from '../lib/clinicalHomeApi';
import type { ChangeEvent } from 'react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon, IconName } from '../components/Icon';
import HexagonRadar from '../components/HexagonRadar';
import { getFinancialPosition, saveFinancialPosition, requestFinancialCoordinator, INCOME_BANDS, SUBSIDY_NEEDS, MEANS_FIELDS, bandLabel, type FinancialPosition, type SubsidyNeed, type MeansField } from '../lib/meansApi';
import ChatConversation from '../components/ChatConversation';
import CarePostCard from '../components/CarePostCard';
import { possessive } from '../lib/names';
import { supabase } from '../lib/supabase';
import {
  loadConciergeAccess, ensureDirectChat, monogramFor, colorFor, uploadChatMedia, formatRelative,
  loadUnreadCounts, loadChatList, searchMessages, messagePreview,
  type MediaType, type Attachment, type ChatVM, type MessageRow, type MessageHit,
} from '../lib/chatApi';
import {
  loadCarePosts, loadCarePost, computeWowLenses, type WowLens, wowAxes, wowScoreBand, signCareMedia, deleteCarePost,
  createCarePost, DIMENSION_META,
  getCareSettings, setWowWindowAuto, tuneWowWindow, WOW_WINDOW_DEFAULT, type CareSettings,
  WOW_DIMENSIONS, mondayOfWeek, todayISO, weekDays, formatWeekRange, prettyWeekRange, localDate, toISO,
  loadOnCallRoster, onCallNow, nextOnCall, nextOnCallLabel,
  type CarePostRow, type Dimension, type OnCallCaregiver,
} from '../lib/conciergeApi';
import { minToLabel } from '../lib/calendarApi';
import {
  loadCareLinks, approveCare, removeCare, cancelCareInvite,
  copyCareInvite, sendCareInviteEmail, prepareCareText, remindCareRequest, remindedRecently,
  type CareLink, type CareInvite,
} from '../lib/careTeamApi';
import CareAddBox from '../components/CareAddBox';
import AssistantDoor from '../components/AssistantDoor';
import { occursOn } from '../lib/recurrence';

// The plan's hour grids (founder 2026-09-24): the waking band the Day and
// Week views draw — a timed entry outside it (rare) rides the all-day zone.
const KOC_BAND_START = 6;   // 6am
const KOC_BAND_END = 22;    // up to 10pm
const KOC_HOUR_H = 44;      // px per hour in the week columns
import { useAuth } from '../auth/AuthProvider';
import { useActing } from '../acting/ActingProvider';
import { useTopIdentityFor } from '../lib/topIdentity';
import { loadStewardOf, type StewardFace } from '../lib/stewardshipApi';
import { careConsent } from '../lib/assistantConsentApi';
import './Concierge.css';

type ConciergeTab = 'wow' | 'koc' | 'chat' | 'urgent' | 'team';

/** Urgent Care: who on the subject's care team is on call RIGHT NOW
 *  (availability_windows kind='on_call' via the on_call_roster RPC), with real
 *  Call (tel:) and Text (DM) actions. The rest of the team lists as backups
 *  with their next on-call times. Windows are viewer-local, like the calendar. */
function UrgentCare({ subjectId, me }: { subjectId: string; me: string }) {
  const navigate = useNavigate();
  const [roster, setRoster] = useState<OnCallCaregiver[]>([]);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [errNote, setErrNote] = useState('');
  // Re-render each minute so the card flips when a shift starts or ends.
  const [, setTick] = useState(0);
  // Media context — uploads go straight into the DM with the on-call caregiver
  // (the chat is found-or-created on first attach), so Send just references them.
  const [pending, setPending] = useState<{ type: MediaType; path: string; localUrl: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const dmRef = useRef<{ otherId: string; chatId: string } | null>(null);

  useEffect(() => {
    if (!subjectId) return;              // auth still resolving
    let cancelled = false;
    setReady(false);
    loadOnCallRoster(subjectId).then((r) => {
      if (!cancelled) { setRoster(r); setReady(true); }
    });
    return () => { cancelled = true; };
  }, [subjectId]);

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  const today = todayISO();
  const nowD = new Date();
  const nowMin = nowD.getHours() * 60 + nowD.getMinutes();

  const active = roster
    .map((c) => ({ c, win: onCallNow(c.windows, today, nowMin)! }))
    .filter((x) => x.win)
    .sort((a, b) => b.win.end_min - a.win.end_min || a.c.name.localeCompare(b.c.name));
  const primary = active[0];
  const backups: { c: OnCallCaregiver; label: string }[] = [
    ...active.slice(1).map(({ c, win }) => ({ c, label: `On call until ${minToLabel(win.end_min)}` })),
    ...roster
      .filter((c) => !active.some((a) => a.c.id === c.id))
      .map((c) => ({ c, next: nextOnCall(c.windows, today, nowMin) }))
      .sort((a, b) => {
        if (!a.next) return b.next ? 1 : a.c.name.localeCompare(b.c.name);
        if (!b.next) return -1;
        return a.next.iso.localeCompare(b.next.iso) || a.next.startMin - b.next.startMin;
      })
      .map(({ c, next }) => ({ c, label: nextOnCallLabel(next) })),
  ];
  const firstName = (c: OnCallCaregiver) => c.name.split(' ')[0];

  async function ensureDM(otherId: string): Promise<string> {
    if (dmRef.current?.otherId === otherId) return dmRef.current.chatId;
    const chatId = await ensureDirectChat(otherId);
    dmRef.current = { otherId, chatId };
    return chatId;
  }

  async function openDM(caregiverId: string, body?: string, attachments?: Attachment[]) {
    if (sending) return;
    setSending(true);
    try {
      const chatId = await ensureDM(caregiverId);
      const text = body?.trim();
      if (text || attachments?.length) {
        const { error } = await supabase
          .from('chat_messages')
          .insert({
            chat_id: chatId, sender_id: me, body: text || null,
            attachments: attachments?.length ? attachments : null,
          });
        if (error) throw error;
      }
      navigate(`/chat/${chatId}`);
    } catch {
      setErrNote('Could not open the chat. Please try again.');
      setTimeout(() => setErrNote(''), 3000);
      setSending(false);
    }
  }

  async function addPending(file: Blob, ext: string, type: MediaType) {
    if (!primary) return;
    setUploading(true);
    try {
      const chatId = await ensureDM(primary.c.id);
      const path = await uploadChatMedia(chatId, file, ext);
      setPending((p) => [...p, { type, path, localUrl: URL.createObjectURL(file) }]);
    } catch {
      setErrNote('Could not attach that. Please try again.');
      setTimeout(() => setErrNote(''), 3000);
    }
    setUploading(false);
  }

  function onFile(e: ChangeEvent<HTMLInputElement>, type: MediaType) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ext = file.name.split('.').pop() || (type === 'photo' ? 'jpg' : 'mp4');
    addPending(file, ext, type);
  }

  async function toggleRecord() {
    if (recording) {
      recRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => { if (ev.data.size) chunksRef.current.push(ev.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        addPending(new Blob(chunksRef.current, { type: 'audio/webm' }), 'webm', 'audio');
      };
      rec.start();
      recRef.current = rec;
      setRecording(true);
    } catch {
      setErrNote('Microphone unavailable.');
      setTimeout(() => setErrNote(''), 3000);
    }
  }

  const avatar = (c: OnCallCaregiver, small?: boolean) => (
    <div
      className={'urgent__avatar' + (small ? ' urgent__avatar--sm' : '')}
      style={c.avatarUrl ? undefined : { background: colorFor(c.id) }}
    >
      {c.avatarUrl ? <img src={c.avatarUrl} alt="" /> : monogramFor(c.name)}
    </div>
  );

  if (!ready) {
    return <div className="urgent"><p className="conc__care-hint">Loading…</p></div>;
  }

  if (roster.length === 0) {
    return (
      <div className="urgent">
        <ConciergeEmpty
          icon="shield-user"
          title="No care team yet"
          sub="Urgent care connects you with your own caregivers when they're on call. Build your care team in the Care Team tab."
          action={subjectId === me ? { label: 'Go to Care Team', onClick: () => navigate('/concierge/team') } : undefined}
        />
        <aside className="urgent__emergency">
          <Icon name="info" size={14} />
          <p>
            <strong>If this is a life-threatening emergency,</strong> call <a href="tel:911">911</a> immediately. Lichen urgent care is not a substitute for emergency services.
          </p>
        </aside>
      </div>
    );
  }

  return (
    <div className="urgent">
      <header className="urgent__head">
        <p className="urgent__eyebrow">Get help now</p>
        <h2 className="urgent__title">
          Reach the caregiver <span className="display-italic">on call.</span>
        </h2>
        <p className="urgent__sub">
          For non-life-threatening urgent care from your own care team.
        </p>
      </header>

      {primary ? (
        <article className="urgent__oncall">
          <div className="urgent__priority-badge">
            <Icon name="shield-user" size={11} />
            <span>On your care team</span>
          </div>
          <header className="urgent__oncall-head">
            {avatar(primary.c)}
            <div className="urgent__oncall-id">
              <h3 className="urgent__oncall-name">{primary.c.name}</h3>
              <p className="urgent__oncall-role">{primary.c.headline ?? 'Care team'}</p>
            </div>
            <div className="urgent__status">
              <span className="urgent__status-dot" />
              <span>On call</span>
            </div>
          </header>
          <p className="urgent__oncall-blurb">
            On call until {minToLabel(primary.win.end_min)}.
          </p>

          {/* Primary actions: Call + Text open the phone's own dialer/SMS app
              (prefilled with the typed context); in-app delivery is the Send
              button below. */}
          <div className="urgent__actions">
            {primary.c.phone && (
              <a className="urgent__call" href={`tel:${primary.c.phone}`}>
                <Icon name="phone" size={16} />
                <span>Call {firstName(primary.c)}</span>
              </a>
            )}
            {primary.c.phone ? (
              <a
                className="urgent__text-btn"
                href={`sms:${primary.c.phone}?&body=${encodeURIComponent(message.trim())}`}
              >
                <Icon name="message" size={16} />
                <span>Text</span>
              </a>
            ) : (
              <a
                href="#urgent-text"
                className="urgent__text-btn"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById('urgent-text')?.focus();
                }}
              >
                <Icon name="message" size={16} />
                <span>Message</span>
              </a>
            )}
          </div>
        </article>
      ) : (
        <article className="urgent__oncall urgent__oncall--none">
          <header className="urgent__oncall-head">
            <div className="urgent__avatar" style={{ background: 'var(--bone-edge)' }}>
              <Icon name="phone" size={18} />
            </div>
            <div className="urgent__oncall-id">
              <h3 className="urgent__oncall-name">No one is on call right now</h3>
              <p className="urgent__oncall-role">Your care team's next times are below</p>
            </div>
            <div className="urgent__status urgent__status--off">
              <span className="urgent__status-dot" />
              <span>Off call</span>
            </div>
          </header>
        </article>
      )}

      {/* Context message → first DM message to the on-call caregiver */}
      {primary && (
        <section className="urgent__context">
          <h3 className="urgent__h3">What&rsquo;s going on?</h3>
          <textarea
            id="urgent-text"
            className="urgent__textarea"
            placeholder="Describe what you&rsquo;re experiencing. Symptoms, timing, anything that might help them help you faster."
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={4}
          />

          {/* Attached media chips */}
          {(pending.length > 0 || uploading) && (
            <ul className="urgent__attachments">
              {pending.map((p, i) => (
                <li key={i} className="urgent__chip">
                  <Icon name={p.type === 'photo' ? 'image' : p.type === 'video' ? 'video' : 'mic'} size={12} />
                  <span>{p.type === 'photo' ? 'Photo' : p.type === 'video' ? 'Video' : 'Voice note'}</span>
                  <button
                    className="urgent__chip-x"
                    onClick={() => setPending((cur) => cur.filter((_, idx) => idx !== i))}
                    aria-label="Remove attachment"
                  >
                    <Icon name="close" size={10} />
                  </button>
                </li>
              ))}
              {uploading && <li className="urgent__chip">Uploading…</li>}
            </ul>
          )}

          {/* Attachment row */}
          <div className="urgent__attach-row">
            <p className="urgent__attach-label">Add context</p>
            <div className="urgent__attach-buttons">
              <button className="urgent__attach-btn" onClick={() => photoRef.current?.click()}>
                <Icon name="image" size={16} />
                <span>Photo</span>
              </button>
              <button className="urgent__attach-btn" onClick={() => videoRef.current?.click()}>
                <Icon name="video" size={16} />
                <span>Video</span>
              </button>
              <button
                className={'urgent__attach-btn' + (recording ? ' is-recording' : '')}
                onClick={toggleRecord}
              >
                <Icon name="mic" size={16} />
                <span>{recording ? 'Stop' : 'Voice'}</span>
              </button>
            </div>
          </div>
          <input ref={photoRef} type="file" accept="image/*,.heic,.heif" hidden onChange={(e) => onFile(e, 'photo')} />
          <input ref={videoRef} type="file" accept="video/*" hidden onChange={(e) => onFile(e, 'video')} />

          <button
            className="urgent__send"
            onClick={() => openDM(primary.c.id, message, pending.map((p) => ({ type: p.type, url: p.path })))}
            disabled={sending || uploading || recording || (!message.trim() && pending.length === 0)}
          >
            <Icon name="send" size={14} />
            <span>{sending ? 'Opening chat…' : `Send to ${firstName(primary.c)}`}</span>
          </button>
        </section>
      )}

      {/* The rest of the team, soonest on-call first */}
      {backups.length > 0 && (
        <section className="urgent__backup">
          <h3 className="urgent__h3">{primary ? 'If they don’t pick up' : 'Your care team'}</h3>
          <p className="urgent__sub urgent__sub--tight">
            {primary ? 'The rest of your care team.' : 'Tap anyone to message them.'}
          </p>
          <ul className="urgent__backup-list">
            {backups.map(({ c, label }) => (
              <li key={c.id}>
                <button className="urgent__backup-item" onClick={() => openDM(c.id)} disabled={sending}>
                  {avatar(c, true)}
                  <div className="urgent__backup-body">
                    <div className="urgent__backup-row">
                      <span className="urgent__backup-name">{c.name}</span>
                      <span className="urgent__backup-rt">{label}</span>
                    </div>
                    <span className="urgent__backup-role">{c.headline ?? 'Care team'}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Emergency disclaimer */}
      <aside className="urgent__emergency">
        <Icon name="info" size={14} />
        <p>
          <strong>If this is a life-threatening emergency,</strong> call <a href="tel:911">911</a> immediately. Lichen urgent care is not a substitute for emergency services.
        </p>
      </aside>

      {errNote && <div className="mkt__toast">{errNote}</div>}
    </div>
  );
}

/** The Economic aspect of the Web of Wellbeing (founder 2026-07-27): the
 *  member's honest financial picture. Owner edits; the active care team reads
 *  (RLS enforces it). Never a score, never counted, never compared — it
 *  informs subsidies and means-aware pricing in the exchange algorithm. */
function MeansCard({ subjectId, me, openSignal, web, standalone }: {
  subjectId: string; me: string; openSignal?: number;
  /** On its own screen (/concierge/financial): no collapsed row, always open. */
  standalone?: boolean;
  /** The self-assessment RIDES ALONG, never gates (founder 2026-08-20): the
   *  answered aspects show back so nothing is retyped, and an unfinished web
   *  invites — with a link — rather than blocking the form. */
  web?: { answered: Dimension[]; latest: Partial<Record<Dimension, { body: string; score: number | null }>> };
}) {
  const own = subjectId === me;
  const [open, setOpen] = useState(!!standalone);
  useEffect(() => { if (openSignal) setOpen(true); }, [openSignal]);
  const [row, setRow] = useState<FinancialPosition | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [band, setBand] = useState<string>('');
  const [household, setHousehold] = useState('');
  const [words, setWords] = useState('');
  const [assets, setAssets] = useState('');
  const [debt, setDebt] = useState('');
  const [income, setIncome] = useState('');
  const [expenses, setExpenses] = useState('');
  const [needs, setNeeds] = useState<SubsidyNeed[]>([]);
  const [obstacles, setObstacles] = useState('');
  const [omit, setOmit] = useState<MeansField[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let live = true;
    void getFinancialPosition(subjectId).then((r) => {
      if (!live) return;
      setRow(r); setLoaded(true);
      if (r) {
        setBand(r.income_band ?? ''); setHousehold(r.household_size?.toString() ?? ''); setWords(r.circumstances ?? '');
        setAssets(r.assets?.toString() ?? ''); setDebt(r.debt?.toString() ?? '');
        setIncome(r.monthly_income?.toString() ?? ''); setExpenses(r.monthly_expenses?.toString() ?? '');
        setNeeds(r.needs ?? []); setObstacles(r.obstacles ?? ''); setOmit(r.ai_omit_fields ?? []);
      }
    });
    return () => { live = false; };
  }, [subjectId]);
  if (!loaded) return null;
  const shared = !!row && !!(row.income_band || row.household_size || row.circumstances
    || row.assets != null || row.debt != null || row.monthly_income != null || row.monthly_expenses != null
    || (row.needs && row.needs.length) || row.obstacles);
  return (
    <div className={'means' + (standalone ? ' means--page' : '')} id="financial">
      {!standalone && (
      <button className="means__row" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name="dollar" size={15} />
        <span className="means__title">Financial health profile</span>
        <span className="means__state">
          {row && row.care_team_visible === false
            ? 'private — only you'
            : shared ? 'shared with your care team' : own ? 'not shared yet' : 'not shared'}
        </span>
        <Icon name="chevron-right" size={13} />
      </button>
      )}
      {open && own && (
        <div className="means__body">
          {/* THE WEB TRAVELS WITH IT, but never bars the door (founder
              2026-08-20, reversing same-day gating): someone in a financial
              hole may need to start HERE — the form always opens, and an
              unfinished web gets a linked invitation instead of a wall. */}
          {web && web.answered.length < WOW_DIMENSIONS.length && (
            <p className="means__hint means__hint--flag">
              <Icon name="health" size={13} />
              <span>
                It is important to look at the causes and solutions to your
                financial needs holistically in order to best support you.
                Please fill out the rest of your{' '}
                <Link className="means__web-link" to="/concierge/intake">Web of Wellbeing</Link>{' '}
                to get started.
              </span>
            </p>
          )}
            <>
              {web && web.answered.length > 0 && (
                <div className="means__web">
                  <p className="means__web-head">Your web, as you told it</p>
                  {WOW_DIMENSIONS.map((d) => {
                    const e = web.latest[d];
                    if (!e) return null;
                    return (
                      <p className="means__web-row" key={d}>
                        <em>{d}</em>
                        {e.score != null && <span className="means__web-score">{e.score}</span>}
                        <span className="means__web-words">{e.body.slice(0, 120)}</span>
                      </p>
                    );
                  })}
                  <p className="means__hint">Pulled in from your self-assessment — nothing to retype.</p>
                </div>
              )}

              <p className="means__hint means__hint--coord">
                <Icon name="user-multiple" size={13} />
                <span>
                  <strong>A financial coordinator joins your care team.</strong> Saving
                  this asks Lichen for someone whose job is exactly this piece —
                  subsidies, money conversations, and the parts money alone
                  doesn&rsquo;t fix. They offer, you approve like any caregiver,
                  and you can remove them any time.
                </span>
              </p>
              <p className="means__hint">
                Only you and your active care team can see this — never a score, never
                public, never shown to admins or other members. Whether your care team
                sees it at all is yours to switch in Profile → Privacy.
              </p>

              <p className="means__section">Where you stand</p>
              <div className="means__grid">
                <span>
                  <label className="means__label">Monthly income</label>
                  <input className="means__input" type="number" min={0} value={income}
                    onChange={(e) => setIncome(e.target.value)} placeholder="$" />
                </span>
                <span>
                  <label className="means__label">Monthly expenses</label>
                  <input className="means__input" type="number" min={0} value={expenses}
                    onChange={(e) => setExpenses(e.target.value)} placeholder="$" />
                </span>
                <span>
                  <label className="means__label">Assets</label>
                  <input className="means__input" type="number" min={0} value={assets}
                    onChange={(e) => setAssets(e.target.value)} placeholder="$" />
                </span>
                <span>
                  <label className="means__label">Debt</label>
                  <input className="means__input" type="number" min={0} value={debt}
                    onChange={(e) => setDebt(e.target.value)} placeholder="$" />
                </span>
              </div>
              <label className="means__label">Household income band</label>
              <select className="means__input" value={band} onChange={(e) => setBand(e.target.value)}>
                <option value="">Prefer not to say</option>
                {INCOME_BANDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
              </select>
              <label className="means__label">People in your household</label>
              <input className="means__input" type="number" min={1} max={20} value={household}
                onChange={(e) => setHousehold(e.target.value)} placeholder="e.g. 3" />

              <p className="means__section">What you need</p>
              <div className="means__needs">
                {SUBSIDY_NEEDS.map((n) => {
                  const on = needs.includes(n.value);
                  return (
                    <label className={'means__need' + (on ? ' is-on' : '')} key={n.value}>
                      <input type="checkbox" checked={on}
                        onChange={() => setNeeds((cur) => on ? cur.filter((x) => x !== n.value) : [...cur, n.value])} />
                      <span><strong>{n.label}</strong><em>{n.hint}</em></span>
                    </label>
                  );
                })}
              </div>

              <label className="means__label">What&rsquo;s in the way?</label>
              <p className="means__hint">
                The part money alone doesn&rsquo;t fix. Lichen can cover paid time
                off and your employer still has to approve the leave; a repair needs
                a landlord&rsquo;s yes. Say it here — that&rsquo;s the work your
                coordinator does with you.
              </p>
              <textarea className="means__input means__words" value={obstacles} onChange={(e) => setObstacles(e.target.value)}
                placeholder="e.g. my job allows unpaid leave but I can't afford to take it, and HR needs 30 days' notice…" />

              <label className="means__label">Anything else (optional)</label>
              <textarea className="means__input means__words" value={words} onChange={(e) => setWords(e.target.value)}
                placeholder="Anything that shapes your financial picture — care costs, seasonal work, supporting family…" />

              {/* WHAT CLAUDE MAY HELP WITH — case by case (founder 2026-08-20:
                  "maybe you don't want your credit score in there, but you do
                  want your monthly expenses, in case Claude can help you
                  streamline your budgeting"). Switching a line off holds it
                  back from every assistant; your care team still sees it. */}
              <p className="means__section">What Claude may help with</p>
              <p className="means__hint">
                This intelligence can be worth a great deal here — the right
                intervention, the right way through a hole. Every line is yours
                to hold back, one at a time. Anything switched off never reaches
                an assistant; your coordinator and care team still see it.
                {' '}Switch AI off for all of Concierge in Profile → Privacy.
              </p>
              <div className="means__omit">
                {MEANS_FIELDS.map((f) => {
                  const held = omit.includes(f.key);
                  return (
                    <button type="button" key={f.key}
                      className={'means__omit-chip' + (held ? ' is-held' : '')}
                      aria-pressed={!held}
                      title={held ? `${f.label} is held back from AI — tap to allow` : `Claude may use ${f.label.toLowerCase()} — tap to hold back`}
                      onClick={() => setOmit((cur) => held ? cur.filter((x) => x !== f.key) : [...cur, f.key])}>
                      {f.label}{held ? ' · held back' : ''}
                    </button>
                  );
                })}
              </div>

              <div className="means__save">
                <button className="btn btn-primary" disabled={saving}
                  onClick={() => {
                    setSaving(true); setMsg('');
                    const num = (v: string) => v.trim() ? Number(v) : null;
                    const firstTime = !shared;
                    void saveFinancialPosition({
                      income_band: (band || null) as FinancialPosition['income_band'],
                      household_size: household ? Number(household) : null,
                      circumstances: words.trim() || null,
                      assets: num(assets), debt: num(debt),
                      monthly_income: num(income), monthly_expenses: num(expenses),
                      needs, obstacles: obstacles.trim() || null, ai_omit_fields: omit,
                    }).then(async () => {
                      if (firstTime) await requestFinancialCoordinator();
                      setMsg(firstTime
                        ? 'Saved — your care team can see it, and Lichen has been asked for a financial coordinator.'
                        : 'Saved — visible to you and your care team.');
                    })
                      .catch((e) => setMsg((e as Error).message))
                      .finally(() => setSaving(false));
                  }}>
                  {saving ? 'Saving…' : 'Save'}
                </button>
                {msg && <span className="means__msg">{msg}</span>}
              </div>
            </>
        </div>
      )}

      {open && !own && (
        <div className="means__body">
          {shared ? (
            <>
              {row?.needs && row.needs.length > 0 && (
                <p className="means__ro"><em>Asking for</em> {row.needs.map((n) => SUBSIDY_NEEDS.find((x) => x.value === n)?.label ?? n).join(', ')}</p>
              )}
              {row?.monthly_income != null && <p className="means__ro"><em>Monthly income</em> ${row.monthly_income}</p>}
              {row?.monthly_expenses != null && <p className="means__ro"><em>Monthly expenses</em> ${row.monthly_expenses}</p>}
              {row?.assets != null && <p className="means__ro"><em>Assets</em> ${row.assets}</p>}
              {row?.debt != null && <p className="means__ro"><em>Debt</em> ${row.debt}</p>}
              {row?.income_band && <p className="means__ro"><em>Household income</em> {bandLabel(row.income_band)}</p>}
              {row?.household_size != null && <p className="means__ro"><em>Household</em> {row.household_size} {row.household_size === 1 ? 'person' : 'people'}</p>}
              {row?.obstacles && <p className="means__ro means__ro-words"><em>In the way</em> {row.obstacles}</p>}
              {row?.circumstances && <p className="means__ro means__ro-words">{row.circumstances}</p>}
            </>
          ) : (
            <p className="means__hint">They haven&rsquo;t shared a financial picture yet.</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Empty-state card for WOW/KOC — doubles as the caregiver's "author the first one" entry. */
/** The Summary view's recent digest (founder 2026-09-21): the most recent
 *  entries inside the score window — up to three — or, when the window is
 *  quiet, the latest older entry carried forward (the same rule the scores
 *  live by). Deterministic on purpose: the board must be instant. */
function wowDigest(posts: CarePostRow[], windowDays: number): CarePostRow[] {
  const cutoff = new Date(Date.now() - windowDays * 86400_000).toISOString();
  const recent = posts.filter((p) => p.created_at >= cutoff).slice(0, 3);
  return recent.length ? recent : posts.slice(0, 1);
}

function ConciergeEmpty({ icon, title, sub, action }: {
  icon: IconName; title: string; sub: string; action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="conc__care-gate">
      <Icon name={icon} size={22} />
      <h3 className="conc__care-gate-title">{title}</h3>
      <p className="conc__care-gate-sub">{sub}</p>
      {action && <button className="btn btn-primary" onClick={action.onClick}>{action.label}</button>}
    </div>
  );
}

/** THE AUDIT IN YOUR OWN WORDS (founder 2026-08-14): your Web of Wellbeing
 *  KICKS OFF with a self-evaluation — all six dimensions, each in your own
 *  words with an optional 0–100 self-score feeding the same radar the care
 *  team's entries feed. Any answered dimension becomes a real WOW post
 *  authored by you; skipped ones simply wait. Economic words live here like
 *  any other dimension — the structured Financial position card stays its
 *  own separate, skippable thing. */
function SelfAudit({ me, onDone, onOpenMeans }: { me: string; onDone: () => void; onOpenMeans: () => void }) {
  const blank = () => Object.fromEntries(
    WOW_DIMENSIONS.map((d) => [d, { text: '', score: null as number | null }]),
  ) as Record<Dimension, { text: string; score: number | null }>;
  const [entries, setEntries] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // A save that fails halfway must not double-post the dimensions that
  // already landed when the member retries.
  const saved = useRef(new Set<Dimension>());
  const touched = WOW_DIMENSIONS.filter((d) => entries[d].text.trim() || entries[d].score != null);
  const set = (d: Dimension, patch: Partial<{ text: string; score: number | null }>) =>
    setEntries((cur) => ({ ...cur, [d]: { ...cur[d], ...patch } }));
  return (
    <section className="selfaudit">
      <h3 className="selfaudit__title">Start with your own words</h3>
      <p className="selfaudit__sub">
        Your Web of Wellbeing begins with how YOU see yourself — six interwoven
        threads weaving the strong yet flexible web of wellbeing surrounding
        your life. Write as much or as little as you like, score any you want on
        the web, and skip what isn&rsquo;t ready. Your care team can read what
        you share here, and their entries will weave in alongside yours.
      </p>
      {/* The guided walk (founder 2026-09-11): one dimension at a time, the
          what's-in-the-way questions, and the money picture — the onboarding
          door for people arriving through Concierge. */}
      <p className="selfaudit__fine">
        Prefer to be walked through it?{' '}
        <Link className="selfaudit__meanslink" to="/concierge/intake">Take the guided intake</Link>
        {' '}— one aspect at a time, about ten minutes.
      </p>
      {WOW_DIMENSIONS.map((d) => (
        <div className="selfaudit__dim" key={d}>
          <div className="selfaudit__dimhead">
            <Icon name={DIMENSION_META[d]} size={16} />
            <span className="selfaudit__dimname">{d}</span>
            {entries[d].score == null ? (
              <button className="selfaudit__scorebtn" onClick={() => set(d, { score: 70 })}>
                Add a score
              </button>
            ) : (
              <span className="selfaudit__scorewrap">
                <input
                  type="range" min={0} max={100} value={entries[d].score ?? 70}
                  onChange={(e) => set(d, { score: Number(e.target.value) })}
                  aria-label={`${d} score`}
                />
                <span className="selfaudit__scoreval">{entries[d].score}</span>
                <button className="selfaudit__scoreclear" onClick={() => set(d, { score: null })} aria-label="Remove score">×</button>
              </span>
            )}
          </div>
          <textarea
            className="selfaudit__words"
            value={entries[d].text}
            onChange={(e) => set(d, { text: e.target.value })}
            placeholder={`In your own words — how is your ${d.toLowerCase()} wellbeing right now?`}
          />
          {/* The door to the structured piece lives IN the bubble it belongs
              to (founder 2026-08-20) — words here are always just yours to
              give; the subsidy ask is a separate, deliberate step. */}
          {d === 'Economic' && (
            <p className="selfaudit__fine">
              In need of subsidies within the network?{' '}
              <button type="button" className="selfaudit__meanslink" onClick={onOpenMeans}>
                Create a financial health profile
              </button>
            </p>
          )}
        </div>
      ))}
      {error && <p className="selfaudit__error">{error}</p>}
      {/* No dead button (founder 2026-08-20: "Answer any aspect to begin
          doesn't go anywhere and is misleading") — the save appears when
          there is something to save. */}
      {touched.length > 0 && (
      <button
        className="btn btn-primary selfaudit__save"
        disabled={saving}
        onClick={() => {
          setSaving(true); setError('');
          void (async () => {
            try {
              for (const d of touched) {
                if (saved.current.has(d)) continue;
                await createCarePost(me, {
                  patientId: me, kind: 'wow', body: entries[d].text.trim(),
                  dimensions: [d], score: entries[d].score ?? undefined,
                  attachments: [], links: [], previews: [],
                });
                saved.current.add(d);
              }
              onDone();
            } catch (e) {
              setError((e as Error)?.message || 'Something went wrong.');
              setSaving(false);
            }
          })();
        }}
      >
        {saving ? 'Weaving it in…' : `Save your evaluation (${touched.length} of 6)`}
      </button>
      )}
    </section>
  );
}

/** Care Team — the directory behind the chat's info circle. On your own
 *  Concierge you manage the team right here (invite by email, approve,
 *  remove); viewing a client's Concierge it stays a read-only roster —
 *  who joins their team is the patient's call. */
function CareTeamDirectory({ subjectId, me, addNonce = 0 }: { subjectId: string; me: string; addNonce?: number }) {
  const [clinHomes, setClinHomes] = useState<Map<string, ClinicalHome>>(new Map());
  const navigate = useNavigate();
  const managing = !!me && subjectId === me;
  // The ADMIN | LICHEN VIEW toggle is RETIRED here (founder 2026-09-26:
  // "get rid of admin view altogether … I want my care team to show
  // pending, regardless"): your own tab always shows the whole truth —
  // active people, pending requests, standing invitations, and the add
  // box. No mode to flip. Client view stays the calm roster.
  const admin = managing;

  // The toolbar's + door (founder 2026-09-15): adding stays ONE flow — the
  // one invite box — so the + just lands focus there rather than growing a
  // second add-UI.
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const wantAddFocus = useRef(false);
  useEffect(() => {
    if (!addNonce || !managing) return;
    wantAddFocus.current = true;
  }, [addNonce, managing]);

  const [roster, setRoster] = useState<OnCallCaregiver[]>([]);
  const [links, setLinks] = useState<CareLink[]>([]);
  const [invites, setInvites] = useState<CareInvite[]>([]);
  // Caregivers who work without an assistant in Concierge — told to the
  // client plainly (founder 2026-08-17: consent is mutual, mutually visible).
  const [noAi, setNoAi] = useState<Set<string>>(new Set());
  const [myName, setMyName] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const [r, care, prof] = await Promise.all([
      loadOnCallRoster(subjectId).catch(() => [] as OnCallCaregiver[]),
      managing ? loadCareLinks().catch(() => ({ links: [], invites: [] })) : Promise.resolve({ links: [], invites: [] }),
      managing ? supabase.from('profiles').select('full_name').eq('id', me).maybeSingle() : Promise.resolve(null),
    ]);
    setRoster(r);
    const myLinks = care.links.filter((l) => l.patient_id === me);
    setLinks(myLinks);
    setInvites(care.invites.filter((i) => i.role === 'caregiver'));
    setMyName((prof?.data as { full_name: string | null } | null)?.full_name ?? '');
    setReady(true);
    if (managing) {
      // Each active caregiver's own concierge-level choice, via the two-party
      // resolver — a caregiver working without AI is worth the client knowing.
      const activeIds = myLinks.filter((l) => l.status === 'active').map((l) => l.caregiver_id);
      const answers = await Promise.all(activeIds.map(async (id) => {
        const cc = await careConsent(me, id).catch(() => null);
        return cc && !cc.caregiverOn ? id : null;
      }));
      setNoAi(new Set(answers.filter((id): id is string => !!id)));
    }
  }, [subjectId, me, managing]);
  useEffect(() => { setReady(false); void load(); }, [load]);

  // Focus lands only once the tab (and its input) actually exists.
  useEffect(() => {
    if (!wantAddFocus.current || !admin || !ready) return;
    wantAddFocus.current = false;
    addInputRef.current?.focus();
    addInputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [admin, ready, addNonce]);

  async function act(fn: () => Promise<void>) {
    setBusy(true); setMsg('');
    try { await fn(); await load(); } catch (e) { setMsg((e as Error)?.message || 'Something went wrong.'); }
    setBusy(false);
  }

  /** A listed phone invite's Text button — re-mints a fresh tokened text
   *  (tokens claim once) without inserting a second invitation row. */
  async function textPhoneInvite(phone: string, copy = false) {
    const t = await prepareCareText('caregiver', phone, myName);
    if (copy) {
      try { await navigator.clipboard.writeText(t.body); setMsg('Copied — paste it into a text to them.'); }
      catch { setMsg('Couldn’t copy automatically.'); }
    } else {
      window.location.href = t.href;
    }
  }

  // Rich roster data (avatar/headline/phone) exists for ACTIVE caregivers;
  // pending links render from the care rows alone.
  const rosterMap = new Map(roster.map((r) => [r.id, r]));
  const active = links.filter((l) => l.status === 'active');
  const pending = links.filter((l) => l.status === 'pending');
  // Client view has no care links — the roster itself is the list.
  const activeRows = managing
    ? active.map((l) => ({ key: l.id, linkId: l.id, personId: l.caregiver_id, name: l.caregiverName, rich: rosterMap.get(l.caregiver_id) }))
    : roster.map((r) => ({ key: r.id, linkId: '', personId: r.id, name: r.name, rich: r as OnCallCaregiver | undefined }));
  const clinKey = activeRows.map((r) => r.personId).join(',');
  useEffect(() => {
    let live = true;
    void loadClinicalHomes(clinKey ? clinKey.split(',') : []).then((m) => { if (live) setClinHomes(m); });
    return () => { live = false; };
  }, [clinKey]);

  return (
    <section className="conc__team">
      <p className="conc__team-lead">
        {managing
          ? 'The people who help care for you. Add them by name — they approve before joining. Not on Lichen yet? You can invite them by email or phone.'
          : 'The people actively caring here. Tap a name for their profile.'}
      </p>
      {!ready && <p className="conc__team-muted">Loading…</p>}

      {ready && activeRows.length === 0 && pending.length === 0 && invites.length === 0 && (
        <p className="conc__team-muted">
          {admin ? 'No one on your care team yet — invite your first caregiver below.'
            : 'No active care team yet.'}
        </p>
      )}

      {ready && activeRows.map((row) => (
        <Fragment key={row.key}>
        <div className="conc__team-row">
          <button className="conc__team-who" onClick={() => navigate(`/members/${row.personId}`)}>
            <span
              className="urgent__avatar urgent__avatar--sm"
              style={row.rich?.avatarUrl ? undefined : { background: colorFor(row.personId) }}
              aria-hidden
            >
              {row.rich?.avatarUrl ? <img src={row.rich.avatarUrl} alt="" /> : monogramFor(row.name)}
            </span>
            <span className="conc__team-text">
              <span className="conc__team-name">{row.name}</span>
              <span className="conc__team-sub">
                Caregiver{row.rich?.headline ? ` · ${row.rich.headline}` : ''}
                {row.rich && row.rich.windows.length > 0 ? ' · takes on-call shifts' : ''}
                {noAi.has(row.personId) ? ' · works without an AI assistant here' : ''}
              </span>
            </span>
          </button>
          <span className="conc__team-actions">
            {row.rich?.phone && <a className="btn conc__team-btn" href={`tel:${row.rich.phone}`}>Call</a>}
            {row.rich?.phone && <a className="btn conc__team-btn" href={`sms:${row.rich.phone}`}>Text</a>}
            {admin && (
              <button className="btn conc__team-btn" disabled={busy}
                onClick={() => { void act(() => removeCare(row.linkId)); }}>Remove</button>
            )}
          </span>
        </div>
        {clinHomes.get(row.personId) && (() => {
          const h = clinHomes.get(row.personId)!;
          return (
            <p className="conc__team-clin">
              For anything clinical, {row.name.split(/\s+/)[0]} uses{' '}
              {h.url ? <a className="link-cue" href={h.url} target="_blank" rel="noopener noreferrer">{h.service} ↗</a> : <strong>{h.service}</strong>}
            </p>
          );
        })()}
        </Fragment>
      ))}

      {ready && admin && pending.map((l) => {
        const incoming = l.initiated_by !== me;
        return (
          <div className="conc__team-row" key={l.id}>
            <button className="conc__team-who" onClick={() => navigate(`/members/${l.caregiver_id}`)}>
              <span className="urgent__avatar urgent__avatar--sm"
                style={{ background: colorFor(l.caregiver_id) }} aria-hidden>
                {monogramFor(l.caregiverName)}
              </span>
              <span className="conc__team-text">
                <span className="conc__team-name">{l.caregiverName}</span>
                <span className="conc__team-sub">{incoming ? 'wants to join your care team' : 'invited · awaiting their approval'}</span>
              </span>
            </button>
            <span className="conc__team-actions">
              {incoming && (
                <button className="btn btn-primary conc__team-btn" disabled={busy}
                  onClick={() => { void act(() => approveCare(l.id)); }}>Approve</button>
              )}
              {/* Remind a member who hasn't answered (founder 2026-10-12) —
                  a fresh bell through remind_care_request, once a day. */}
              {!incoming && (
                remindedRecently(l.reminded_at)
                  ? <button className="btn conc__team-btn" disabled>Reminded ✓</button>
                  : <button className="btn conc__team-btn" disabled={busy}
                      onClick={() => { void remindCareRequest(l.id).then((m) => { setMsg(m); void load(); }); }}>Remind</button>
              )}
              <button className="btn conc__team-btn" disabled={busy}
                onClick={() => { void act(() => removeCare(l.id)); }}>{incoming ? 'Decline' : 'Cancel'}</button>
            </span>
          </div>
        );
      })}

      {ready && admin && invites.map((i) => (
        <div className="conc__team-row" key={i.id}>
          <span className="conc__team-who conc__team-who--static">
            <span className="urgent__avatar urgent__avatar--sm"
              style={{ background: 'var(--bone-edge)' }} aria-hidden>@</span>
            <span className="conc__team-text">
              <span className="conc__team-name">{i.email ?? i.phone}</span>
              <span className="conc__team-sub">invited to Lichen — waiting for them to sign up</span>
            </span>
          </span>
          <span className="conc__team-actions">
            {i.email ? (
              <>
                {/* One guarded door (founder 2026-10-12): first press emails
                    the invitation, later presses send a gentle reminder,
                    never twice in a day — the server enforces and answers. */}
                {remindedRecently(i.reminded_at)
                  ? <button className="btn conc__team-btn" disabled>Emailed ✓</button>
                  : <button className="btn conc__team-btn" disabled={busy}
                      onClick={() => { void sendCareInviteEmail(i.id, myName, i.email).then((m) => { setMsg(m); void load(); }); }}>
                      {i.reminded_at ? 'Remind' : 'Email'}
                    </button>}
                <button className="btn conc__team-btn" disabled={busy}
                  onClick={() => { void copyCareInvite(i.email!).then(setMsg); }}>Copy</button>
              </>
            ) : (
              <>
                <button className="btn conc__team-btn" disabled={busy}
                  onClick={() => { void textPhoneInvite(i.phone!); }}>Text</button>
                <button className="btn conc__team-btn" disabled={busy}
                  onClick={() => { void textPhoneInvite(i.phone!, true); }}>Copy</button>
              </>
            )}
            <button className="btn conc__team-btn" disabled={busy}
              onClick={() => { void act(() => cancelCareInvite(i.id)); }}>Cancel</button>
          </span>
        </div>
      ))}

      {ready && admin && (
        <div className="conc__team-addwrap">
          <CareAddBox role="caregiver" me={me} myName={myName} onAdded={() => { void load(); }}
            inputRef={addInputRef} placeholder="Add to your care team — type their name" />
        </div>
      )}
      {msg && <p className="conc__team-msg">{msg}</p>}
    </section>
  );
}

export default function Concierge() {
  const { tab, patientId } = useParams<{ tab?: ConciergeTab; patientId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const me = user?.id ?? '';
  const activeTab: ConciergeTab = (tab as ConciergeTab) ?? 'wow';

  // Client view: a caregiver viewing one of their clients' Concierge page.
  // Self view (no patientId): the member's own Concierge. The "subject" is whose
  // care data we show.
  const isClientView = !!patientId;
  // The hat matters here (founder 2026-10-06) — see the acting-as gate below.
  const { actor, setActor, ready: actingReady } = useActing();
  const subjectId = patientId ?? me;

  // The Concierge brain is the member's REAL concierge-level AI consent now
  // (founder 2026-08-17) — one row in assistant_consent that the edge
  // functions check server-side. It used to be component state: reset on
  // every mount, controlled nothing. Care is the highest-stakes room, so it
  // was the worst place for a switch to be theatre.
  // Mutual visibility (founder 2026-08-17): each side is told what the other
  // chose — silence in either direction is the failure.
  const [clientAiOff, setClientAiOff] = useState(false);
  const [scope, setScope] = useState<'Day' | 'Week' | 'Month'>('Day');
  // Bumped by the Care Team tab's + door — focuses the invite box inside
  // CareTeamDirectory.
  const [teamAdd, setTeamAdd] = useState(0);

  // THE DASHBOARD SWITCH (founder 2026-09-26): shown only to members who
  // actively care for someone. Renders top right, in the WOW lens row's own
  // text-underline grammar, at every width (the same-day markup superseded
  // the first pass's phone-link / desktop-dropdown split).
  const [isProvider, setIsProvider] = useState(false);
  useEffect(() => {
    if (!me) return;
    let live = true;
    void supabase.from('care_team_members').select('id', { count: 'exact', head: true })
      .eq('caregiver_id', me).eq('status', 'active')
      .then(({ count }) => { if (live) setIsProvider((count ?? 0) > 0); });
    return () => { live = false; };
  }, [me, isClientView]);
  const [showSearch, setShowSearch] = useState(false);
  const [query, setQuery] = useState('');

  // Concierge access (care-team chat, client view): active Concierge tier, or admin.
  const [careAllowed, setCareAllowed] = useState<boolean | null>(null);
  const [careChatId, setCareChatId] = useState<string | null>(null);
  const [careReady, setCareReady] = useState(false);
  const [clientName, setClientName] = useState<string | null>(null);
  const [clientAvatar, setClientAvatar] = useState<string | null>(null);
  // A client's board is THEIR space (founder 2026-12-01, Tango's Concierge):
  // the top circle wears the client's face with the Concierge heart.
  const [clientSteward, setClientSteward] = useState<StewardFace | null>(null);
  useEffect(() => {
    setClientSteward(null);
    if (!isClientView || !subjectId) return;
    let live = true;
    void loadStewardOf(subjectId).then((s) => { if (live) setClientSteward(s); }).catch(() => {});
    return () => { live = false; };
  }, [isClientView, subjectId]);
  useTopIdentityFor(isClientView && subjectId && clientName
    ? { id: subjectId, name: clientName, avatarUrl: clientAvatar, kind: 'person', badge: clientSteward ? (clientSteward.kind === 'guardian' ? 'guardian' : 'steward') : 'concierge', steward: clientSteward }
    : null);
  const [clientAuthorized, setClientAuthorized] = useState(true); // am I a caregiver of this patient?
  const careAnchor = useRef<HTMLDivElement>(null);
  const [careTop, setCareTop] = useState(0);

  // THE CARE INBOX (founder 2026-09-26: "look like signal, but with a
  // filter. Pin the group chat, but if there are individual, or sub group
  // chats for those within the care team, they're displayed there; but if
  // not, they aren't"): on the OWN board the Chat tab is the big Chat's
  // structure through a care filter — the whole-team Concierge room pinned
  // first, then only the conversations with care-team members that ALREADY
  // EXIST (no placeholder rows; a chat is started from a member's profile
  // or the Care Team tab, and gathers here once real). Rows wear the
  // inbox's grammar: face, name, "who: last words", time, unread pill.
  // Any row opens inline in the same panel (ChatConversation, one shared
  // component). Client view keeps the room direct.
  const [careOpen, setCareOpen] = useState<string | null>(null);
  const [careRoster, setCareRoster] = useState<OnCallCaregiver[]>([]);
  const [careVMs, setCareVMs] = useState<ChatVM[]>([]);
  const [roomLast, setRoomLast] = useState<MessageRow | null>(null);
  const [careUnread, setCareUnread] = useState<Map<string, number>>(new Map());
  const [careListLoaded, setCareListLoaded] = useState(false);
  useEffect(() => {
    if (activeTab !== 'chat' || isClientView || !me) return;
    let active = true;
    (async () => {
      const [roster, counts, vms, lastRes] = await Promise.all([
        loadOnCallRoster(me).catch(() => [] as OnCallCaregiver[]),
        loadUnreadCounts(),
        loadChatList(me).catch(() => [] as ChatVM[]),
        careChatId
          ? supabase.from('chat_messages')
            .select('id, chat_id, sender_id, body, created_at, attachments')
            .eq('chat_id', careChatId).order('created_at', { ascending: false }).limit(1).maybeSingle()
          : Promise.resolve(null),
      ]);
      if (!active) return;
      setCareListLoaded(true);
      setCareRoster(roster);
      setCareUnread(counts);
      const team = new Set(roster.map((r) => r.id));
      // The filter: direct chats whose other party is on the care team —
      // and only ones with real words ("if there are individual … chats …
      // they're displayed there; but if not, they aren't": an empty
      // just-created chat row is not a conversation). Ad-hoc sub-team
      // group chats don't exist as machinery yet — when they do, they
      // join this same filter.
      setCareVMs(vms.filter((v) => v.kind === 'direct' && v.last
        && v.members.some((m) => m.profile_id !== me && team.has(m.profile_id))));
      setRoomLast((lastRes?.data as MessageRow | null) ?? null);
    })();
    return () => { active = false; };
  }, [activeTab, isClientView, me, careChatId]);
  // SEARCH IS A SUBSET TOO (same message: "when you search within the
  // concierge chat, you only get results within the care team"): message
  // hits are filtered to the care-scoped chat ids — the room + the team
  // DMs — never the whole inbox. Client view scopes to the client's room.
  const careChatIds = useMemo(() => new Set([
    ...(careChatId ? [careChatId] : []), ...careVMs.map((v) => v.id),
  ]), [careChatId, careVMs]);
  const [careHits, setCareHits] = useState<MessageHit[] | null>(null);
  useEffect(() => {
    if (activeTab !== 'chat' || query.trim().length < 2) { setCareHits(null); return; }
    let live = true;
    const t = window.setTimeout(async () => {
      const hits = await searchMessages(query, 60);
      // Results take the panel (they render only while no chat is open).
      if (live) { setCareHits(hits.filter((h) => careChatIds.has(h.chat_id))); setCareOpen(null); }
    }, 250);
    return () => { live = false; window.clearTimeout(t); };
  }, [query, activeTab, careChatIds]);
  // LAND IN THE ROOM (founder 2026-09-28: a chat bell opened the inbox list
  // — one pinned row, redundant with the room it opens). Arriving with
  // ?ask= (an entry rides in) or ?room=1 (a chat bell, via ChatThread's
  // care redirect) opens the ROOM; and when the list would hold only the
  // room (no team DMs with words yet), the tab opens straight into it and
  // the room carries no back arrow — there's nothing to go back to.
  useEffect(() => {
    if (activeTab !== 'chat') { setCareOpen(null); return; }
    if (isClientView || !careChatId) return;
    if (searchParams.get('ask') || searchParams.get('room')) { setCareOpen(careChatId); return; }
    if (careListLoaded && careVMs.length === 0 && careHits === null) setCareOpen(careChatId);
  }, [activeTab, isClientView, careChatId, searchParams, careListLoaded, careVMs.length, careHits === null]);
  /** "who: last words" — the inbox row's preview grammar. */
  function carePreview(msg: MessageRow | null | undefined, members?: { profile_id: string; name: string }[]): string {
    if (!msg) return 'No messages yet';
    const who = msg.sender_id === me ? 'You'
      : (members?.find((m) => m.profile_id === msg.sender_id)?.name
        ?? careRoster.find((r) => r.id === msg.sender_id)?.name ?? 'Someone').split(' ')[0];
    return `${who}: ${messagePreview(msg)}`;
  }

  // WOW/KOC care-post board for whoever we're viewing (RLS scopes to care-team reads).
  const [wowPosts, setWowPosts] = useState<CarePostRow[]>([]);
  const [kocPosts, setKocPosts] = useState<CarePostRow[]>([]);
  // THE BOARD SEARCH IS LIVE NOW (founder 2026-11-04, typing "summarize
  // the economic tab" into the WOW tab's box: "search for concierge
  // doesn't seem to be working - is it FPO or intelligent/live?" — the box
  // was real but wired only on the Chat tab): on WOW/KOC a query ≥2 chars
  // word-matches the LOADED entries (deterministic, the smartSearch no-AI
  // idiom — the board must stay instant) and the results take the panel;
  // a QUESTION is the brain's job, so the results always carry an Ask-the-
  // brain door riding the typed words into the concierge thread ?ask=
  // (prefilled, UNSENT — a model call is theirs to spend).
  const boardHits = useMemo(() => {
    if ((activeTab !== 'wow' && activeTab !== 'koc') || query.trim().length < 2) return null;
    const words = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
    if (!words.length) return null;
    const pool = activeTab === 'wow' ? wowPosts : kocPosts;
    const scored = pool.map((p) => {
      const hay = `${p.title ?? ''} ${p.body ?? ''} ${(p.dimensions ?? []).join(' ')}`.toLowerCase();
      return { p, n: words.filter((w) => hay.includes(w)).length };
    }).filter((x) => x.n > 0);
    scored.sort((a, b) => b.n - a.n || b.p.created_at.localeCompare(a.p.created_at));
    return scored.slice(0, 30).map((x) => x.p);
  }, [activeTab, query, wowPosts, kocPosts]);
  // THE SECTIONED BOARD (founder 2026-09-21): Overall + the six threads,
  // each a summary with its own + door — per-section view choice lives here.
  const [wowView, setWowView] = useState<Record<string, 'summary' | 'chron'>>({});
  // Each board section is a DROP-DOWN, closed until opened (founder
  // 2026-09-23) — the collapsed card is just name + score.
  const [wowOpen, setWowOpen] = useState<Set<string>>(new Set());
  // THREE WOW ANGLES (founder 2026-09-21): Self / Care team / Self + Care
  // team, toggled from the list at the web's upper left. Combo is the
  // default — with no care team it reads identically to Self.
  const [wowLens, setWowLens] = useState<WowLens>('combo');
  // Drag a SPAN on the week hour grid (founder 2026-09-24: "select an hour
  // or 45 minutes, etc — like you do on google cal") — Calendar's own
  // drag-to-create idiom: a mouse drag selects, touch stays scrolling
  // (the browser fires pointercancel), a plain tap keeps the hour door.
  // Minutes since midnight, snapped to 15.
  const kocDragRef = useRef<{ iso: string; anchor: number; start: number; end: number; moved: boolean } | null>(null);
  const [kocDrag, setKocDrag] = useState<{ iso: string; start: number; end: number } | null>(null);
  // THE SCOPE IS REAL NOW (founder 2026-09-24: "the UI doesn't shift when I
  // select day, week or month"): one ANCHOR date; Day/Week/Month derive
  // their window from it, both pagers step by the scope, and each scope has
  // its own way to add — Day's + carries the day, Week grows a + on every
  // day header, Month is a tappable calendar that drops into Day.
  const [anchor, setAnchor] = useState<string>(todayISO());
  // Google-calendar shapes (founder 2026-09-24, second pass: "can the week
  // look like this" — seven columns — "and the day have a blank white
  // space"): at desktop width the Week renders as columns; the phone column
  // keeps the stacked list — seven columns can't fit 430px honestly. Watch
  // the media query, never sample it once (ChatThread's rule).
  const [wideBoard, setWideBoard] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setWideBoard(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [dataReady, setDataReady] = useState(false);

  useEffect(() => {
    if (!me) return;
    let active = true;
    (async () => {
      const allowed = await loadConciergeAccess(me);
      // The care-team chat for whoever we're viewing (self or a client).
      const chatRes = await supabase
        .from('chats').select('id').eq('patient_id', subjectId).eq('kind', 'care_team').maybeSingle();
      let name: string | null = null;
      let authorized = true;
      if (isClientView) {
        // Confirm I actually care for this patient, and grab their name for the header.
        const linkRes = await supabase
          .from('care_team_members')
          .select('patient:profiles!care_team_members_patient_id_fkey(full_name, avatar_url)')
          .eq('caregiver_id', me).eq('patient_id', subjectId).eq('status', 'active')
          .maybeSingle();
        const link = linkRes.data as { patient: { full_name: string | null; avatar_url: string | null } | null } | null;
        authorized = !!link;
        name = link?.patient?.full_name ?? 'Client';
        if (active) setClientAvatar(link?.patient?.avatar_url ?? null);
        // Their consent, told to you (founder 2026-08-17): if the client has
        // switched AI off at the Concierge level, their caregiver must know —
        // an assistant assumed to be reading a chart it can't is the failure.
        if (authorized) {
          const cc = await careConsent(subjectId, me).catch(() => null);
          if (active) setClientAiOff(cc ? !cc.patientOn : false);
        }
      }
      if (!active) return;
      setCareAllowed(allowed);
      setCareChatId((chatRes.data as { id: string } | null)?.id ?? null);
      setClientName(name);
      setClientAuthorized(authorized);
      setCareReady(true);
    })();
    return () => { active = false; };
  }, [me, subjectId, isClientView]);

  // The care chat is a fixed panel filling from below the tabs to above the nav;
  // measure where it should start so it tracks the (variable) top chrome height.
  useLayoutEffect(() => {
    if (activeTab !== 'chat') return;
    const measure = () => { const el = careAnchor.current; if (el) setCareTop(el.getBoundingClientRect().top); };
    measure();
    window.addEventListener('resize', measure);
    // Anything above the anchor can change height after load (the frozen
    // header grows a steward line, 2026-12-02) — watch it, never sample once.
    const ro = new ResizeObserver(measure);
    const parent = careAnchor.current?.parentElement;
    if (parent) ro.observe(parent);
    const bar = document.querySelector('.top-bar');
    if (bar) ro.observe(bar);
    const t = window.setTimeout(measure, 400);
    return () => { window.removeEventListener('resize', measure); ro.disconnect(); window.clearTimeout(t); };
  }, [activeTab, showSearch, careReady, careAllowed, careChatId, clientName, careOpen, clientSteward]);

  // Load the subject's WOW posts (unfiltered → feeds the radar) + the KOC
  // posts inside the scoped window (a day, a week, or a whole month).
  const kocRange = useMemo(() => {
    if (scope === 'Day') return { from: anchor, to: anchor };
    if (scope === 'Month') {
      const d = localDate(anchor);
      return {
        from: toISO(new Date(d.getFullYear(), d.getMonth(), 1)),
        to: toISO(new Date(d.getFullYear(), d.getMonth() + 1, 0)),
      };
    }
    const ws = mondayOfWeek(anchor);
    return { from: ws, to: weekDays(ws)[6].iso };
  }, [scope, anchor]);
  const [boardNonce, setBoardNonce] = useState(0);

  const [careSettings, setCareSettings] = useState<CareSettings | null>(null);
  const [tuning, setTuning] = useState(false);
  useEffect(() => {
    if (!me) return;
    let active = true;
    setDataReady(false);
    (async () => {
      const [wow, koc, settings] = await Promise.all([
        loadCarePosts(subjectId, 'wow'),
        loadCarePosts(subjectId, 'koc', { from: kocRange.from, to: kocRange.to }),
        getCareSettings(subjectId),
      ]);
      if (!active) return;
      setWowPosts(wow);
      setKocPosts(koc);
      setCareSettings(settings);
      setDataReady(true);
      // The self-driving part: with the switch on, a stale window (>7 days)
      // quietly re-tunes on arrival — the member's evolution keeps steering.
      if (settings?.wow_window_auto && subjectId === me) {
        const age = settings.wow_window_set_at ? Date.now() - new Date(settings.wow_window_set_at).getTime() : Infinity;
        if (age > 7 * 86400_000) {
          void tuneWowWindow().then((r) => {
            if (r && active) setCareSettings((cur) => cur ? { ...cur, wow_window_days: r.days, wow_window_reason: r.reason, wow_window_set_at: new Date().toISOString() } : cur);
          });
        }
      }
    })();
    return () => { active = false; };
  }, [me, subjectId, kocRange.from, kocRange.to, boardNonce]);
  // The window the radar reads through: Claude's pick when the member handed
  // it over, the platform default otherwise. Caregivers see the same number
  // the member does — care_settings RLS lets the team read it.
  const wowWindow = careSettings?.wow_window_auto && careSettings.wow_window_days
    ? careSettings.wow_window_days : WOW_WINDOW_DEFAULT;

  // Sign any attachment paths we haven't signed yet.
  useEffect(() => {
    const need = new Set<string>();
    for (const p of [...wowPosts, ...kocPosts]) for (const a of p.attachments) if (!mediaUrls[a.path]) need.add(a.path);
    if (need.size === 0) return;
    let active = true;
    signCareMedia([...need]).then((m) => { if (active) setMediaUrls((cur) => ({ ...cur, ...m })); });
    return () => { active = false; };
  }, [wowPosts, kocPosts, mediaUrls]);

  async function removePost(id: string) {
    try {
      await deleteCarePost(id);
      setWowPosts((cur) => cur.filter((p) => p.id !== id));
      setKocPosts((cur) => cur.filter((p) => p.id !== id));
    } catch (e) { console.error(e); }
  }
  // One pager, three step sizes — the tool-row arrows and the plan-label
  // arrows both step by whatever the scope is.
  function shiftRange(dir: 1 | -1) {
    const d = localDate(anchor);
    if (scope === 'Day') d.setDate(d.getDate() + dir);
    else if (scope === 'Month') { d.setDate(1); d.setMonth(d.getMonth() + dir); }
    else d.setDate(d.getDate() + dir * 7);
    setAnchor(toISO(d));
  }

  // KOC opens on the week (the plan's natural rhythm); the scope selector
  // only renders there — on WOW it was dead chrome (founder 2026-09-24).
  useEffect(() => {
    if (activeTab === 'koc') { setScope('Week'); setAnchor(todayISO()); }
  }, [activeTab]);

  // Tab routing — patient-aware so client view stays within /concierge/client/:id.
  const basePath = isClientView ? `/concierge/client/${patientId}` : '/concierge';
  const handleTabClick = (target: ConciergeTab) => {
    navigate(target === 'wow' ? basePath : `${basePath}/${target}`);
  };

  // "Ask about this entry" (founder 2026-09-14): a WOW/KOC card's chat door
  // lands on the Chat tab with ?ask=<entry id> — the entry pins above the
  // composer and its author rides chat_messages.mentions, so in this room
  // only the person being asked is belled, not the whole care team.
  const askId = searchParams.get('ask');
  const [careAsk, setCareAsk] = useState<{ entryId: string; snippet: string; authorId: string; authorName: string } | null>(null);
  useEffect(() => {
    if (!askId || activeTab !== 'chat') { setCareAsk(null); return; }
    let active = true;
    const build = (p: CarePostRow | null) => {
      if (!active || !p) return;
      const snippet = (p.body || (p.kind === 'wow' ? 'a Web of Wellbeing entry' : 'a care plan entry'))
        .replace(/\s+/g, ' ').slice(0, 80);
      setCareAsk({ entryId: p.id, snippet, authorId: p.author_id, authorName: p.author?.full_name ?? 'Care team' });
    };
    const local = [...wowPosts, ...kocPosts].find((p) => p.id === askId);
    if (local) build(local);
    else void loadCarePost(askId).then(build); // a reload, or an entry outside the loaded week
    return () => { active = false; };
    // wowPosts/kocPosts deliberately not deps — one resolve per ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askId, activeTab]);
  const askEntry = useCallback((p: CarePostRow) => {
    navigate(`${basePath}/chat?ask=${p.id}`);
  }, [navigate, basePath]);
  const clearAsk = useCallback(() => {
    setCareAsk(null);
    navigate(`${basePath}/chat`, { replace: true });
  }, [navigate, basePath]);

  // Caregivers author their client's snapshots/plans — and since 2026-08-14
  // you author on YOUR OWN board too (the self-audit + updated scores;
  // care_posts RLS gained the matching self-arm).
  const canAuthor = isClientView ? clientAuthorized : true;

  // In client view, gate the WHOLE page behind access + caregiver relationship.
  if (isClientView && careReady && (careAllowed === false || !clientAuthorized)) {
    return (
      <div className="conc">
        {/* The TopBar's arrow is the one back button (founder 2026-09-24). */}
        <header className="conc__head conc__head--client">
          <h1 className="conc__title">Concierge</h1>
        </header>
        <div className="conc__care-gate">
          <Icon name="shield-user" size={22} />
          <h3 className="conc__care-gate-title">
            {careAllowed === false ? 'Concierge access required' : 'Not your client'}
          </h3>
          <p className="conc__care-gate-sub">
            {careAllowed === false
              ? 'The caregiver dashboard is part of Concierge membership.'
              : 'You don’t have an active care connection with this member.'}
          </p>
          <button className="btn btn-primary" onClick={() => navigate(careAllowed === false ? '/membership' : '/caregiver')}>
            {careAllowed === false ? 'See Concierge' : 'Back to clients'}
          </button>
        </div>
      </div>
    );
  }

  // WHOSE BOARD IS THIS (founder 2026-10-06: signed in as Countryman
  // Stables, "my WOW is up. It should show Countryman Stables. I'll
  // remember to toggle back to me if I mean to go to my concierge"): a
  // space's own Concierge is deliberately not built yet (care machinery
  // assumes a person), so wearing a hat here shows an honest notice —
  // never YOUR personal care board under an entity's name.
  if (actingReady && actor.type !== 'self' && !isClientView) {
    return (
      <div className="conc">
        <header className="conc__head conc__head--client">
          <h1 className="conc__title">{actor.name}</h1>
        </header>
        <div className="conc__care-gate">
          <Icon name="concierge" size={22} />
          <h3 className="conc__care-gate-title">No Concierge for {actor.name} yet</h3>
          <p className="conc__care-gate-sub">
            {actor.type === 'space'
              ? `A ${actor.kind}’s own care team is on the way — it isn’t built yet.`
              : 'A stewarded member’s own care team is on the way — it isn’t built yet.'}
            {' '}Your personal Concierge lives under your own name.
          </p>
          <button className="btn btn-primary" onClick={() => setActor({ type: 'self' })}>
            Continue as yourself
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="conc">
      {/* THE DASHBOARD SWITCH is a DROPDOWN at the upper right (founder
          2026-09-26 markup), persisting on a client's board where it STAYS
          reading Provider View (founder 2026-09-27: "let's not have it
          switch to 'client view' but just stay as provider view, as we know
          we're just toggled in to a specific client"). Two options, always. */}
      {/* NOT on a client's board any more (founder 2026-12-02: "Is there a
          way… we don't even have to toggle between the two here on the
          profile?"): the TopBar wears the client's face and its ← returns to
          the client list, so the board needs no switch. */}
      {/* The My Concierge | Provider View dropdown is RETIRED everywhere
          (founder 2026-12-02: "I want it off mine too") — providers reach
          their clients through the Clients tab below. */}

      {/* A client's board reads like your own (founder 2026-12-02: "having
          concierge written in the middle right below her name"): centred,
          their name as the eyebrow, Concierge as the title. */}
      <header className="conc__head">
        <h1 className="conc__title">Concierge</h1>
      </header>

      {/* Consent is mutual, and mutually visible (founder 2026-08-17): the
          client's choice governs both assistants here, and their caregiver is
          told rather than left assuming. */}
      {isClientView && clientAiOff && (
        <p className="conc__ai-note">
          <Icon name="brain" size={13} />
          <span>
            {clientName ?? 'This member'} has switched AI off for their care —
            no assistant, yours included, reads or helps with this board.
          </span>
        </p>
      )}

      {/* Tool row (search · + · AI brain · scope · pagination) — ABOVE the
          tabs since 2026-10-06 (founder: "should the brain and search be
          above the toggles" — the platform's icons-above-toggles grammar,
          2026-08-14, finally applied here). The + stays for consistency and
          is TAB-AWARE (founder, same hour: "the plus is redundant, i
          suppose, but let's keep it for consistency, and you can then plus
          into the actual WOW as well, same goes for KOC"): WOW → the wow
          composer, KOC → the plan composer at the board's anchor, Care
          Team → the invite box; Chat and Urgent have nothing to add, so
          no + pretends otherwise. */}
      {/* The Care Team tab sheds the board chrome (founder 2026-09-15: "the
          WOW and KOC nav shouldn't persist") and carries ONE door instead —
          a + that opens Admin with the invite box focused. */}
      {(activeTab !== 'team' || me === subjectId) && (
      <div className="conc__tools">
        {activeTab === 'team' ? (
          <button
            className="conc__tool-circle"
            onClick={() => setTeamAdd((n) => n + 1)}
            aria-label="Add to your care team"
            title="Add to your care team"
          >
            <Icon name="plus" size={16} />
          </button>
        ) : (
        <>
        <button
          className={'conc__tool-circle' + (showSearch ? ' is-active' : '')}
          onClick={() => {
            setShowSearch((s) => !s);
            if (showSearch) setQuery('');
          }}
          aria-label="Search" data-tip="Search"
        >
          <Icon name="search" size={16} />
        </button>
        {/* The + stands on EVERY board tab (founder 2026-12-02: "shouldn't
            there be a plus as well as a search and brain"): WOW → a WOW
            entry; KOC, Chat and Urgent → the care plan composer. */}
        {canAuthor && (
          <button
            className="conc__tool-circle"
            onClick={() => navigate(activeTab === 'wow'
              ? `${basePath}/wow/edit`
              : `${basePath}/koc/edit${activeTab === 'koc' && scope === 'Day' ? `?date=${anchor}` : ''}`)}
            aria-label={activeTab === 'wow' ? 'Add a WOW entry' : 'Add to the care plan'}
            data-tip={activeTab === 'wow' ? 'Add a WOW entry' : 'Add to the care plan'}
          >
            <Icon name="plus" size={16} />
          </button>
        )}
        {/* THE BRAIN IS A DOOR HERE TOO (founder 2026-10-06: "Concierge
            doesn't actually go anywhere with the brain… It should go to your
            concierge brain"): the shared AssistantDoor — on, it opens the
            concierge briefing; off, it grays and asks in place. Switching
            OFF lives in Profile → Privacy (the consent list), where it
            always did. */}
        <AssistantDoor
          section="concierge"
          size={30}
          label="Your assistant — part of your care here. Your care team can see when it's off."
        />
        </>
        )}
        {activeTab === 'koc' && (
          <>
            {/* Same control language as the Calendar's view picker (founder,
                2026-07-17) — a dropdown, not a tap-to-cycle pill. KOC only:
                the scope actually drives the plan's window now, so it has
                no business rendering on tabs it can't move. */}
            <select
              className="conc__vselect"
              value={scope}
              onChange={(e) => setScope(e.target.value as typeof scope)}
              aria-label="Scope"
            >
              {(['Day', 'Week', 'Month'] as const).map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <div className="conc__pager">
              <button className="conc__tool-circle conc__pager-btn" onClick={() => shiftRange(-1)} aria-label="Previous">
                <Icon name="chevron-left" size={12} />
              </button>
              <button className="conc__tool-circle conc__pager-btn" onClick={() => shiftRange(1)} aria-label="Next">
                <Icon name="chevron-right" size={12} />
              </button>
            </div>
          </>
        )}
      </div>
      )}

      {/* Search bar (toggleable) */}
      {showSearch && activeTab !== 'team' && (
        <div className="conc__search">
          <Icon name="search" size={14} />
          <input
            autoFocus
            className="conc__search-input"
            placeholder={activeTab === 'chat' ? 'Search your care conversations' : 'Search your care entries'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button onClick={() => setQuery('')} className="conc__search-clear" aria-label="Clear">
              <Icon name="close" size={12} />
            </button>
          )}
        </div>
      )}


      {/* 4 tabs: WOW / KOC / Chat / Urgent Care */}
      <nav className="conc__tabs">
        <button
          className={'conc__tab' + (activeTab === 'wow' ? ' is-active' : '')}
          onClick={() => handleTabClick('wow')}
        >
          WOW
        </button>
        <button
          className={'conc__tab' + (activeTab === 'koc' ? ' is-active' : '')}
          onClick={() => handleTabClick('koc')}
        >
          KOC
        </button>
        <button
          className={'conc__tab' + (activeTab === 'chat' ? ' is-active' : '')}
          onClick={() => handleTabClick('chat')}
        >
          Chat
        </button>
        <button
          className={'conc__tab' + (activeTab === 'urgent' ? ' is-active' : '')}
          onClick={() => handleTabClick('urgent')}
        >
          Urgent Care
        </button>
        <button
          className={'conc__tab' + (activeTab === 'team' ? ' is-active' : '')}
          onClick={() => handleTabClick('team')}
        >
          Care Team
        </button>
        {/* A provider's clients sit beside their own care team (founder
            2026-12-02, replacing the dashboard dropdown). */}
        {isProvider && !isClientView && (
          <button className="conc__tab" onClick={() => navigate('/caregiver')}>
            Clients
          </button>
        )}
      </nav>

      {/* Active tab content */}
      {/* Board-search results take the panel (the care-search pattern) —
          matching entries as their real cards, and the brain door for the
          asks a word-filter can't answer. */}
      {boardHits && (
        <div className="conc__bsearch">
          <p className="conc__bsearch-note">
            {boardHits.length > 0
              ? `${boardHits.length} ${boardHits.length === 1 ? 'entry matches' : 'entries match'} “${query.trim()}”`
              : `No ${activeTab === 'wow' ? 'WOW entries' : 'care-plan entries'} match “${query.trim()}”.`}
          </p>
          {boardHits.map((p) => (
            <CarePostCard key={p.id} post={p} mediaUrls={mediaUrls} me={me}
              canDelete={canAuthor && p.author_id === me} onDelete={removePost}
              onAsk={p.author_id !== me ? askEntry : undefined} />
          ))}
          <button
            className="conc__bsearch-brain"
            onClick={() => navigate(`/assistant/feed?thread=concierge&ask=${encodeURIComponent(query.trim())}`)}
          >
            ✨ A question? Ask your AI Partner: “{query.trim()}”
          </button>
        </div>
      )}

      {activeTab === 'wow' && !boardHits && (() => {
        const lenses = computeWowLenses(wowPosts, subjectId, new Date(), wowWindow);
        const scores = lenses[wowLens];
        // The member's OWN answers, latest per aspect — the gate for the
        // financial profile and the picture it shows (founder 2026-08-20).
        const mine = wowPosts.filter((p) => p.author_id === subjectId);
        const latest: Partial<Record<Dimension, { body: string; score: number | null }>> = {};
        for (const p of [...mine].reverse()) {
          for (const d of p.dimensions) if (!latest[d] && (p.body.trim() || p.score != null)) {
            latest[d] = { body: p.body, score: p.score };
          }
        }
        const ownWeb = { answered: WOW_DIMENSIONS.filter((d) => !!latest[d]), latest };
        // THE WEB STAYS GRAY UNTIL THE SELF ASSESSMENT IS COMPLETE (founder
        // 2026-09-21: "gray out all of the aspects and ask the person to do
        // the self assessment first, and that the answers will populate as
        // the first scores for their entire web, once complete"). Own board
        // only — a caregiver reading a client's board sees what exists.
        const gated = !isClientView && ownWeb.answered.length < WOW_DIMENSIONS.length;
        // Overall first, then the six threads (founder 2026-09-21): an
        // Overall entry is a wow post with NO dimensions — the existing
        // "All" semantics, which already weighs into every thread's score.
        const wowSections: Array<'Overall' | Dimension> = ['Overall', ...WOW_DIMENSIONS];
        const postsFor = (s: 'Overall' | Dimension) => wowPosts
          .filter((p) => (s === 'Overall' ? p.dimensions.length === 0 : p.dimensions.includes(s)))
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        return (
          <>
            {!dataReady && <p className="conc__care-hint">Loading…</p>}
            {/* The web itself always leads the board (founder 2026-09-11):
                with no entries it renders blank — the web waiting for inputs —
                rather than nothing. */}
            {/* The lens list sits LEFT OF THE WEB itself (founder 2026-09-21,
                the screenshot's arrows); on narrow columns the row wraps and
                the list lands above-left. While gated, the STEP 1 card sits
                BELOW the fully visible gray web (founder 2026-09-21, third
                pass: "move it down so it's not blocking the WOW, but the
                WOW is still grayed out"), wider on desktop so the ask reads
                in fewer lines. */}
            {dataReady && (
              <div className="wow__webwrap">
                {/* Lenses ABOVE the web, short names, everything centered
                    under the Concierge mark (founder 2026-09-24: "remove
                    assessment to make more room and reconfigure the
                    positioning of the filters a bit above the hexagon"). */}
                <div className="wow__webrow">
                  <div className="wow__webcenter">
                    {!gated && (
                      <div className="wow__lensbox" role="tablist" aria-label="Whose assessment shapes the web">
                        {([['self', 'Self'], ['team', 'Care Team'], ['combo', 'Self + Care Team']] as const).map(([k, label]) => (
                          <button key={k} role="tab" aria-selected={wowLens === k}
                            className={'wow__lensbtn' + (wowLens === k ? ' is-on' : '')}
                            onClick={() => setWowLens(k)}>
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                    {!gated && (
                      <div className="wow__overall">
                        <span className={'wow__overall-num' + (scores.overall != null ? ` is-${wowScoreBand(scores.overall)}` : '')}>
                          {scores.overall != null ? `${scores.overall}%` : '—'}
                        </span>
                        <span className="wow__overall-lbl">Overall wellbeing</span>
                      </div>
                    )}
                    <div className={'wow__radar' + (gated ? ' wow__radar--gray' : '')}>
                      <HexagonRadar axes={wowAxes(scores.byDimension)} size={260} />
                    </div>
                  </div>
                </div>
                {gated && (
                  <div className="wow__gate wow__gate--setup">
                    <span className="wow__gate-step">Step 1</span>
                    <p className="wow__gate-lead">
                      Your web begins with the self assessment — walk the six
                      threads in your own words, and your answers become the
                      first scores across your whole web.
                    </p>
                    {ownWeb.answered.length > 0 && (
                      <p className="wow__gate-progress">
                        {ownWeb.answered.length} of {WOW_DIMENSIONS.length} threads woven so far.
                      </p>
                    )}
                    <button className="btn btn-primary" onClick={() => navigate('/concierge/intake')}>
                      {ownWeb.answered.length > 0 ? 'Continue the self assessment' : 'Take the self assessment'}
                    </button>
                  </div>
                )}
              </div>
            )}
            {dataReady && wowPosts.length > 0 && (
              <>
                {/* THE SELF-DRIVING WINDOW (founder 2026-08-14): the score is
                    a now-reading over a window; whose hands the window is in
                    is the member's choice — visible, reasoned, revocable. */}
                {!isClientView && (
                  <div className="wowwin">
                    {careSettings?.wow_window_auto ? (
                      <>
                        <p className="wowwin__line">
                          Claude tunes your window as you evolve — currently <strong>{wowWindow} days</strong>.
                          {careSettings.wow_window_reason && <span className="wowwin__reason"> “{careSettings.wow_window_reason}”</span>}
                        </p>
                        <button className="wowwin__btn" disabled={tuning}
                          onClick={() => {
                            setTuning(true);
                            void setWowWindowAuto(me, false)
                              .then(() => setCareSettings((cur) => cur ? { ...cur, wow_window_auto: false } : cur))
                              .finally(() => setTuning(false));
                          }}>
                          Take the wheel back
                        </button>
                      </>
                    ) : (
                      <>
                        <p className="wowwin__line">Scores read your last <strong>{WOW_WINDOW_DEFAULT} days</strong>.</p>
                        <button className="wowwin__btn" disabled={tuning}
                          title="Claude picks the window from the rhythm of your entries — always shown with its reason, always yours to take back"
                          onClick={() => {
                            setTuning(true);
                            void setWowWindowAuto(me, true)
                              .then(() => tuneWowWindow())
                              .then((r) => setCareSettings((cur) => ({
                                wow_window_auto: true,
                                wow_window_days: r?.days ?? cur?.wow_window_days ?? null,
                                wow_window_reason: r?.reason ?? cur?.wow_window_reason ?? null,
                                wow_window_set_at: new Date().toISOString(),
                              })))
                              .finally(() => setTuning(false));
                          }}>
                          {tuning ? 'Tuning…' : 'Let Claude tune it'}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
            {/* The financial picture: the READ side for a caregiver looking
                at their client (founder 2026-08-20 — the owner's form lives
                at /concierge/financial). */}
            {dataReady && isClientView && (
              <MeansCard subjectId={subjectId} me={me} web={ownWeb} />
            )}
            {/* THE SECTIONED BOARD (founder 2026-09-21, replacing the flat
                feed AND the inline six-bubble intake form — the guided
                walk-through is the way in, the + on each section is the
                ongoing door): Overall leads (a global update with a score),
                then each thread as a SUMMARY with its own + — and every
                section reads two ways, Summary (the recent picture) or
                Chronological (entries and scores in time order). Gated
                sections gray out with the web, so the ask above is plainly
                step 1. */}
            {dataReady && wowSections.map((s) => {
              const isOverall = s === 'Overall';
              const posts = postsFor(s);
              const score = isOverall ? scores.overall : scores.byDimension[s as Dimension];
              const view = wowView[s] ?? 'summary';
              const open = wowOpen.has(s);
              const digest = wowDigest(posts, wowWindow);
              return (
                <section key={s} className={'wowsec' + (gated ? ' wowsec--gray' : '')}>
                  {/* Each section is a DROP-DOWN (founder 2026-09-23: "no way
                      to click in to each section... get rid of the preview
                      text... a drop down to the far right"): the header row
                      toggles, the chevron at the far right says so, and the
                      collapsed card is just name + score + the + door. */}
                  <header
                    className={'wowsec__head' + (open ? ' is-open' : '')}
                    role="button" aria-expanded={open} tabIndex={gated ? -1 : 0}
                    onClick={() => {
                      if (gated) return;
                      setWowOpen((cur) => {
                        const n = new Set(cur);
                        if (n.has(s)) n.delete(s); else n.add(s);
                        return n;
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (e.currentTarget as HTMLElement).click(); }
                    }}
                  >
                    <span className="wowsec__name">
                      {!isOverall && <Icon name={DIMENSION_META[s as Dimension]} size={15} />}
                      {s}
                    </span>
                    {!gated && score != null && (
                      <span className={`wowsec__score is-${wowScoreBand(score)}`}>{score}%</span>
                    )}
                    {canAuthor && (
                      <button className="wowsec__add" disabled={gated}
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`${basePath}/wow/edit?dim=${isOverall ? 'overall' : s}`);
                        }}
                        aria-label={`Add an entry to ${s}`}>
                        +
                      </button>
                    )}
                    <span className="wowsec__fold" aria-hidden>
                      <Icon name="chevron-right" size={13} />
                    </span>
                  </header>
                  {open && !gated && (
                    <>
                      {/* Summary | Chronological organize the OPEN section's
                          content — links you see AFTER expanding (founder
                          2026-09-23). */}
                      <span className="wowsec__viewtog">
                        <button className={view === 'summary' ? 'is-on' : ''}
                          onClick={() => setWowView((v) => ({ ...v, [s]: 'summary' }))}>Summary</button>
                        <button className={view === 'chron' ? 'is-on' : ''}
                          onClick={() => setWowView((v) => ({ ...v, [s]: 'chron' }))}>Chronological</button>
                      </span>
                      {view === 'summary' ? (
                        posts.length === 0
                          ? <p className="wowsec__empty">Nothing woven here yet.</p>
                          : digest.map((p) => (
                            <p className="wowsec__line" key={p.id}>
                              {p.body.trim() ? (p.body.length > 220 ? p.body.slice(0, 220) + '…' : p.body) : 'A score, without words'}
                              <span className="wowsec__meta">
                                {' — '}{p.author?.full_name ?? 'Care team'}, {formatRelative(p.created_at)}
                                {p.score != null && <> · {p.score}%</>}
                              </span>
                            </p>
                          ))
                      ) : (
                        posts.length === 0
                          ? <p className="wowsec__empty">Nothing woven here yet.</p>
                          : posts.map((p) => (
                            <CarePostCard key={p.id} post={p} mediaUrls={mediaUrls}
                              canDelete={canAuthor && p.author_id === me} onDelete={removePost}
                              onAsk={p.author_id !== me ? askEntry : undefined} />
                          ))
                      )}
                    </>
                  )}
                </section>
              );
            })}
          </>
        );
      })()}

      {activeTab === 'koc' && !boardHits && (() => {
        const dayLbl = (iso: string) => {
          const d = localDate(iso);
          return `${d.toLocaleDateString(undefined, { weekday: 'long' })} · ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
        };
        // The plan label speaks the scope: a day, a week range, or a month.
        const planWhen = scope === 'Day' ? dayLbl(anchor)
          : scope === 'Month' ? localDate(anchor).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
          : prettyWeekRange(mondayOfWeek(anchor));
        const daySection = (iso: string) => {
          const posts = kocPosts.filter((p) => occursOn(p, iso));
          return (
            <section className="koc__daysec" key={iso}>
              <div className="koc__dayhead">
                <h3 className="koc__daylbl">{dayLbl(iso)}</h3>
                {/* Week scope: every day carries its own + (founder
                    2026-09-24) — adding lands on that day. */}
                {canAuthor && (
                  <button className="koc__dayadd" onClick={() => navigate(`${basePath}/koc/edit?date=${iso}`)} aria-label={`Add to ${dayLbl(iso)}`}>
                    <Icon name="plus" size={11} />
                  </button>
                )}
              </div>
              {posts.length === 0
                ? <p className="koc__dayempty">Nothing scheduled</p>
                : posts.map((p) => (
                  <CarePostCard key={p.id + iso} post={p} mediaUrls={mediaUrls} me={me}
                    canDelete={canAuthor && p.author_id === me} onDelete={removePost}
                    onAsk={p.author_id !== me ? askEntry : undefined} />
                ))}
            </section>
          );
        };
        return (
        <>
          {/* One row, the mock's grammar (founder 2026-09-23): whose plan,
              which window, the pager flanking it. */}
          <div className="koc__weeknav">
            <button className="conc__tool-circle" onClick={() => shiftRange(-1)} aria-label={`Previous ${scope.toLowerCase()}`}><Icon name="chevron-left" size={16} /></button>
            <span className="koc__planlbl">
              {isClientView ? (clientName ? `${possessive(clientName)} care plan` : 'Care plan') : 'Your care plan'} · {planWhen}
            </span>
            <button className="conc__tool-circle" onClick={() => shiftRange(1)} aria-label={`Next ${scope.toLowerCase()}`}><Icon name="chevron-right" size={16} /></button>
          </div>
          {canAuthor && (
            /* Day scope's + adds TO the day on screen; the other scopes
               open the composer unset. */
            <button className="board__post-btn" onClick={() => navigate(`${basePath}/koc/edit${scope === 'Day' ? `?date=${anchor}` : ''}`)} aria-label="Post to care plan">
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                <path d="M9 3.75V14.25M3.75 9H14.25" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          )}
          {!dataReady && <p className="conc__care-hint">Loading…</p>}
          {/* HOURLY MARKERS on Day and Week (founder 2026-09-24: "click on
              an hour to add something, which allows you to time stamp the
              item") — waking band 6am–10pm; a timed entry outside it, or an
              untimed one, lives in the all-day zone. */}
          {dataReady && scope === 'Day' && (() => {
            const posts = kocPosts.filter((p) => occursOn(p, anchor));
            const inBand = (p: CarePostRow) => p.at_min != null && p.at_min >= KOC_BAND_START * 60 && p.at_min < KOC_BAND_END * 60;
            const timed = posts.filter(inBand).sort((a, b) => (a.at_min ?? 0) - (b.at_min ?? 0));
            const allDay = posts.filter((p) => !inBand(p));
            const card = (p: CarePostRow) => (
              // The wrapper stops the click reaching the hour row — a tap
              // on a card is the card's, only empty hour space adds.
              <div key={p.id + anchor} onClick={(e) => e.stopPropagation()}>
                <CarePostCard post={p} mediaUrls={mediaUrls} me={me}
                  canDelete={canAuthor && p.author_id === me} onDelete={removePost}
                  onAsk={p.author_id !== me ? askEntry : undefined} />
              </div>
            );
            return (
              <div className="koc__daypanel">
                {allDay.length > 0 && <div className="koc__allday">{allDay.map(card)}</div>}
                {Array.from({ length: KOC_BAND_END - KOC_BAND_START }, (_, i) => {
                  const hour = KOC_BAND_START + i;
                  const rows = timed.filter((p) => Math.floor((p.at_min ?? 0) / 60) === hour);
                  return (
                    <div className="koc__hour" key={hour}
                      onClick={canAuthor ? () => navigate(`${basePath}/koc/edit?date=${anchor}&time=${String(hour).padStart(2, '0')}:00`) : undefined}
                      role={canAuthor ? 'button' : undefined}
                      aria-label={canAuthor ? `Add at ${minToLabel(hour * 60)}` : undefined}>
                      <span className="koc__hour-lbl">{minToLabel(hour * 60)}</span>
                      <div className="koc__hour-body">{rows.map(card)}</div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
          {/* Week at desktop width: seven Google-style columns over one
              shared hour grid — an aligned all-day band, timed chips at
              their hour, and empty hour space is itself the add door. */}
          {dataReady && scope === 'Week' && wideBoard && (() => {
            const days = weekDays(mondayOfWeek(anchor));
            const bandMin = KOC_BAND_START * 60;
            const bandH = (KOC_BAND_END - KOC_BAND_START) * KOC_HOUR_H;
            return (
              <div className="koc__grid koc__grid--hours">
                <span style={{ gridColumn: 1, gridRow: 1 }} aria-hidden="true" />
                {days.map((day, i) => {
                  const d = localDate(day.iso);
                  return (
                    <div className={'koc__colhead' + (day.iso === todayISO() ? ' is-today' : '')} key={'h' + day.iso} style={{ gridColumn: i + 2, gridRow: 1 }}>
                      <span className="koc__colday">
                        <em>{d.toLocaleDateString(undefined, { weekday: 'short' })}</em> {d.getDate()}
                      </span>
                      {canAuthor && (
                        <button className="koc__dayadd koc__dayadd--col" onClick={() => navigate(`${basePath}/koc/edit?date=${day.iso}`)} aria-label={`Add to ${dayLbl(day.iso)}`}>
                          <Icon name="plus" size={10} />
                        </button>
                      )}
                    </div>
                  );
                })}
                <span style={{ gridColumn: 1, gridRow: 2 }} aria-hidden="true" />
                {days.map((day, i) => {
                  const posts = kocPosts.filter((p) => occursOn(p, day.iso));
                  const allDay = posts.filter((p) => !(p.at_min != null && p.at_min >= bandMin && p.at_min < KOC_BAND_END * 60));
                  return (
                    <div className={'koc__colallday' + (day.iso === todayISO() ? ' is-today' : '')} key={'a' + day.iso} style={{ gridColumn: i + 2, gridRow: 2 }}>
                      {allDay.map((p) => (
                        <button key={p.id + day.iso} className="koc__chip" title={p.title || p.body}
                          onClick={() => { setAnchor(day.iso); setScope('Day'); }}>
                          {p.title || p.body}
                        </button>
                      ))}
                    </div>
                  );
                })}
                <div className="koc__gutter" style={{ gridColumn: 1, gridRow: 3 }} aria-hidden="true">
                  {Array.from({ length: KOC_BAND_END - KOC_BAND_START }, (_, i) => (
                    <span className="koc__gutter-lbl" key={i}>{minToLabel((KOC_BAND_START + i) * 60)}</span>
                  ))}
                </div>
                {days.map((day, i) => {
                  const posts = kocPosts.filter((p) => occursOn(p, day.iso));
                  const timed = posts
                    .filter((p) => p.at_min != null && p.at_min >= bandMin && p.at_min < KOC_BAND_END * 60)
                    .sort((a, b) => (a.at_min ?? 0) - (b.at_min ?? 0));
                  // A chip is as tall as its DURATION now (founder 2026-09-24)
                  // — an entry with no stated length keeps the old 40px look.
                  const chipH = (p: CarePostRow) => p.duration_min != null
                    ? Math.max(22, (p.duration_min / 60) * KOC_HOUR_H - 2) : 40;
                  // Overlapping entries sweep DOWN instead of stacking.
                  let prevBottom = -Infinity;
                  const geo = timed.map((p) => {
                    let top = (((p.at_min ?? 0) - bandMin) / 60) * KOC_HOUR_H;
                    if (top < prevBottom + 2) top = prevBottom + 2;
                    const h = chipH(p);
                    prevBottom = top + h;
                    return { top, h };
                  });
                  // 15-minute slots under the pointer (Calendar's slotAt).
                  const slotAt = (e: React.PointerEvent, el: HTMLElement) => {
                    const y = e.clientY - el.getBoundingClientRect().top;
                    const max = (KOC_BAND_END - KOC_BAND_START) * 4 - 1;
                    return bandMin + Math.max(0, Math.min(max, Math.floor(y / (KOC_HOUR_H / 4)))) * 15;
                  };
                  return (
                    <div className={'koc__colhours' + (day.iso === todayISO() ? ' is-today' : '')} key={'t' + day.iso}
                      style={{ gridColumn: i + 2, gridRow: 3, height: bandH }}
                      onPointerDown={canAuthor ? (e) => {
                        if ((e.target as HTMLElement).closest('button')) return; // chips own their clicks
                        const s = slotAt(e, e.currentTarget);
                        kocDragRef.current = { iso: day.iso, anchor: s, start: s, end: s + 15, moved: false };
                        if (e.pointerType === 'mouse') {
                          setKocDrag({ iso: day.iso, start: s, end: s + 15 });
                          e.currentTarget.setPointerCapture(e.pointerId);
                        }
                      } : undefined}
                      onPointerMove={canAuthor ? (e) => {
                        const d = kocDragRef.current;
                        if (!d || d.iso !== day.iso || e.pointerType !== 'mouse') return;
                        const s = slotAt(e, e.currentTarget);
                        if (s !== d.anchor) d.moved = true;
                        d.start = Math.min(d.anchor, s);
                        d.end = Math.max(d.anchor + 15, s + 15);
                        setKocDrag({ iso: day.iso, start: d.start, end: d.end });
                      } : undefined}
                      onPointerUp={canAuthor ? () => {
                        const d = kocDragRef.current;
                        kocDragRef.current = null;
                        setKocDrag(null);
                        if (!d || d.iso !== day.iso) return;
                        if (!d.moved) {
                          // a plain tap adds at the HOUR; length gets chosen
                          // in the composer ("How long?").
                          const hour = Math.floor(d.anchor / 60);
                          navigate(`${basePath}/koc/edit?date=${day.iso}&time=${String(hour).padStart(2, '0')}:00`);
                          return;
                        }
                        const hh = String(Math.floor(d.start / 60)).padStart(2, '0');
                        const mm = String(d.start % 60).padStart(2, '0');
                        navigate(`${basePath}/koc/edit?date=${day.iso}&time=${hh}:${mm}&dur=${d.end - d.start}`);
                      } : undefined}
                      onPointerCancel={() => { kocDragRef.current = null; setKocDrag(null); }}>
                      {kocDrag?.iso === day.iso && (
                        <div className="koc__dragsel" aria-hidden="true" style={{
                          top: ((kocDrag.start - bandMin) / 60) * KOC_HOUR_H,
                          height: ((kocDrag.end - kocDrag.start) / 60) * KOC_HOUR_H,
                        }}>
                          {minToLabel(kocDrag.start)} – {minToLabel(kocDrag.end)}
                        </div>
                      )}
                      {timed.map((p, j) => (
                        <button key={p.id + day.iso}
                          className={'koc__chip koc__chip--timed' + (geo[j].h < 36 ? ' koc__chip--slim' : '')}
                          style={{ top: geo[j].top, height: geo[j].h }}
                          title={`${minToLabel(p.at_min ?? 0)}${p.duration_min != null ? ` – ${minToLabel(Math.min(1439, (p.at_min ?? 0) + p.duration_min))}` : ''} · ${p.title || p.body}`}
                          onClick={(e) => { e.stopPropagation(); setAnchor(day.iso); setScope('Day'); }}>
                          <span className="koc__chip-time">{minToLabel(p.at_min ?? 0)}</span>
                          <span className="koc__chip-title">{p.title || p.body}</span>
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
            );
          })()}
          {dataReady && scope === 'Week' && !wideBoard && weekDays(mondayOfWeek(anchor)).map((day) => daySection(day.iso))}
          {dataReady && scope === 'Month' && (() => {
            // The month is a CALENDAR (founder 2026-09-24): Monday-first
            // grid, entry dots per day, and every cell is a door into that
            // day's own view — where the + adds to it.
            const d = localDate(anchor);
            const lead = (new Date(d.getFullYear(), d.getMonth(), 1).getDay() + 6) % 7;
            const daysIn = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
            const today = todayISO();
            return (
              <div className="koc__cal" role="grid" aria-label={planWhen}>
                {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w, i) => <span key={'wd' + i} className="koc__cal-wd" aria-hidden="true">{w}</span>)}
                {Array.from({ length: lead }, (_, i) => <span key={'b' + i} className="koc__cal-blank" />)}
                {Array.from({ length: daysIn }, (_, i) => {
                  const iso = toISO(new Date(d.getFullYear(), d.getMonth(), i + 1));
                  const n = kocPosts.filter((p) => occursOn(p, iso)).length;
                  return (
                    <button key={iso}
                      className={'koc__cal-cell' + (iso === today ? ' is-today' : '')}
                      onClick={() => { setAnchor(iso); setScope('Day'); }}
                      aria-label={`${dayLbl(iso)} — ${n === 0 ? 'nothing scheduled' : `${n} on the plan`}`}>
                      <span className="koc__cal-num">{i + 1}</span>
                      {n > 0 && (
                        <span className="koc__cal-dots">
                          {Array.from({ length: Math.min(n, 3) }, (_, j) => <i key={j} />)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </>
        );
      })()}

      {activeTab === 'chat' && (
        <>
          <div ref={careAnchor} className="conc__care-anchor" aria-hidden="true" />

          {!careReady && <p className="conc__care-hint">Loading your care team…</p>}

          {careReady && careAllowed === false && (
            <div className="conc__care-gate">
              <Icon name="shield-user" size={22} />
              <h3 className="conc__care-gate-title">Your care team, in one place</h3>
              <p className="conc__care-gate-sub">
                The care-team chat — where your practitioners coordinate with you — is part of
                Concierge membership.
              </p>
              <button className="btn btn-primary" onClick={() => navigate('/membership')}>
                See Concierge
              </button>
            </div>
          )}

          {careReady && careAllowed && !careChatId && (
            <div className="conc__care-gate">
              <Icon name="heart-line" size={22} />
              <h3 className="conc__care-gate-title">No care team yet</h3>
              <p className="conc__care-gate-sub">
                Add caregivers from your profile. Once someone joins, your care-team chat opens here.
              </p>
              <button className="btn btn-primary" onClick={() => navigate('/profile#care-for')}>
                Manage care team
              </button>
            </div>
          )}

          {careReady && careAllowed && careChatId && (isClientView || careOpen) && (
            <div className="conc__care" style={{ top: careTop }}>
              <ChatConversation chatId={isClientView ? careChatId : careOpen!} me={me} showIntro={false}
                hideHeader={isClientView || careVMs.length === 0}
                onInfo={() => handleTabClick('team')}
                onBack={isClientView || careVMs.length === 0 ? undefined : () => setCareOpen(null)}
                onRead={(id) => setCareUnread((m) => { const n = new Map(m); n.set(id, 0); return n; })}
                careAsk={isClientView || careOpen === careChatId ? careAsk : null} onCareAskDone={clearAsk} />
            </div>
          )}

          {careReady && careAllowed && careChatId && !isClientView && !careOpen && careHits !== null && (
            <div className="conc__cinbox">
              {careHits.map((h) => {
                const inRoom = h.chat_id === careChatId;
                const vm = careVMs.find((v) => v.id === h.chat_id);
                return (
                  <button className="conc__cinbox-row" key={h.id} onClick={() => setCareOpen(h.chat_id)}>
                    <span className="conc__cinbox-text">
                      <span className="conc__cinbox-top">
                        <span className="conc__cinbox-name">{inRoom ? 'Your Concierge' : vm?.title ?? 'Conversation'}</span>
                        <span className="conc__cinbox-when">{formatRelative(h.created_at)}</span>
                      </span>
                      <span className="conc__cinbox-sub">
                        {h.sender_id === me ? 'You'
                          : (h.senderName ?? careRoster.find((r) => r.id === h.sender_id)?.name ?? 'Someone').split(' ')[0]}: {h.body}
                      </span>
                    </span>
                  </button>
                );
              })}
              {careHits.length === 0 && (
                <p className="conc__cinbox-hint">Nothing in your care conversations matches that.</p>
              )}
            </div>
          )}

          {careReady && careAllowed && careChatId && !isClientView && !careOpen && careHits === null && (
            <div className="conc__cinbox">
              <button className="conc__cinbox-row conc__cinbox-row--pinned" onClick={() => setCareOpen(careChatId)}>
                <span className="conc__cinbox-ava conc__cinbox-ava--room" aria-hidden>
                  <Icon name="heart-line" size={17} />
                </span>
                <span className="conc__cinbox-text">
                  <span className="conc__cinbox-top">
                    <span className="conc__cinbox-name">Your Concierge</span>
                    <span className="conc__cinbox-when">
                      {roomLast ? formatRelative(roomLast.created_at) : ''}
                      <span className="conc__cinbox-pin" title="Pinned"><Icon name="pin" size={11} /></span>
                    </span>
                  </span>
                  <span className="conc__cinbox-sub">{carePreview(roomLast)}</span>
                </span>
                {(careUnread.get(careChatId) ?? 0) > 0 && (
                  <span className="conc__cinbox-pill">{careUnread.get(careChatId)}</span>
                )}
              </button>
              {careVMs.map((vm) => {
                const other = vm.members.find((m) => m.profile_id !== me);
                const n = careUnread.get(vm.id) ?? 0;
                return (
                  <button className="conc__cinbox-row" key={vm.id} onClick={() => setCareOpen(vm.id)}>
                    <span className="conc__cinbox-ava"
                      style={other?.avatarUrl ? undefined : { background: colorFor(other?.profile_id ?? vm.id) }} aria-hidden>
                      {other?.avatarUrl ? <img src={other.avatarUrl} alt="" /> : monogramFor(vm.title)}
                    </span>
                    <span className="conc__cinbox-text">
                      <span className="conc__cinbox-top">
                        <span className="conc__cinbox-name">{vm.title}</span>
                        <span className="conc__cinbox-when">{vm.last ? formatRelative(vm.last.created_at) : ''}</span>
                      </span>
                      <span className="conc__cinbox-sub">{carePreview(vm.last, vm.members)}</span>
                    </span>
                    {n > 0 && <span className="conc__cinbox-pill">{n}</span>}
                  </button>
                );
              })}
              {careVMs.length === 0 && (
                <p className="conc__cinbox-hint">
                  Message a care team member and the conversation gathers here, under your Concierge.
                </p>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === 'urgent' && <UrgentCare subjectId={subjectId} me={me} />}
      {activeTab === 'team' && <CareTeamDirectory subjectId={subjectId} me={me} addNonce={teamAdd} />}
    </div>
  );
}


/** THE FINANCIAL HEALTH PROFILE, on its own screen (founder 2026-08-20:
 *  "create a financial health profile should click you through to the loan
 *  app form"). Reached from the Economic bubble of the Web-of-Wellbeing
 *  self-assessment; always fillable — an unfinished web shows a linked
 *  invitation to complete it, and answered aspects show back. */
export function FinancialProfilePage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const me = user?.id ?? '';
  const [posts, setPosts] = useState<CarePostRow[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!me) return;
    let live = true;
    void loadCarePosts(me, 'wow').then((rows) => { if (live) { setPosts(rows); setReady(true); } });
    return () => { live = false; };
  }, [me]);

  const latest: Partial<Record<Dimension, { body: string; score: number | null }>> = {};
  for (const p of [...posts].filter((p) => p.author_id === me).reverse()) {
    for (const d of p.dimensions) if (!latest[d] && (p.body.trim() || p.score != null)) {
      latest[d] = { body: p.body, score: p.score };
    }
  }
  const web = { answered: WOW_DIMENSIONS.filter((d) => !!latest[d]), latest };

  if (!me) return null;
  return (
    <div className="cedit">
      <header className="cedit__head cedit__head--noback">
        {/* TopBar's arrow is a real back button — no second one (founder 2026-09-11) */}
        <h1 className="cedit__title">Financial health profile</h1>
      </header>
      <p className="means__pagelead">
        What the network needs in order to help carry your costs — and what
        money alone won&rsquo;t fix. Only you and your active care team ever see it.
      </p>
      {!ready ? <p className="conc__team-muted">Loading…</p>
        : <MeansCard subjectId={me} me={me} web={web} standalone />}
    </div>
  );
}
