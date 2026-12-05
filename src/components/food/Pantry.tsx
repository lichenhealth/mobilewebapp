import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../Icon';
import BarcodeScanner from './BarcodeScanner';
import { numericAmount } from '../../lib/ledgerApi';
import {
  PANTRY_CATEGORIES, addPantryItems, daysBetween, deletePantryItem, groceryMonth, guessUseBy, isoDay, listPantry,
  lookupBarcode, markPantryUsed, money, saveReceipt, scanReceipt, setGroceriesBudget, updatePantryItem,
  type GroceryMonth, type PantryCategory, type PantryItem, type ReceiptLine, type ReceiptReading,
} from '../../lib/pantryApi';
import './Pantry.css';

const catLabel = (c: PantryCategory | null) => PANTRY_CATEGORIES.find((x) => x.v === c)?.label ?? 'Other';

function ageLine(p: PantryItem, today: string): string {
  const d = daysBetween(p.got_on, today);
  return d <= 0 ? 'got today' : d === 1 ? 'got yesterday' : `got ${d} days ago`;
}
function useByChip(p: PantryItem, today: string): { text: string; tone: 'past' | 'soon' | 'ok' } | null {
  if (!p.use_by) return null;
  const d = daysBetween(today, p.use_by);
  if (d < 0) return { text: d === -1 ? 'past its date yesterday' : `past its date ${-d} days`, tone: 'past' };
  if (d === 0) return { text: 'use today', tone: 'soon' };
  if (d <= 2) return { text: d === 1 ? 'use by tomorrow' : `use in ${d} days`, tone: 'soon' };
  return { text: `good ~${d} days`, tone: 'ok' };
}

/** THE PANTRY (founder 2026-12-05: "recipes that use what they have in the
 *  fridge based on when they got it… scan the QR code… so you know what's in
 *  their fridge… the budgeting piece"). Private to the member. A receipt
 *  photo fills it dated + feeds the grocery spend in Exchange's budget; a
 *  barcode reads the product; anything can be typed or told to the AI. */
