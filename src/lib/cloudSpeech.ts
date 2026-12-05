import { isIosDevice, isStandaloneApp } from './topWindow';
import { supabase } from './supabase';
import { vlog, cut } from './voiceLog';

/** LICHEN HEARS YOU THROUGH DEEPGRAM (founder 2026-12-03: "the recording
 *  where the decibels go up… seems to be just for show… there's a very long
 *  lag for text to show up… that's a big priority").
 *
 *  The browser engines can't do both jobs on a phone: iPhone Safari hands
 *  words over only when you stop, and Lichen couldn't open a second mic to
 *  read your real loudness. Here Lichen opens the microphone ONCE, reads its
 *  loudness for the ticker, and streams the sound to Deepgram's live
 *  speech-to-text, which sends words back as you speak. It works in the
 *  iPhone home-screen app too (a web page may open the mic there; it was
 *  only Apple's own recognizer that was walled off).
 *
 *  The Deepgram key never reaches the phone: the speech-token edge function
 *  hands out a 30-second pass good for opening one connection. Lichen keeps
 *  no audio; Deepgram is asked not to train on it (mip_opt_out). */

const STATUS_KEY = 'lichen.cloudSpeech';
let available: boolean | null = (() => {
  try { const v = localStorage.getItem(STATUS_KEY); return v === '1' ? true : v === '0' ? false : null; } catch { return null; }
})();

/** Ask the server once per sign-in whether cloud speech is set up. */
export async function primeCloudSpeech(): Promise<void> {
  try {
    const { data } = await supabase.functions.invoke('speech-token', { body: { mode: 'status' } });
    available = !!(data as { available?: boolean } | null)?.available;
    try { localStorage.setItem(STATUS_KEY, available ? '1' : '0'); } catch { /* */ }
  } catch { /* keep the last answer */ }
}
/** Can this device listen through Deepgram right now? (Synchronous — read
 *  inside a tap.) */
export function cloudSpeechOn(): boolean {
  return available === true && typeof WebSocket !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

// The live session's loudness, 0–1, for the voice ticker.
let level = 0;
let live = 0;
export const cloudLevelLive = () => live > 0;
export const cloudLevel = () => level;

// THE PHONE TALKS BACK AGAIN (founder 2026-12-03: with Deepgram on, voice
// mode stopped reading replies aloud in the iPhone app). Opening the mic
// puts the iPhone's audio into record mode — speech afterwards plays muted
// or out of the earpiece. Lichen now says when the mic is in use and hands
// the audio back for playback when it's done, and speech waits a beat
// after the mic is released (WebKit's navigator.audioSession, iOS 16.4+;
// elsewhere a no-op).
type AudioSessionNav = Navigator & { audioSession?: { type: string } };
export function setAudioSession(type: 'auto' | 'playback' | 'play-and-record') {
  try { const a = (navigator as AudioSessionNav).audioSession; if (a && a.type !== type) a.type = type; } catch { /* */ }
}
let releasedAt = 0;
/** Before speaking: give the phone its speakers back. */
export async function readyToSpeak(): Promise<void> {
  if (live > 0) return;
  setAudioSession('playback');
  const wait = releasedAt + 700 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

// KEEP THE MIC READY IN THE HOME SCREEN APP (founder 2026-12-04, trying it:
// the iPhone Home Screen app can't remember "Allow", so every fresh
// microphone opening asked again). There, a finished session PARKS its
// microphone — muted, not closed — for a few minutes, and the next session
// reuses it without a new question. The known risk: while the mic is held,
// iPhones may play replies quieter. Everywhere else the mic closes as before.
const WARM_MS = 3 * 60_000;
let warm: MediaStream | null = null;
let warmTimer = 0;
const keepWarm = () => isIosDevice() && isStandaloneApp();
function dropWarm() {
  window.clearTimeout(warmTimer);
  warm?.getTracks().forEach((t) => t.stop());
  warm = null;
}
// Hidden in the Home Screen app: iOS ends the held mic anyway — let go of it
// cleanly so the next tap opens a fresh one (2026-12-05).
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && warm) { vlog('cloud:mic-dropped-hidden'); dropWarm(); }
  });
}
/** Conversation mode borrows the mic the dictation box left held, rather
 *  than asking for a second one an iPhone refuses (2026-12-05). */
