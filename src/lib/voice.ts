import { useEffect, useState, useSyncExternalStore } from 'react';
import { supabase, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './supabase';
import { canDictate, foregroundListening, hushAllListening, startDictation, type DictationSession } from './dictation';

/** VOICE MODE (founder 2026-11-26: "give the brain the ability to speak, so
 *  we can talk back and forth… read my next step to me as I'm cooking" and
 *  "have voice mode be possible throughout the website, so you can talk to
 *  the brain with voice record and it can talk back").
 *
 *  The browser does both halves: its speech recognition hears you (Chrome
 *  sends the audio to Google's speech service to do that; Safari does much
 *  of it on the device), and its own voices read the reply on the device.
 *  Lichen itself never records or stores audio — only the words, as an
 *  ordinary message. One switch for the whole
 *  platform (remembered per device), so every brain opens the way you left
 *  it. Where a phone can't listen (an iPhone's installed app), voice mode
 *  still READS every reply aloud and the keyboard's own mic does the
 *  hearing. */

import { vlog, cut, sendVoiceLog } from './voiceLog';
import { readyToSpeak } from './cloudSpeech';
const KEY = 'lichen.voiceMode';
let on = false;
// VOICE MODE STARTS OFF EACH VISIT (founder 2026-12-03: "when I go into the
// brain, tap to talk is already selected"): it stays on while you're using
// it (across screens and the AI Partner bubble), but reopening Lichen after
// a while starts with plain typing — photo · mic · talk.
const STALE_MS = 15 * 60_000;
try {
  on = localStorage.getItem(KEY) === '1' && Date.now() - Number(localStorage.getItem(KEY + '.at') ?? 0) < STALE_MS;
  if (!on) localStorage.setItem(KEY, '0');
} catch { /* private window */ }
export function touchVoiceMode() { try { if (on) localStorage.setItem(KEY + '.at', String(Date.now())); } catch { /* */ } }
let speaking = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

// The AI Partner panel is its own frame with its own copy of this module:
// voice switched on there must reach the page around it (and back).
try {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) { const v = e.newValue === '1'; if (v !== on) { on = v; emit(); } }
  });
} catch { /* */ }
export function voiceOn(): boolean { return on; }
export function setVoiceOn(v: boolean) {
  vlog('voice-mode', v);
  on = v;
  try { localStorage.setItem(KEY, v ? '1' : '0'); localStorage.setItem(KEY + '.at', String(Date.now())); } catch { /* */ }
  if (!v) stopSpeaking();
  // Hands-free lives inside voice mode — voice off ends it too.
  if (!v && handsFree) { handsFree = false; try { localStorage.setItem(HKEY, '0'); } catch { /* */ } }
  emit();
}
export function useVoiceMode(): boolean { return useSyncExternalStore(subscribe, () => on, () => false); }
export function useSpeaking(): boolean { return useSyncExternalStore(subscribe, () => speaking, () => false); }

// THE BRAIN'S VOICE (founder 2026-11-27: "Can we change her voice?"): the
// device's own voices, chosen per device (voice names differ phone to
// computer). Unset = the device default for the person's language.
const VKEY = 'lichen.voiceName';
let voiceName = '';
try { voiceName = localStorage.getItem(VKEY) ?? ''; } catch { /* */ }
export function chosenVoiceName(): string { return voiceName; }

// HOW FAST IT TALKS (founder 2026-12-04: "he talks really slow… the gaps
// between sentences are about the same length as a gap between paragraphs
// should be"). One per-device speed for every voice — the natural voices
// play faster with their pitch kept, the device's voices take it as their
// rate. Brisk (1.2×) is the default; Profile → Privacy changes it.
const RKEY = 'lichen.voiceRate';
export const VOICE_RATES: { rate: number; label: string }[] = [
  { rate: 1, label: 'Relaxed' }, { rate: 1.2, label: 'Brisk' }, { rate: 1.35, label: 'Fast' }, { rate: 1.5, label: 'Faster' },
];
let voiceRate = 1.2;
try { const r = Number(localStorage.getItem(RKEY)); if (r >= 0.8 && r <= 2) voiceRate = r; } catch { /* */ }
export function chosenVoiceRate(): number { return voiceRate; }
export function setVoiceRate(r: number) {
  voiceRate = r;
  try { localStorage.setItem(RKEY, String(r)); } catch { /* */ }
  if (audioEl) { audioEl.defaultPlaybackRate = r; audioEl.playbackRate = r; }
  emit();
}
export function useVoiceRate(): number { return useSyncExternalStore(subscribe, () => voiceRate, () => 1.2); }
export function setVoiceName(n: string) {
  voiceName = n;
  try { if (n) localStorage.setItem(VKEY, n); else localStorage.removeItem(VKEY); } catch { /* */ }
  emit();
}
/** Voices for the person's language (English first if theirs is missing),
 *  the higher-quality ("Enhanced", "Premium", "Natural", Google) first. */
