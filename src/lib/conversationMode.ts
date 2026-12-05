import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { askMicAllow, micDeniedWords } from './micTip';
import { postToAssistantFeed, type ScreenCtx } from './assistantFeedApi';
import { borrowWarmMic, dropWarmMic, parkMic, cloudSpeechOn, startCloudListening, setAudioSession, type CloudSession } from './cloudSpeech';
import { foregroundListening, hushAllListening, type DictationSession } from './dictation';
import { canListen, heardOwnWords, listenOnce, setVoiceOn, stopSpeaking, unlockSpeech, voiceOn, voiceReply } from './voice';
import { isIosDevice, isStandaloneApp } from './topWindow';
import { vlog, cut, sendVoiceLog } from './voiceLog';

/** CONVERSATION MODE (founder 2026-12-04: "I wanna be able to speak to my AI
 *  partner without keeping the AI partner box open, so I can navigate around
 *  the platform and give it instructions… have the little microphone on
 *  above it… whenever you speak to it, wherever you are on the platform, it
 *  responds to you… tracking where you are on the app and not necessarily
 *  assuming that that is what you're speaking about… almost like follow your
 *  eyes").
 *
 *  ONE listener for the whole app, switched on by the mic above the floating
 *  AI Partner and remembered per device. COST: Lichen holds the microphone
 *  itself and measures loudness on the device (free); only when someone is
 *  actually talking does it open Deepgram (billed per minute of audio), with
 *  the half-second before the gate opened sent first so the first word isn't
 *  lost. Silence costs nothing. Where Deepgram isn't set up it falls back to
 *  the browser's free engine.
 *
 *  Each thing said goes to one running conversation in the general thread,
 *  carrying what's on the screen (screen_ctx) so the reply can tell what
 *  "this" means; the reply is spoken, shown in a small bubble, and the mic
 *  opens again. */

export type ConvoState = 'off' | 'idle' | 'hearing' | 'thinking' | 'speaking' | 'paused' | 'error';
export interface Exchange { you: string; partner?: string; doors: { path: string; label: string }[]; convoId: string | null; at: number }

const KEY = 'lichen.convoMode';
const CONVO_KEY = 'lichen.convoMode.convo';
const GAP_MS = 6 * 3600_000;
// THE MIC FOLLOWS YOU OUT OF A CONVERSATION (founder 2026-12-05: "you have
// to click through to the AI partner to start a conversation, but you can
// navigate away… and have the listening follow me and have the partner
// conversation continue so that when I click back in… everything we've
// said… is recorded"). Conversation mode never starts from nowhere now: it
// starts when someone who had voice on in an AI Partner conversation walks
// out of it, and every word goes into THAT conversation, in its thread.
const FOLLOW_KEY = 'lichen.convoMode.follow';
interface Follow { id: string; thread: string; sec?: string; at: number }
function readFollow(): Follow | null {
  try { const f = JSON.parse(localStorage.getItem(FOLLOW_KEY) || 'null') as Follow | null; return f && Date.now() - f.at < GAP_MS ? f : null; } catch { return null; }
}
export const followingConvo = () => readFollow();

