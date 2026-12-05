import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { loadPrompts, markPrompt, promptSeen } from '../lib/promptsApi';
import { MIC_ALLOW_TOPIC, dismissMicTip, micAllowWords, micGranted } from '../lib/micTip';
import './MicAllowStep.css';

/** THE ONE-TIME MICROPHONE STEP (founder 2026-12-05). The first time a member
 *  taps any mic, a small card names the exact setting that makes this device
 *  remember "Allow". Once per member; × or "Got it" both count as answered.
 *  It waits a beat so the browser's own permission question comes first. */
export default function MicAllowStep() {
  const { user } = useAuth();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!user) return;
    let t = 0;
    const f = async () => {
      await loadPrompts(user.id);
      if (promptSeen(MIC_ALLOW_TOPIC)) return;
      if (await micGranted()) { void markPrompt(user.id, MIC_ALLOW_TOPIC); return; }
      t = window.setTimeout(async () => {
        if (await micGranted()) { void markPrompt(user.id, MIC_ALLOW_TOPIC); return; }
        setShow(true);
      }, 1800);
    };
    window.addEventListener('lichen:mic-allow', f);
    return () => { window.removeEventListener('lichen:mic-allow', f); window.clearTimeout(t); };
  }, [user]);
  if (!show || !user) return null;
  const w = micAllowWords();
  const done = () => { setShow(false); dismissMicTip(); void markPrompt(user.id, MIC_ALLOW_TOPIC); };
  return (
    <div className="micallow" role="dialog" aria-label="Let Lichen use your microphone">
      <button type="button" className="micallow__x" aria-label="Skip" onClick={done}>×</button>
      <p className="micallow__title">Set your microphone to Allow — once</p>
      <p className="micallow__steps">{w.steps}</p>
      <p className="micallow__fine">{w.ifNot}{w.appNote ? ' ' + w.appNote : ''}</p>
      <button type="button" className="btn btn-primary micallow__ok" onClick={done}>Got it</button>
    </div>
  );
}
