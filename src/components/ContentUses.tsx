import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  answerItemUse, listMyContentUses, loadContentUseDefault, revokeItemUse, setContentUseDefault, type UseDefault, type UseRequest,
} from '../lib/itemUseApi';
import './ContentUses.css';

/** USE PERMISSIONS, the owner's side (founder 2026-12-04: "ask, don't deny").
 *  The standing default for courses, and every course using — or asking to
 *  use — your content, each with Take it back. */
export default function ContentUses() {
  const [def, setDef] = useState<UseDefault | null>(null);
  const [rows, setRows] = useState<UseRequest[] | null>(null);
  const [err, setErr] = useState('');
  const reload = () => listMyContentUses().then(setRows).catch(() => setRows([]));
  useEffect(() => { void loadContentUseDefault().then(setDef); void reload(); }, []);

  async function pick(v: UseDefault) {
    const prev = def; setDef(v); setErr('');
    try { await setContentUseDefault(v); } catch (e) { setDef(prev); setErr(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <div className="prof__contentuses">
      <label className="prof__consent">
        <input type="radio" name="content-use" checked={def === 'ask'} onChange={() => void pick('ask')} />
        <span><strong>Ask me first</strong><em>When someone wants to use a doc or file of yours in their course, they ask in a chat message and you answer Yes, Yes with conditions, or Not this time.</em></span>
      </label>
      <label className="prof__consent">
        <input type="radio" name="content-use" checked={def === 'lichen'} onChange={() => void pick('lichen')} />
        <span><strong>Anyone on Lichen may use my content in a course</strong><em>It goes in without asking, credited to you, and you get a bell. Posts you keep out of others&rsquo; collections still ask.</em></span>
      </label>
      {err && <p className="prof__hint">{err}</p>}
      {rows && rows.length > 0 && (
        <ul className="prof__uselist">
          {rows.map((r) => (
            <li key={r.id} className="prof__userow">
              <span className="prof__usewhat">
                «{r.item_title ?? 'Your piece'}» in{' '}
                {r.collection_id ? <Link className="link-cue" to={`/collections/${r.collection_id}`}>{r.collection?.name ?? 'a course'}</Link> : 'a course'}
                {' '}· {r.requester?.full_name ?? 'someone'} · {r.status === 'pending' ? 'waiting on your answer' : 'in use'}
              </span>
              <button type="button" className="prof__usex" onClick={() => void (r.status === 'pending' ? answerItemUse(r.id, false) : revokeItemUse(r.id)).then(reload).catch((e) => setErr(String(e?.message ?? e)))}>
                {r.status === 'pending' ? 'Not this time' : 'Take it back'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