let state: ConvoState = 'off';
let note = '';
let last: Exchange | null = null;
let wanted = false;
try { wanted = localStorage.getItem(KEY) === '1'; } catch { /* */ }
const subs = new Set<() => void>();
const emit = () => { for (const f of subs) f(); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useConvoState = () => useSyncExternalStore(subscribe, () => state, () => 'off' as ConvoState);
export const useConvoNote = () => useSyncExternalStore(subscribe, () => note, () => '');
export const useConvoExchange = () => useSyncExternalStore(subscribe, () => last, () => null);
export const useConvoWanted = () => useSyncExternalStore(subscribe, () => wanted, () => false);
export const convoWanted = () => wanted;
export function clearExchange() { last = null; emit(); }
const set = (s: ConvoState, n = '') => { if (state === s && note === n) return; state = s; note = n; vlog('convo:' + s, n ? { n: cut(n) } : undefined); emit(); };
// A red mic reports itself (2026-12-05): the device's voice record goes to
// voice_diagnostics so the builder can see what broke without a screenshot.
const setErr = (n: string) => { set('error', n); sendVoiceLog('convo-error: ' + cut(n)); };

/* ── following your eyes ────────────────────────────────────────────── */
const trail: { path: string; title: string; at: number }[] = [];
let lastTap: { label: string; area?: string; at: number; img?: string } | null = null;
const clean = (t: string | null | undefined, n = 120) => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function screenTitle(): string {
  const t = document.querySelector('.top-bar__title, .top-bar__sectiontitle, main h1, h1');
  return clean(t?.textContent || document.title, 100);
}
/** A screen change (called by the floating partner on every navigation). */
export function noteScreen(path: string) {
  window.setTimeout(() => {
    const title = screenTitle();
    if (trail[0]?.path === path) { trail[0].title = title; return; }
    trail.unshift({ path, title, at: Date.now() });
    trail.length = Math.min(trail.length, 8);
  }, 700);
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => {
    const el = e.target as HTMLElement | null;
    if (!el || el.closest('.brainc__dock')) return;
    const hit = el.closest<HTMLElement>('img,button,a,[role=button],input,textarea,select,figure,li,[data-ai-label]') ?? el;
    if ((hit as HTMLInputElement).type === 'password') return;
    const label = clean(hit.dataset?.aiLabel || hit.getAttribute('aria-label') || (hit as HTMLImageElement).alt || hit.getAttribute('title')
      || (hit.tagName === 'IMG' ? 'a photo' : hit.textContent), 100);
    const box = hit.closest('[role=dialog], section, article, form, .feed-card, li, main');
    const area = clean(box?.querySelector('h1,h2,h3,legend,strong')?.textContent, 80);
    const img = (hit.tagName === 'IMG' ? hit : hit.querySelector('img')) as HTMLImageElement | null;
    const src = img?.currentSrc || img?.src || '';
    lastTap = { label: label || (hit.tagName === 'IMG' ? 'a photo' : hit.tagName.toLowerCase()), area: area || undefined, at: Date.now(), ...(src.startsWith('https://') ? { img: src } : {}) };
  }, { capture: true, passive: true });
}
function inView(el: Element) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
}
/** What the member is looking at right now. Read only when they speak. */
export function readScreen(): ScreenCtx {
  const now = Date.now();
  const ago = (t: number) => Math.round((now - t) / 1000);
  const dialogs = [...document.querySelectorAll('[role=dialog], [aria-modal=true]')].filter(inView)
    .map((d) => clean(d.querySelector('h1,h2,h3,strong')?.textContent || d.getAttribute('aria-label'), 80)).filter(Boolean).slice(0, 3);
  const headings = [...document.querySelectorAll('main h1, main h2, main h3, [role=dialog] h2, [role=dialog] h3')].filter(inView)
    .map((h) => clean(h.textContent, 80)).filter(Boolean).slice(0, 8);
  let visible = '';
  for (const el of document.querySelectorAll('main p, main li, main h2, main h3, main label, main button, [role=dialog] p, [role=dialog] label')) {
    if (visible.length > 1200) break;
    if (el.closest('.brainc__dock') || !inView(el)) continue;
    const t = clean(el.textContent, 160);
    if (t && !visible.includes(t)) visible += (visible ? ' · ' : '') + t;
  }
  const sel = clean(window.getSelection?.()?.toString(), 300);
  // THE PHOTOS IN VIEW (founder 2026-12-04: "read photos and not just text"):
  // the one just tapped first, then the biggest on screen — real web
  // addresses only (a private blob can't leave the browser), up to three.
  const photos: string[] = [];
  if (lastTap?.img && now - lastTap.at < 5 * 60_000) photos.push(lastTap.img);
  const imgs = [...document.querySelectorAll<HTMLImageElement>('img')]
    .filter((i) => !i.closest('.brainc__dock') && inView(i) && i.naturalWidth > 0)
    .map((i) => { const r = i.getBoundingClientRect(); return { src: i.currentSrc || i.src, area: r.width * r.height, w: r.width, h: r.height }; })
    .filter((x) => x.src.startsWith('https://') && x.w >= 80 && x.h >= 80)
    .sort((a, b) => b.area - a.area);
  for (const x of imgs) { if (photos.length >= 3) break; if (!photos.includes(x.src)) photos.push(x.src); }
  return {
    path: (location.pathname + location.search).slice(0, 300),
    title: screenTitle(),
    trail: trail.slice(0, 6).map((t) => ({ path: t.path.slice(0, 200), title: t.title, ago_s: ago(t.at) })),
    ...(lastTap && now - lastTap.at < 5 * 60_000 ? { last_tap: { label: lastTap.label, area: lastTap.area, ago_s: ago(lastTap.at) } } : {}),
    ...(dialogs.length ? { dialogs } : {}),
    ...(headings.length ? { headings } : {}),
    ...(visible ? { visible: visible.slice(0, 1200) } : {}),
    ...(sel ? { selection: sel } : {}),
    ...(photos.length ? { photos } : {}),
  };
}

