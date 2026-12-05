import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { GIFT_LEAD_CHOICES, GIFT_MAX_CHOICES, nightsWord, type StayGift } from '../lib/giftStayApi';
import FitSelect from './FitSelect';
import './GiftNightsFields.css';

/** GIVE UNBOOKED NIGHTS AWAY (founder 2026-12-05): the host's switch on a
 *  stay with real dates. Who it's for (identities from the vocabulary, the
 *  For-an-identity chip grammar — or anyone in need), how far ahead it opens
 *  so paying guests come first, the most nights per stay, and a note. */
export default function GiftNightsFields({ value, onChange }: {
  value: StayGift; onChange: (g: StayGift) => void;
}) {
  const [cats, setCats] = useState<{ id: string; name: string }[] | null>(null);
  const set = (patch: Partial<StayGift>) => onChange({ ...value, ...patch });

  useEffect(() => {
    if (!value.on || cats !== null) return;
    void supabase.from('categories').select('id, name').eq('domain', 'identity').order('name')
      .then(({ data }) => setCats((data as { id: string; name: string }[] | null) ?? []));
  }, [value.on, cats]);

  return (
    <div className="cmp__giftnights">
      <label className="cmp__gnight-check">
        <input type="checkbox" checked={value.on} onChange={(e) => set({ on: e.target.checked })} />
        <span><strong>Give unbooked nights away</strong>{' '}
          <span className="cmp__label-soft">— to veterans, first responders, anyone you choose</span></span>
      </label>
      {value.on && (<>
        <span className="cmp__label-soft">Who it’s for</span>
        <div className="cmp__gift-idents">
          <button type="button" className={'cmp__gift-ident' + (value.anyone ? ' is-on' : '')}
            onClick={() => set({ anyone: !value.anyone })}>
            {value.anyone ? '✓ ' : ''}Anyone in need
          </button>
          {!value.anyone && (cats === null
            ? <span className="cmp__label-soft">Loading identities…</span>
            : cats.map((c) => {
              const on = value.forIdentities.includes(c.name);
              return (
                <button key={c.id} type="button" className={'cmp__gift-ident' + (on ? ' is-on' : '')}
                  onClick={() => set({ forIdentities: on ? value.forIdentities.filter((n) => n !== c.name) : [...value.forIdentities, c.name] })}>
                  {on ? '✓ ' : ''}{c.name}
                </button>
              );
            }))}
        </div>
        <div className="cmp__row cmp__radius-row">
          <span className="cmp__label-soft">Opens</span>
          <FitSelect className="cmp__input" value={String(value.leadDays)} aria-label="How far ahead gifted nights open"
            onChange={(e) => set({ leadDays: Number(e.target.value) })}>
            {(GIFT_LEAD_CHOICES as readonly number[]).includes(value.leadDays) ? null : <option value={value.leadDays}>for nights still open {value.leadDays} days out</option>}
            {GIFT_LEAD_CHOICES.map((n) => <option key={n} value={n}>for nights still open {n} days out</option>)}
          </FitSelect>
        </div>
        <div className="cmp__row cmp__radius-row">
          <span className="cmp__label-soft">Up to</span>
          <FitSelect className="cmp__input" value={String(value.maxNights)} aria-label="Most gifted nights per stay"
            onChange={(e) => set({ maxNights: Number(e.target.value) })}>
            {(GIFT_MAX_CHOICES as readonly number[]).includes(value.maxNights) ? null : <option value={value.maxNights}>{nightsWord(value.maxNights)} a stay</option>}
            {GIFT_MAX_CHOICES.map((n) => <option key={n} value={n}>{nightsWord(n)} a stay</option>)}
          </FitSelect>
        </div>
        <label className="cmp__gnight-check">
          <input type="checkbox" checked={value.instant} onChange={(e) => set({ instant: e.target.checked })} />
          <span>Let qualifying members book these nights instantly{' '}
            <span className="cmp__label-soft">— off, you say yes to each ask</span></span>
        </label>
        <input className="cmp__input" value={value.note} maxLength={200}
          onChange={(e) => set({ note: e.target.value })} placeholder="A note — “for rest and recovery” (optional)" />
        <p className="cmp__hint-ev">
          Paying guests come first: only nights still open that close are gifts. Members whose own
          identities match see them as <strong>free for you</strong>{value.instant
            ? <> and can book them at once — identities are self-declared on Lichen, so instant means trusting them.</>
            : <> and ask — you say yes to each one.</>}
          Giving the use of a home is generally not tax-deductible; ask your tax person.
          {!value.anyone && value.forIdentities.length === 0 && <> <strong>Pick who it’s for, or Anyone in need.</strong></>}
        </p>
      </>)}
    </div>
  );
}
