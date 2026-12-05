import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../Icon';
import { listReminders } from '../../lib/remindersApi';
import { isoDay, localFoodOffers, localFor, type LocalOffer } from '../../lib/pantryApi';
import './Pantry.css';

type Offer = LocalOffer & { words: string };

function dayLabel(iso: string | null): string {
  if (!iso) return 'Any time';
  const today = isoDay();
  if (iso === today) return 'Pick up today';
  const d = new Date(`${iso}T12:00:00`);
  return `Pick up by ${d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}`;
}

/** THE VIRTUAL FARMERS MARKET (founder 2026-12-05: "when people list food on
 *  Marketplace locally… help people find local alternatives to buying at the
 *  grocery store… coordinate with local growers"). Food on offer right now
 *  from neighbours and growers (Food + food-ish Marketplace posts in an
 *  exchange manner, pick-up date not passed), what matches the member's own
 *  open shopping lists first, then the rest by pick-up day. Every listing
 *  closes through its own exchange door; growers post a weekly harvest. */
export default function Market({ me }: { me: string | null }) {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [wants, setWants] = useState<{ text: string; list: string; listId: string }[]>([]);

  useEffect(() => {
    localFoodOffers(me).then(setOffers);
    if (!me) return;
    const since = isoDay(new Date(Date.now() - 7 * 86400000));
    listReminders(me).then((rs) => setWants(rs
      .filter((r) => (r.items?.length ?? 0) > 0 && r.start_date >= since)
      .flatMap((r) => (r.items ?? []).filter((i) => !i.done).map((i) => ({ text: i.text, list: r.title, listId: r.id })))));
  }, [me]);

  const forLists = useMemo(() => {
    if (!offers) return [];
    const out: { want: string; list: string; listId: string; offer: LocalOffer }[] = [];
    const seen = new Set<string>();
    for (const w of wants) for (const o of localFor(w.text, offers)) {
      if (seen.has(`${o.id}:${w.listId}`)) continue;
      seen.add(`${o.id}:${w.listId}`);
      out.push({ want: w.text, list: w.list, listId: w.listId, offer: o });
    }
    return out.slice(0, 12);
  }, [offers, wants]);

  const byDay = useMemo(() => {
    const m = new Map<string, Offer[]>();
    for (const o of offers ?? []) { const k = o.pickupBy ?? '~'; m.set(k, [...(m.get(k) ?? []), o]); }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [offers]);

  const card = (o: LocalOffer) => (
    <Link key={o.id} to={o.path} className="market__card">
      <span className="market__title">{o.title}</span>
      <span className="market__meta">{o.who}{o.manner ? ` · ${o.manner}` : ''}{o.price ? ` · ${o.price}` : ''}</span>
    </Link>
  );

  return (
    <div className="pantry market">
      <div className="market__grow">
        <Icon name="leaf" size={16} />
        <span>Grow, bake or make food? Post what you have this week. It shows here and on neighbours’ shopping lists.</span>
        <Link className="market__growgo" to={`/compose?area=food&title=${encodeURIComponent('This week’s harvest')}`}>Post this week’s harvest ›</Link>
      </div>

      {me && forLists.length > 0 && (
        <section>
          <h3 className="pantry__h">For your shopping lists</h3>
          <ul className="pantry__list">
            {forLists.map((f) => (
              <li key={`${f.offer.id}:${f.listId}`} className="market__match">
                <span className="market__want">“{f.want}” · <Link className="link-cue" to={`/tasks/${f.listId}`}>{f.list}</Link></span>
                {card(f.offer)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {offers === null ? <p className="pantry__fine">Looking for food nearby…</p>
        : !offers.length ? <p className="pantry__empty">Nobody’s offering food right now. When neighbours and growers share eggs, greens or bread, it shows here, and matches your shopping lists.</p>
        : byDay.map(([k, l]) => (
            <section key={k}>
              <h3 className="pantry__h">{dayLabel(k === '~' ? null : k)}</h3>
              <div className="market__grid">{l.map(card)}</div>
            </section>
          ))}
    </div>
  );
}
