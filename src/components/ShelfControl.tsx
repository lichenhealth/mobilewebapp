import { useEffect, useState } from 'react';
import { loadShelfStatus, setShelfStatus, SHELF_LABEL, type ShelfStatus } from '../lib/libraryShelfApi';
import './ShelfControl.css';

/** MY SHELF on a Library piece's page (builder shift 2026-12-04): Want to ·
 *  In progress · Finished, private to the member. Tapping the lit state
 *  takes the piece off the shelf (the circle rule's one-press toggle). */
export default function ShelfControl({ postId, onChange }: {
  postId: string;
  onChange?: (s: ShelfStatus | null) => void;
}) {
  const [status, setStatus] = useState<ShelfStatus | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    setReady(false);
    void loadShelfStatus(postId).then((s) => { if (alive) { setStatus(s); setReady(true); } });
    return () => { alive = false; };
  }, [postId]);

  const pick = (s: ShelfStatus) => {
    const next = status === s ? null : s;
    const prev = status;
    setStatus(next);
    void setShelfStatus(postId, next).then(() => onChange?.(next)).catch((e) => {
      console.error(e); setStatus(prev);
    });
  };

  return (
    <div className="shelfc" aria-busy={!ready}>
      <span className="shelfc__label">My shelf</span>
      <div className="shelfc__row" role="group" aria-label="My shelf">
        {(Object.keys(SHELF_LABEL) as ShelfStatus[]).map((s) => (
          <button key={s} type="button" disabled={!ready}
            className={'shelfc__pill' + (status === s ? ' is-on' : '')}
            aria-pressed={status === s} onClick={() => pick(s)}>
            {SHELF_LABEL[s]}
          </button>
        ))}
      </div>
      <span className="shelfc__note">Only you see your shelf.</span>
    </div>
  );
}