/* ── a picture of the screen (computers; asked once per visit) ───────── */
let screen: MediaStream | null = null;
let screenVideo: HTMLVideoElement | null = null;
const canShareScreen = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia
  && !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
export const screenShared = () => !!screen;
/** Inside the tap: Chrome/Edge ask "Share this tab?" — once per visit. */
async function askForScreen() {
  if (screen || !canShareScreen()) return;
  try {
    const opts = { video: { displaySurface: 'browser', frameRate: 2 }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' } as DisplayMediaStreamOptions;
    screen = await navigator.mediaDevices.getDisplayMedia(opts);
    screen.getVideoTracks()[0]?.addEventListener('ended', () => { screen = null; screenVideo = null; emit(); });
    screenVideo = document.createElement('video');
    screenVideo.muted = true; screenVideo.playsInline = true; screenVideo.srcObject = screen;
    await screenVideo.play().catch(() => {});
    vlog('convo:screen-on');
  } catch { screen = null; vlog('convo:screen-refused'); }
  emit();
}
function dropScreen() { screen?.getTracks().forEach((t) => t.stop()); screen = null; screenVideo = null; }
/** One frame of the tab, uploaded privately for this one reply (the server
 *  reads it, then deletes it). */
async function snapScreen(): Promise<string | null> {
  const v = screenVideo;
  if (!screen || !v || !v.videoWidth) return null;
  document.body.classList.add('brainc-snapping');
  await new Promise((r) => setTimeout(r, 650));
  try {
    const scale = Math.min(1, 1440 / v.videoWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.72));
    if (!blob) return null;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const path = `${user.id}/screens/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await supabase.storage.from('drive').upload(path, blob, { contentType: 'image/jpeg' });
    return error ? null : path;
  } catch { return null; }
  finally { document.body.classList.remove('brainc-snapping'); }
}

/* ── the microphone and its gate ─────────────────────────────────────── */
let mic: MediaStream | null = null;
let ctx: AudioContext | null = null;
let proc: ScriptProcessorNode | null = null;
let ring: ArrayBuffer[] = [];
let floor = 0.01;
let loud = 0;
let session: CloudSession | DictationSession | null = null;
let held = false;          // paused by the app (a brain screen, the tab hidden)
let browserLoop = false;
// A failed connection never retries at once — each try costs a listening pass.
let fails = 0;
let quietUntil = 0;
const keepMicWarm = () => isIosDevice() && isStandaloneApp();
// TALKING OVER IT MEANS "I'VE READ IT" (founder 2026-12-04: "I don't need
// the AI agent to finish reading everything back to me before I reply… if I
// start talking, make it default that I've read what he said and I'm ready
// to take action on it"). On a computer the microphone stays open while the
// AI Partner speaks (the browser's echo cancelling takes out its own voice);
// clear, sustained talking above a higher bar stops the reply and starts
// listening, the half-second before included. Phones close the mic while it
// speaks — an iPhone plays replies muted while a mic is held.
const canBargeIn = () => !isIosDevice() && !/Android/i.test(navigator.userAgent);
let barge = 0;
let echo = 0;

const MIC_OPTS = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
const errName = (err: unknown) => (err as { name?: string })?.name || 'Error';
/** `fromTap`: called inside the person's tap. Outside a tap (a reply finished,
 *  coming back from the background) a phone may refuse the mic — that is a
 *  pause waiting for a tap, never an error (founder's iPhone, 2026-12-05:
 *  "Your microphone isn't available right now" right after reopening Lichen). */
async function openMic(fromTap = false): Promise<boolean> {
  if (mic && mic.getAudioTracks().every((t) => t.readyState === 'live')) { mic.getAudioTracks().forEach((t) => { t.enabled = true; }); }
  else {
    if (mic) { mic.getTracks().forEach((t) => t.stop()); mic = null; }
    // A mic another voice door left held is borrowed, not asked for twice —
    // an iPhone refuses a second capture ("The microphone didn't start").
    mic = borrowWarmMic();
    if (mic) vlog('convo:mic-borrowed');
    // An iPhone refuses a NEW microphone while its audio is in playback mode
    // (left there by the reply just spoken) — InvalidStateError, every time
    // (founder's Home Screen app, 2026-12-05). Ask for record mode first.
    if (!mic) setAudioSession('play-and-record');
    else try { mic = await navigator.mediaDevices.getUserMedia(MIC_OPTS); }
    catch (err) {
      let n = errName(err);
      vlog('convo:mic-error', { n, tap: fromTap });
      if (n !== 'NotAllowedError' && n !== 'SecurityError' && fromTap) {
        // One quiet retry — a mic still letting go of an earlier session.
        // Let go of anything else holding the mic first, then try once more.
        dropWarmMic(); hushAllListening(); setAudioSession('auto');
        await new Promise((r) => setTimeout(r, 600));
        setAudioSession('play-and-record');
        try { mic = await navigator.mediaDevices.getUserMedia(MIC_OPTS); vlog('convo:mic-retry-ok'); }
        catch (e2) { n = errName(e2); vlog('convo:mic-error', { n, tap: true, retry: true }); }
      }
      if (!mic) {
        if (!fromTap && n !== 'NotAllowedError') { set('paused', 'Tap the mic to keep talking'); return false; }
        setErr(n === 'NotAllowedError' || n === 'SecurityError' ? micDeniedWords()
          : 'The microphone didn’t start — tap it again, or close Lichen and reopen it.');
        return false;
      }
    }
  }
  setAudioSession('play-and-record');
  if (!ctx || ctx.state === 'closed') {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
  }
  void ctx.resume().catch(() => {});
  try { proc?.disconnect(); } catch { /* */ }
  const src = ctx.createMediaStreamSource(mic!);
  proc = ctx.createScriptProcessor(4096, 1, 1);
  const ratio = ctx.sampleRate / 16000;
  proc.onaudioprocess = (e) => {
    const talkingOver = state === 'speaking' && canBargeIn();
    if ((state !== 'idle' && !talkingOver) || held || session || foregroundListening() || Date.now() < quietUntil) { loud = 0; barge = 0; return; }
    const input = e.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    const rms = Math.sqrt(sum / input.length);
    const n = Math.floor(input.length / ratio);
    const out = new Int16Array(n);
    for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, input[Math.floor(i * ratio)])); out[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
    ring.push(out.buffer); if (ring.length > 8) ring.shift();
    if (talkingOver) {
      // A higher bar and about a third of a second of it, so a cough or the
      // last of its own voice getting through doesn't cut it off.
      // `echo` follows whatever of its own voice still reaches the mic, so
      // only a voice clearly louder than that counts as the person.
      const bar = Math.max(0.045, floor * 6, echo * 2.4);
      if (rms > bar) { if (++barge >= 4) { barge = 0; vlog('convo:barge-in', { rms: +rms.toFixed(3), echo: +echo.toFixed(3) }); stopSpeaking(); set('idle'); openSession(); } }
      else { barge = 0; echo = echo * 0.96 + rms * 0.04; }
      return;
    }
    // The room's own hum sets the floor; talking is well above it.
    const gate = Math.max(0.018, floor * 3.2);
    if (rms > gate) { if (++loud >= 2) openSession(); }
    else { loud = 0; floor = floor * 0.97 + rms * 0.03; }
  };
  src.connect(proc);
  proc.connect(ctx.destination);
  return true;
}
function quietMic() {
  // A held microphone keeps an iPhone in record mode (replies play quiet), so
  // it closes while the AI Partner thinks and speaks — except in the iPhone
  // Home Screen app, which would ask for the mic again every time.
  try { proc?.disconnect(); } catch { /* */ }
  proc = null;
  if (!mic) return;
  if (keepMicWarm()) mic.getAudioTracks().forEach((t) => { t.enabled = false; });
  else { mic.getTracks().forEach((t) => t.stop()); mic = null; }
  setAudioSession('auto');
}

function openSession() {
  if (session || !mic) return;
  const pre = ring; ring = []; loud = 0;
  set('hearing');
  let said = '';
  session = startCloudListening({
    stream: mic, preroll: pre, continuous: false,
    onPhrase: (p) => { said = p; },
    onError: (code) => {
      if (code === 'capped') { setErr('Today’s listening budget is used up — it resets tomorrow.'); return; }
      fails++;
      quietUntil = Date.now() + Math.min(60_000, 3000 * 2 ** (fails - 1));
      if (fails >= 3) setErr('Can’t reach the listening service right now — it will keep trying.');
    },
    onEnd: () => {
      session = null;
      if (said) { fails = 0; if (state === 'error') set('hearing'); }
      if (state === 'error') { window.setTimeout(() => { if (wanted && state === 'error' && mic) set('idle'); }, Math.max(0, quietUntil - Date.now())); return; }
      void heard(said);
    },
  });
}

async function heard(said: string) {
  said = said.trim();
  if (!wanted) return;
  if (!said || said.split(/\s+/).length < 2 && said.length < 4 || heardOwnWords(said)) {
    if (state === 'hearing') set('idle');
    return;
  }
  await send(said);
}

async function send(said: string) {
  set('thinking');
  last = { you: said, doors: [], convoId: null, at: Date.now() };
  emit();
  if (!canBargeIn()) quietMic();
  let convo: string | undefined;
  const follow = readFollow();
  if (follow) convo = follow.id;
  else try { const c = JSON.parse(localStorage.getItem(CONVO_KEY) || 'null'); if (c && Date.now() - c.at < GAP_MS) convo = c.id; } catch { /* */ }
  try {
    if (!voiceOn()) setVoiceOn(true);
    const scr = readScreen();
    const shot = await snapScreen();
    if (shot) scr.shot = shot;
    const row = await postToAssistantFeed(said, undefined, follow?.thread ?? 'general', undefined, convo, follow?.sec ? [follow.sec] : undefined, undefined, undefined, undefined, scr);
    const id = row.convo_id ?? null;
    try {
      if (follow) localStorage.setItem(FOLLOW_KEY, JSON.stringify({ ...follow, at: Date.now() }));
      else localStorage.setItem(CONVO_KEY, JSON.stringify({ id, at: Date.now() }));
    } catch { /* */ }
    if (last) last.convoId = id;
    emit();
    const reply = await waitForReply(id, row.created_at);
    if (!wanted) return;
    if (reply) {
      const doors = (reply.attachments ?? []).flatMap((a: { type?: string; path?: string; label?: string }) =>
        a?.type === 'app_link' && typeof a.path === 'string' && a.path.startsWith('/') ? [{ path: a.path, label: String(a.label ?? 'Open') }] : []);
      last = { ...(last as Exchange), partner: reply.body, doors };
      echo = 0; barge = 0;
      set('speaking');
      // A voice that fails to play is not a failed send — the words are in
      // the bubble; log it and carry on listening.
      try { await voiceReply(reply.body); }
      catch (err) { vlog('convo:speak-error', { n: errName(err), m: cut(String((err as Error)?.message ?? '')) }); }
    } else {
      setErr('Your AI Partner didn’t answer in time — open the conversation to see it.');
      await new Promise((r) => setTimeout(r, 2500));
    }
  } catch (e) {
    vlog('convo:send-error', { n: errName(e), m: cut(String((e as Error)?.message ?? '')) });
    setErr('That didn’t send — ' + ((e as Error).message || 'try again'));
    await new Promise((r) => setTimeout(r, 2500));
  }
  // Talked over: that new turn is already being heard — don't reset to idle.
  if (wanted && !session && state !== 'hearing' && state !== 'thinking') await resume();
}

interface ReplyRow { body: string; created_at: string; attachments: { type?: string; path?: string; label?: string }[] | null }
function waitForReply(convo: string | null, after: string): Promise<ReplyRow | null> {
  return new Promise((resolve) => {
    if (!convo) { resolve(null); return; }
    let done = false;
    const finish = (r: ReplyRow | null) => { if (done) return; done = true; window.clearInterval(poll); window.clearTimeout(cap); void supabase.removeChannel(ch); resolve(r); };
    const check = async () => {
      const { data } = await supabase.from('assistant_feed_posts').select('body, created_at, attachments')
        .eq('convo_id', convo).eq('author', 'claude').gt('created_at', after).order('created_at').limit(1);
      if (data?.[0]) finish(data[0] as ReplyRow);
    };
    const ch = supabase.channel(`convo-mode:${convo}:${Date.now()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'assistant_feed_posts', filter: `convo_id=eq.${convo}` },
        (p) => { const r = p.new as ReplyRow & { author?: string }; if (r.author === 'claude') finish(r); })
      .subscribe();
    const poll = window.setInterval(() => { void check(); }, 3000);
    const cap = window.setTimeout(() => finish(null), 120_000);
  });
}