export function availableVoices(): SpeechSynthesisVoice[] {
  if (!canSpeak()) return [];
  const all = window.speechSynthesis.getVoices();
  const lang = (navigator.language || 'en-US').slice(0, 2).toLowerCase();
  let list = all.filter((v) => v.lang.toLowerCase().startsWith(lang));
  if (!list.length) list = all.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const score = (v: SpeechSynthesisVoice) => (/premium|enhanced|natural|neural|google/i.test(v.name) ? 0 : 1);
  return [...list].sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
}
/** Voices arrive late in some browsers — re-render when they do. */
export function useVoices(): SpeechSynthesisVoice[] {
  const [, force] = useState(0);
  useEffect(() => {
    if (!canSpeak()) return;
    const s = window.speechSynthesis;
    const h = () => force((n) => n + 1);
    s.addEventListener?.('voiceschanged', h);
    return () => s.removeEventListener?.('voiceschanged', h);
  }, []);
  return availableVoices();
}
// LICHEN'S DEFAULT PER KIND OF DEVICE (founder 2026-11-27: "a default voice
// for lichen users on iphone, and on android"): an admin hears voices on a
// device of that kind and makes one the default (platform_settings
// 'default_voices'). Used only where the device HAS that voice and the
// person hasn't chosen their own.
export type VoicePlatform = 'iphone' | 'android' | 'mac' | 'windows' | 'other';
export function devicePlatform(): VoicePlatform {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  if (/iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  if (/Mac/.test(ua)) return 'mac';
  if (/Windows/.test(ua)) return 'windows';
  return 'other';
}
export const PLATFORM_LABEL: Record<VoicePlatform, string> = { iphone: 'iPhone & iPad', android: 'Android', mac: 'Mac', windows: 'Windows', other: 'this kind of device' };
let defaults: Partial<Record<VoicePlatform, string>> = {};
let defaultsLoaded = false;
export function loadDefaultVoices(force = false) {
  if (defaultsLoaded && !force) return;
  defaultsLoaded = true;
  void supabase.from('platform_settings').select('value').eq('key', 'default_voices').maybeSingle()
    .then(({ data }) => { defaults = (data?.value as typeof defaults) ?? {}; emit(); });
}
export function defaultVoiceName(): string { loadDefaultVoices(); return defaults[devicePlatform()] ?? ''; }
export async function setDefaultVoice(name: string | null) {
  const { error } = await supabase.rpc('set_default_voice', { p_platform: devicePlatform(), p_name: name });
  if (error) throw new Error(error.message);
  loadDefaultVoices(true);
}
export function useDefaultVoiceName(): string { return useSyncExternalStore(subscribe, () => defaultVoiceName(), () => ''); }
function pickVoice(): SpeechSynthesisVoice | null {
  const all = window.speechSynthesis.getVoices();
  if (voiceName) { const v = all.find((x) => x.name === voiceName); if (v) return v; }
  const d = defaultVoiceName();
  return d ? all.find((x) => x.name === d) ?? null : null;
}

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
export const canListen = () => canDictate();

/** Words for the ear, not the eye: no markdown, links, emoji or arrows. */
export function forSpeech(text: string): string {
  return text
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\*\*|__|`+|#+\s/g, '')
    .replace(/[•›→←✓✔︎✨⚡]/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\.\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

let token = 0;
// What the brain last said, and when it stopped — so words that come back
// through the microphone are recognized as its own echo, not the person.
let lastSpoken = '';
let spokeUntil = 0;
const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
/** True when a heard phrase is just the brain's own reply coming back in
 *  (within 10s of speaking): most of its words appear, in order, in what
 *  the brain said. */
export function heardOwnWords(phrase: string): boolean {
  if (!lastSpoken || Date.now() - spokeUntil > 10_000) return false;
  const said = norm(lastSpoken);
  const heard = norm(phrase).split(' ').filter(Boolean);
  // Strict on purpose (founder 2026-11-27: voice "worked once, but then it
  // didn't work after"): a short reply sharing common words with the brain's
  // answer is the PERSON, not an echo. Only a real run of the brain's own
  // words counts — 4+ words found verbatim, or 6+ words nearly all from it.
  if (heard.length < 4) return false;
  if (said.includes(heard.join(' '))) return true;
  if (heard.length < 6) return false;
  const saidWords = new Set(said.split(' '));
  return heard.filter((w) => saidWords.has(w)).length / heard.length >= 0.9;
}
/** Speak `text`; resolves when done or stopped. Long text goes sentence by
 *  sentence — some engines cut a single long utterance off mid-way. */
export function speak(text: string): Promise<void> {
  if (!canSpeak()) return Promise.resolve();
  const clean = forSpeech(text);
  if (!clean) return Promise.resolve();
  vlog('speak:call', cut(clean));
  touchVoiceMode();
  closeVoiceStream();
  const my = ++token;
  // iPHONE SAFARI WENT SILENT (founder 2026-11-30: "Hear it… goes from voice
  // on to speaking, but it doesn't play"): two iOS traps. (1) cancel() then
  // speak() in the same tick drops the new utterance — cancel only when
  // something is actually playing, and give it a beat. (2) While a
  // microphone session ("Hey Brain" listening, voice mode) holds the audio
  // session, speech plays muted — after hushing the listeners, wait for the
  // phone to hand the audio back. unlockSpeech() runs first, inside the tap.
  const synth = window.speechSynthesis;
  const wasBusy = synth.speaking || synth.pending || (!!audioEl && !audioEl.paused);
  if (wasBusy) { try { synth.cancel(); } catch { /* */ } try { audioEl?.pause(); } catch { /* */ } endCurrent?.(); }
  speaking = true; emit();
  const hushed = hushAllListening();
  lastSpoken = clean; spokeUntil = Infinity;
  const wait = hushed ? 700 : wasBusy ? 150 : 0;
  const start = wait ? new Promise<void>((r) => window.setTimeout(r, wait)) : Promise.resolve();
  // Ask for the audio now — it arrives while the phone frees its speakers.
  const chunks = chunksOf(clean);
  prefetchClips(chunks);
  return start.then(() => readyToSpeak()).then(() => (my === token ? runChunks(chunks, my) : 'ok')).then(() => {
    if (my === token) { speaking = false; spokeUntil = Date.now(); emit(); }
  });
}

function chunksOf(clean: string): string[] {
  const parts = clean.match(/[^.!?]+[.!?]*|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [clean];
  // Join short sentences so the voice doesn't pause after every one.
  const chunks: string[] = [];
  for (const p of parts) {
    const last = chunks[chunks.length - 1];
    if (last && last.length + p.length < 180) chunks[chunks.length - 1] = `${last} ${p}`;
    else chunks.push(p);
  }
  return chunks;
}

// LICHEN'S NATURAL VOICES (founder 2026-12-03: "change the voice to be more
// realistic… I really like Orion… female 1 and male 5"): Deepgram's Aura-2
// voices, made by the speech-voice edge fn (the key never leaves the
// server, nothing is kept). ORION is the default; THALIA the other choice;
// the device's own voices stay as a free option — and the fallback whenever
// the natural voice can't play (offline, the daily cap, the service down).
// Stored in the same per-device setting: '' / 'lichen:orion' = Orion,
// 'lichen:thalia' = Thalia, 'device' = this device's usual voice, anything
// else = a device voice by name.
export type CloudVoice = 'orion' | 'thalia';
export const CLOUD_VOICES: { id: CloudVoice; key: string; label: string }[] = [
  { id: 'orion', key: '', label: 'Orion — natural, male (Lichen’s voice)' },
  { id: 'thalia', key: 'lichen:thalia', label: 'Thalia — natural, female' },
];
let cloudDownUntil = 0;
function cloudVoice(): CloudVoice | null {
  if (Date.now() < cloudDownUntil) return null;
  if (voiceName === 'lichen:thalia') return 'thalia';
  if (voiceName === '' || voiceName === 'lichen:orion') return 'orion';
  return null;
}
let audioEl: HTMLAudioElement | null = null;
function audio(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!audioEl) {
    audioEl = new Audio(); audioEl.preload = 'auto';
    const a = audioEl as HTMLAudioElement & { webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean };
    a.preservesPitch = true; a.webkitPreservesPitch = true; a.mozPreservesPitch = true;
    audioEl.defaultPlaybackRate = voiceRate;
  }
  return audioEl;
}
// A silent WAV — played inside a tap so iOS lets this element play later.
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
// NO DEAD AIR (same day). Two things made the gaps: (1) a streamed reply
// asked Deepgram for each sentence only once the sentence before had
// finished playing — every gap was a whole round trip; now each sentence is
// requested the moment it's written (prefetchClips) and waits ready. (2)
// every clip carries its own silence at both ends; the clip is measured on
// the device and played only from the first sound to the last, leaving a
// short, even breath between sentences.
interface Clip { url: string; start: number; end: number }
const LEAD_S = 0.03;   // keep a hair before the first sound
const TAIL_S = 0.16;   // and a short breath after the last — the sentence gap
const clips = new Map<string, Promise<Clip | null>>();
let decoder: OfflineAudioContext | null = null;
async function soundSpan(buf: ArrayBuffer): Promise<{ start: number; end: number }> {
  try {
    const OAC = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!OAC) return { start: 0, end: Infinity };
    decoder ??= new OAC(1, 1, 24000);
    const audioBuf = await decoder.decodeAudioData(buf.slice(0));
    const d = audioBuf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < d.length; i += 4) peak = Math.max(peak, Math.abs(d[i]));
    const thr = Math.max(0.004, peak * 0.04);
    let a = 0; while (a < d.length && Math.abs(d[a]) < thr) a++;
    let b = d.length - 1; while (b > a && Math.abs(d[b]) < thr) b--;
    if (b <= a) return { start: 0, end: Infinity };
    const sr = audioBuf.sampleRate;
    return { start: Math.max(0, a / sr - LEAD_S), end: Math.min(audioBuf.duration, b / sr + TAIL_S) };
  } catch { return { start: 0, end: Infinity }; }
}
async function cloudClip(text: string, voice: CloudVoice): Promise<Clip | null> {
  const { data } = await supabase.auth.getSession();
  const tok = data.session?.access_token;
  if (!tok) return null;
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/speech-voice`, {
      method: 'POST',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice }),
    });
    if (!r.ok || !(r.headers.get('content-type') ?? '').startsWith('audio')) { vlog('voice:cloud-fail', String(r.status)); return null; }
    const blob = await r.blob();
    const span = await soundSpan(await blob.arrayBuffer());
    return { url: URL.createObjectURL(blob), ...span };
  } catch (e) { vlog('voice:cloud-fail', String(e)); return null; }
}
function clipFor(text: string, voice: CloudVoice): Promise<Clip | null> {
  const k = voice + '|' + text;
  let p = clips.get(k);
  if (!p) { p = cloudClip(text, voice); clips.set(k, p); }
  return p;
}
function takeClip(text: string, voice: CloudVoice): Promise<Clip | null> {
  const p = clipFor(text, voice);
  clips.delete(voice + '|' + text);
  return p;
}
/** Start fetching these chunks' audio now, so they're ready when their turn comes. */
function prefetchClips(chunks: string[]) {
  const cv = cloudVoice();
  if (cv) for (const c of chunks) void clipFor(c, cv);
}
function dropClips() {
  for (const p of clips.values()) void p.then((c) => { if (c) URL.revokeObjectURL(c.url); });
  clips.clear();
}
// What the playing reply does when it's stopped mid-clip (a tap, or the
// person starting to talk) — without it the reply's promise never settled.
let endCurrent: (() => void) | null = null;
/** Plays chunks in the natural voice, fetching the next while one plays.
 *  'fallback' = the rest should go to the device voice. */
