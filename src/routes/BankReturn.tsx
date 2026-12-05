import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { resumeBankLink } from '../lib/bankApi';
import '../components/SubscriptionsCard.css';

/** /currentcy/bank-return — where a big bank (Chase, Wells Fargo…) sends you
 *  after signing in on its own site. Picks the Plaid session back up and lands
 *  you on Where your money lives. */
export default function BankReturn() {
  const navigate = useNavigate();
  const ran = useRef(false);
  const [msg, setMsg] = useState('Finishing your bank connection…');
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    resumeBankLink(window.location.href)
      .then((r) => {
        if (r === null) { setMsg('That bank sign-in expired or started on another device. Please connect it again from Where your money lives.'); return; }
        navigate('/currentcy#money-places', { replace: true });
      })
      .catch((e) => setMsg(e instanceof Error ? e.message : String(e)));
  }, [navigate]);
  return (
    <div style={{ padding: 'var(--s-6) var(--s-4)', maxWidth: 480, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 'var(--s-3)' }}>
      <p style={{ margin: 0, color: 'var(--ink-soft)' }}>{msg}</p>
      {!msg.startsWith('Finishing') && (
        <button className="subs__btn" style={{ alignSelf: 'flex-start' }} onClick={() => navigate('/currentcy#money-places')}>Go to Where your money lives ›</button>
      )}
    </div>
  );
}
