import { useCallback, useEffect, useState } from 'react';
import { Icon } from './Icon';
import {
  BankItem, bankLinkAvailable, listBanks, linkBank, syncBanks, disconnectBank, hideAccount, money,
} from '../lib/bankApi';

/** LINKED BANKS & CARDS (founder 2026-12-05: "it's worth having the bank
 *  account connection so that we don't have to manually, and… credit card
 *  bills"). Lives inside "Where your money lives". Plaid's own screen does
 *  the signing in; Lichen only reads. */
export default function BankLink({ me, onChange }: { me: string; onChange?: () => void }) {
  const [avail, setAvail] = useState<boolean | null>(null);
  const [banks, setBanks] = useState<BankItem[]>([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [arm, setArm] = useState<string | null>(null);

  const load = useCallback(async () => { setBanks(await listBanks(me)); }, [me]);
  useEffect(() => { void bankLinkAvailable().then(setAvail); void load(); }, [load]);

  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key); setErr(''); setMsg('');
    try { const m = await fn(); if (m) setMsg(m); await load(); onChange?.(); }
    catch (e) { setErr((e as Error).message); }
    setBusy('');
  };
  const when = (iso: string | null) => iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'not yet';

  if (avail === null && !banks.length) return null;

  return (
    <div className="mbank">
      {banks.map((b) => (
        <div key={b.id} className="mbank__item">
          <div className="mbank__head">
            <span className="mplaces__icon mplaces__icon--live"><Icon name="building" size={16} /></span>
            <span className="mplaces__what">
              <strong>{b.institution_name ?? 'Your bank'}</strong>
              <span>
                {b.status === 'ok' && <>Read through Plaid · updated {when(b.last_synced_at)}</>}
                {b.status === 'needs_reconnect' && <span className="mbank__warn">Your bank wants you to sign in again.</span>}
                {b.status === 'error' && <span className="mbank__warn">Couldn&rsquo;t read it last time{b.last_error ? ` — ${b.last_error}` : ''}.</span>}
              </span>
            </span>
          </div>
          <ul className="mbank__accts">
            {b.accounts.map((a) => {
              const credit = a.type === 'credit';
              return (
                <li key={a.id} className={'mbank__acct' + (a.hidden ? ' is-hidden' : '')}>
                  <span className="mbank__acctname">{a.name ?? a.subtype ?? 'Account'}{a.mask ? ` ··${a.mask}` : ''}</span>
                  <span className="mbank__bal">{credit ? `owes ${money(a.balance_current_cents)}` : money(a.balance_available_cents ?? a.balance_current_cents)}</span>
                  <button className="mplaces__link mplaces__link--quiet mbank__hide" onClick={() => void run(a.id, () => hideAccount(a.id, !a.hidden))}
                    title={a.hidden ? 'Count this account in your budget again' : 'Leave this account out of your budget'}>
                    {a.hidden ? 'Count it' : 'Leave out'}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mbank__acts">
            {b.status === 'needs_reconnect'
              ? <button className="btn btn-primary mplaces__save" disabled={!!busy} onClick={() => void run('re' + b.id, async () => { await linkBank(b.id); return 'Signed back in ✓'; })}>Sign in again</button>
              : <button className="mplaces__link" disabled={!!busy} onClick={() => void run('sync', async () => { const r = await syncBanks(); return r.added ? `${r.added} new transaction${r.added === 1 ? '' : 's'} ✓` : 'Up to date ✓'; })}>{busy === 'sync' ? 'Reading…' : 'Update now'}</button>}
            <button className={'mplaces__x' + (arm === b.id ? ' is-armed' : '')}
              onClick={() => { if (arm !== b.id) { setArm(b.id); return; } void run('x' + b.id, () => disconnectBank(b.id)); setArm(null); }}>
              {arm === b.id ? 'Disconnect for good?' : 'Disconnect'}
            </button>
          </div>
        </div>
      ))}

      {avail ? (
        <button className="mplaces__addbtn mbank__link" disabled={busy === 'link'}
          onClick={() => void run('link', async () => { const r = await linkBank(); return r === 'linked' ? 'Linked ✓ — your transactions are coming in now.' : ''; })}>
          {busy === 'link' ? 'Opening your bank…' : '⊕ Connect a bank or credit card'}
        </button>
      ) : (
        <p className="mplaces__fine mbank__soon"><Icon name="building" size={13} /> Linking a bank or credit card, so spending sorts itself onto your budget, is almost ready — Lichen is finishing its setup with Plaid.</p>
      )}
      {msg && <p className="mbank__ok">{msg}</p>}
      {err && <p className="mplaces__err">{err}</p>}
      {(avail || banks.length > 0) && (
        <p className="mplaces__fine">
          Pick your bank or card company — often they&rsquo;re the same, and one sign-in brings in your checking, savings and that bank&rsquo;s credit cards together. A card from a different company is one more connection.
          You sign into your bank on Plaid&rsquo;s own screen — Lichen never sees your password. It reads balances and
          transactions to sort your spending onto your budget; it can&rsquo;t move money. Card bills and moves between
          your own accounts aren&rsquo;t counted twice.
        </p>
      )}
    </div>
  );
}
