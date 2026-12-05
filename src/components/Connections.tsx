// PROFILE → CONNECTIONS (founder 2026-11-24: "how can we make this more
// seamless and easy for non technical lichen users and their other
// services"). One place for every outside service a member's Brain can work
// with, and every watch the Brain is keeping for them. Content-only — Profile
// supplies the CollapsibleSection chrome.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { connectMail, disconnectMail, listMailAccounts, mailEnabled, type MailAccount } from '../lib/mailApi';
import { bankLinkAvailable, disconnectBank, linkBank, listBanks, type BankItem } from '../lib/bankApi';
import {
  listExternalCalendars, removeExternalCalendar, listFeedShares, revokeFeedShare, loadMyCalendarFeedToken,
  type ExternalCalendar, type FeedShare,
} from '../lib/calendarApi';
import {
  connectTwilio, disconnectService, listConnections, listWatches, stopWatch, twilioStatus, startImportantWatch,
  suggestConnection, listConnectionSuggestions, decideConnectionSuggestion,
  wireTwilioNumber, type AssistantWatch, type ServiceConnection, type TwilioNumber, type ConnectionSuggestion,
} from '../lib/connectionsApi';
import { useAuth } from '../auth/AuthProvider';
import { addNote, forgetNote, listNotebook, type NotebookNote } from '../lib/notebookApi';
import { Icon } from './Icon';
import BrowserExtension from './BrowserExtension';
import './Connections.css';

const idField = { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false } as const;
/** A KEY IS NOT A LOGIN (founder 2026-11-26: the browser's password manager
 *  filled her email + saved password into the Twilio key boxes). Browsers
 *  ignore autocomplete="off" on password inputs, so the secret is a TEXT
 *  input masked by CSS, every key box opts out of autofill and the common
 *  password managers, and connect() refuses a login-shaped value before
 *  anything leaves the device. */
const keyField = {
  ...idField, autoComplete: 'off', 'data-1p-ignore': 'true', 'data-lpignore': 'true',
  'data-bwignore': 'true', 'data-form-type': 'other',
} as const;

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const SUGG_WORD: Record<ConnectionSuggestion['status'], string> = {
  new: 'Waiting for an answer', planned: 'Planned ✓', built: 'Ready to connect ✓', declined: 'Not for now',
};

