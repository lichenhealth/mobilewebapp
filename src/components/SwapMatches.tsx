import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from './Icon';
import type { BudgetItem } from '../lib/budgetApi';
import { Swap, findSwaps, swapMessage } from '../lib/swapsApi';
import { chatPathForPost } from '../lib/chatApi';

/** SWAPS — "you have this to give, and someone who has something you want
 *  wants what you're giving". Shown under the tracker; the member taps to
 *  open a message (prefilled, unsent). Once a swap happens through the
 *  exchange flow it lands in "Received lately — count it?" like any other. */
export default function SwapMatches({ me, lines }: { me: string; lines: BudgetItem[] }) {
  const navigate = useNavigate();
  const [res, setRes] = useState<{ full: Swap[]; wantYours: Swap[] } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    void findSwaps(me, lines).then((r) => { if (live) setRes(r); });
    return () => { live = false; };
  }, [me, lines.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!res || (!res.full.length && !res.wantYours.length)) return null;

  const propose = async (s: Swap) => {
    setErr('');
    try {
      const post = s.theyOffer ?? s.theyWant!;
      const path = await chatPathForPost(post);
      navigate(`${path}&draft=${encodeURIComponent(swapMessage(s))}`);
    } catch (e) { setErr((e as Error).message); }
  };

  return (
    <div className="btrk__swaps">
      {res.full.length > 0 && <>
        <h3 className="btrk__h3">Swaps waiting for you</h3>
        <p className="btrk__fitlead">Each of these people wants something you offer and offers something you want. No browsing — say hello and work it out.</p>
        {res.full.map((s) => (
          <div key={s.personId} className="btrk__swap">
            <p className="btrk__swapline">
              <Icon name="trade" size={15} />
              <span>
                <strong>{s.person}</strong> wants <Link className="link-cue" to={`/posts/${s.theyWant!.id}`}>{s.theyWant!.title.replace(/^iso:?\s*/i, '')}</Link>
                {' '}— you offer <Link className="link-cue" to={`/posts/${s.myOffer!.id}`}>{s.myOffer!.title}</Link>.
                {' '}They offer <Link className="link-cue" to={`/posts/${s.theyOffer!.id}`}>{s.theyOffer!.title}</Link>
                {s.forWant ? <>, which fits your <em>{s.forWant}</em></> : null}.
              </span>
            </p>
            <button className="btn btn-primary btrk__save" onClick={() => void propose(s)}>Propose a swap ›</button>
          </div>
        ))}
      </>}
      {res.wantYours.length > 0 && <>
        <h3 className="btrk__h3">Looking for what you offer</h3>
        {res.wantYours.map((s) => (
          <div key={s.personId} className="btrk__swap btrk__swap--half">
            <p className="btrk__swapline">
              <Icon name="search" size={15} />
              <span><strong>{s.person}</strong> is looking for <Link className="link-cue" to={`/posts/${s.theyWant!.id}`}>{s.theyWant!.title.replace(/^iso:?\s*/i, '')}</Link> — you offer {s.myOffer!.title}.</span>
            </p>
            <button className="btrk__link" onClick={() => void propose(s)}>Say hello ›</button>
          </div>
        ))}
      </>}
      {err && <p className="btrk__err">{err}</p>}
    </div>
  );
}