/* ── the browser's free engine, where Deepgram isn't set up ──────────── */
async function runBrowserLoop() {
  if (browserLoop) return;
  browserLoop = true;
  while (wanted && !cloudSpeechOn()) {
    if (state !== 'idle' || held || document.visibilityState !== 'visible' || foregroundListening()) { await new Promise((r) => setTimeout(r, 400)); continue; }
    const l = listenOnce(undefined, true);
    session = { stop: l.stop };
    const said = await l.done;
    session = null;
    if (!wanted) break;
    if (said) { set('hearing'); await heard(said); }
    else await new Promise((r) => setTimeout(r, 500));
  }
  browserLoop = false;
}

async function resume(fromTap = false) {
  if (!wanted) return;
  vlog('convo:resume', { tap: fromTap, state, mic: !!mic && mic.getAudioTracks().every((t) => t.readyState === 'live') });
  if (cloudSpeechOn()) { if (!(await openMic(fromTap))) return; }
  set(held ? 'paused' : 'idle');
  if (!cloudSpeechOn()) void runBrowserLoop();
}

/** The mic above the floating partner. Call inside the tap. */
export async function startConversationMode() {
  askMicAllow();
  if (!cloudSpeechOn() && !canListen()) {
    setErr('This app can’t listen on this phone — open Lichen in Safari to talk with your AI Partner.');
    return;
  }
  wanted = true;
  try { localStorage.setItem(KEY, '1'); } catch { /* */ }
  unlockSpeech();
  if (!voiceOn()) setVoiceOn(true);
  // The screen ask must sit inside the tap too; the mic opens right after.
  // Where there's no screen to share (phones), never await before the mic —
  // getUserMedia must start inside the tap itself.
  if (canShareScreen()) await askForScreen();
  await resume(true);
}
/** Walking out of a voice conversation: keep listening, into it. No tap
 *  here — the mic the conversation's box just parked is borrowed; if the
 *  phone refuses, it waits as "tap the mic to keep talking". */