export default function Connections() {
  const { user, isAdmin } = useAuth();
  const [adding, setAdding] = useState(false);
  const [canMail, setCanMail] = useState(false);
  const [sugName, setSugName] = useState('');
  const [sugWhy, setSugWhy] = useState('');
  const [sugSent, setSugSent] = useState('');
  const [suggs, setSuggs] = useState<ConnectionSuggestion[]>([]);
  const [conns, setConns] = useState<ServiceConnection[] | null>(null);
  const [inboxes, setInboxes] = useState<MailAccount[]>([]);
  const [numbers, setNumbers] = useState<TwilioNumber[] | null>(null);
  const [watches, setWatches] = useState<AssistantWatch[]>([]);
  const [open, setOpen] = useState(false);
  const [acct, setAcct] = useState('');
  const [keySid, setKeySid] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [arm, setArm] = useState(false);
  const [notes, setNotes] = useState<NotebookNote[]>([]);
  const [noteText, setNoteText] = useState('');
  const [noteKind, setNoteKind] = useState<'matters' | 'quiet'>('matters');
  // THE ONE LIST (founder 2026-12-05, WANTS_AND_REWARDS piece 6: "in your
  // profile, it shows all the connections you've made outside of Lichen").
  const [banks, setBanks] = useState<BankItem[]>([]);
  const [bankAvail, setBankAvail] = useState(false);
  const [cals, setCals] = useState<ExternalCalendar[]>([]);
  const [shares, setShares] = useState<FeedShare[]>([]);
  const [feedOn, setFeedOn] = useState(false);
  const [armKey, setArmKey] = useState<string | null>(null);
  const [rowBusy, setRowBusy] = useState('');
  const [ok, setOk] = useState('');

  const twilio = conns?.find((c) => c.service === 'twilio') ?? null;

  const load = async () => {
    const [c, w, m] = await Promise.all([listConnections(), listWatches(), listMailAccounts().catch(() => [])]);
    setConns(c); setWatches(w); setInboxes(m);
    if (user?.id) {
      const me = user.id;
      listBanks(me).then(setBanks).catch(() => {});
      listExternalCalendars(me).then(setCals).catch(() => {});
    }
    listFeedShares().then(setShares).catch(() => {});
    loadMyCalendarFeedToken().then((t) => setFeedOn(!!t)).catch(() => {});
    listNotebook().then(setNotes).catch(() => {});
    listConnectionSuggestions().then(setSuggs).catch(() => {});
    if (c.some((x) => x.service === 'twilio')) {
      twilioStatus().then((s) => setNumbers(s.numbers ?? [])).catch(() => setNumbers(null));
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [user?.id]);
  useEffect(() => { void bankLinkAvailable().then(setBankAvail); }, []);

  /** Two taps for anything that cuts a connection: the first arms, the second does it. */
  async function cut(key: string, fn: () => Promise<unknown>, done: string) {
    if (armKey !== key) { setArmKey(key); return; }
    setRowBusy(key); setErr(''); setOk('');
    try { await fn(); setOk(done); setArmKey(null); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setRowBusy('');
  }
  async function addBank(itemId?: string) {
    setRowBusy(itemId ? 're' + itemId : 'bank'); setErr(''); setOk(''); setAdding(false);
    try {
      const r = await linkBank(itemId);
      if (r === 'linked') { setOk(itemId ? 'Signed back in ✓' : 'Linked ✓ — your transactions are coming in now.'); await load(); }
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setRowBusy('');
  }
  const cutBtn = (key: string, label: string, fn: () => Promise<unknown>, done: string) => (
    <>
      <button className={'conn__btn conn__btn--quiet' + (armKey === key ? ' is-armed' : '')} disabled={!!rowBusy}
        onClick={() => void cut(key, fn, done)}>
        {rowBusy === key ? 'Disconnecting…' : armKey === key ? `${label} for good?` : label}
      </button>
      {armKey === key && <button className="conn__btn conn__btn--quiet" onClick={() => setArmKey(null)}>Keep it</button>}
    </>
  );
  const when = (iso: string | null) => iso
    ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : 'not yet';

  async function wire(number: string) {
    setBusy(true); setErr('');
    try { await wireTwilioNumber(number); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => { mailEnabled(user?.id).then(setCanMail).catch(() => setCanMail(false)); }, [user?.id]);

  async function suggest() {
    setBusy(true); setErr('');
    try {
      await suggestConnection(sugName, sugWhy);
      setSugSent(sugName.trim()); setSugName(''); setSugWhy('');
      listConnectionSuggestions().then(setSuggs).catch(() => {});
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  async function decide(id: string, status: ConnectionSuggestion['status']) {
    try { await decideConnectionSuggestion(id, status); setSuggs((xs) => xs.map((x) => x.id === id ? { ...x, status } : x)); }
    catch (e) { setErr((e as Error).message); }
  }

  const mine = suggs.filter((x) => x.profile_id === user?.id);
  const others = isAdmin ? suggs.filter((x) => true) : [];

  async function connect() {
    const a = acct.trim(), k = keySid.trim();
    if (!/^AC/i.test(a) || !/^SK/i.test(k) || a.includes('@') || k.includes('@') || secret.includes('@')) {
      setErr('Those don’t look like Twilio keys — the Account SID starts with AC and the API key SID with SK. If your browser filled in your login, clear these boxes and paste the keys from Twilio instead.');
      return;
    }
    setBusy(true); setErr('');
    try {
      const r = await connectTwilio(acct, keySid, secret);
      setNumbers(r.numbers); setAcct(''); setKeySid(''); setSecret(''); setOpen(false);
      await load();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  async function disconnect() {
    if (!arm) { setArm(true); return; }
    setBusy(true);
    try { await disconnectService('twilio'); setNumbers(null); setArm(false); await load(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  return (
    <div className="conn">
      <div className="conn__top">
        <p className="prof__care-lead">
          Services your AI Partner can work with for you. Connect one here once, then just ask in any conversation.
        </p>
        <button className={'conn__plus' + (adding ? ' is-on' : '')} data-tip="Connect a service" aria-label="Connect a service"
          aria-pressed={adding} onClick={() => { setAdding((v) => !v); setSugSent(''); }}>
          <Icon name="plus" size={16} />
        </button>
      </div>

      {adding && (
        <div className="conn__card conn__add">
          <strong>Connect a service</strong>
          <div className="conn__choices">
            <button className="conn__choice" disabled={!bankAvail || !!rowBusy} onClick={() => void addBank()}>
              <Icon name="building" size={16} /> Bank or card
              {!bankAvail && <span className="conn__choice-note">almost ready</span>}
            </button>
            {canMail && (
              <button className="conn__choice" onClick={() => { void connectMail(undefined, '/profile#connections').catch((e) => setErr(e.message)); }}>
                <Icon name="mail" size={16} /> A Google email inbox
              </button>
            )}
            {!twilio && (
              <button className="conn__choice" onClick={() => { setOpen(true); setAdding(false); }}>
                <Icon name="phone" size={16} /> Twilio — phone numbers &amp; texting
              </button>
            )}
          </div>
          <div className="conn__suggest">
            <strong>Don't see yours?</strong>
            <p className="conn__fine">Utility bills already reach Lichen two ways: as the payment leaves a linked bank or card, and as the bill email in Mail. For anything else, ask Lichen to connect it. Each new service is built and checked by Lichen's team before anyone's keys go into it, so it isn't instant — you'll get a bell with the answer.</p>
            {sugSent ? (
              <p className="conn__fine conn__ok">Sent ✓ — Lichen will let you know about {sugSent}.</p>
            ) : (
              <>
                <label className="conn__label">Which service?
                  <input className="conn__input" value={sugName} onChange={(e) => setSugName(e.target.value)} placeholder="e.g. PG&E, QuickBooks, Square" maxLength={80} />
                </label>
                <label className="conn__label">What would you want your AI Partner to do with it? (optional)
                  <textarea className="conn__input" rows={2} value={sugWhy} onChange={(e) => setSugWhy(e.target.value)} maxLength={1000} />
                </label>
                <div className="conn__acts">
                  <button className="conn__btn" disabled={busy || sugName.trim().length < 2} onClick={() => void suggest()}>Send to Lichen</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {ok && <p className="conn__fine conn__ok" role="status">{ok}</p>}

      <div className="conn__card">
        <div className="conn__head">
          <strong><Icon name="building" size={15} /> Banks &amp; cards</strong>
          <span className={'conn__status' + (banks.length ? (banks.some((b) => b.status !== 'ok') ? ' is-err' : ' is-on') : '')}>
            {banks.length ? `${banks.length} connected` : 'Not connected'}
          </span>
        </div>
        {banks.map((b) => (
          <div key={b.id} className="conn__row">
            <div className="conn__watch-main">
              <strong>{b.institution_name ?? 'Your bank'}</strong>
              <span className="conn__fine">
                {b.status === 'ok' && <>Through Plaid · {b.accounts.length} account{b.accounts.length === 1 ? '' : 's'} · updated {when(b.last_synced_at)}</>}
                {b.status === 'needs_reconnect' && <span className="conn__bad">Your bank wants you to sign in again.</span>}
                {b.status === 'error' && <span className="conn__bad">Couldn&rsquo;t read it last time{b.last_error ? ` — ${b.last_error}` : ''}.</span>}
              </span>
            </div>
            <div className="conn__acts">
              {b.status === 'needs_reconnect' && (
                <button className="conn__btn" disabled={!!rowBusy} onClick={() => void addBank(b.id)}>{rowBusy === 're' + b.id ? 'Opening…' : 'Sign in again'}</button>
              )}
              {cutBtn('bank:' + b.id, 'Disconnect', () => disconnectBank(b.id), `${b.institution_name ?? 'Your bank'} is disconnected.`)}
            </div>
          </div>
        ))}
        <p className="conn__fine">
          <strong>Lichen may:</strong> read balances and transactions to sort spending onto your budget. It can&rsquo;t move money,
          and you sign in on Plaid&rsquo;s own screen, so Lichen never sees your password.
        </p>
        <div className="conn__acts conn__acts--start">
          {bankAvail
            ? <button className="conn__btn" disabled={!!rowBusy} onClick={() => void addBank()}>{rowBusy === 'bank' ? 'Opening your bank…' : banks.length ? 'Link another' : 'Link a bank or card'}</button>
            : <span className="conn__fine">Linking a bank or card is almost ready — Lichen is finishing its setup with Plaid.</span>}
          {banks.length > 0 && <Link className="link-cue conn__door" to="/currentcy#money-places">See them in Current-cy ›</Link>}
        </div>
      </div>

      <div className="conn__card">
        <div className="conn__head">
          <strong><Icon name="mail" size={15} /> Email</strong>
          <span className={'conn__status' + (inboxes.length ? (inboxes.some((i) => i.last_error) ? ' is-err' : ' is-on') : '')}>
            {inboxes.length ? `${inboxes.length} inbox${inboxes.length === 1 ? '' : 'es'} connected` : 'Not connected'}
          </span>
        </div>
        {inboxes.map((i) => (
          <div key={i.id} className="conn__row">
            <div className="conn__watch-main">
              <strong className="conn__addr">{i.email}</strong>
              <span className="conn__fine">
                {i.last_error ? <span className="conn__bad">Google wants you to sign in again.</span> : <>Connected {shortDate(i.connected_at)}</>}
              </span>
            </div>
            <div className="conn__acts">
              {i.last_error && (
                <button className="conn__btn" onClick={() => { void connectMail(i.email, '/profile#connections').catch((e) => setErr(e.message)); }}>Reconnect</button>
              )}
              {cutBtn('mail:' + i.id, 'Disconnect', () => disconnectMail(i.id), `${i.email} is disconnected.`)}
            </div>
          </div>
        ))}
        {inboxes.length > 0 && (
          <p className="conn__fine">
            <strong>Lichen may:</strong> read your mail, sort it, and draft replies. Nothing is sent without your tap
            (unless you&rsquo;ve told your AI Partner it may answer replies for you). Mail itself stays with Google.
          </p>
        )}
        <Link className="link-cue conn__door" to="/mail">{inboxes.length ? 'Manage in Mail ›' : 'Open Mail ›'}</Link>
      </div>

      {inboxes.length > 0 && (
        <div className="conn__card">
          <div className="conn__head">
            <strong><Icon name="drive" size={15} /> Google Drive</strong>
            <span className="conn__status is-on">Through your Google {inboxes.length === 1 ? 'account' : 'accounts'}</span>
          </div>
          <p className="conn__fine">
            <strong>Lichen may:</strong> list your Google Drive files and bring the ones you choose into your Lichen Drive.
            It moves a Google file to Google&rsquo;s Trash only when you ask. It rides the Google {inboxes.length === 1 ? 'account' : 'accounts'} above,
            so disconnecting an inbox disconnects its Drive too.
          </p>
          <Link className="link-cue conn__door" to="/drive/import">Bring files from Google Drive ›</Link>
        </div>
      )}

      <div className="conn__card">
        <div className="conn__head">
          <strong><Icon name="phone" size={15} /> Twilio</strong>
          <span className={'conn__status' + (twilio && twilio.status === 'connected' ? ' is-on' : twilio ? ' is-err' : '')}>
            {twilio ? (twilio.status === 'connected' ? 'Connected ✓' : 'Needs attention') : 'Not connected'}
          </span>
        </div>
        {twilio ? (
          <>
            <p className="conn__fine">{twilio.label}{twilio.last_error ? ` — ${twilio.last_error}` : ''}</p>
            {numbers && !numbers.length && <p className="conn__fine">No phone numbers on this account yet.</p>}
            {numbers && numbers.length > 0 && (
              <ul className="conn__nums">
                {numbers.map((n) => {
                  // Twilio's "friendly name" is usually the same number,
                  // formatted — show the readable one, once (founder 2026-11-26).
                  const digits = (x: string) => x.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
                  const named = n.name && digits(n.name) !== digits(n.number);
                  const pretty = /^\+1\d{10}$/.test(n.number)
                    ? `(${n.number.slice(2, 5)}) ${n.number.slice(5, 8)}-${n.number.slice(8)}`
                    : n.number;
                  return (
                    <li key={n.number} className="conn__num">
                      <span>{pretty}{named ? ` · ${n.name}` : ''}</span>
                      {n.wired
                        ? <span className="conn__status is-on">Answers through Lichen ✓</span>
                        : <button className="conn__btn" disabled={busy} onClick={() => void wire(n.number)}>Answer calls &amp; texts here</button>}
                    </li>
                  );
                })}
              </ul>
            )}
            {numbers && numbers.length > 0 && (
              <p className="conn__fine">
                {numbers.some((n) => !n.wired)
                  ? 'Your Twilio account is connected, so your AI Partner can see your numbers. One more step for each number: tap Answer calls & texts here, and its calls ring your own cell (the phone on your Lichen profile) for 20 seconds, then go to voicemail. Your AI Partner reads texts and voicemails, and a bell rings for each new one.'
                  : 'Calls to your number ring your own cell (the phone on your Lichen profile) for 20 seconds, then go to voicemail. Your AI Partner reads texts and voicemails, and a bell rings for each new one.'}
              </p>
            )}
            <div className="conn__acts">
              <button className={'conn__btn conn__btn--quiet' + (arm ? ' is-armed' : '')} disabled={busy} onClick={() => void disconnect()}>
                {arm ? 'Disconnect for good?' : 'Disconnect'}
              </button>
              {arm && <button className="conn__btn conn__btn--quiet" onClick={() => setArm(false)}>Keep it</button>}
            </div>
          </>
        ) : !open ? (
          <>
            <p className="conn__fine">Phone numbers and texting. Your AI Partner can check your numbers and tell you the moment a transferred number arrives.</p>
            <button className="conn__btn" onClick={() => setOpen(true)}>Connect Twilio</button>
          </>
        ) : (
          <div className="conn__form">
            <p className="conn__fine">
              In <a className="link-cue" href="https://console.twilio.com/" target="_blank" rel="noreferrer">your Twilio console</a>, copy your Account SID
              from the home page, then under Account → API keys &amp; tokens create a Standard API key and copy its SID and secret.
            </p>
            <label className="conn__label">Account SID
              <input className="conn__input" {...keyField} name="twilio-account-sid" value={acct} onChange={(e) => setAcct(e.target.value)} placeholder="AC…" />
            </label>
            <label className="conn__label">API key SID
              <input className="conn__input" {...keyField} name="twilio-api-key-sid" value={keySid} onChange={(e) => setKeySid(e.target.value)} placeholder="SK…" />
            </label>
            <label className="conn__label">API key secret
              <input className="conn__input conn__input--secret" type="text" {...keyField} name="twilio-api-key-secret" value={secret} onChange={(e) => setSecret(e.target.value)} />
            </label>
            <p className="conn__fine">Lichen checks the key with Twilio, keeps it locked to your account, and never shows it again. You can delete the key in Twilio any time.</p>
            {err && <p className="conn__err" role="alert">{err}</p>}
            <div className="conn__acts">
              <button className="conn__btn" disabled={busy || !acct || !keySid || !secret} onClick={() => void connect()}>{busy ? 'Checking…' : 'Connect'}</button>
              <button className="conn__btn conn__btn--quiet" onClick={() => { setOpen(false); setErr(''); }}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      <BrowserExtension />

      <div className="conn__card">
        <div className="conn__head">
          <strong><Icon name="calendar" size={15} /> Calendars</strong>
          <span className={'conn__status' + (cals.length || shares.length || feedOn ? ' is-on' : '')}>
            {cals.length || shares.length || feedOn
              ? [cals.length && `${cals.length} brought in`, shares.length && `shared with ${shares.length}`, feedOn && 'your link is on'].filter(Boolean).join(' · ')
              : 'Not connected'}
          </span>
        </div>
        {cals.map((c) => (
          <div key={c.id} className="conn__row">
            <div className="conn__watch-main">
              <strong>{c.name}</strong>
              <span className="conn__fine">
                {c.last_error ? <span className="conn__bad">Couldn&rsquo;t read it last time — {c.last_error}</span>
                  : <>Brought into your Lichen calendar · updated {when(c.last_synced_at)}</>}
              </span>
            </div>
            <div className="conn__acts">{cutBtn('cal:' + c.id, 'Disconnect', () => removeExternalCalendar(c.id), `${c.name} is no longer brought in.`)}</div>
          </div>
        ))}
        {shares.map((sh) => (
          <div key={sh.id} className="conn__row">
            <div className="conn__watch-main">
              <strong>{sh.recipient_name}</strong>
              <span className="conn__fine">Sees your calendar · {sh.detail === 'busy' ? 'only busy times' : 'everything'}</span>
            </div>
            <div className="conn__acts">{cutBtn('share:' + sh.id, 'Stop sharing', () => revokeFeedShare(sh.id), `${sh.recipient_name} no longer sees your calendar.`)}</div>
          </div>
        ))}
        {feedOn && (
          <p className="conn__fine">Your own calendar link is on, so your Lichen calendar can show in Google or Apple. Make a new one in Calendar settings if it ever leaks.</p>
        )}
        <p className="conn__fine">
          <strong>Lichen may:</strong> read the calendars you bring in so your busy times count and you see them beside your Lichen events.
          People you share with see only what you chose.
        </p>
        <Link className="link-cue conn__door" to="/calendar/settings">Manage in Calendar settings ›</Link>
      </div>

      <h3 className="conn__h">What your AI Partner is watching for</h3>
      {canMail && inboxes.length > 0 && (() => {
        const imp = watches.find((w) => w.kind === 'important' && w.status === 'active');
        return (
          <div className="conn__imp">
            <div className="conn__watch-main">
              <strong>Let your AI Partner take a chance {imp ? '· on' : ''}</strong>
              <span className="conn__fine">
                Your AI Partner tells you about what you asked it to watch for. With this on, it may also take a chance on new mail it knows matters to you from your notebook below (a reply you’ve been waiting on, good news) — at most a few times a day, and each ping asks whether it was right.
                {imp?.query && imp.query !== 'anything important' && <> Listening especially for: {imp.query}.</>}
              </span>
            </div>
            {imp
              ? <button className="conn__btn conn__btn--quiet" onClick={() => void stopWatch(imp.id).then(load)}>Turn off</button>
              : <button className="conn__btn" onClick={() => void startImportantWatch().then(load).catch((e) => setErr(e instanceof Error ? e.message : String(e)))}>Turn on</button>}
          </div>
        );
      })()}
      {watches.filter((w) => w.kind !== 'important').length === 0 ? (
        <p className="conn__fine">Nothing yet. Tell your AI Partner something like “let me know when Twilio confirms my number transfer” and it will keep watch, checking every 10 minutes.</p>
      ) : (
        <ul className="conn__watches">
          {watches.filter((w) => w.kind !== 'important').map((w) => (
            <li key={w.id} className={'conn__watch' + (w.status === 'fired' ? ' is-fired' : '')}>
              <div className="conn__watch-main">
                <strong>{w.label}</strong>
                <span className="conn__fine">
                  {w.status === 'fired'
                    ? <>Came true {w.fired_at ? shortDate(w.fired_at) : ''}{w.convo_id && <> · <Link className="link-cue" to={`/assistant/feed?thread=general&convo=${w.convo_id}`}>See the note</Link></>}</>
                    : <>{w.kind === 'mail' ? 'Watching your email' : w.kind === 'wish' ? 'Wish list · watching Marketplace' : 'Watching your Twilio numbers'} · until {shortDate(w.expires_at)}</>}
                </span>
                {w.then_note && <span className="conn__fine">Then: {w.then_note}</span>}
              </div>
              {w.status === 'active' && (
                <button className="conn__btn conn__btn--quiet" onClick={() => void stopWatch(w.id).then(load)}>Stop</button>
              )}
            </li>
          ))}
        </ul>
      )}

      <h3 className="conn__h">What your AI Partner has learned about you</h3>
      <p className="conn__fine">Your AI Partner keeps this notebook as it gets to know you — from what you tell it, and from your answers when it takes a chance. Only you and your AI Partner read it. Add to it, or forget anything.</p>
      {notes.length > 0 && (
        <ul className="conn__watches">
          {notes.map((n) => (
            <li key={n.id} className="conn__watch">
              <div className="conn__watch-main">
                <strong>{n.note}</strong>
                <span className="conn__fine">{n.kind === 'quiet' ? 'Stay quiet about this' : 'Matters to you'} · {shortDate(n.created_at)}</span>
              </div>
              <button className="conn__btn conn__btn--quiet" onClick={() => void forgetNote(n.id).then(load)}>Forget</button>
            </li>
          ))}
        </ul>
      )}
      <div className="conn__noteadd">
        <select className="input" value={noteKind} onChange={(e) => setNoteKind(e.target.value as 'matters' | 'quiet')} aria-label="Kind of note">
          <option value="matters">Matters to me</option>
          <option value="quiet">Don’t ping me about</option>
        </select>
        <input className="input" value={noteText} onChange={(e) => setNoteText(e.target.value)} maxLength={400}
          placeholder={noteKind === 'matters' ? 'e.g. any reply about my Anthropic application' : 'e.g. shipping updates'} />
        <button className="conn__btn" disabled={!noteText.trim() || !user} onClick={() => {
          if (!user) return;
          void addNote(user.id, noteKind, noteText).then(() => { setNoteText(''); return load(); }).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
        }}>Add</button>
      </div>
      {mine.length > 0 && !isAdmin && (
        <>
          <h3 className="conn__h">Services you've asked for</h3>
          <ul className="conn__watches">
            {mine.map((x) => (
              <li key={x.id} className={'conn__watch' + (x.status === 'built' ? ' is-fired' : '')}>
                <div className="conn__watch-main"><strong>{x.service}</strong><span className="conn__fine">{SUGG_WORD[x.status]}</span></div>
              </li>
            ))}
          </ul>
        </>
      )}

      {isAdmin && others.length > 0 && (
        <>
          <h3 className="conn__h">Services members asked for</h3>
          <ul className="conn__watches">
            {others.map((x) => (
              <li key={x.id} className={'conn__watch' + (x.status === 'built' ? ' is-fired' : '')}>
                <div className="conn__watch-main">
                  <strong>{x.service}</strong>
                  <span className="conn__fine">{x.who ?? 'A member'} · {shortDate(x.created_at)} · {SUGG_WORD[x.status]}</span>
                  {x.why && <span className="conn__fine">“{x.why}”</span>}
                </div>
                <div className="conn__acts">
                  {x.status !== 'planned' && <button className="conn__btn conn__btn--quiet" onClick={() => void decide(x.id, 'planned')}>Planned</button>}
                  {x.status !== 'built' && <button className="conn__btn conn__btn--quiet" onClick={() => void decide(x.id, 'built')}>Built</button>}
                  {x.status !== 'declined' && <button className="conn__btn conn__btn--quiet" onClick={() => void decide(x.id, 'declined')}>Not now</button>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {err && !open && <p className="conn__err" role="alert">{err}</p>}
    </div>
  );
}
