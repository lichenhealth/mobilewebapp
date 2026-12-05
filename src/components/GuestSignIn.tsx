import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';

// GUEST LOGIN (founder 2026-12-05): one sign-in for everything someone has
// joined as a guest. The link goes to the email on their own guest row —
// never an address typed here — so only the owner of that inbox gets in.
export default function GuestSignIn({ kind, token }: { kind: 'course' | 'event' | 'booking' | 'post'; token?: string }) {
  const { user } = useAuth();
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'member' | 'err'>('idle');
  const [msg, setMsg] = useState('');
  if (!token || user) return null;
  const go = async () => {
    setState('busy');
    const { data, error } = await supabase.functions.invoke('guest-signin', { body: { kind, token } });
    const d = (data ?? {}) as { ok?: boolean; member?: boolean; sent_to?: string; error?: string };
    if (d.member) { setState('member'); return; }
    if (d.ok) { setState('sent'); setMsg(d.sent_to ?? 'your email'); return; }
    let words = d.error ?? '';
    if (!words && error && 'context' in error) {
      try { words = ((await (error as { context: Response }).context.json()) as { error?: string }).error ?? ''; } catch { /* keep generic */ }
    }
    setState('err'); setMsg(words || 'That didn’t work just now — please try again.');
  };
  return (
    <p className="gev__guestsignin">
      {state === 'sent' ? <>Check your email — we sent a one-tap sign-in to <b>{msg}</b>.</>
        : state === 'member' ? <>That email is already on Lichen. <Link className="gev__joinlink" to="/login">Sign in</Link> to see it all in one place.</>
        : state === 'err' ? <>{msg}</>
        : (
          <>Joined more than one thing as a guest?{' '}
            <button type="button" className="gev__joinlink gev__linkbtn" disabled={state === 'busy'} onClick={() => void go()}>
              {state === 'busy' ? 'Sending…' : 'Get one sign-in for all of it'}
            </button> — no password, and it becomes your membership if you ever join.</>
        )}
    </p>
  );
}
