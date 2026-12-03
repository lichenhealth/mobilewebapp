import { useState } from 'react';
import { PageHead } from '../components/PageHead';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { canDictate, speechRecognition, startDictation } from '../lib/dictation';
import { speak, unlockSpeech, voiceOn } from '../lib/voice';
import { isIosDevice, isStandaloneApp } from '../lib/topWindow';
import { iosCantListen } from '../lib/browserHandoff';
import { clearVoiceLog, cut, readVoiceLog, vlog } from '../lib/voiceLog';
import './VoiceCheck.css';

/** THE VOICE CHECK (founder 2026-12-03: "can you observe me trying to use it
 *  and figure out what's going wrong?"). One tap: listens for a few seconds,
 *  checks the microphone, reads a sentence aloud, then sends what the phone
 *  ACTUALLY did — plus the voice flight-recorder log from recent tries — to
 *  the builder. Nothing is sent before the tap. */

function browserName(ua: string) {
  if (/CriOS/.test(ua)) return 'Chrome (iPhone)';
  if (/FxiOS/.test(ua)) return 'Firefox (iPhone)';
  if (/EdgiOS|Edg\//.test(ua)) return 'Edge';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'Other';
}

export default function VoiceCheck() {
  const { user } = useAuth();
  const [step, setStep] = useState<string | null>(null);
  const [heard, setHeard] = useState('');
  const [lines, setLines] = useState<string[]>([]);
  const [sent, setSent] = useState<'no' | 'yes' | 'fail'>('no');
  const ua = navigator.userAgent;
  const w = window as unknown as { webkitSpeechRecognition?: unknown; SpeechRecognition?: unknown };
  const env = {
    device: isIosDevice() ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : 'Computer',
    homeScreenApp: isStandaloneApp(),
    browser: browserName(ua),
    engineExists: !!(w.webkitSpeechRecognition || w.SpeechRecognition),
    lichenWillListen: !!speechRecognition(),
    canDictate: canDictate(),
    iosCantListen: iosCantListen(),
    speechSynthesis: 'speechSynthesis' in window,
    voiceModeOn: voiceOn(),
    ua,
  };
  const add = (s: string) => setLines((l) => [...l, s]);

  async function run() {
    setLines([]); setHeard(''); setSent('no');
    const tests: Record<string, unknown> = {};
    unlockSpeech();
    vlog('check:start', { home: env.homeScreenApp, browser: env.browser });
    // 1 — listening, started inside the tap (iPhones require it).
    setStep('Listening — say “testing one two three”…');
    const got: string[] = [];
    let err = '';
    const done = new Promise<void>((resolve) => {
      const s = startDictation({
        continuous: true,
        onPhrase: (p) => { got.push(p); setHeard(p); },
        onError: (c) => { err = c; },
        onEnd: () => resolve(),
      });
      if (!s) { tests.listen = 'Lichen did not start listening here'; resolve(); return; }
      window.setTimeout(() => s.stop(), 7000);
    });
    await done;
    tests.listenHeard = cut(got.join(' '));
    tests.listenError = err || null;
    add(tests.listen ? String(tests.listen)
      : got.length ? `Heard you: “${cut(got[got.length - 1])}”` : `Heard nothing${err ? ` (error: ${err})` : ''}`);
    // 2 — the microphone itself.
    setStep('Checking the microphone…');
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      st.getTracks().forEach((t) => t.stop());
      tests.mic = 'allowed'; add('Microphone: allowed');
    } catch (e) {
      tests.mic = String((e as Error)?.name || e); add(`Microphone: refused (${tests.mic})`);
    }
    // 3 — speaking.
    setStep('Reading a sentence aloud…');
    const t0 = Date.now();
    await speak('This is your AI Partner. If you can hear me, speaking works.');
    tests.speakMs = Date.now() - t0;
    add(Date.now() - t0 > 1500 ? 'Speaking: played' : 'Speaking: may not have played (finished instantly)');
    // 4 — send.
    setStep('Sending the results to Claude…');
    const { error } = await supabase.from('voice_diagnostics').insert({ report: { env, tests, log: readVoiceLog() } });
    setSent(error ? 'fail' : 'yes');
    if (!error) clearVoiceLog();
    setStep(null);
  }

  return (
    <div className="vcheck">
      <PageHead />
      <h1 className="vcheck__title">Voice check</h1>
      <p className="vcheck__lead">One tap tests listening, your microphone and speaking on this phone, then sends Claude
        exactly what happened — including your recent voice tries — so the problem can be found.</p>
      <dl className="vcheck__env">
        <div><dt>Device</dt><dd>{env.device}</dd></div>
        <div><dt>Where</dt><dd>{env.homeScreenApp ? 'Home-screen app' : env.browser}</dd></div>
        <div><dt>Listening</dt><dd>{env.lichenWillListen ? 'available here' : env.engineExists ? 'held back here' : 'not offered by this browser'}</dd></div>
      </dl>
      {!user ? <p className="vcheck__lead">Sign in first, so the results reach Claude.</p> : (
        <button type="button" className="vcheck__go" disabled={!!step} onClick={() => { void run(); }}>
          {step ?? 'Run the voice check'}
        </button>
      )}
      {heard && step && <p className="vcheck__heard">“{heard}”</p>}
      {lines.length > 0 && <ul className="vcheck__res">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {sent === 'yes' && <p className="vcheck__ok">Sent to Claude ✓ — tell Claude in the chat that you ran it.</p>}
      {sent === 'fail' && <p className="vcheck__err">Couldn’t send — check your connection and run it again.</p>}
      {env.homeScreenApp && (
        <p className="vcheck__lead">Tip: run it once here in the home-screen app, then once in Safari at lichen.health/voice-check.</p>
      )}
    </div>
  );
}