function runCloud(chunks: string[], my: number, voice: CloudVoice): Promise<'ok' | 'refused' | { fallback: number }> {
  const el = audio();
  if (!el) return Promise.resolve({ fallback: 0 });
  prefetchClips(chunks);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (r: 'ok' | 'refused' | { fallback: number }) => { if (settled) return; settled = true; if (endCurrent === stop) endCurrent = null; resolve(r); };
    const stop = () => finish('ok');
    endCurrent = stop;
    const next = async (i: number) => {
      if (my !== token || i >= chunks.length) { finish('ok'); return; }
      const c = await takeClip(chunks[i], voice);
      if (settled) { if (c) URL.revokeObjectURL(c.url); return; }
      if (my !== token) { if (c) URL.revokeObjectURL(c.url); finish('ok'); return; }
      if (!c) { cloudDownUntil = Date.now() + 10 * 60_000; finish({ fallback: i }); return; }
      let moved = false;
      let watch = 0;
      const go = () => {
        if (moved) return; moved = true; window.clearInterval(watch);
        el.onended = el.onerror = null; URL.revokeObjectURL(c.url); void next(i + 1);
      };
      el.onended = go;
      el.onerror = go;
      el.src = c.url;
      el.defaultPlaybackRate = voiceRate;
      el.playbackRate = voiceRate;
      if (c.start > 0) {
        await new Promise<void>((r) => {
          if (el.readyState >= 1) { r(); return; }
          const t = window.setTimeout(r, 800);
          el.onloadedmetadata = () => { window.clearTimeout(t); r(); };
        });
        el.onloadedmetadata = null;
        try { el.currentTime = c.start; } catch { /* */ }
      }
      try {
        await el.play(); vlog('speak:started', 'cloud');
        // Move on at the last sound, not at the end of the clip's silence.
        if (Number.isFinite(c.end)) watch = window.setInterval(() => {
          if (my !== token) { window.clearInterval(watch); return; }
          if (el.currentTime >= c.end) { el.pause(); go(); }
        }, 25);
      }
      catch (e) {
        moved = true; URL.revokeObjectURL(c.url);
        if (settled) return;
        vlog('speak:error', 'cloud-play ' + String((e as Error)?.name ?? e));
        // A refused play is the tap rule, not the voice — let the device try.
        if ((e as Error)?.name === 'NotAllowedError') { unlocked = false; sendVoiceLog('reply-not-spoken'); finish('refused'); }
        else finish({ fallback: i });
      }
    };
    void next(0);
  });
}

