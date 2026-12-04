import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  answerItemUse, conditionWords, loadUseRequest, revokeItemUse, type UseCondition, type UseRequest,
} from '../lib/itemUseApi';
import './UseRequestCard.css';

/** ASK, DON'T DENY — the request card a chat message carries (founder
 *  2026-12-04). The owner answers Yes · Yes, with conditions · Not this time;
 *  the asker sees where it stands and can withdraw. Taking it back stays
 *  open to the owner for as long as it's in use. */
export default function UseRequestCard({ requestId, me }: { requestId: string; me: string | null }) {
  const [r, setR] = useState<UseRequest | null | undefined>(undefined);
  const [withConds, setWithConds] = useState(false);
  const [cite, setCite] = useState(true);
  const [discount, setDiscount] = useState('');
  const [other, setOther] = useState('');
  const [always, setAlways] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const reload = () => loadUseRequest(requestId).then(setR).catch(() => setR(null));
  useEffect(() => { void reload(); }, [requestId]);  // eslint-disable-line react-hooks/exhaustive-deps

  if (r === undefined) return <div className="usereq usereq--loading" aria-hidden="true" />;
  if (r === null) return <div className="usereq usereq--gone">A request to use something in a course.</div>;

  const isOwner = me === r.owner_id;
  const isAsker = me === r.requester_id;
  const asker = r.requester?.full_name || 'Someone';
  const owner = r.owner?.full_name || 'its owner';
  const course = r.collection?.name || 'a course';
  const item = r.item_title || 'a piece of yours';

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setErr('');
    try { await fn(); await reload(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }
  function conds(): UseCondition[] {
    const out: UseCondition[] = [];
    if (cite) out.push({ kind: 'cite' });
    if (discount.trim()) out.push({ kind: 'discount', text: discount.trim() });
    if (other.trim()) out.push({ kind: 'other', text: other.trim() });
    return out;
  }

  return (
    <div className={'usereq usereq--' + r.status}>
      <p className="usereq__eyebrow">Asking to use your content</p>
      <p className="usereq__what">
        {isOwner ? <>{asker} would like to use <strong>{item}</strong> in their course </> : <>You asked {owner} to use <strong>{item}</strong> in </>}
        {r.collection_id ? <Link className="link-cue" to={`/collections/${r.collection_id}`}>{course}</Link> : course}.
      </p>
      <p className="usereq__fine">It stays yours: it&rsquo;s placed by reference, your edits flow through, enrolled learners read it without editing, and {isOwner ? 'you can' : 'they can'} take it back any time.</p>

      {r.status === 'pending' && isOwner && (
        withConds ? (
          <div className="usereq__conds">
            <label className="usereq__check"><input type="checkbox" checked={cite} onChange={(e) => setCite(e.target.checked)} /> Cite me and link to my profile</label>
            <label className="usereq__field">A discount for a group of mine
              <input value={discount} maxLength={300} placeholder="e.g. Kapulli members take it at 20% off" onChange={(e) => setDiscount(e.target.value)} />
            </label>
            <label className="usereq__field">Something else, in your words
              <input value={other} maxLength={300} placeholder="e.g. Please don’t change the order of the slides" onChange={(e) => setOther(e.target.value)} />
            </label>
            <label className="usereq__check"><input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /> Let anyone on Lichen use this in a course from now on</label>
            <div className="usereq__btns">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(() => answerItemUse(r.id, true, conds(), always))}>Yes, with these</button>
              <button type="button" className="usereq__quiet" disabled={busy} onClick={() => setWithConds(false)}>Back</button>
            </div>
          </div>
        ) : (
          <div className="usereq__btns">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(() => answerItemUse(r.id, true, [], false))}>Yes</button>
            <button type="button" className="btn usereq__alt" disabled={busy} onClick={() => setWithConds(true)}>Yes, with conditions</button>
            <button type="button" className="usereq__quiet" disabled={busy} onClick={() => void run(() => answerItemUse(r.id, false))}>Not this time</button>
          </div>
        )
      )}

      {r.status === 'pending' && !isOwner && (
        <p className="usereq__status">Waiting on {owner}&rsquo;s answer.{isAsker && (
          <> <button type="button" className="usereq__quiet" disabled={busy} onClick={() => void run(() => revokeItemUse(r.id))}>Withdraw</button></>
        )}</p>
      )}
      {r.status === 'approved' && (
        <div className="usereq__status usereq__status--yes">
          <span>✓ {isOwner ? 'You said yes' : `${owner} said yes`}{r.standing ? ' (you let anyone on Lichen use your content)' : ''}.</span>
          {r.conditions.length > 0 && (
            <ul className="usereq__condlist">{r.conditions.map((c, i) => <li key={i}>{conditionWords(c, isOwner ? 'you' : owner)}</li>)}</ul>
          )}
          {isOwner && <button type="button" className="usereq__quiet" disabled={busy} onClick={() => void run(() => revokeItemUse(r.id))}>Take it back</button>}
        </div>
      )}
      {r.status === 'declined' && <p className="usereq__status">{isOwner ? 'You said not this time.' : `${owner} said not this time.`}</p>}
      {r.status === 'withdrawn' && <p className="usereq__status">The ask was withdrawn.</p>}
      {r.status === 'revoked' && <p className="usereq__status">{isOwner ? 'You took it back' : `${owner} took it back`} — it&rsquo;s no longer in the course.</p>}
      {err && <p className="usereq__err">{err}</p>}
    </div>
  );
}
