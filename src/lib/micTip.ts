import { isIosDevice, isStandaloneApp } from './topWindow';

/** THE REMEMBER-MY-MIC TIP (founder 2026-12-04: the iPhone kept asking for the
 *  microphone every time). A website can't change the browser's settings, but
 *  it can tell when "Allow" wasn't remembered (the permission still reads
 *  "prompt" after the person has said yes) and show the exact steps once.
 *  Shown after the SECOND time the mic was used, never again once dismissed
 *  or once the browser reports "granted". */
export type MicTip = 'ios-safari' | 'ios-app' | 'android' | 'other';

const USES = 'lichen.micUses';
const DONE = 'lichen.micTip.done';

function get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } }
function set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* private mode */ } }

export function noteMicUse() { set(USES, String((Number(get(USES)) || 0) + 1)); }
export function dismissMicTip() { set(DONE, '1'); }

export async function micTipToShow(): Promise<MicTip | null> {
  if (get(DONE) || (Number(get(USES)) || 0) < 2) return null;
  try {
    const st = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
    if (st && st.state !== 'prompt') return null; // granted (remembered) or denied (a different problem)
  } catch { /* browser can't say — fall through */ }
  const ua = navigator.userAgent;
  if (isIosDevice()) return isStandaloneApp() ? 'ios-app' : 'ios-safari';
  if (/Android/.test(ua)) return 'android';
  return 'other';
}

/** THE DENIED-MIC WORDS (founder 2026-12-05, the iPhone Home Screen app showed
 *  "allow it for this site" — there is no site setting there). Said only after
 *  a real refusal (NotAllowedError / not-allowed), in the steps for THIS device. */
export function micDeniedWords(again = 'tap the mic again'): string {
  const ua = navigator.userAgent;
  if (isIosDevice()) {
    // A refused or dismissed prompt in the Home Screen app keeps refusing, with no
    // prompt, until the app is closed — so reopening comes first.
    if (isStandaloneApp()) return `Close Lichen completely (swipe it away in the app switcher) and open it again, then ${again} — your iPhone will ask once more. If it still won’t ask: Settings → Apps → Safari → Microphone → Ask.`;
    if (/CriOS|FxiOS|EdgiOS/.test(ua)) return `Your iPhone blocked the microphone here. Open Settings → Apps → ${/CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : 'Edge'} → turn Microphone on, then ${again}.`;
    return `Safari blocked the microphone for Lichen. Tap aA in the address bar → Website Settings → Microphone → Allow, then ${again}.`;
  }
  if (/Android/.test(ua)) return `Your browser blocked the microphone for Lichen. Tap the icon left of the address → Permissions → Microphone → Allow, then ${again}.`;
  return `Your browser blocked the microphone for Lichen. Click the icon left of the address → Microphone → Allow, then ${again}.`;
}