export function borrowWarmMic(): MediaStream | null { return takeWarm(); }
export function dropWarmMic() { dropWarm(); }
/** Park a mic another door held (muted, reusable in the Home Screen app; closed elsewhere). */
export function parkMic(s: MediaStream) { releaseMic(s); }
function takeWarm(): MediaStream | null {
  const w = warm;
  window.clearTimeout(warmTimer);
  warm = null;
  if (!w) return null;
  const tracks = w.getAudioTracks();
  if (!tracks.length || tracks.some((t) => t.readyState !== 'live')) { vlog('cloud:warm-ended'); w.getTracks().forEach((t) => t.stop()); return null; }
  tracks.forEach((t) => { t.enabled = true; });
  vlog('cloud:mic-reused');
  return w;
}
function releaseMic(s: MediaStream | null) {
  if (!s) return;
  if (!keepWarm()) { s.getTracks().forEach((t) => t.stop()); return; }
  if (warm && warm !== s) dropWarm();
  s.getTracks().forEach((t) => { t.enabled = false; });
  warm = s;
  window.clearTimeout(warmTimer);
  warmTimer = window.setTimeout(() => { vlog('cloud:mic-closed'); dropWarm(); }, WARM_MS);
}

const SILENCE_STOP_MS = 60_000;   // a mic left open with nobody talking stops itself
const MAX_SESSION_MS = 15 * 60_000;

export interface CloudSession { stop: () => void; abort: () => void }

/** DOES IT READ FINISHED? (founder 2026-12-05, via Main: conversation mode
 *  sent "Will you look up the Lakewood" on a breath mid-sentence.) A quick
 *  pause sends only a sentence that reads complete; one that ends on a little
 *  joining word, a comma, or a bare request ("look up the Lakewood" with no
 *  ending mark) waits for a longer pause. Deterministic, words only. */
const JOINERS = new Set(('the a an and or but so of to for with in on at from by about into onto '
  + 'my your our their his her its this that these those some any no '
  + 'is are was were be been am will would could should can may might must do does did have has had '
  + 'i you we they he she it if then than because when while where which who what how like as '
  + 'up out over after before just also really please um uh hmm well').split(' '));
