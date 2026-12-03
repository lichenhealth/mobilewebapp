/** The app's OWN top window, even from inside the AI Partner panel's frame
 *  (founder 2026-12-03: voice in the panel on her iPhone home-screen app did
 *  nothing). The panel is a same-origin iframe, and an iframe answers
 *  "am I the installed app?" about itself — wrongly. Ask the top window. */
export function topWin(): Window {
  try {
    if (window.top && window.top !== window) { void window.top.location.href; return window.top; }
  } catch { /* cross-origin parent: fall back to this window */ }
  return window;
}

export function isIosDevice(): boolean {
  return /iP(hone|ad|od)/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** True inside the iPhone/iPad home-screen app — from the panel's frame too. */
export function isStandaloneApp(): boolean {
  const w = topWin();
  const nav = w.navigator as unknown as { standalone?: boolean };
  return !!(w.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true
    || window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as unknown as { standalone?: boolean }).standalone === true);
}
