import { useEffect, useState } from 'react';
import { listRewards, saveReward, deleteReward, rewardAmount, type Reward, type RewardKind } from '../lib/rewardsApi';
import { numericAmount } from '../lib/ledgerApi';
import './BudgetCard.css';
import './SubscriptionsCard.css';
import './RewardsCard.css';

/** REWARDS & POINTS (founder 2026-12-05 — miles about to lapse turned up in
 *  her inbox). Every program in one place: balance, expiry, a bell 30 and 7
 *  days before points expire, and a way to keep them. Mail fills these in
 *  as statements arrive; you can add any by hand. */
const dayOf = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const daysUntil = (iso: string) => Math.round((new Date(iso + 'T12:00:00').getTime() - Date.now()) / 864e5);
const KINDS: { id: RewardKind; label: string }[] = [
  { id: 'miles', label: 'Miles' }, { id: 'points', label: 'Points' }, { id: 'cashback', label: 'Cash back' }, { id: 'status', label: 'Status only' },
];
type Form = { id?: string; program: string; kind: RewardKind; balance: string; expires_on: string; last4: string; status: string; url: string; note: string };
const blank: Form = { program: '', kind: 'miles', balance: '', expires_on: '', last4: '', status: '', url: '', note: '' };
const fromRow = (r: Reward): Form => ({
  id: r.id, program: r.program, kind: r.kind, balance: r.balance != null ? String(r.balance) : '', expires_on: r.expires_on ?? '',
  last4: r.member_last4 ?? '', status: r.status_level ?? '', url: r.url ?? '', note: r.note ?? '',
});

export default function RewardsCard() {
  const [rows, setRows] = useState<Reward[] | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [err, setErr] = useState('');
  const [arm, setArm] = useState<string | null>(null);
  const load = async () => setRows(await listRewards());
  useEffect(() => { void load(); }, []);
  if (rows === null) return null;

  async function save() {
    if (!form) return;
    setErr('');
    try {
      await saveReward({
        id: form.id, program: form.program, kind: form.kind,
        balance: form.kind === 'status' || !form.balance ? null : Number(form.balance),
        balance_as_of: null, expires_on: form.expires_on || null, member_last4: form.last4 || null,
        status_level: form.status || null, url: form.url || null, note: form.note || null,
      });
      setForm(null); await load();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }
  async function remove(r: Reward) {
    if (arm !== r.id) { setArm(r.id); return; }
    await deleteReward(r.id); setArm(null); await load();
  }

  const formView = (f: Form) => (
    <div className="subs__form">
      <input className="subs__in" placeholder="Program, e.g. United MileagePlus" value={f.program} maxLength={120} onChange={(e) => setForm({ ...f, program: e.target.value })} />
      <div className="rew__kinds">
        {KINDS.map((k) => <button key={k.id} className={'budg__chip' + (f.kind === k.id ? ' is-on' : '')} onClick={() => setForm({ ...f, kind: k.id })}>{k.label}</button>)}
      </div>
      <div className="subs__line">
        {f.kind !== 'status' && (
          <input className="subs__in subs__in--amt" inputMode="decimal" placeholder={f.kind === 'cashback' ? '$ balance' : 'Balance'} value={f.balance}
            onChange={(e) => setForm({ ...f, balance: numericAmount(e.target.value) })} />
        )}
        <label className="subs__lab">Expire <input className="subs__in" type="date" value={f.expires_on} onChange={(e) => setForm({ ...f, expires_on: e.target.value })} /></label>
      </div>
      <div className="subs__line">
        <input className="subs__in rew__last4" placeholder="Last 4 of member #" value={f.last4} maxLength={4}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setForm({ ...f, last4: e.target.value.replace(/[^0-9A-Za-z]/g, '').slice(0, 4) })} />
        <input className="subs__in rew__grow" placeholder="Status, e.g. Gold (optional)" value={f.status} maxLength={60} onChange={(e) => setForm({ ...f, status: e.target.value })} />
      </div>
      <input className="subs__in" placeholder="Program website (https://…)" value={f.url} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setForm({ ...f, url: e.target.value })} />
      <p className="subs__lead">Only the last four characters of your member number are kept — never the whole number, never a password.</p>
      {err && <p className="subs__err">{err}</p>}
      <div className="subs__acts">
        <button className="subs__btn subs__btn--quiet" onClick={() => { setForm(null); setErr(''); }}>Never mind</button>
        <button className="subs__btn" onClick={() => void save()}>{f.id ? 'Save' : 'Keep it'}</button>
      </div>
    </div>
  );

  return (
    <section className="budg subs rew" id="rewards">
      <div className="budg__head">
        <h2 className="budg__h2">Rewards &amp; points</h2>
        {rows.length > 0 && <span className="subs__total">{rows.length} program{rows.length === 1 ? '' : 's'}</span>}
      </div>
      <p className="subs__lead">
        Miles, points and cash back in one place. A bell rings a month and a week before any expire. When Lichen Mail is connected, statements fill these in by themselves.
      </p>
      {rows.length === 0 && !form && <p className="subs__empty">No programs yet.</p>}
      <ul className="subs__list">
        {rows.map((r) => {
          if (form?.id === r.id) return <li key={r.id} className="subs__row is-editing">{formView(form)}</li>;
          const d = r.expires_on ? daysUntil(r.expires_on) : null;
          const amt = rewardAmount(r);
          return (
            <li key={r.id} className={'subs__row' + (d != null && d <= 60 ? ' is-soon' : '')}>
              <div className="rew__top">
                <span className="subs__name">{r.program}{r.member_last4 ? <span className="rew__mask"> ··{r.member_last4}</span> : null}</span>
                {amt && <span className="rew__bal">{amt}</span>}
              </div>
              <span className="subs__meta">
                {r.expires_on ? (d! < 0 ? `expired ${dayOf(r.expires_on)}` : d === 0 ? 'expire today' : d === 1 ? 'expire tomorrow' : `expire ${dayOf(r.expires_on)}${d! <= 60 ? ` · ${d} days` : ''}`) : 'no expiry date known'}
                {r.status_level && <> · {r.status_level}</>}
                {r.balance_as_of && amt && <> · as of {dayOf(r.balance_as_of)}</>}
                {r.source === 'mail' && <> · from your mail</>}
              </span>
              {d != null && d >= 0 && d <= 60 && (
                <p className="rew__keep">Earning or spending even a little usually keeps them alive{r.url ? '' : ' — your program’s site says how'}.</p>
              )}
              <div className="subs__acts">
                {r.url && <a className="subs__btn" href={r.url} target="_blank" rel="noopener noreferrer">{d != null && d >= 0 && d <= 60 ? 'How to keep them ↗' : 'Open the program ↗'}</a>}
                {r.mail_thread_id && r.mail_account_id && <a className="subs__btn subs__btn--quiet" href={`/mail?thread=${r.mail_account_id}:${r.mail_thread_id}`}>The email</a>}
                <button className="subs__btn subs__btn--quiet" onClick={() => { setErr(''); setForm(fromRow(r)); }}>Edit</button>
                <button className={'subs__btn subs__btn--quiet' + (arm === r.id ? ' is-armed' : '')} onClick={() => void remove(r)}>{arm === r.id ? 'Remove it?' : 'Remove'}</button>
              </div>
            </li>
          );
        })}
        {form && !form.id && <li className="subs__row is-editing">{formView(form)}</li>}
      </ul>
      {!form && <button className="subs__add" onClick={() => { setErr(''); setForm({ ...blank }); }}>⊕ Add a program</button>}
    </section>
  );
}
