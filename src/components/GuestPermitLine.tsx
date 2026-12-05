import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

/** "Your 2nd of 3" on a guest page (founder 2026-12-04: GUEST PERMITS — and
 *  JOIN PROMPTS INVITE, NEVER THREATEN). Reads through the page's own token;
 *  says nothing until this guest has used at least one. `nonce` re-reads it
 *  after the guest acts (an RSVP, a booking, an order). */
const NOUN = { event: 'events', booking: 'bookings', post: 'purchases' } as const;
const NTH = ['', '1st', '2nd', '3rd'];

export default function GuestPermitLine({ kind, token, nonce }: {
  kind: keyof typeof NOUN; token: string; nonce?: unknown;
}) {
  const [used, setUsed] = useState(0);
  useEffect(() => {
    let live = true;
    if (!token) return;
    supabase.rpc('guest_permit_status_for', { p_kind: kind, p_token: token }).then(({ data }) => {
      if (live) setUsed(Number((data as { used?: number } | null)?.used ?? 0));
    });
    return () => { live = false; };
  }, [kind, token, nonce]);
  if (used < 1) return null;
  const noun = NOUN[kind];
  return (
    <p className="gev__permit">
      {used <= 3
        ? <>This is your {NTH[used]} of 3 {noun} as a guest — free, on us. Membership opens every corner of Lichen for you, as many as you like.</>
        : <>You&rsquo;ve enjoyed your 3 free {noun} as a guest. Membership opens every one of them.</>}
    </p>
  );
}