export async function followConversation(id: string, thread: string, sec?: string) {
  try { localStorage.setItem(FOLLOW_KEY, JSON.stringify({ id, thread, sec: sec || undefined, at: Date.now() })); } catch { /* */ }
  vlog('convo:follow', { thread });
  if (wanted && state !== 'off') return;
  if (!cloudSpeechOn() && !canListen()) return;
  wanted = true;
  try { localStorage.setItem(KEY, '1'); } catch { /* */ }
  if (!voiceOn()) setVoiceOn(true);
  await resume(false);
}
export function stopConversationMode() {
  wanted = false;
  try { localStorage.setItem(KEY, '0'); localStorage.removeItem(FOLLOW_KEY); } catch { /* */ }
  try { (session as CloudSession | null)?.abort?.() ?? session?.stop(); } catch { /* */ }
  session = null;
  stopSpeaking();
  quietMic();
  dropScreen();
  // Hand the mic back parked (the Home Screen app reuses it without a new
  // question — the conversation's own box picks it up), else close it.
  if (mic) { parkMic(mic); mic = null; }
  void ctx?.close().catch(() => {}); ctx = null;
  set('off');
}
/** Arriving with it remembered on: the mic can only open after a tap on a
 *  phone, so it waits as "paused — tap to talk" until then. */
