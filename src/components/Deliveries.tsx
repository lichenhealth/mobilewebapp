import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from './Icon';
import { Bolt } from './CurrentcyCard';
import { numericAmount } from '../lib/ledgerApi';
import { ensureDirectChat } from '../lib/chatApi';
import {
  Delivery, DeliveryOffer, myDeliveries, openDeliveries, onMyRoutes, offersFor, myOffers,
  askDelivery, offerDelivery, acceptOffer, markDelivered, cancelDelivery, withdrawOffer, payDelivery,
} from '../lib/deliveryApi';
import './Deliveries.css';

/** DELIVERIES — "DoorDash, but for everything" (founder 2026-12-05). Ask for
 *  something to be carried town to town; people already heading that way see
 *  it (and get a bell when both towns are on their route); pick a carrier;
 *  when it arrives, pay them with your own tap. Lichen never moves money by
 *  itself, and a street address is never asked for — set the hand-off in a
 *  message. */
export default function Deliveries() {
  const { user } = useAuth();
  const me = user?.id ?? '';
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [mine, setMine] = useState<{ asked: Delivery[]; carrying: Delivery[] }>({ asked: [], carrying: [] });
  const [open, setOpen] = useState<Delivery[]>([]);
  const [routes, setRoutes] = useState<Map<string, string>>(new Map());
  const [offers, setOffers] = useState<DeliveryOffer[]>([]);
  const [offered, setOffered] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [f, setF] = useState({ what: '', pickup: '', dropoff: '', by: '', pay: '', note: '' });
  const [exchangeId, setExchangeId] = useState<string | null>(null);
  const [postId, setPostId] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    if (!me) return;
    const [m, o, r, mo] = await Promise.all([myDeliveries(me), openDeliveries(me), onMyRoutes(), myOffers(me)]);
    setMine(m); setOffered(mo);
    const rmap = new Map(r.map((x) => [x.request_id, x.route]));
    setRoutes(rmap);
    setOpen([...o].sort((a, b) => Number(rmap.has(b.id)) - Number(rmap.has(a.id))));
    setOffers(await offersFor(m.asked.filter((x) => x.status === 'open').map((x) => x.id)));
  }, [me]);
  useEffect(() => { void load(); }, [load]);

  // Arriving from an exchange: "Ask for a delivery" carries what + which exchange.
  useEffect(() => {
    const ex = params.get('deliver');
    if (!ex) return;
    setExchangeId(ex); setPostId(params.get('post'));
    setF((cur) => ({ ...cur, what: params.get('what') ?? cur.what }));
    setAsking(true);
    const n = new URLSearchParams(params); n.delete('deliver'); n.delete('what'); n.delete('post');
    setParams(n, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!me) return null;
  const act = async (fn: () => Promise<void>, done?: string) => {
    setErr(''); setNote('');
    try { await fn(); if (done) setNote(done); await load(); } catch (e) { setErr((e as Error).message); }
  };
  const message = async (other: string, text: string) => {
    try { const id = await ensureDirectChat(other); nav(`/chat/${id}?draft=${encodeURIComponent(text)}`); } catch (e) { setErr((e as Error).message); }
  };
  const date = (d: string | null) => d ? new Date(d + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : null;
  const pay = (c: number | null) => c ? <><Bolt small />{Math.round(c / 100)}</> : 'pay to agree';
  const line = (d: Delivery) => <>{d.pickup_place} → {d.dropoff_place}{d.by_date ? ` · by ${date(d.by_date)}` : ''}</>;
  const first = (n: string | null | undefined) => (n ?? 'them').split(' ')[0];

  const submit = () => act(async () => {
    await askDelivery(me, { what: f.what, pickup: f.pickup, dropoff: f.dropoff, byDate: f.by || null,
      payCents: f.pay ? Number(f.pay) * 100 : null, note: f.note, exchangeId, postId });
    setF({ what: '', pickup: '', dropoff: '', by: '', pay: '', note: '' }); setAsking(false); setExchangeId(null); setPostId(null);
  }, 'Asked ✓ — people heading that way will see it, and anyone with both towns on their route gets a bell.');

  return (
    <section className="dlv" id="deliveries">
      <h2 className="dlv__h2">Deliveries</h2>
      <p className="dlv__sub">Carry something along a trip you&rsquo;re already making and earn a little — or ask someone heading your way to bring what you traded for.</p>

      {asking ? (
        <div className="dlv__form">
          <input className="dlv__in" placeholder="What needs carrying? e.g. A crate of apples" value={f.what} maxLength={160} onChange={(e) => setF({ ...f, what: e.target.value })} />
          <div className="dlv__row">
            <input className="dlv__in" placeholder="From (town)" value={f.pickup} maxLength={80} onChange={(e) => setF({ ...f, pickup: e.target.value })} />
            <input className="dlv__in" placeholder="To (town)" value={f.dropoff} maxLength={80} onChange={(e) => setF({ ...f, dropoff: e.target.value })} />
          </div>
          <div className="dlv__row">
            <label className="dlv__lab">By <input className="dlv__in dlv__in--date" type="date" value={f.by} onChange={(e) => setF({ ...f, by: e.target.value })} /></label>
            <label className="dlv__lab">Pays <Bolt small /><input className="dlv__in dlv__in--amt" inputMode="decimal" placeholder="15" value={f.pay} onChange={(e) => setF({ ...f, pay: numericAmount(e.target.value) })} /></label>
          </div>
          <input className="dlv__in" placeholder="Anything they should know? (size, fragile…)" value={f.note} maxLength={500} onChange={(e) => setF({ ...f, note: e.target.value })} />
          <p className="dlv__fine">Towns only — you&rsquo;ll set the exact hand-off in a message with whoever carries it.{exchangeId ? ' Linked to your exchange.' : ''}</p>
          <div className="dlv__acts">
            <button className="btn btn-primary dlv__go" onClick={() => void submit()}>Ask for a delivery</button>
            <button className="dlv__link dlv__link--quiet" onClick={() => { setAsking(false); setExchangeId(null); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="dlv__addbtn" onClick={() => setAsking(true)}>⊕ Ask for something to be carried</button>
      )}
      {note && <p className="dlv__ok">{note}</p>}
      {err && <p className="dlv__err">{err}</p>}

      {mine.asked.length > 0 && (
        <div className="dlv__group">
          <h3 className="dlv__h3">You asked</h3>
          {mine.asked.map((d) => {
            const os = offers.filter((o) => o.request_id === d.id);
            return (
              <div key={d.id} className="dlv__card">
                <p className="dlv__what"><strong>{d.what}</strong> <span className="dlv__pay">{pay(d.pay_cents)}</span></p>
                <p className="dlv__route">{line(d)}</p>
                {d.status === 'open' && (os.length ? os.map((o) => (
                  <div key={o.id} className="dlv__offer">
                    <span><strong>{o.carrier?.full_name ?? 'Someone'}</strong> can carry it{o.note ? ` — “${o.note}”` : ''}</span>
                    <button className="btn btn-primary dlv__go" onClick={() => void act(() => acceptOffer(o.id), `${first(o.carrier?.full_name)} is carrying it ✓ — message them to set the hand-off.`)}>Choose {first(o.carrier?.full_name)}</button>
                  </div>
                )) : <p className="dlv__wait">Waiting for someone heading that way.</p>)}
                {d.status === 'matched' && <p className="dlv__wait">{d.carrier?.full_name ?? 'Your carrier'} is carrying it.</p>}
                {d.status === 'delivered' && <p className="dlv__wait">Delivered ✓{d.pay_cents ? ' — pay them when you’re ready.' : ''}</p>}
                {d.status === 'paid' && <p className="dlv__done">Delivered and paid ✓</p>}
                <div className="dlv__acts">
                  {d.carrier_id && d.status !== 'paid' && <button className="dlv__link" onClick={() => void message(d.carrier_id!, `Hi ${first(d.carrier?.full_name)} — about the delivery (${d.what}, ${d.pickup_place} → ${d.dropoff_place}): `)}>Message {first(d.carrier?.full_name)}</button>}
                  {d.status === 'matched' && <button className="dlv__link" onClick={() => void act(() => markDelivered(d.id), 'Marked delivered ✓')}>It arrived</button>}
                  {d.status === 'delivered' && (d.pay_cents ?? 0) > 0 && (
                    <button className="btn btn-primary dlv__go" onClick={() => void act(() => payDelivery(d.id), 'Paid ✓')}>Pay {first(d.carrier?.full_name)} <Bolt small />{Math.round((d.pay_cents ?? 0) / 100)}</button>
                  )}
                  {(d.status === 'open' || d.status === 'matched') && <button className="dlv__link dlv__link--quiet" onClick={() => void act(() => cancelDelivery(d.id), 'Cancelled.')}>Cancel</button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mine.carrying.length > 0 && (
        <div className="dlv__group">
          <h3 className="dlv__h3">You&rsquo;re carrying</h3>
          {mine.carrying.map((d) => (
            <div key={d.id} className="dlv__card">
              <p className="dlv__what"><strong>{d.what}</strong> <span className="dlv__pay">{pay(d.pay_cents)}</span></p>
              <p className="dlv__route">{line(d)} · for {d.requester?.full_name ?? 'a member'}</p>
              {d.status === 'paid' && <p className="dlv__done">Paid ✓ — it&rsquo;s in your wallet.</p>}
              {d.status === 'delivered' && <p className="dlv__wait">Delivered ✓ — waiting on {first(d.requester?.full_name)} to pay.</p>}
              <div className="dlv__acts">
                {d.status !== 'paid' && <button className="dlv__link" onClick={() => void message(d.requester_id, `Hi ${first(d.requester?.full_name)} — I'm carrying ${d.what} (${d.pickup_place} → ${d.dropoff_place}). Where should we meet? `)}>Message {first(d.requester?.full_name)}</button>}
                {d.status === 'matched' && <button className="dlv__link" onClick={() => void act(() => markDelivered(d.id), 'Marked delivered ✓')}>I delivered it</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {open.length > 0 && (
        <div className="dlv__group">
          <h3 className="dlv__h3">Could ride along with you</h3>
          {routes.size === 0 && (
            <p className="dlv__fine">Heading somewhere? <Link className="link-cue" to="/compose?area=travel">Post your route in Travel</Link> and deliveries along it find you — with a bell when both towns are on your way.</p>
          )}
          {open.slice(0, 12).map((d) => (
            <div key={d.id} className={'dlv__card' + (routes.has(d.id) ? ' is-onroute' : '')}>
              {routes.has(d.id) && <p className="dlv__onroute"><Icon name="car" size={13} /> On your route · {routes.get(d.id)}</p>}
              <p className="dlv__what"><strong>{d.what}</strong> <span className="dlv__pay">{pay(d.pay_cents)}</span></p>
              <p className="dlv__route">{line(d)} · for {d.requester?.full_name ?? 'a member'}</p>
              {d.note && <p className="dlv__note">{d.note}</p>}
              <div className="dlv__acts">
                {offered.has(d.id)
                  ? <><span className="dlv__done">You offered ✓</span><button className="dlv__link dlv__link--quiet" onClick={() => void act(() => withdrawOffer(d.id))}>Take it back</button></>
                  : <button className="btn btn-primary dlv__go" onClick={() => void act(() => offerDelivery(d.id), `Offered ✓ — ${first(d.requester?.full_name)} will get a bell.`)}>I can carry it</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="dlv__fine">Payment is your own tap, from your wallet, once it arrives. Lichen isn&rsquo;t a party to deliveries: the safety of the hand-off, and what happens if something breaks, are between the two of you — agree on them in your message. <a href="/terms#deliveries">The terms ›</a></p>
    </section>
  );
}