const DANGLING = new Set('the a an and or but of my your our their um uh'.split(' '));
export function phraseReadsDone(text: string): 'done' | 'unfinished' | 'unsure' {
  const t = text.trim();
  if (!t) return 'unfinished';
  if (/[,;:\-–—]$/.test(t) || /\.\.\.$|…$/.test(t)) return 'unfinished';
  const words = t.toLowerCase().replace(/[^a-z0-9'\s]/g, ' ').split(/\s+/).filter(Boolean);
  const last = words[words.length - 1] ?? '';
  // An ending mark settles it, unless it lands on a word nothing can end on
  // ("look up the." is still mid-thought; "what time is it?" is done).
  if (/[.?!]$/.test(t)) return DANGLING.has(last) ? 'unfinished' : 'done';
  return JOINERS.has(last) ? 'unfinished' : 'unsure';
}
const HOLD_DONE_MS = 700;      // a breath after a complete sentence
const HOLD_UNSURE_MS = 1400;   // after the 1.2s utterance end: ~2.6s of quiet
const HOLD_UNFINISHED_MS = 3200; // a dangling word: ~4.4s of quiet

export function startCloudListening(opts: {
  onPhrase: (phrase: string) => void;
  onEnd: () => void;
  continuous?: boolean;
  onError?: (code: string) => void;
  onInterim?: (rough: string) => void;
  onSound?: (on: boolean) => void;
  /** CONVERSATION MODE (2026-12-04): a microphone the caller already holds
   *  (its listening gate). The session uses it and leaves it open. */
  stream?: MediaStream;
  /** The sound just before the gate opened (16kHz, 16-bit), sent first so
   *  the opening word isn't lost while the connection opens. */
  preroll?: ArrayBuffer[];
}): CloudSession {
  let ended = false;
  let stopping = false;
  let ws: WebSocket | null = null;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let proc: ScriptProcessorNode | null = null;
  const queue: ArrayBuffer[] = [...(opts.preroll ?? [])];
  const borrowed = !!opts.stream;
  const letGo = (m: MediaStream | null) => { if (!borrowed) releaseMic(m); };
  const finals: string[] = [];
  let rough = '';
  let lastSpeech = Date.now();
  let speaking = false;
  const started = Date.now();
  let timer = 0;
  let hold = 0;
  live++;

  const phrase = () => finals.join(' ').replace(/\s+/g, ' ').trim();
  // One utterance (continuous off): a sentence that reads done sends after a
  // breath; one that reads unfinished waits longer. Only new WORDS cancel a
  // wait (Deepgram's SpeechStarted also fires on noise, and would strand it).
  const maybeEnd = (why: 'final' | 'utterance') => {
    const p = phrase();
    if (!p) return;
    const read = phraseReadsDone(p);
    if (read === 'done' && why === 'utterance') { end(); return; }
    // Deepgram marks a sentence done after only 0.3s — a breath. A sentence
    // that reads done gets a short grace (talking again cancels it); anything
    // else waits for the utterance end at least.
    if (why === 'final' && read !== 'done') return;
    window.clearTimeout(hold);
    const wait = read === 'done' ? HOLD_DONE_MS : read === 'unfinished' ? HOLD_UNFINISHED_MS : HOLD_UNSURE_MS;
    vlog('cloud:hold', { read, wait, text: cut(p) });
    hold = window.setTimeout(() => { if (!ended) end(); }, wait);
  };
  const cleanup = () => {
    window.clearInterval(timer);
    window.clearTimeout(hold);
    try { proc?.disconnect(); } catch { /* */ }
    letGo(stream); stream = null;
    releasedAt = Date.now();
    void ctx?.close().catch(() => {}).finally(() => { releasedAt = Date.now(); setAudioSession('auto'); });
    if (!ctx) setAudioSession('auto');
    try { if (ws && ws.readyState <= 1) ws.close(); } catch { /* */ }
  };
  const end = (keepRough = true) => {
    if (ended) return;
    ended = true;
    live = Math.max(0, live - 1);
    level = 0;
    if (keepRough && rough) { finals.push(rough); rough = ''; opts.onInterim?.(''); opts.onPhrase(phrase()); }
    else if (rough) { rough = ''; opts.onInterim?.(''); }
    if (speaking) { speaking = false; opts.onSound?.(false); }
    cleanup();
    vlog('cloud:end', { text: cut(phrase()) });
    opts.onEnd();
  };
  const fail = (code: string) => { if (ended) return; vlog('cloud:error', { code }); opts.onError?.(code); end(); };

  // 1. The microphone — opened inside the tap so phones allow it.
  setAudioSession('play-and-record');
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
    void ctx.resume().catch(() => {});
  } catch { /* fail below */ }
  const reused = opts.stream ?? takeWarm();
  if (!reused) setAudioSession('play-and-record'); // playback mode refuses a new mic on iPhone
  (reused ? Promise.resolve(reused) : navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })).then((s) => {
    if (ended) { letGo(s); return; }
    stream = s;
    if (!ctx) { fail('start'); return; }
    vlog('cloud:mic-on', { rate: ctx.sampleRate });
    const src = ctx.createMediaStreamSource(s);
    proc = ctx.createScriptProcessor(4096, 1, 1);
    const ratio = ctx.sampleRate / 16000;
    proc.onaudioprocess = (e) => {
      if (ended) return;
      const input = e.inputBuffer.getChannelData(0);
      // Loudness for the ticker.
      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      level = Math.min(1, Math.sqrt(sum / input.length) * 6);
      // Down to 16kHz, 16-bit — what Deepgram is told to expect.
      const n = Math.floor(input.length / ratio);
      const out = new Int16Array(n);
      for (let i = 0; i < n; i++) {
        const v = Math.max(-1, Math.min(1, input[Math.floor(i * ratio)]));
        out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
      }
      if (ws && ws.readyState === 1) ws.send(out.buffer);
      else if (queue.length < 60) queue.push(out.buffer);
    };
    src.connect(proc);
    proc.connect(ctx.destination);
  }).catch((err) => {
    const name = (err as { name?: string })?.name ?? '';
    vlog('cloud:mic-error', { n: name || 'Error' });
    fail(name === 'NotAllowedError' || name === 'SecurityError' ? 'not-allowed' : 'audio-capture');
  });

  // 2. The pass, then the connection.
  void supabase.functions.invoke('speech-token', { body: { mode: 'token' } }).then(({ data, error }) => {
    if (ended) return;
    const d = data as { available?: boolean; token?: string; reason?: string } | null;
    if (error || !d?.token) {
      if (d?.reason === 'not_set_up' || d?.reason === 'provider') { available = false; try { localStorage.setItem(STATUS_KEY, '0'); } catch { /* */ } }
      fail(d?.reason === 'capped' ? 'capped' : 'network');
      return;
    }
    const q = new URLSearchParams({
      model: 'nova-3', language: (navigator.language || 'en-US').startsWith('en') ? 'en-US' : 'multi',
      encoding: 'linear16', sample_rate: '16000', channels: '1',
      interim_results: 'true', smart_format: 'true', punctuate: 'true',
      endpointing: '300', utterance_end_ms: '1200', vad_events: 'true', mip_opt_out: 'true',
    });
    try { ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${q}`, ['bearer', d.token]); }
    catch { fail('network'); return; }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      vlog('cloud:open');
      while (queue.length) ws?.send(queue.shift()!);
    };
    ws.onmessage = (ev) => {
      if (ended) return;
      let m: {
        type?: string; is_final?: boolean; speech_final?: boolean;
        channel?: { alternatives?: { transcript?: string }[] };
      };
      try { m = JSON.parse(String(ev.data)); } catch { return; }
      if (m.type === 'SpeechStarted') {
        lastSpeech = Date.now();
        if (!speaking) { speaking = true; opts.onSound?.(true); }
        return;
      }
      if (m.type === 'UtteranceEnd') {
        if (speaking) { speaking = false; opts.onSound?.(false); }
        if (!opts.continuous) maybeEnd('utterance');
        return;
      }
      if (m.type !== 'Results') return;
      const t = (m.channel?.alternatives?.[0]?.transcript ?? '').trim();
      if (t) { lastSpeech = Date.now(); window.clearTimeout(hold); }
      if (m.is_final) {
        if (t) { finals.push(t); opts.onPhrase(phrase()); }
        if (rough) { rough = ''; opts.onInterim?.(''); }
        if (m.speech_final && !opts.continuous) maybeEnd('final');
      } else if (t !== rough) {
        rough = t;
        opts.onInterim?.(t);
      }
    };
    ws.onerror = () => { if (!stopping) fail('network'); };
    ws.onclose = () => { if (!ended) end(); };
  });

  // 3. A mic left open with nobody talking stops itself — Deepgram bills
  // for streamed audio, silence included.
  timer = window.setInterval(() => {
    if (ended) return;
    const now = Date.now();
    if (now - lastSpeech > SILENCE_STOP_MS || now - started > MAX_SESSION_MS) { vlog('cloud:auto-stop'); session.stop(); }
  }, 2000);

  const session: CloudSession = {
    stop: () => {
      if (ended || stopping) return;
      stopping = true;
      try { proc?.disconnect(); } catch { /* */ }
      letGo(stream); stream = null;
      // Ask Deepgram for its last words, then close.
      try { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'CloseStream' })); else end(); } catch { end(); }
      window.setTimeout(() => end(), 1500);
    },
    abort: () => end(false),
  };
  return session;
}
