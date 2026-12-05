import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  saveWant, wantCeiling, wantPartsLine, wantWhenLine, usd, watchBudgetLine, myWatchedLines,
  removeBudgetItem, type BudgetItem, type WantShape, type WantPart,
} from '../lib/budgetApi';
import { numericAmount } from '../lib/ledgerApi';
import './SubscriptionsCard.css';
import './WantsSection.css';

/** SAVING UP FOR (founder 2026-12-05, docs/WANTS_AND_REWARDS.md piece 1:
 *  "I want to go on a trip to Hawaii, you can put in the max budget for
 *  hotel and airfare… a promotion that makes it possible"). A want is a
 *  budget line for something not yet affordable — parts with ceilings, a
 *  flexible window, from/to — and your AI Partner watches for a way by
 *  default. Never spent from; nothing here moves money. */
type PartForm = { label: string; amount: string; per: 'total' | 'night' };
type Form = {
  id?: string; label: string; mode: 'parts' | 'total'; total: string; parts: PartForm[];
  nightsMin: string; nightsMax: string; start: string; end: string; from: string; to: string;
};
const blank: Form = { label: '', mode: 'parts', total: '', parts: [{ label: '', amount: '', per: 'total' }], nightsMin: '', nightsMax: '', start: '', end: '', from: '', to: '' };
const toCents = (s: string) => (s ? Math.round(parseFloat(s) * 100) : 0);
const fromRow = (i: BudgetItem): Form => {
  const w = i.want ?? {};
  const parts = (w.parts ?? []).map((p) => ({ label: p.label, amount: String(p.cents / 100), per: p.per }));
  return {
    id: i.id, label: i.label ?? '', mode: parts.length ? 'parts' : 'total',
    total: parts.length ? '' : String((i.amount_cents ?? 0) / 100),
    parts: parts.length ? parts : [{ label: '', amount: '', per: 'total' }],
    nightsMin: w.nights_min ? String(w.nights_min) : '', nightsMax: w.nights_max ? String(w.nights_max) : '',
    start: w.window_start ?? '', end: w.window_end ?? '', from: w.from ?? '', to: w.to ?? '',
  };
};