export function restoreConversationMode() {
  if (!wanted || state !== 'off') return;
  set('paused', 'Tap the mic to start listening');
}
/** A brain screen (it has its own voice) or a hidden tab holds the listener. */
export function holdConversationMode(h: boolean) {
  if (held === h) return;
  held = h;
  if (!wanted) return;
  if (state === 'idle' && h) set('paused');
  else if (state === 'paused' && !h && (mic || !cloudSpeechOn())) set('idle');
  else if (state === 'paused' && !h && !mic) set('paused', 'Tap the mic to keep talking');
}
// THE HOME SCREEN APP LETS GO WHEN HIDDEN (2026-12-05): iOS ends a held mic
// while the app is in the background, so it's dropped cleanly and the next
// tap starts fresh instead of reaching for a dead track.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || !keepMicWarm() || !mic) return;
    vlog('convo:mic-dropped-hidden');
    try { (session as CloudSession | null)?.abort?.() ?? session?.stop(); } catch { /* */ }
    session = null;
    try { proc?.disconnect(); } catch { /* */ }
    proc = null;
    mic.getTracks().forEach((t) => t.stop());
    mic = null;
    setAudioSession('auto');
    if (wanted && state !== 'off') set('paused', 'Tap the mic to keep talking');
  });
}
/** Is the listener actually running (vs remembered-on but waiting for a tap)? */
export const convoLive = () => !!mic || browserLoop;