/** Plays chunks in order without cancelling what came before (so streamed
 *  sentences queue). Resolves 'refused' when the engine never started. */
function runChunks(chunks: string[], my: number): Promise<'ok' | 'refused'> {
  const cv = cloudVoice();
  if (!cv) return runDevice(chunks, my);
  return runCloud(chunks, my, cv).then((r) => (typeof r === 'string' ? r : runDevice(chunks.slice(r.fallback), my)));
}
function runDevice(chunks: string[], my: number): Promise<'ok' | 'refused'> {
  return new Promise((resolve) => {
    // A WATCHDOG (founder 2026-11-27: on iPhone Safari "it never stopped
    // having speaking be on"): iOS silently refuses speech no tap started,
    // and then never fires onend — `speaking` stuck true kept the mic shut
    // forever. Each chunk gets a deadline (never started in 2.5s, or ran far
    // past its length, or the engine says it's no longer speaking) and moves
    // on; the whole reply ends the same way.
    let finished = false;
    let timer = 0;
    const done = (how: 'ok' | 'refused' = 'ok') => {
      if (how === 'refused') { unlocked = false; vlog('speak:refused'); sendVoiceLog('reply-not-spoken'); }
      if (finished) return; finished = true; window.clearTimeout(timer);
      resolve(how);
    };
    const next = (i: number) => {
      window.clearTimeout(timer);
      if (my !== token || i >= chunks.length) { done(); return; }
      const u = new SpeechSynthesisUtterance(chunks[i]);
      let started = false;
      let moved = false;
      const go = () => { if (moved) return; moved = true; window.clearTimeout(timer); next(i + 1); };
      const words = chunks[i].split(/\s+/).length;
      const limit = 4000 + words * 600;
      const check = (t0: number) => {
        timer = window.setTimeout(() => {
          if (moved || my !== token) return;
          const synth = window.speechSynthesis;
          if (!started && Date.now() - t0 > 2500 && !synth.speaking) { try { synth.cancel(); } catch { /* */ } done('refused'); return; }
          if (started && !synth.speaking && !synth.pending) { go(); return; }
          if (Date.now() - t0 > limit) { try { synth.cancel(); } catch { /* */ } go(); return; }
          check(t0);
        }, 500);
      };
      u.onstart = () => { started = true; vlog('speak:started'); };
      const v = pickVoice();
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = navigator.language || 'en-US';
      // Device voices run a little slower than the natural ones at the same
      // rate, so they get most of the speed-up, not all of it.
      u.rate = Math.min(2, 1 + (voiceRate - 1) * 0.8);
      u.onend = go;
      u.onerror = (ev) => { vlog('speak:error', (ev as unknown as { error?: string })?.error); go(); };
      try { window.speechSynthesis.speak(u); check(Date.now()); } catch { done('refused'); }
    };
    next(0);
  });
}

