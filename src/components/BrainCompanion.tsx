import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { aiOffEverywhere } from '../lib/assistantConsentApi';
import { voiceOn } from '../lib/voice';
import { Icon } from './Icon';
import {
  convoLive, holdConversationMode, noteScreen, restoreConversationMode,
  convoWanted as convoWantedNow, followConversation, followingConvo, startConversationMode, stopConversationMode, useConvoExchange, useConvoNote, useConvoState, useConvoWanted,
} from '../lib/conversationMode';
import './BrainCompanion.css';

/** THE FLOATING AI PARTNER — THE ONE WAY IN (founder 2026-12-03: "Do we need
 *  the brain in both places if it's always hovering… have it be on or off
 *  with the upper one, and then the one that's hovering can just bring us to
 *  the brain… with the intelligence of what screen we were on… if I come from
 *  the hover brain in concierge, it defaults to concierge, but we can toggle
 *  elsewhere"). Supersedes the 2026-11-27 open-a-panel shape: the brain circle
 *  in a screen's tools row is ONLY the on/off switch now, and this floating
 *  circle walks into the AI Partner landed on THIS screen's section — read
 *  off that screen's own switch (`data-ai-href`, which also carries which
 *  space/member/course), else from the address, else the whole brain. The
 *  brief's rail moves to any other section. */

// Screens with no brain switch of their own, by address.
const QUIET_KEY = 'lichen.convoMode.quiet';
// One line, or the last few exchanges — remembered on this device (founder 2026-12-05).
const OPEN_KEY = 'lichen.convoMode.bubbleOpen';
type Said = { you: string; partner?: string; at: number };
function storedConvo(): string | null {
  try {
    const c = JSON.parse(localStorage.getItem('lichen.convoMode.convo') || 'null');
    return c && typeof c.id === 'string' && Date.now() - c.at < 6 * 3600_000 ? c.id : null;
  } catch { return null; }
}

const BY_PATH: [RegExp, string][] = [
  [/^\/(drive|saved|organize|docs|trash|contacts)/, 'saved'],
  [/^\/(calendar|bookings|book|tasks)/, 'calendar'],
  [/^\/(concierge|caregiver)/, 'concierge'],
  [/^\/chat/, 'chat'],
  [/^\/mail/, 'mail'],
  [/^\/(market|posts)/, 'market'],
  [/^\/events/, 'events'],
  [/^\/courses|^\/collections/, 'courses'],
  [/^\/currentcy|^\/giving|^\/donate/, 'currentcy'],
  [/^\/maps/, 'maps'],
  [/^\/(profile|practice)/, 'profile'],
  [/^\/mycelium|^\/directory/, 'mycelium'],
  [/^\/(food|travel|art|work|library)/, ''],
];

function briefFor(pathname: string): string {
  // The screen's own switch knows best (it carries space/member/course scope).
  const own = document.querySelector<HTMLElement>('main [data-ai-href], [data-ai-href]');
  const href = own?.dataset.aiHref;
  if (href?.startsWith('/assistant')) return href;
  for (const [re, sec] of BY_PATH) {
    if (re.test(pathname)) {
      const s = sec || pathname.split('/')[1];
      return `/assistant?section=${s}`;
    }
  }
  return '/assistant?section=home';
}

// THE FLOATING MIC ONLY FOLLOWS YOU (founder 2026-12-05): it never starts
// from nowhere ("so buggy"); it appears when you walk OUT of an AI Partner
// conversation where talk was on, keeps listening into that conversation,
// and stops when you walk back in (the conversation's own box takes over).

