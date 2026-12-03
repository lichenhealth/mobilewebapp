/** THE VOICE FLIGHT RECORDER (founder 2026-12-03: "can you observe me trying
 *  to use it and figure out what's going wrong?"). Every voice step writes a
 *  line here — the tap, what the phone was judged to be, whether listening
 *  started, what it heard, any error — kept on this device (last 200 lines,
 *  localStorage, shared by the AI Partner panel's frame and the page). The
 *  /voice-check page shows it and, on the person's tap, sends it to the
 *  builder (voice_diagnostics). Words heard are cut to 40 characters. */
const KEY = 'lichen.voiceLog';

export interface VoiceLogLine { t: string; ev: string; frame: boolean; d?: unknown }

export function vlog(ev: string, d?: unknown) {
  try {
    const frame = window.top !== window;
    const lines: VoiceLogLine[] = JSON.parse(localStorage.getItem(KEY) || '[]');
    lines.push({ t: new Date().toISOString().slice(11, 23), ev, frame, ...(d === undefined ? {} : { d }) });
    localStorage.setItem(KEY, JSON.stringify(lines.slice(-200)));
  } catch { /* private window */ }
}
export function readVoiceLog(): VoiceLogLine[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
export function clearVoiceLog() { try { localStorage.removeItem(KEY); } catch { /* */ } }
export const cut = (s: string) => (s.length > 40 ? s.slice(0, 40) + '…' : s);
