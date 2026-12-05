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

/** THE ONE-TIME "SET YOUR MICROPHONE TO ALLOW" STEP (founder 2026-12-05: meet it
 *  once up front instead of being asked every session). Shown the first time a
 *  member taps any mic, and inside the install walkthrough — once per MEMBER
 *  (member_prompts topic 'mic-allow'), never once permission reads 'granted'. */
export const MIC_ALLOW_TOPIC = 'mic-allow';

export interface MicAllowWords { steps: string; ifNot: string; appNote?: string }

export function micAllowWords(): MicAllowWords {
  const ua = navigator.userAgent;
  const ifNot = 'If you leave it on Ask, your phone will ask each time you open Lichen.';
  if (isIosDevice()) {
    if (isStandaloneApp()) return {
      steps: 'Settings → Apps → Safari → Microphone → Allow',
      ifNot,
      appNote: 'iPhone may still ask once each time you open the Home Screen app — that’s Apple’s rule.',
    };
    if (/CriOS|FxiOS|EdgiOS/.test(ua)) {
      const app = /CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : 'Edge';
      return { steps: `Settings → Apps → ${app} → Microphone → Allow`, ifNot };
    }
    return { steps: 'In Safari, tap aA in the address bar → Website Settings → Microphone → Allow', ifNot };
  }
  if (/Android/.test(ua)) return {
    steps: 'Tap the icon left of the address → Permissions → Microphone → Allow (choose “While visiting the site”, not “Only this time”)',
    ifNot,
  };
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|Edg\//.test(ua);
  return {
    steps: safari
      ? 'Safari menu → Settings for lichen.health → Microphone → Allow'
      : 'Click the icon left of the address → Microphone → Allow',
    ifNot: 'If you leave it on Ask, your browser will ask each time you open Lichen.',
  };
}

/** True when the browser already remembers "Allow" for the microphone. */
export async function micGranted(): Promise<boolean> {
  try {
    const st = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
    return st?.state === 'granted';
  } catch { return false; }
}

let askedThisLoad = false;
/** Any mic tap calls this; MicAllowStep decides whether this member still needs it. */
export function askMicAllow() {
  if (askedThisLoad) return;
  askedThisLoad = true;
  try { window.dispatchEvent(new Event('lichen:mic-allow')); } catch { /* */ }
}