// SPEAK AS IT WRITES (founder 2026-11-27, #1 of the gaps to the Claude app:
// the answer used to start out loud only once it was fully written). A
// voice-mode send opens a Realtime channel named by a random id it carries;
// assistant-feed broadcasts the reply's text as the model writes it
// (_shared/voiceStream.ts), and each finished sentence is spoken right away.
// When the saved reply lands, voiceReply speaks only what's left — or, if
// nothing streamed (or the server threw a draft away), the whole reply as
// before.
interface VoiceStream {
  ch: ReturnType<typeof supabase.channel>;
  text: string; upto: number; my: number;
  chain: Promise<unknown>; started: boolean;
  got: boolean; reset: boolean; ended: boolean; cut: boolean;
}
let vstream: VoiceStream | null = null;
// A list number ("2.") is not the end of a sentence — never spoken alone.
const SENTENCE_END = /(?<!(?:^|\s)\d{1,2})[.!?]["'”’)\]]*\s|\n(?=\s*\S)/g;
function streamSay(s: VoiceStream, seg: string) {
  if (s.cut || !on) return;
  const clean = forSpeech(seg);
  if (!clean) return;
  if (!s.started) {
    s.started = true;
    s.my = ++token;
    try { window.speechSynthesis.cancel(); } catch { /* */ }
    try { audioEl?.pause(); } catch { /* */ }
    endCurrent?.();
    speaking = true; emit();
    hushAllListening();
    lastSpoken = ''; spokeUntil = Infinity;
  } else if (s.my !== token) { s.cut = true; return; }
  lastSpoken = (lastSpoken + ' ' + clean).trim();
  const my = s.my;
  const chunks = chunksOf(clean);
  prefetchClips(chunks);
  s.chain = s.chain.then(async () => {
    if (my !== token) { s.cut = true; return; }
    await readyToSpeak();
    if (await runChunks(chunks, my) === 'refused') s.cut = true;
  });
}
function streamSettle(s: VoiceStream) {
  void s.chain.then(() => {
    if (s.started && s.my === token && s.ended) { speaking = false; spokeUntil = Date.now(); emit(); }
  });
}
function streamDelta(s: VoiceStream, t: string) {
  if (s.reset || s.ended) return;
  s.text += t; s.got = true;
  const rest = s.text.slice(s.upto);
  let cut = -1;
  SENTENCE_END.lastIndex = 0;
  for (let m = SENTENCE_END.exec(rest); m; m = SENTENCE_END.exec(rest)) cut = m.index + m[0].length;
  if (cut > 0) { streamSay(s, rest.slice(0, cut)); s.upto += cut; }
}
function streamEnd(s: VoiceStream) {
  if (s.ended || s.reset) return;
  s.ended = true;
  const rest = s.text.slice(s.upto);
  s.upto = s.text.length;
  if (rest.trim()) streamSay(s, rest);
  streamSettle(s);
}
function streamReset(s: VoiceStream) {
  if (s.reset) return;
  s.reset = true; s.cut = true;
  if (s.started && s.my === token) { token++; try { window.speechSynthesis.cancel(); } catch { /* */ } try { audioEl?.pause(); } catch { /* */ } speaking = false; emit(); }
}
export function closeVoiceStream() {
  if (!vstream) return;
  try { void supabase.removeChannel(vstream.ch); } catch { /* */ }
  vstream = null;
}
/** Open the channel for a voice-mode send (before the message is posted). */
export async function openVoiceStream(id: string): Promise<void> {
  closeVoiceStream();
  const ch = supabase.channel(`vs:${id}`, { config: { broadcast: { self: false } } });
  const s: VoiceStream = { ch, text: '', upto: 0, my: 0, chain: Promise.resolve(), started: false, got: false, reset: false, ended: false, cut: false };
  vstream = s;
  ch.on('broadcast', { event: 'd' }, ({ payload }) => { if (vstream === s) streamDelta(s, String((payload as { t?: string })?.t ?? '')); })
    .on('broadcast', { event: 'r' }, () => { if (vstream === s) streamReset(s); })
    .on('broadcast', { event: 'e' }, () => { if (vstream === s) streamEnd(s); });
  await new Promise<void>((resolve) => {
    const t = window.setTimeout(resolve, 1500);
    ch.subscribe((st) => { if (st === 'SUBSCRIBED') { window.clearTimeout(t); resolve(); } });
  });
}

/** iPhones only let speech start from a tap — call this inside one (voice
 *  switch, send, "tap here, then talk") and later replies can speak. */
let unlocked = false;
// Any tap anywhere unlocks speech — NOT gated on voice mode being on
// already (founder's dev queue, 2026-12-04: a reply didn't speak and
// "Read aloud" afterward made no sound either). "Read aloud" works whether
// voice mode is on or off, and the very tap that switches voice mode ON
// fires this listener BEFORE that state updates — so gating on `on` left
// both the toggle-on tap and every Read-aloud tap unable to unlock. The
// call is free to make on any tap: unlockSpeech() already no-ops unless a
// real user gesture is active, and does nothing once already unlocked.
if (typeof window !== 'undefined') {
  const g = () => { unlockSpeech(); };
  for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, g, { capture: true, passive: true });
}
export function unlockSpeech() {
  if (unlocked || !canSpeak()) return;
  // SAFARI STAYED SILENT (founder 2026-11-30: "it sends me a message back via
  // text, but it doesn't speak"): this used to run from speak() itself — on a
  // reply arriving with no tap — so iOS refused the silent utterance yet the
  // flag said "unlocked", and every later tap skipped the real unlock. Only a
  // call inside a tap counts now (where the browser can say so).
  const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  if (ua && !ua.isActive) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
    unlocked = true;
  } catch { /* */ }
  const el = audio();
  if (el) { try { el.src = SILENT; void el.play().catch(() => { /* */ }); } catch { /* */ } }
}

