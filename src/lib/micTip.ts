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
