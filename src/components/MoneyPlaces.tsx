import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { myBalance } from '../lib/ledgerApi';
import { payMethodDoor } from '../lib/bookingApi';
import {
  MoneyPlace, MoneyPlaceKind, PLACE_KINDS, listMoneyPlaces, addMoneyPlace, removeMoneyPlace, setPayoutPlace, placeLine,
} from '../lib/moneyPlacesApi';
import { Icon } from './Icon';
import { Bolt } from './CurrentcyCard';
import BankLink from './BankLink';
import './MoneyPlaces.css';

/** WHERE YOUR MONEY LIVES (founder 2026-12-05: "manage all of your financial
 *  partners in one place. So PayPal, Venmo, Stripe, your bank account,
 *  basically, and then currency and things within Lichen"). Current-cy is
 *  live; Stripe is how dollars come in through Lichen; everything else is a
 *  POINTER the member keeps — a handle to be paid at, a bank's nickname —
 *  and one of them can be where cash-outs go. Honest by construction: Lichen
 *  never reads a balance outside Lichen, never holds a login or an account
 *  number, and never moves money here. */
export default function MoneyPlaces() {
  const { user } = useAuth();
  const me = user?.id ?? '';
  const [balance, setBalance] = useState<number | null>(null);
  const [places, setPlaces] = useState<MoneyPlace[]>([]);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<MoneyPlaceKind>('venmo');
  const [handle, setHandle] = useState('');
  const [label, setLabel] = useState('');
  const [last4, setLast4] = useState('');
  const [err, setErr] = useState('');
  const [arm, setArm] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!me) return;
    const [b, p] = await Promise.all([myBalance(me), listMoneyPlaces(me)]);
    setBalance(b); setPlaces(p);
  }, [me]);
  useEffect(() => { void load(); }, [load]);
  if (!me) return null;

  const save = async () => {
    setErr('');
    try {
      await addMoneyPlace(me, { kind, handle, label, last4 });
      setHandle(''); setLabel(''); setLast4(''); setAdding(false);
      await load();
    } catch (e) { setErr((e as Error).message); }
  };
  const payout = places.find((p) => p.is_payout);
  const door = (p: MoneyPlace) => p.kind === 'bank' || p.kind === 'other'
    ? null : payMethodDoor({ kind: p.kind, value: p.handle ?? '' }).href;
  const icon = (k: MoneyPlaceKind) => (k === 'bank' ? 'building' : k === 'other' ? 'dollar' : 'send');

  return (
    <section className="mplaces" id="money-places">
      <h2 className="mplaces__h2">Where your money lives</h2>

      <ul className="mplaces__list">
        <li className="mplaces__row mplaces__row--live">
          <span className="mplaces__icon"><Icon name="currentcy" size={16} /></span>
          <span className="mplaces__what">
            <strong>Current-cy</strong>
            <span>Your Lichen wallet — gifts, trades, sessions and sales land here.</span>
          </span>
          <span className="mplaces__amt">{balance == null ? '—' : <><Bolt small />{balance}</>}</span>
        </li>
        <li className="mplaces__row mplaces__row--live">
          <span className="mplaces__icon"><Icon name="dollar" size={16} /></span>
          <span className="mplaces__what">
            <strong>Card &amp; bank, through Lichen</strong>
            <span>Stripe carries loads into your wallet and payments for your sessions and listings. Nothing to set up.</span>
          </span>
        </li>
        {places.map((p) => {
          const href = door(p);
          return (
            <li key={p.id} className="mplaces__row">
              <span className="mplaces__icon"><Icon name={icon(p.kind)} size={16} /></span>
              <span className="mplaces__what">
                <strong>{placeLine(p)}</strong>
                <span>
                  {p.is_payout ? <span className="mplaces__payout">Cash-outs go here ✓</span>
                    : <button className="mplaces__link" onClick={async () => { await setPayoutPlace(me, p.id); await load(); }}>Send my cash-outs here</button>}
                  {href && <> · <a className="mplaces__link" href={href} target="_blank" rel="noreferrer">Your pay page ↗</a></>}
                </span>
              </span>
              <button className={'mplaces__x' + (arm === p.id ? ' is-armed' : '')}
                onClick={async () => { if (arm !== p.id) { setArm(p.id); return; } await removeMoneyPlace(p.id); setArm(null); await load(); }}>
                {arm === p.id ? 'Remove?' : 'Remove'}
              </button>
            </li>
          );
        })}
      </ul>

      <BankLink me={me} />

      {adding ? (
        <div className="mplaces__add">
          <div className="mplaces__kinds">
            {PLACE_KINDS.map((k) => (
              <button key={k.kind} className={'mplaces__kind' + (kind === k.kind ? ' is-on' : '')} onClick={() => { setKind(k.kind); setErr(''); }}>{k.label}</button>
            ))}
          </div>
          {kind === 'bank' ? (
            <div className="mplaces__fields">
              <input className="mplaces__in" placeholder="A nickname, e.g. Chase checking" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} />
              <input className="mplaces__in mplaces__in--4" placeholder="Last 4" inputMode="numeric" value={last4} maxLength={4}
                autoComplete="off" onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))} />
            </div>
          ) : (
            <div className="mplaces__fields">
              <input className="mplaces__in" placeholder={PLACE_KINDS.find((k) => k.kind === kind)?.placeholder} value={handle} maxLength={120}
                autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setHandle(e.target.value)} />
              {kind === 'other' && <input className="mplaces__in" placeholder="What is it?" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} />}
            </div>
          )}
          {kind === 'bank' && <p className="mplaces__fine">Just a name and the last four digits, so you and Lichen know which account. Never your full account or routing number.</p>}
          {err && <p className="mplaces__err">{err}</p>}
          <div className="mplaces__acts">
            <button className="btn btn-primary mplaces__save" onClick={() => void save()}>Add it</button>
            <button className="mplaces__link mplaces__link--quiet" onClick={() => { setAdding(false); setErr(''); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="mplaces__addbtn" onClick={() => setAdding(true)}>⊕ Add Venmo, PayPal, Cash App, Zelle or a bank</button>
      )}

      <p className="mplaces__fine">
        {payout ? <>Cash-outs go to <strong>{placeLine(payout)}</strong>. </> : <>Pick where your cash-outs should go and Lichen sends the dollars there. </>}
        Lichen keeps these as addresses, so you can be paid and so a cash-out knows where to go.
        It can&rsquo;t see balances in Venmo, PayPal or your bank, and never asks for a login.
      </p>
    </section>
  );
}
