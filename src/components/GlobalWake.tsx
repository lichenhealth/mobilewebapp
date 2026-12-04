import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { postToAssistantFeed } from '../lib/assistantFeedApi';
import { useConvoWanted } from '../lib/conversationMode';
import { applyHandsFreeCommand, canListen, handsFreeCommand, setVoiceOn, speak, startWakeWord, topWakeHandler, useWakeWanted } from '../lib/voice';

/** "HEY BRAIN" (founder 2026-11-26; since 2026-11-30 it belongs to
 *  HANDS-FREE — voice.ts). While hands-free with "Hey Brain" is on (or a
 *  screen claimed the wake words) and Lichen is open on screen, one wake
 *  listener runs for the whole app. Only a phrase that
 *  starts with "Hey Brain" / "Hey Claude" acts; the rest is never sent. By
 *  default the words go to the brain as a new message, voice mode turns on,
 *  and the reply is spoken; a screen that pushed a handler (a doc's Claude
 *  panel) hears them instead. */
export default function GlobalWake() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const wanted = useWakeWanted();
  // Conversation mode already listens for everything — one ear at a time.
  const convo = useConvoWanted();
  const navRef = useRef(navigate); navRef.current = navigate;
  useEffect(() => {
    if (!user || !wanted || convo || !canListen()) return;
    const w = startWakeWord((said) => {
      const h = topWakeHandler();
      if (h) { h(said); return; }
      // Spoken switches ("Hey Brain, turn off Hey Brain", "hands-free off").
      const c = handsFreeCommand(said) ?? (/^(?:off|stop)$/i.test(said.trim()) ? 'off' : null);
      if (c) { void speak(applyHandsFreeCommand(c)); return; }
      setVoiceOn(true);
      void postToAssistantFeed(said, undefined, 'general').then((row) => {
        navRef.current(`/assistant/feed?thread=general${row.convo_id ? `&convo=${row.convo_id}` : ''}`);
      }).catch(() => {});
    });
    return () => w.stop();
  }, [user, wanted, convo]);
  return null;
}
