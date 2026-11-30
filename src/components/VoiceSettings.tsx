import { canListen, canSpeak, chosenVoiceName, devicePlatform, PLATFORM_LABEL, setDefaultVoice, setVoiceName, useDefaultVoiceName, setHandsFree, setHandsFreeWake, setVoiceOn, speak, useHandsFree, useHandsFreeWake, useVoiceMode, useVoices } from '../lib/voice';
import { ensureLocalSpeech, usesLocalSpeech } from '../lib/dictation';
import {
  forgetLocalSpeech, localSpeechAgreed, localSpeechOnly, localSpeechSupported, setLocalSpeechOnly,
  useLocalSpeechPrefs, useLocalSpeechStatus, LOCAL_SPEECH_MB,
} from '../lib/localSpeech';
import { speechRecognition } from '../lib/dictation';
import { useAuth } from '../auth/AuthProvider';
import { useState } from 'react';
import { iosCantListen } from '../lib/browserHandoff';
import OpenInBrowser from './OpenInBrowser';
import './VoiceSettings.css';

/** THE AUDIO SETTINGS (founder 2026-11-26; since 2026-11-30 "Always listen"
 *  became HANDS-FREE, with "Hey Brain" an optional switch inside it). Per device — each phone or computer keeps
 *  its own choice. `compact` = the strip under a brain composer.
 *  Where this device hears with on-phone Whisper (2026-11-26: the iPhone
 *  home-screen app, or anyone who picks private listening), the words are
 *  made right here and the audio never leaves the device. */
export default function VoiceSettings({ compact = false }: { compact?: boolean }) {
  const voice = useVoiceMode();
  const hands = useHandsFree();
  const wake = useHandsFreeWake();
  useLocalSpeechPrefs();
  const st = useLocalSpeechStatus();
  const listen = canListen();
  const local = usesLocalSpeech();
  const browserCanToo = !!speechRecognition() && localSpeechSupported();
  // The iPhone home-screen app recommends the browser hand-off even though
  // the on-phone listener could run here — Apple's recognition is far faster
  // and more accurate (founder 2026-11-26).
  const iosApp = iosCantListen();
  const voices = useVoices();
  const vname = chosenVoiceName();
  const { isAdmin } = useAuth();
  const dflt = useDefaultVoiceName();
  const hasDflt = !!dflt && voices.some((v) => v.name === dflt);
  const [dMsg, setDMsg] = useState('');
  const plat = PLATFORM_LABEL[devicePlatform()];
  const sample = (name: string) => { setVoiceName(name); void speak('Hi, this is how I sound.'); };
  if (!canSpeak()) return compact ? null : <p className="vset__fine">This browser can’t speak or listen — try Safari or Chrome.</p>;
  return (
    <div className={'vset' + (compact ? ' vset--compact' : '')}>
      {!compact && (
        <label className="vset__row">
          <input type="checkbox" checked={voice} onChange={(e) => setVoiceOn(e.target.checked)} />
          <span><strong>Voice mode</strong> — the brain reads its replies aloud, and listens for your answer.</span>
        </label>
      )}
      {voices.length > 1 && (
        <div className="vset__voice">
          <label className="vset__voicelab">
            <strong>Voice</strong>
            <select className="vset__select" value={vname}
              onChange={(e) => { setDMsg(''); sample(e.target.value); }}>
              <option value="">{hasDflt ? `Lichen’s voice (${dflt})` : 'This device’s usual voice'}</option>
              {voices.map((v) => <option key={v.voiceURI} value={v.name}>{v.name}</option>)}
            </select>
          </label>
          <button type="button" className="vset__link" onClick={() => void speak('Hi, this is how I sound.')}>Hear it</button>
          {isAdmin && !compact && vname && vname !== dflt && (
            <button type="button" className="vset__link"
              onClick={() => void setDefaultVoice(vname).then(() => setDMsg(`Lichen will use ${vname} on ${plat} for everyone who has that voice and hasn’t picked their own.`)).catch((e) => setDMsg(e.message))}>
              Make this Lichen’s voice on {plat}
            </button>
          )}
          {isAdmin && !compact && dflt && (
            <button type="button" className="vset__link"
              onClick={() => void setDefaultVoice(null).then(() => setDMsg(`${plat} goes back to each device’s usual voice.`)).catch((e) => setDMsg(e.message))}>
              Clear Lichen’s {plat} voice
            </button>
          )}
          {dMsg && <p className="vset__fine" style={{ flexBasis: '100%', margin: 0 }}>{dMsg}</p>}
        </div>
      )}
      <label className={'vset__row' + (listen ? '' : ' is-off')}>
        <input type="checkbox" checked={hands && listen} disabled={!listen}
          onChange={(e) => { const v = e.target.checked; if (!v) { setHandsFree(false); return; } void ensureLocalSpeech('talk').then((ok) => { if (ok) setHandsFree(true); }); }} />
        <span>
          <strong>Hands-free</strong> — talk with the brain without touching the screen: pause and it sends, it answers aloud, then listens again.
          {listen && !iosApp
            ? ' Listens only while Lichen is open on your screen.'
            : iosApp
              ? ' Best in Safari — Lichen opens there signed in with hands-free on, using Apple’s speech recognition. On an iPhone only Safari can listen — not the home-screen app, and not Chrome.'
              : ' This browser can’t listen — try Chrome or Safari.'}
          {local && listen && ' Uses more battery while on.'}
        </span>
      </label>
      {hands && listen && (
        <label className="vset__row vset__row--nested">
          <input type="checkbox" checked={wake} onChange={(e) => setHandsFreeWake(e.target.checked)} />
          <span><strong>Only answer when I start with “Hey Brain”</strong> (or “Hey Claude”) — for keeping hands-free on all day, or when other people are talking nearby. You can also just say “turn on Hey Brain” or “turn off Hey Brain”.</span>
        </label>
      )}
      {iosApp && <OpenInBrowser flags={{ voice: '1', hf: '1' }} />}
      {!compact && browserCanToo && (
        <label className="vset__row">
          <input type="checkbox" checked={localSpeechOnly()}
            onChange={(e) => {
              const v = e.target.checked;
              if (!v || localSpeechAgreed()) { setLocalSpeechOnly(v); return; }
              // Mark the preference first so the sheet knows Lichen's own
              // listener is the one being set up; undo if they back out.
              setLocalSpeechOnly(true);
              void ensureLocalSpeech('text').then((ok) => { if (!ok) setLocalSpeechOnly(false); });
            }} />
          <span><strong>Hear me on this device only</strong> — private listening: your words are made right here instead of by your browser’s speech service.</span>
        </label>
      )}
      {local && localSpeechAgreed() && (st.state === 'loading' || st.state === 'error') && (
        <p className="vset__fine">{st.state === 'loading' ? `Getting the listener ready on this device… ${st.pct}%` : 'The on-device listener couldn’t load — check your connection and try the mic again.'}</p>
      )}
      {!compact && listen && (
        <p className="vset__fine">
          {local
            ? 'This device turns what you say into words itself, with open-source Whisper — the audio is never sent anywhere, and Lichen never records or keeps it. Only the words you send leave your device.'
            : 'Your browser turns speech into words (Chrome sends the audio to Google’s speech service; Safari does much of it on the device). Lichen never records or keeps audio — only the words you send.'}
          {local && localSpeechAgreed() && !compact && <> <button type="button" className="vset__link" onClick={() => forgetLocalSpeech()}>Turn off on-device listening</button></>}
        </p>
      )}
    </div>
  );
}
