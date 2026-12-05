import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../Icon';
import type { TaskItem } from '../../lib/remindersApi';
import type { Coupon } from '../../lib/couponsApi';
import {
  groceryCoupons, groceryMonth, inPantry, listPantry, localFoodOffers, localFor, money, pricesFor,
  type GroceryMonth, type LocalOffer, type PantryItem, type PriceAnswer,
} from '../../lib/pantryApi';
import './Pantry.css';

/** Does this checklist read as a shopping list? */
export function looksLikeShopping(title: string): boolean {
  return /shop|grocer|market|store|costco|soopers|kroger|safeway|walmart|target|trader|whole foods|sprouts|aldi|co-?op/i.test(title);
}

/** HELP WITH THIS LIST (Food, 2026-12-05 — "tie in with finances… where they
 *  can get food most cheaply… coupons for the stuff they need… local
 *  alternatives to the grocery store"). Rides a shopping checklist's page:
 *  what the pantry already holds, who nearby is offering the same food, the
 *  grocery coupons worth bringing, prices at the nearest Kroger-family store
 *  against what's left of the month's grocery budget, and — once shopping is
 *  done — the receipt photo that fills the pantry and the spend. */
export default function ShoppingHelp({ items, me }: { items: TaskItem[]; me: string }) {
  const [open, setOpen] = useState(false);
  const [pantry, setPantry] = useState<PantryItem[]>([]);
  const [offers, setOffers] = useState<(LocalOffer & { words: string })[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [month, setMonth] = useState<GroceryMonth | null>(null);
  const [prices, setPrices] = useState<PriceAnswer | null>(null);
  const [pricing, setPricing] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    listPantry().then(setPantry);
    localFoodOffers(me).then(setOffers);
    groceryCoupons().then(setCoupons);
    groceryMonth().then(setMonth);
  }, [open, me]);

  const todo = items.filter((i) => !i.done);
  const have = useMemo(() => todo.map((i) => ({ i, p: inPantry(i.text, pantry) })).filter((x) => x.p), [todo, pantry]);
  const local = useMemo(() => todo.flatMap((i) => localFor(i.text, offers).map((o) => ({ want: i.text, o }))).slice(0, 8), [todo, offers]);
  const allDone = items.length > 0 && !todo.length;

  async function checkPrices() {
    setPricing(true); setErr('');
    const here = await new Promise<{ lat: number; lng: number } | null>((res) => {
      if (!navigator.geolocation) { res(null); return; }
      navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude }), () => res(null), { timeout: 6000, maximumAge: 600000 });
    });
    try { setPrices(await pricesFor(todo.map((i) => i.text), here)); }
    catch (e) { setErr((e as Error).message); }
    finally { setPricing(false); }
  }

  const est = prices?.prices?.reduce((s, r) => s + (r.price_cents ?? 0), 0) ?? 0;
  const left = month?.budgetCents != null ? month.budgetCents - month.spentCents : null;

  const doneBlock = (
      <div className="shelp__block">
        <span className="pantry__h">Done shopping?</span>
        <p className="pantry__fine">Snap the receipt. Everything goes into your pantry, dated today, and the total counts toward this month’s groceries in your Exchange budget.</p>
        <Link className="shelp__go" to="/food?view=pantry"><Icon name="receipt" size={14} /> Snap the receipt in My pantry ›</Link>
      </div>
  );

  if (!open) {
    return (
      <button className="shelp__door" onClick={() => setOpen(true)}>
        <Icon name="sparkle" size={15} /> {allDone ? 'Done shopping? Add it to your pantry and budget ›' : 'Find these locally, with coupons and prices ›'}
      </button>
    );
  }

  return (
    <section className="shelp" aria-label="Help with this list">
      <div className="shelp__head"><b>Help with this list</b><button className="pantry__x" onClick={() => setOpen(false)} aria-label="Close">×</button></div>

      {allDone && doneBlock}
      {have.length > 0 && (
        <div className="shelp__block">
          <span className="pantry__h">Already in your pantry</span>
          <ul className="shelp__list">{have.map(({ i, p }) => <li key={i.id}>{i.text} <span className="pantry__fine">· you have {p!.name}{p!.qty ? ` (${p!.qty})` : ''}</span></li>)}</ul>
        </div>
      )}

      <div className="shelp__block">
        <span className="pantry__h">From neighbours & growers</span>
        {local.length
          ? <ul className="shelp__list">{local.map(({ want, o }) => (
              <li key={`${want}:${o.id}`}>{want}: <Link className="link-cue" to={o.path}>{o.title}</Link> <span className="pantry__fine">· {o.who}{o.manner ? ` · ${o.manner}` : ''}{o.price ? ` · ${o.price}` : ''}</span></li>
            ))}</ul>
          : <p className="pantry__fine">Nobody nearby is offering these right now. <Link className="link-cue" to="/food?view=market">See the Market ›</Link></p>}
      </div>

      <div className="shelp__block">
        <span className="pantry__h">Coupons to bring</span>
        {coupons.length
          ? <ul className="shelp__list">{coupons.slice(0, 5).map((c) => <li key={c.id}><b>{c.merchant}</b>: {c.offer}{c.code ? <span className="pantry__fine"> · code {c.code}</span> : null}</li>)}</ul>
          : <p className="pantry__fine">No grocery coupons saved. <Link className="link-cue" to="/currentcy#coupons">Snap one in Exchange ›</Link></p>}
      </div>

      <div className="shelp__block">
        <span className="pantry__h">Prices</span>
        {!prices && <button className="pantry__tool" onClick={checkPrices} disabled={pricing || !todo.length}><Icon name="dollar" size={14} /> {pricing ? 'Checking…' : 'Check prices nearby'}</button>}
        {err && <p className="pantry__note">{err}</p>}
        {prices && !prices.set_up && <p className="pantry__fine">Live store prices aren’t switched on yet. Ask your AI Partner instead: it searches weekly ads near you.</p>}
        {prices?.need_location && <p className="pantry__fine">Lichen needs your location (or a home address in Profile) to find the nearest store.</p>}
        {prices?.set_up && prices.prices && (
          <>
            <p className="pantry__fine">{prices.store ?? prices.note}</p>
            <ul className="shelp__list">{prices.prices.map((r) => (
              <li key={r.item}>{r.item} <span className="pantry__fine">· {r.price_cents ? `${money(r.price_cents)}${r.on_sale ? ' on sale' : ''}${r.product ? ` (${r.product}${r.size ? `, ${r.size}` : ''})` : ''}` : 'not found'}</span></li>
            ))}</ul>
            {est > 0 && <p className="shelp__est">About <b>{money(est)}</b> for what was found{left != null ? <> · {left >= est ? `${money(left - est)} would be left in this month’s grocery budget` : `${money(est - left)} over this month’s grocery budget`}</> : null}.</p>}
          </>
        )}
      </div>
      {!allDone && doneBlock}
    </section>
  );
}