export default function BrainCompanion() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  // CONVERSATION MODE (founder 2026-12-04): the mic above the brain.
  const cState = useConvoState();
  const cNote = useConvoNote();
  const [hiddenNote, setHiddenNote] = useState('');
  const cWanted = useConvoWanted();
  const ex = useConvoExchange();
  const [bubble, setBubble] = useState(false);
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; } });
  const toggleOpen = () => setOpen((o) => { try { localStorage.setItem(OPEN_KEY, o ? '0' : '1'); } catch { /* */ } return !o; });
  // The last few exchanges of this visit, for the opened bubble.
  const [said, setSaid] = useState<Said[]>([]);
  useEffect(() => {
    if (!ex) return;
    setSaid((h) => {
      const row = { you: ex.you, partner: ex.partner, at: ex.at };
      const i = h.findIndex((r) => r.at === ex.at);
      const next = i >= 0 ? h.map((r, j) => (j === i ? row : r)) : [...h, row];
      return next.slice(-4);
    });
  }, [ex]);
  const sayRef = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = sayRef.current; if (el && open) el.scrollTop = el.scrollHeight; }, [said, open, bubble]);
  // TRANSCRIPT OFF ONCE YOU × IT (founder 2026-12-04: "once you X out of that
  // blurb, it should decide that you don't want to see the transcript. You
  // just want the ability to speak to it… if you click on the brain, it'll
  // take you into the conversation"). Remembered on this device.
  const [quiet, setQuiet] = useState(() => { try { return localStorage.getItem(QUIET_KEY) === '1'; } catch { return false; } });
  useEffect(() => { noteScreen(pathname + search); }, [pathname, search]);
  useEffect(() => {
    if (convoWantedNow() && followingConvo()) restoreConversationMode();
    else if (convoWantedNow()) stopConversationMode();
  }, []);
  // Leaving a voice conversation hands it to the mic; coming back takes it back.
  const prevLoc = useRef<{ pathname: string; search: string } | null>(null);
  useEffect(() => {
    const prev = prevLoc.current;
    prevLoc.current = { pathname, search };
    const inside = pathname.startsWith('/assistant');
    if (inside) { if (convoWantedNow()) stopConversationMode(); return; }
    if (!prev || !prev.pathname.startsWith('/assistant/feed') || !voiceOn()) return;
    const q = new URLSearchParams(prev.search);
    const id = q.get('convo') || '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id)) return;
    void followConversation(id, q.get('thread') || 'general', q.get('sec') || undefined);
  }, [pathname, search]);
  // A brain screen has its own voice; a hidden tab shouldn't listen.
  useEffect(() => {
    const f = () => holdConversationMode(pathname.startsWith('/assistant') || document.visibilityState !== 'visible');
    f();
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [pathname]);
  useEffect(() => { if (ex && !quiet) setBubble(true); }, [ex, quiet]);
  useEffect(() => {
    if (!ex?.partner || cState === 'speaking' || cState === 'thinking') return;
    const t = window.setTimeout(() => setBubble(false), 25_000);
    return () => window.clearTimeout(t);
  }, [ex, cState]);
  // ALWAYS ORANGE unless AI is off for everything (founder 2026-12-03).
  const [allOff, setAllOff] = useState(aiOffEverywhere());
  useEffect(() => {
    const f = () => setAllOff(aiOffEverywhere());
    f();
    window.addEventListener('lichen:consent', f);
    return () => window.removeEventListener('lichen:consent', f);
  }, [pathname]);
  // The brain's own screens already ARE the brain.
  if (pathname.startsWith('/assistant')) return null;
  // A chat thread (phones) or the Inbox's split pane (desktop) has a composer
  // in the lower right — the circle rides above it (founder 2026-12-03).
  const chatThread = /^\/chat\/[^/]+$/.test(pathname);
  const deskChat = pathname === '/chat' || pathname.startsWith('/concierge');
  const live = cWanted && convoLive();
  const micTip = !cWanted ? 'Talk to your AI Partner from anywhere'
    : cState === 'hearing' ? 'Listening…' : cState === 'thinking' ? 'Thinking…' : cState === 'speaking' ? 'Speaking — tap to stop listening'
    : cState === 'paused' ? (live ? 'Paused here — it listens again when you leave this screen' : 'Tap to start listening')
    : cState === 'error' ? cNote : 'Listening for you — tap to stop';
  // While conversation mode runs, the brain opens the running conversation,
  // at its newest words, like reopening any conversation.
  const runningConvo = cWanted ? (ex?.convoId ?? storedConvo()) : null;
  const fol = cWanted ? followingConvo() : null;
  const convoPath = (id: string) => fol && fol.id === id
    ? `/assistant/feed?thread=${encodeURIComponent(fol.thread)}&convo=${id}${fol.sec ? `&sec=${encodeURIComponent(fol.sec)}` : ''}`
    : `/assistant/feed?thread=general&convo=${id}`;
  const talking = cWanted && quiet && (cState === 'thinking' || cState === 'speaking');
  const pos = (chatThread ? ' brainc__dock--high' : '') + (deskChat ? ' brainc__dock--deskchat' : '');
  return (
    <div className={'brainc__dock' + pos}>
      {bubble && ex && (
        <div ref={sayRef} className={'brainc__say' + (open ? ' is-open' : '')} role="status" aria-live="polite">
          {/* COLLAPSED = ONE RUNNING LINE: the reply as it's spoken, else what
              they said (founder 2026-12-05). The caret opens the last few
              exchanges; the × hides the words only — the mic keeps listening. */}
          <div className="brainc__say-bar">
            {!open && (
              <p className={'brainc__say-line' + (ex.partner ? '' : ' is-you')}>
                {ex.partner || ex.you}
              </p>
            )}
            {open && <span className="brainc__say-label">Your conversation</span>}
            <button type="button" className={'brainc__say-caret' + (open ? ' is-open' : '')}
              aria-expanded={open} aria-label={open ? 'Show one line' : 'Show more of the conversation'}
              title={open ? 'Show one line' : 'Show more'} onClick={toggleOpen}>
              <Icon name="chevron-right" size={15} />
            </button>
            <button type="button" className="brainc__say-x" aria-label="Hide the words — keep talking" title="Hide the words — keep talking" onClick={() => {
              setBubble(false); setQuiet(true);
              try { localStorage.setItem(QUIET_KEY, '1'); } catch { /* */ }
            }}>×</button>
          </div>
          {open && (
            <>
              <div className="brainc__say-log">
                {said.map((r) => (
                  <div key={r.at} className="brainc__say-ex">
                    <p className="brainc__say-you">{r.you}</p>
                    {r.partner
                      ? <p className="brainc__say-them">{r.partner}</p>
                      : <p className="brainc__say-wait"><span /><span /><span /></p>}
                  </div>
                ))}
              </div>
              {(ex.doors.length > 0 || ex.convoId) && (
                <div className="brainc__say-doors">
                  {ex.doors.slice(0, 2).map((d) => (
                    <button key={d.path} type="button" className="brainc__say-door" onClick={() => { navigate(d.path); }}>{d.label} ›</button>
                  ))}
                  {ex.convoId && (
                    <button type="button" className="brainc__say-link" onClick={() => navigate(convoPath(ex.convoId!))}>Open the conversation ›</button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
      {cState === 'error' && cNote && !bubble && hiddenNote !== cNote && (
        <p className="brainc__note" role="status">
          {cNote}
          <button type="button" className="brainc__note-x" aria-label="Dismiss" onClick={() => setHiddenNote(cNote)}>×</button>
        </p>
      )}
      {/* THE WORDS COME BACK WITHOUT LEAVING (founder 2026-12-05: "a way…
          besides clicking on the brain, get me back into seeing the text once
          I X out of it, that isn't clunky"). A small speech-bubble beside the
          mic, there only while voice is on and the words are hidden. */}
      {cWanted && quiet && !bubble && (
        <button type="button" className="brainc__words" aria-label="Show the words" title="Show the words"
          onClick={() => {
            setQuiet(false); try { localStorage.removeItem(QUIET_KEY); } catch { /* */ }
            if (ex) setBubble(true);
          }}>
          <Icon name="chat" size={13} />
        </button>
      )}
      {cWanted && <button type="button"
        className={'brainc__mic is-' + (cWanted ? cState : 'off') + (live ? ' is-live' : '')}
        aria-pressed={cWanted} aria-label={micTip} title={micTip}
        onClick={() => {
          if (cWanted && live) stopConversationMode();
          else void startConversationMode();
        }}>
        <Icon name="mic" size={18} />
        {cWanted && cState === 'hearing' && <span className="brainc__mic-ring" aria-hidden />}
      </button>}
    <button type="button" className={'brainc__fab' + (chatThread ? ' brainc__fab--high' : '') + (deskChat ? ' brainc__fab--deskchat' : '') + (allOff ? ' is-off' : '') + (talking ? ' is-talking is-' + cState : '')}
      onClick={() => navigate(runningConvo ? convoPath(runningConvo) : briefFor(pathname))}
      aria-label={allOff ? 'Open your AI Partner — AI is off everywhere' : runningConvo ? 'Open the conversation you are having' : 'Open your AI Partner here'}
      title={allOff ? 'AI is off everywhere — open your AI Partner to turn it on' : runningConvo ? 'Open the conversation — see everything said so far' : 'Your AI Partner — opens on this section'}>
      {/* THE BRAIN ITSELF IS THE DOOR (founder 2026-12-03: "instead of having
          the AI brain have a circle on the outline, just have the actual
          folds of the brain in the lower right"). */}
      <Icon name="brain" size={58} />
    </button>
    </div>
  );
}