export function stopSpeaking() {
  token++;
  if (vstream) vstream.cut = true;
  try { window.speechSynthesis?.cancel(); } catch { /* */ }
  try { audioEl?.pause(); } catch { /* */ }
  dropClips();
  endCurrent?.();
  if (speaking) { speaking = false; emit(); }
}

/** Listen for one phrase. Resolves with what was said ('' on silence/stop). */
export function listenOnce(onPhrase?: (p: string) => void, background = false): { done: Promise<string>; stop: () => void } {
  let phrase = '';
  let session: DictationSession | null = null;
  const done = new Promise<string>((resolve) => {
    session = startDictation({
      onPhrase: (p) => { phrase = p; onPhrase?.(p); },
      onEnd: () => resolve(phrase.trim()),
      background,
    });
    if (!session) resolve('');
  });
  return { done, stop: () => session?.stop() };
}

/** A surface that just received the brain's reply calls this: in voice mode
 *  the reply is read aloud, then the composer is asked to listen again. */
export async function voiceReply(text: string) {
  if (!on) return;
  const s = vstream;
  if (s && s.got && !s.reset) {
    // It already spoke as it was written: finish what's left, nothing twice.
    if (s.cut) { closeVoiceStream(); return; }
    streamEnd(s);
    await s.chain;
    closeVoiceStream();
    if (s.cut) return;
  } else {
    closeVoiceStream();
    await speak(text);
  }
  // Let the speakers fall silent before the mic opens — engines report the
  // end of speech a beat before the last of it leaves the speakers.
  await new Promise((r) => setTimeout(r, 450));
  if (on && canListen() && !speaking) window.dispatchEvent(new Event('lichen:voice-listen'));
}

