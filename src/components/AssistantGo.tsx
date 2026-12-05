import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { sentToPartnerRecently } from '../lib/assistantFeedApi';
import { inCompanion, tellParent } from '../lib/companion';

// OPEN IT FOR THEM (founder 2026-12-05: "open up a draft it had created or
// open up an email for me… open any part of Lichen and take action for me").
// When the AI Partner's reply carries {type:'go', path}, the app walks there
// — from any screen, typed or spoken, conversation mode included. Only on
// the device that just asked, only for a fresh reply, and only to an in-app
// path (the server checks too).
type Att = { type?: string; path?: string };

function okPath(p: unknown): p is string {
  return typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && p.length <= 400 && !/[\\\s<>"']/.test(p) && !/^\/[a-z]+:/i.test(p);
}

export default function AssistantGo() {
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!user) return;
    const ch = supabase
      .channel(`assistant-go:${user.id}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'assistant_feed_posts', filter: `profile_id=eq.${user.id}` },
        (payload) => {
          const row = payload.new as { author?: string; attachments?: Att[] | null; created_at?: string };
          if (row.author !== 'claude' || !Array.isArray(row.attachments)) return;
          const go = row.attachments.find((a) => a?.type === 'go');
          if (!go || !okPath(go.path)) return;
          if (!sentToPartnerRecently()) return;
          if (row.created_at && Date.now() - new Date(row.created_at).getTime() > 3 * 60_000) return;
          const path = go.path;
          // Let the reply be seen/heard a beat before the screen moves.
          window.setTimeout(() => {
            if (inCompanion()) { tellParent({ type: 'lichen:navigate', path }); return; }
            const cur = window.location.pathname + window.location.search + window.location.hash;
            if (cur !== path) navigate(path);
          }, 900);
        })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [user, navigate]);

  return null;
}
