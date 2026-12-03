import { useEffect, useRef } from 'react';
import { cloudLevel, cloudLevelLive } from '../lib/cloudSpeech';

/** THE RUNNING TICKER (founder 2026-11-30, from a screenshot of Claude's own
 *  recording bar: "I need them to move up and down with my voice… And I like
 *  the running ticker where it just goes left and kind of goes off the
 *  screen"). A row of bars that scrolls left; each new bar on the right is
 *  how loud you are right now, and silence draws small dots.
 *
 *  Where it can (a computer in Chrome or Edge), the height is the
 *  microphone's real loudness. On phones and Safari a second microphone
 *  stream can stop the speech engine hearing, so there the bars follow the
 *  engine's own "sound heard" signal and each word it catches. Nothing is
 *  recorded — loudness is read and thrown away frame by frame. */

function realMicOK(): boolean {
  const ua = navigator.userAgent;
  const mobile = /Android|iP(hone|ad|od)|Mobile/.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return !mobile && /(Chrome|Edg)\//.test(ua) && !!navigator.mediaDevices?.getUserMedia;
}

const STEP_MS = 75;   // a new bar this often
const BAR_W = 3;      // px
const GAP = 3;        // px

export default function VoiceTicker({ active, pulse = 0, sound = false, className = '' }: {
  active: boolean;
  /** Bumps each time the engine hears new words. */
  pulse?: number;
  /** The engine says it hears sound/speech right now. */
  sound?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const kick = useRef(0);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  useEffect(() => { if (active) kick.current = Date.now(); }, [pulse, active]);

  useEffect(() => {
    if (!active) return;
    const canvas = ref.current;
    if (!canvas) return;
    let stop = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let buf: Uint8Array<ArrayBuffer> | null = null;
    // Deepgram listening already holds the mic and reads its loudness.
    if (!cloudLevelLive() && realMicOK()) {
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then((s) => {
        if (stop) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s;
        try {
          const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          ctx = new AC();
          analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          buf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
          ctx.createMediaStreamSource(s).connect(analyser);
        } catch { analyser = null; }
      }).catch(() => { /* fall back to the engine's signals */ });
    }
    const bars: number[] = [];
    let peak = 0;          // loudest sample since the last bar
    let voiced = 0;        // smoothed synthetic level
    let last = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      if (stop) return;
      // Real loudness, sampled every frame, the peak kept for the next bar.
      if (analyser && buf) {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
        peak = Math.max(peak, Math.min(1, Math.sqrt(sum / buf.length) * 6));
      }
      if (cloudLevelLive()) peak = Math.max(peak, cloudLevel());
      if (now - last >= STEP_MS) {
        last = now;
        let lvl: number;
        if (cloudLevelLive()) { lvl = peak < 0.06 ? 0 : peak; peak = 0; }
        else if (analyser) { lvl = peak < 0.06 ? 0 : peak; peak = 0; }
        else {
          const talking = soundRef.current || Date.now() - kick.current < 700;
          const target = talking ? 0.3 + Math.random() * 0.7 : 0;
          voiced += (target - voiced) * 0.6;
          lvl = voiced < 0.08 ? 0 : voiced;
        }
        bars.push(lvl);
        draw();
      }
      raf = requestAnimationFrame(frame);
    };
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      const g = canvas.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.fillStyle = getComputedStyle(canvas).color;
      const fit = Math.floor(w / (BAR_W + GAP));
      if (bars.length > fit) bars.splice(0, bars.length - fit);
      // Newest on the right; older ones march off to the left.
      const x0 = w - bars.length * (BAR_W + GAP);
      for (let i = 0; i < bars.length; i++) {
        const bh = Math.max(BAR_W, bars[i] * h);
        const x = x0 + i * (BAR_W + GAP);
        const y = (h - bh) / 2;
        g.beginPath();
        if (g.roundRect) g.roundRect(x, y, BAR_W, bh, BAR_W / 2); else g.rect(x, y, BAR_W, bh);
        g.fill();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
      void ctx?.close().catch(() => {});
    };
  }, [active]);

  return <canvas ref={ref} className={'vticker ' + className} aria-hidden="true" />;
}