export default function Pantry({ me }: { me: string }) {
  const navigate = useNavigate();
  const today = isoDay();
  const [items, setItems] = useState<PantryItem[] | null>(null);
  const [month, setMonth] = useState<GroceryMonth | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<{ name: string; qty: string; category: PantryCategory; barcode?: string; brand?: string; got_on: string }>({ name: '', qty: '', category: 'produce', got_on: today });
  const [scanning, setScanning] = useState(false);
  const [reading, setReading] = useState<ReceiptReading | null>(null);
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [editBudget, setEditBudget] = useState(false);
  const [budgetText, setBudgetText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const [p, m] = await Promise.all([listPantry(), groceryMonth()]);
    setItems(p); setMonth(m);
  }, []);
  useEffect(() => { load(); }, [load, me]);

  const soon = useMemo(() => (items ?? []).filter((p) => p.use_by && daysBetween(today, p.use_by) <= 2), [items, today]);
  const byCat = useMemo(() => {
    const rest = (items ?? []).filter((p) => !soon.includes(p));
    const m = new Map<string, PantryItem[]>();
    for (const p of rest) { const k = catLabel(p.category); m.set(k, [...(m.get(k) ?? []), p]); }
    return PANTRY_CATEGORIES.map((c) => [c.label, m.get(c.label) ?? []] as const).filter(([, l]) => l.length);
  }, [items, soon]);

  async function onReceipt(f: File | undefined) {
    if (!f) return;
    setBusy('Reading your receipt…'); setNote('');
    try {
      const r = await scanReceipt(f);
      if (!r.items.length) { setNote(r.note || 'I couldn’t find grocery lines on that photo — try a flatter, brighter one.'); return; }
      setReading(r);
      setKeep(new Set(r.items.map((_, i) => i)));
    } catch (e) { setNote((e as Error).message); }
    finally { setBusy(''); if (fileRef.current) fileRef.current.value = ''; }
  }

  async function keepReceipt() {
    if (!reading) return;
    setBusy('Adding to your pantry…');
    try {
      await saveReceipt(reading, reading.items.filter((_, i) => keep.has(i)));
      const n = reading.items.filter((l, i) => keep.has(i) && l.category !== 'household').length;
      setReading(null);
      setNote(`Added ${n} item${n === 1 ? '' : 's'}${reading.total_cents ? ` · ${money(reading.total_cents)} counted toward this month’s groceries` : ''} ✓`);
      await load();
    } catch (e) { setNote((e as Error).message); }
    finally { setBusy(''); }
  }

  const onCode = useCallback(async (code: string) => {
    setScanning(false); setBusy('Looking it up…'); setNote('');
    try {
      const p = await lookupBarcode(code);
      setDraft({ name: p.found ? [p.brand, p.name].filter(Boolean).join(' ').trim() || p.name || '' : '', qty: p.qty ?? '', category: p.category ?? 'pantry', barcode: code, brand: p.brand, got_on: today });
      setAdding(true);
      if (!p.found) setNote('That product isn’t in the open food database yet — type its name and it’s saved.');
    } catch (e) { setNote((e as Error).message); }
    finally { setBusy(''); }
  }, [today]);

  async function addOne() {
    if (!draft.name.trim()) return;
    setBusy('Adding…');
    try {
      await addPantryItems([{ name: draft.name, qty: draft.qty, category: draft.category, barcode: draft.barcode ?? null, brand: draft.brand ?? null, got_on: draft.got_on, source: draft.barcode ? 'barcode' : 'hand' }]);
      setDraft({ name: '', qty: '', category: draft.category, got_on: today });
      setNote(`${draft.name.trim()} is in your pantry ✓`);
      await load();
    } catch (e) { setNote((e as Error).message); }
    finally { setBusy(''); }
  }

  async function used(p: PantryItem) {
    setItems((l) => (l ?? []).filter((x) => x.id !== p.id));
    await markPantryUsed(p.id).catch(() => load());
  }
  async function remove(p: PantryItem) {
    setItems((l) => (l ?? []).filter((x) => x.id !== p.id));
    await deletePantryItem(p.id).catch(() => load());
  }
  async function saveBudget() {
    const cents = Math.round(parseFloat(budgetText || '0') * 100);
    if (!(cents > 0)) return;
    await setGroceriesBudget(cents, month?.budgetId ?? null);
    setEditBudget(false);
    setMonth(await groceryMonth());
  }

  const cookAsk = () => {
    const oldest = (items ?? []).filter((p) => p.category !== 'household').slice(0, 12).map((p) => p.name).join(', ');
    const ask = `What can I cook with what's in my pantry? Use what I got longest ago first${oldest ? ` (I have: ${oldest})` : ''}.`;
    navigate(`/assistant/feed?thread=general&sec=food&ask=${encodeURIComponent(ask)}`);
  };

  const row = (p: PantryItem) => {
    const chip = useByChip(p, today);
    return (
      <li key={p.id} className="pantry__row">
        <div className="pantry__row-main">
          <span className="pantry__name">{p.name}{p.qty ? <span className="pantry__qty"> · {p.qty}</span> : null}</span>
          <span className="pantry__meta">
            {ageLine(p, today)}{p.store ? ` · ${p.store}` : ''}
            {chip && <> · <span className={`pantry__chip pantry__chip--${chip.tone}`}>{chip.text}</span></>}
          </span>
          {editing === p.id && (
            <label className="pantry__editdate">Good until
              <input type="date" defaultValue={p.use_by ?? ''} onChange={async (e) => { await updatePantryItem(p.id, { use_by: e.target.value || null }); setEditing(null); load(); }} />
            </label>
          )}
        </div>
        <div className="pantry__acts">
          <button className="pantry__act" onClick={() => setEditing(editing === p.id ? null : p.id)}>Date</button>
          <button className="pantry__act pantry__act--used" onClick={() => used(p)}>Used it</button>
          <button className="pantry__x" onClick={() => remove(p)} aria-label={`Remove ${p.name}`}>×</button>
        </div>
      </li>
    );
  };

  const pct = month?.budgetCents ? Math.min(100, Math.round((month.spentCents / month.budgetCents) * 100)) : 0;

  return (
    <div className="pantry">
      <section className="pantry__money" aria-label="Groceries this month">
        <div className="pantry__money-top">
          <span className="pantry__eyebrow">Groceries this month</span>
          <Link className="pantry__exlink link-cue" to="/currentcy#budget">In your Exchange budget ›</Link>
        </div>
        {month && (month.budgetCents
          ? <>
              <p className="pantry__money-line"><b>{money(month.spentCents)}</b> of {money(month.budgetCents)} · {month.spentCents <= month.budgetCents ? `${money(month.budgetCents - month.spentCents)} left` : `${money(month.spentCents - month.budgetCents)} over`}</p>
              <div className="pantry__bar"><span className={month.spentCents > month.budgetCents ? 'is-over' : ''} style={{ width: `${pct}%` }} /></div>
            </>
          : <p className="pantry__money-line"><b>{money(month.spentCents)}</b> from {month.receipts.length} receipt{month.receipts.length === 1 ? '' : 's'} · no monthly grocery budget yet</p>)}
        {editBudget
          ? <div className="pantry__budgetrow">
              <span>$</span><input inputMode="decimal" value={budgetText} onChange={(e) => setBudgetText(numericAmount(e.target.value))} placeholder="Monthly groceries" autoFocus />
              <button onClick={saveBudget}>Save</button><button className="pantry__act" onClick={() => setEditBudget(false)}>Cancel</button>
            </div>
          : <button className="pantry__act" onClick={() => { setBudgetText(month?.budgetCents ? String(month.budgetCents / 100) : ''); setEditBudget(true); }}>
              {month?.budgetCents ? 'Change the monthly budget' : 'Set a monthly grocery budget'}
            </button>}
      </section>

      <div className="pantry__tools">
        <button className="pantry__tool" onClick={() => fileRef.current?.click()}><Icon name="receipt" size={16} /> Snap a receipt</button>
        <button className="pantry__tool" onClick={() => setScanning(true)}><Icon name="barcode" size={16} /> Scan a barcode</button>
        <button className="pantry__tool" onClick={() => { setAdding((a) => !a); setDraft((d) => ({ ...d, barcode: undefined, brand: undefined })); }}><Icon name="plus" size={16} /> Add by hand</button>
        <input ref={fileRef} type="file" accept="image/*,.heic,.heif" capture="environment" hidden onChange={(e) => onReceipt(e.target.files?.[0])} />
      </div>
      <p className="pantry__fine">A receipt photo adds everything dated the day you bought it, and its total counts toward your grocery budget. The photo itself isn’t kept.</p>

      {busy && <p className="pantry__busy">{busy}</p>}
      {note && <p className="pantry__note">{note}</p>}

      {adding && (
        <form className="pantry__add" onSubmit={(e) => { e.preventDefault(); addOne(); }}>
          <input className="pantry__add-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="What is it? e.g. Eggs" autoFocus />
          <input className="pantry__add-qty" value={draft.qty} onChange={(e) => setDraft({ ...draft, qty: e.target.value })} placeholder="How much" />
          <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as PantryCategory })}>
            {PANTRY_CATEGORIES.map((c) => <option key={c.v} value={c.v}>{c.label}</option>)}
          </select>
          <label className="pantry__add-date">Got it <input type="date" value={draft.got_on} max={today} onChange={(e) => setDraft({ ...draft, got_on: e.target.value || today })} /></label>
          <span className="pantry__fine">{(() => { const u = guessUseBy(draft.category, draft.got_on); return u ? `Good until about ${new Date(`${u}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} — change it any time.` : 'Doesn’t spoil.'; })()}</span>
          <div className="pantry__add-go"><button type="submit" disabled={!draft.name.trim()}>Add to pantry</button><button type="button" className="pantry__act" onClick={() => setAdding(false)}>Done</button></div>
        </form>
      )}

      {reading && (
        <section className="pantry__receipt" aria-label="Receipt reading">
          <div className="pantry__receipt-head">
            <b>{reading.store || 'Receipt'}</b> · {new Date(`${reading.bought_on}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
            {reading.total_cents ? <> · {money(reading.total_cents)}</> : null}
          </div>
          {reading.note && <p className="pantry__fine">{reading.note}</p>}
          <ul className="pantry__receipt-list">
            {reading.items.map((l: ReceiptLine, i) => (
              <li key={i}>
                <label>
                  <input type="checkbox" checked={keep.has(i)} onChange={() => setKeep((k) => { const n = new Set(k); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
                  <span>{l.name}{l.qty ? ` · ${l.qty}` : ''}</span>
                  <span className="pantry__receipt-price">{l.price_cents ? money(l.price_cents) : ''}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="pantry__add-go">
            <button onClick={keepReceipt} disabled={!!busy}>Add {keep.size} to my pantry</button>
            <button className="pantry__act" onClick={() => setReading(null)}>Never mind</button>
          </div>
          <p className="pantry__fine">Household things (soap, paper) count toward the receipt but stay out of the pantry.</p>
        </section>
      )}

      <button className="pantry__cook" onClick={cookAsk}><Icon name="brain" size={16} /> Cook from what I have ›</button>

      {items === null ? <p className="pantry__fine">Loading your pantry…</p>
        : !items.length ? <p className="pantry__empty">Your pantry is empty. Snap your next grocery receipt and it fills itself — or tell your AI Partner what’s in your fridge.</p>
        : <>
            {soon.length > 0 && <section><h3 className="pantry__h">Use soon</h3><ul className="pantry__list">{soon.map(row)}</ul></section>}
            {byCat.map(([label, l]) => <section key={label}><h3 className="pantry__h">{label}</h3><ul className="pantry__list">{l.map(row)}</ul></section>)}
          </>}

      {scanning && <BarcodeScanner onCode={onCode} onClose={() => setScanning(false)} />}
    </div>
  );
}
