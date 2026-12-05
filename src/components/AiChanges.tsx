import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { listAiSteps, placeWord, undoAiStep, type AiStep } from '../lib/aiEditsApi';

// "What your AI Partner changed" — the last few things the assistant did for
// the member, each with Undo (founder 2026-12-04: "go back one change, go
// back two changes… basically control-z"). Asking the AI "undo that" does the
// same thing; this is the manual door.
export default function AiChanges() {
  const { user } = useAuth();
  const me = user?.id ?? '';
  const [rows, setRows] = useState<AiStep[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => { if (me) void listAiSteps(8).then(setRows); }, [me]);
  if (!me || rows === null) return null;
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <div className="prof__allow">
      {rows.length === 0 ? (
        <p className="prof__hint">Nothing yet. When your AI Partner changes something for you — a task, a session type, a folder — it shows up here for 30 days with an Undo. You can also just tell it “undo that”.</p>
      ) : (
        <ul className="prof__allow-list">
          {rows.map((r) => {
            const key = r.batch ?? r.at;
            const what = (r.labels ?? []).join(', ') || [...new Set(r.tables.map(placeWord))].join(', ');
            return (
              <li key={key} className="prof__allow-row">
                <span>
                  {what}
                  <span className="prof__hint"> — {[...new Set(r.tables.map(placeWord))].join(', ')} · {when(r.at)}</span>
                </span>
                {r.undone ? <span className="prof__hint">Undone ✓</span> : (
                  <button type="button" className="prof__linkbtn" disabled={busy === key}
                    onClick={async () => {
                      setBusy(key);
                      const out = await undoAiStep(me, r.batch);
                      setBusy(null);
                      setNote(out.failed.length ? `Couldn't put everything back: ${out.failed.join('; ')}` : `Put back: ${out.undone.join(', ')}`);
                      setRows(await listAiSteps(8));
                    }}>
                    {busy === key ? 'Undoing…' : 'Undo'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {note && <p className="prof__hint">{note}</p>}
    </div>
  );
}
