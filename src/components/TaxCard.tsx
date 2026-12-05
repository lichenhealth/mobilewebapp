import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadTaxPicture, taxCsv, TAX_GROUPS, type TaxRow } from '../lib/taxApi';
import './BudgetCard.css';
import './SubscriptionsCard.css';
import './TaxCard.css';

/** TAXES — A ROUGH PICTURE (founder 2026-12-05: "estimated taxable income
 *  or write-offable stuff… disclaimered rough estimates… a CPA section that
 *  reads all the information in exchange and gives people feedback").
 *  Sorts what passed through Lichen this year by what usually happens at tax
 *  time, each with a plain note. Never advice, never a promised treatment. */
const usd = (c: number) => `$${(c / 100).toLocaleString(undefined, { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const dayOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const SHOW = 4;

export default function TaxCard() {
  const navigate = useNavigate();
  const now = new Date().getFullYear();
  const [year, setYear] = useState(now);
  const [rows, setRows] = useState<TaxRow[] | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    setRows(null); setErr('');
    loadTaxPicture(year)
      .then((r) => { if (live) setRows(r); })
      .catch((e) => { if (live) { setErr(e instanceof Error ? e.message : String(e)); setRows([]); } });
    return () => { live = false; };
  }, [year]);

  function download() {
    if (!rows) return;
    const href = URL.createObjectURL(new Blob([taxCsv(rows, year)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = href; a.download = `lichen-tax-picture-${year}.csv`; a.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 2000);
  }
  const ask = () => navigate(`/assistant/feed?thread=currentcy&convo=new&ask=${encodeURIComponent(`Look over my ${year} tax picture on Lichen and tell me, roughly, what might be income, what might be deductible, and what to ask my tax person.`)}`);
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <section className="budg subs tax" id="taxes">
      <div className="budg__head">
        <h2 className="budg__h2">Taxes — a rough picture</h2>
        <div className="tax__years" role="radiogroup" aria-label="Year">
          {[now, now - 1].map((y) => (
            <button key={y} role="radio" aria-checked={year === y} className={'budg__chip' + (year === y ? ' is-on' : '')} onClick={() => setYear(y)}>{y}</button>
          ))}
        </div>
      </div>
      <p className="tax__warn">
        <strong>Lichen isn&rsquo;t an accountant, and this isn&rsquo;t tax advice.</strong> It&rsquo;s a rough sort of what passed through Lichen in {year}, using general US federal rules of thumb. Your own situation, your state, and anything outside Lichen can change the answer — check with a tax professional before you file.
      </p>
      {err && <p className="subs__err">{err}</p>}
      {rows === null ? <p className="subs__empty">Reading your year…</p> : rows.length === 0 ? (
        <p className="subs__empty">Nothing with a tax angle passed through Lichen in {year} yet.</p>
      ) : TAX_GROUPS.map((g) => {
        const list = rows.filter((r) => r.bucket === g.id);
        if (!list.length) return null;
        const total = list.reduce((s, r) => s + (r.cents ?? 0), 0);
        const unvalued = list.filter((r) => r.cents == null).length;
        const all = open.has(g.id);
        return (
          <div key={g.id} className={`tax__group tax__group--${g.id}`}>
            <div className="tax__ghead">
              <h3 className="tax__gtitle">{g.title}</h3>
              {total > 0 && <span className="tax__gtotal">about {usd(total)}</span>}
            </div>
            <p className="tax__gsub">
              {g.sub}
              {unvalued > 0 && ` ${unvalued} without a dollar value — you’d put a fair value on ${unvalued === 1 ? 'it' : 'them'}.`}
            </p>
            <ul className="subs__list">
              {(all ? list : list.slice(0, SHOW)).map((r, i) => (
                <li key={i} className="subs__row tax__row">
                  <div className="tax__top">
                    <span className="subs__name">{r.label}</span>
                    <span className="tax__amt">{r.cents == null ? 'no $ value' : usd(r.cents)}</span>
                  </div>
                  <span className="subs__meta">{[r.other_name, r.at && dayOf(r.at)].filter(Boolean).join(' · ')}</span>
                  <p className="tax__note">{r.note}</p>
                </li>
              ))}
            </ul>
            {list.length > SHOW && (
              <button className="tax__more" onClick={() => toggle(g.id)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>
            )}
          </div>
        );
      })}
      <p className="tax__blind">Lichen only sees what moved here — not your job, your bank&rsquo;s other activity, or receipts you keep elsewhere.</p>
      <div className="tax__acts">
        <button className="subs__btn" onClick={ask}>Ask my AI Partner to look it over ›</button>
        {rows && rows.length > 0 && <button className="subs__btn subs__btn--quiet" onClick={download}>Download for my tax person (CSV)</button>}
      </div>
    </section>
  );
}