/** "HEY BRAIN" or "HEY CLAUDE" (founder 2026-11-26, both wake words: "or how about, hey brain";: "default claude listening when you
 *  speak to it, kinda like hey google"). While a screen holds this open and
 *  the tab is visible, recognition runs in a loop and only a phrase that
 *  STARTS WITH the wake words acts — everything else is dropped on the
 *  floor, never sent. "Hey Claude, how much butter?" asks at once; a bare
 *  "Hey Claude" answers "Yes?" and listens for the question. Paused while
 *  the brain is speaking, so it never hears itself. */
const WAKE = /\b(?:hey|hi|ok|okay)[,.!\s]+(?:claude|cloud|clawed|clod|claud|brain|brane|partner|pardner)\b[,.!?\s]*/i;
export function startWakeWord(onAsk: (said: string) => void): { stop: () => void } {
  let active = true;
  let cur: { stop: () => void } | null = null;
  const loop = async () => {
    while (active) {
      if (document.visibilityState !== 'visible' || speaking || foregroundListening()) { await new Promise((r) => setTimeout(r, 400)); continue; }
      const l = listenOnce(undefined, true);
      cur = l;
      const heard = await l.done;
      cur = null;
      if (!active) break;
      if (heardOwnWords(heard)) continue;
      const m = WAKE.exec(heard);
      if (m) {
        let q = heard.slice(m.index + m[0].length).trim();
        if (!q) {
          await speak('Yes?');
          if (!active) break;
          const l2 = listenOnce(); cur = l2;
          q = (await l2.done).trim(); cur = null;
        }
        if (q && active) onAsk(q);
      }
      // A refused or instantly-ended session: breathe before retrying.
      await new Promise((r) => setTimeout(r, heard ? 120 : 600));
    }
  };
  void loop();
  return { stop: () => { active = false; cur?.stop(); } };
}