export default function WantsSection({ me, wants, onChanged }: { me: string; wants: BudgetItem[]; onChanged: () => void }) {
  const navigate = useNavigate();
  const [watched, setWatched] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<Form | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [arm, setArm] = useState<string | null>(null);
  useEffect(() => { void myWatchedLines().then(setWatched); }, [wants.length]);

  const shape = (f: Form): WantShape => ({
    parts: f.mode === 'parts'
      ? f.parts.filter((p) => p.label.trim() && toCents(p.amount) > 0).map((p): WantPart => ({ label: p.label.trim().slice(0, 60), cents: toCents(p.amount), per: p.per }))
      : [],
    nights_min: f.nightsMin ? Math.max(1, Math.round(Number(f.nightsMin))) : null,
    nights_max: f.nightsMax ? Math.max(1, Math.round(Number(f.nightsMax))) : null,
    window_start: f.start || null, window_end: f.end || null,
    from: f.from.trim().slice(0, 80) || null, to: f.to.trim().slice(0, 80) || null,
  });
  const preview = form ? wantCeiling(shape(form), toCents(form.total)) : 0;
  const nightly = form?.mode === 'parts' && form.parts.some((p) => p.per === 'night');

  async function save() {
    if (!form) return;
    setErr(''); setBusy(true);
    try {
      const old = form.id ? wants.find((w) => w.id === form.id) : undefined;
      const wasWatched = old ? watched.has((old.label ?? '').toLowerCase()) : false;
      const renamed = old && (old.label ?? '') !== form.label.trim();
      if (renamed && wasWatched) await watchBudgetLine(old!.id, false);
      await saveWant(me, form.label, shape(form), toCents(form.total), form.id);
      if (renamed && wasWatched) await watchBudgetLine(old!.id, true);
      setForm(null); onChanged();
      setWatched(await myWatchedLines());
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  async function toggleWatch(i: BudgetItem) {
    const on = watched.has((i.label ?? '').toLowerCase());
    try { await watchBudgetLine(i.id, !on); setWatched(await myWatchedLines()); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }
  async function remove(i: BudgetItem) {
    if (arm !== i.id) { setArm(i.id); return; }
    if (watched.has((i.label ?? '').toLowerCase())) await watchBudgetLine(i.id, false).catch(() => {});
    await removeBudgetItem(i.id); setArm(null); onChanged();
  }
  const setPart = (k: number, p: Partial<PartForm>) => form && setForm({ ...form, parts: form.parts.map((x, j) => (j === k ? { ...x, ...p } : x)) });
  const quick = (label: string, per: 'total' | 'night') => {
    if (!form) return;
    const empty = form.parts.findIndex((p) => !p.label.trim() && !p.amount);
    const parts = empty >= 0 ? form.parts.map((p, j) => (j === empty ? { ...p, label, per } : p)) : [...form.parts, { label, amount: '', per }];
    setForm({ ...form, mode: 'parts', parts });
  };

  const formView = (f: Form) => (
    <div className="subs__row is-editing wants__form">
      <input className="subs__in" placeholder="What are you saving up for? e.g. Trip to Hawaii" value={f.label}
        maxLength={120} onChange={(e) => setForm({ ...f, label: e.target.value })} />
      <div className="wants__mode" role="radiogroup" aria-label="Ceiling">
        <button className={'budg__chip' + (f.mode === 'parts' ? ' is-on' : '')} onClick={() => setForm({ ...f, mode: 'parts' })}>A most-I&rsquo;d-pay for each part</button>
        <button className={'budg__chip' + (f.mode === 'total' ? ' is-on' : '')} onClick={() => setForm({ ...f, mode: 'total' })}>One total</button>
      </div>
      {f.mode === 'total' ? (
        <input className="subs__in subs__in--amt" inputMode="decimal" placeholder="$ most you'd spend" value={f.total}
          onChange={(e) => setForm({ ...f, total: numericAmount(e.target.value) })} />
      ) : (
        <>
          {f.parts.map((p, k) => (
            <div className="subs__line wants__part" key={k}>
              <input className="subs__in wants__partname" placeholder="Part, e.g. Airfare" value={p.label} maxLength={60} onChange={(e) => setPart(k, { label: e.target.value })} />
              <input className="subs__in wants__partamt" inputMode="decimal" placeholder="$ up to" value={p.amount} onChange={(e) => setPart(k, { amount: numericAmount(e.target.value) })} />
              <select className="subs__in" value={p.per} aria-label="Per" onChange={(e) => setPart(k, { per: e.target.value as 'total' | 'night' })}>
                <option value="total">in all</option><option value="night">a night</option>
              </select>
              {f.parts.length > 1 && <button className="wants__x" aria-label="Remove this part" onClick={() => setForm({ ...f, parts: f.parts.filter((_, j) => j !== k) })}>×</button>}
            </div>
          ))}
          <div className="wants__quick">
            <button className="subs__add" onClick={() => quick('Airfare', 'total')}>+ Airfare</button>
            <button className="subs__add" onClick={() => quick('Hotel', 'night')}>+ Hotel a night</button>
            <button className="subs__add" onClick={() => setForm({ ...f, parts: [...f.parts, { label: '', amount: '', per: 'total' }] })}>+ Another part</button>
          </div>
        </>
      )}
      <div className="subs__line">
        <label className="subs__lab">Between <input className="subs__in" type="date" value={f.start} onChange={(e) => setForm({ ...f, start: e.target.value })} /></label>
        <label className="subs__lab">and <input className="subs__in" type="date" value={f.end} onChange={(e) => setForm({ ...f, end: e.target.value })} /></label>
      </div>
      <div className="subs__line">
        <label className="subs__lab">Nights <input className="subs__in wants__n" inputMode="numeric" placeholder="5" value={f.nightsMin} onChange={(e) => setForm({ ...f, nightsMin: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>
        <label className="subs__lab">to <input className="subs__in wants__n" inputMode="numeric" placeholder="7" value={f.nightsMax} onChange={(e) => setForm({ ...f, nightsMax: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>
      </div>
      <div className="subs__line">
        <input className="subs__in wants__place" placeholder="From (e.g. Denver)" value={f.from} maxLength={80} onChange={(e) => setForm({ ...f, from: e.target.value })} />
        <input className="subs__in wants__place" placeholder="To (e.g. Maui)" value={f.to} maxLength={80} onChange={(e) => setForm({ ...f, to: e.target.value })} />
      </div>
      {preview > 0 && <p className="wants__preview">Ceiling: <strong>{usd(preview)}</strong>{nightly && !(f.nightsMax || f.nightsMin) ? ' — add nights to count the nightly parts' : nightly ? ` with ${f.nightsMax || f.nightsMin} nights` : ''}</p>}
      {!f.id && <p className="subs__lead">Your AI Partner will watch for a way to make it fit — a fare, a stay, a trade or a gift. Nothing is ever booked or paid without you.</p>}
      {err && <p className="subs__err">{err}</p>}
      <div className="subs__acts">
        <button className="subs__btn subs__btn--quiet" onClick={() => { setForm(null); setErr(''); }}>Never mind</button>
        <button className="subs__btn" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : f.id ? 'Save' : 'Save it'}</button>
      </div>
    </div>
  );

  return (
    <div className="budg__group wants" id="wants">
      <h3 className="budg__h3">Saving up for</h3>
      {wants.length === 0 && !form && (
        <p className="wants__empty">Something you&rsquo;d love but can&rsquo;t afford yet — a trip, a course, a tool. Give it a most-you&rsquo;d-pay and your AI Partner watches for a way to make it fit.</p>
      )}
      <ul className="subs__list">
        {wants.map((i) => {
          if (form?.id === i.id) return <li key={i.id}>{formView(form)}</li>;
          const w = i.want ?? {};
          const on = watched.has((i.label ?? '').toLowerCase());
          const parts = wantPartsLine(w);
          const when = wantWhenLine(w);
          return (
            <li key={i.id} className={'subs__row' + (on ? ' is-soon' : '')}>
              <div className="wants__top">
                <span className="subs__name">{i.label}</span>
                <span className="wants__ceiling">up to {usd(i.amount_cents ?? 0)}</span>
              </div>
              {parts && <span className="subs__meta">{parts}</span>}
              {when && <span className="subs__meta">{when}</span>}
              <span className={'wants__watch' + (on ? ' is-on' : '')}>{on ? 'Watching for a way' : 'Not being watched'}</span>
              <div className="subs__acts">
                <button className="subs__btn" onClick={() => navigate(`/assistant/feed?thread=currentcy&convo=new&ask=${encodeURIComponent(`Can I do "${i.label}" yet? Look for a way that fits my ceilings.`)}`)}>Plan it with my AI Partner ›</button>
                <button className="subs__btn subs__btn--quiet" onClick={() => void toggleWatch(i)}>{on ? 'Stop watching' : 'Watch for a way'}</button>
                <button className="subs__btn subs__btn--quiet" onClick={() => { setErr(''); setForm(fromRow(i)); }}>Edit</button>
                <button className={'subs__btn subs__btn--quiet' + (arm === i.id ? ' is-armed' : '')} onClick={() => void remove(i)}>{arm === i.id ? 'Remove it?' : 'Remove'}</button>
              </div>
            </li>
          );
        })}
        {form && !form.id && <li>{formView(form)}</li>}
      </ul>
      {!form && <button className="subs__add" onClick={() => { setErr(''); setForm({ ...blank }); }}>⊕ Save up for something</button>}
    </div>
  );
}
