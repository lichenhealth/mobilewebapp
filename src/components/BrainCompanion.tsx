import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { aiOffEverywhere } from '../lib/assistantConsentApi';
import { Icon } from './Icon';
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

export default function BrainCompanion() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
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
  return (
    <button type="button" className={'brainc__fab' + (chatThread ? ' brainc__fab--high' : '') + (deskChat ? ' brainc__fab--deskchat' : '') + (allOff ? ' is-off' : '')}
      onClick={() => navigate(briefFor(pathname))}
      aria-label={allOff ? 'Open your AI Partner — AI is off everywhere' : 'Open your AI Partner here'}
      title={allOff ? 'AI is off everywhere — open your AI Partner to turn it on' : 'Your AI Partner — opens on this section'}>
      {/* THE BRAIN ITSELF IS THE DOOR (founder 2026-12-03: "instead of having
          the AI brain have a circle on the outline, just have the actual
          folds of the brain in the lower right"). */}
      <Icon name="brain" size={58} />
    </button>
  );
}