/* ── TWO WAYS TO TALK (founder 2026-11-30, streamlined the same day: "it's
   either hands-free, where it says, say, hey, Claude, or hey, brain, and then
   the conversation one is not hands-free, and it's… say send to send, or
   press send, and those are our two options to keep it clean"):
   VOICE MODE — tap, talk, say "send" or tap the arrow; replies read aloud.
   HANDS-FREE — no taps at all: one wake listener (GlobalWake) acts only on
   what starts with "Hey Brain" / "Hey Claude", so other voices in the room
   are ignored and it can stay on. A brain screen pushes a handler so the
   words land in its conversation; elsewhere they go to the general thread.
   The old always-listen key (lichen.wakeAlways) is deliberately NOT read. */
const HKEY = 'lichen.handsFree';
let handsFree = false;
try { handsFree = on && localStorage.getItem(HKEY) === '1'; } catch { /* */ }
const handlers: ((said: string) => void)[] = [];
export function useHandsFree(): boolean { return useSyncExternalStore(subscribe, () => handsFree, () => false); }
export function handsFreeNow() { return handsFree; }
export function setHandsFree(v: boolean) {
  handsFree = v;
  try { localStorage.setItem(HKEY, v ? '1' : '0'); } catch { /* */ }
  if (v) setVoiceOn(true); else emit();
}
/** Spoken switches. Only a SHORT utterance counts (≤8 words), so talking
 *  ABOUT hands-free in a longer message never flips anything. "Turn on/off
 *  Hey Brain" means the same as hands-free on/off. */
export type HandsFreeCommand = 'on' | 'off';
const HF = '(?:hands?[\\s-]?free|hey[\\s,]+(?:brain|claude|partner))';
export function handsFreeCommand(text: string): HandsFreeCommand | null {
  const t = text.toLowerCase().replace(/[.!?,]+$/g, '').trim();
  if (!t || t.split(/\s+/).length > 8) return null;
  const has = (re: string) => new RegExp(re, 'i').test(t);
  if (has(`\\b(?:turn|switch|shut)\\s+off\\s+${HF}|${HF}\\s+off\\b|\\b(?:stop|end|exit|leave|no more)\\s+${HF}|\\bturn\\s+${HF}\\s+off\\b`)) return 'off';
  if (has(`\\b(?:turn|switch)\\s+on\\s+${HF}|${HF}\\s+(?:on|mode)\\b|\\bgo\\s+${HF}|\\bturn\\s+${HF}\\s+on\\b|^hands?[\\s-]?free$`)) return 'on';
  return null;
}
/** Applies a spoken switch and says what changed, out loud. */
export function applyHandsFreeCommand(c: HandsFreeCommand): string {
  if (c === 'on') { setHandsFree(true); return 'Hands-free is on. Say “Hey Brain” when you want me.'; }
  setHandsFree(false);
  return 'Hands-free is off. Say “send”, or tap the arrow, to send.';
}
export function useWakeWanted(): boolean {
  return useSyncExternalStore(subscribe, () => handsFree || handlers.length > 0, () => false);
}
/** A screen claims the wake words while mounted; returns the release. */
export function pushWakeHandler(fn: (said: string) => void): () => void {
  handlers.push(fn); emit();
  return () => { const i = handlers.lastIndexOf(fn); if (i >= 0) handlers.splice(i, 1); emit(); };
}
export function topWakeHandler(): ((said: string) => void) | null { return handlers[handlers.length - 1] ?? null; }
