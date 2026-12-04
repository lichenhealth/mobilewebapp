import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import './LibraryReader.css';

/** READER VIEW for a Library text piece (builder shift 2026-12-04, Library
 *  build c — Pocket/Readwise's distraction-free reader): the piece's words
 *  in the display serif at a book measure, nothing else on the page. */
export default function LibraryReader({ title, by, body }: { title: string; by: string; body: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = prev; };
  }, [open]);
  const paras = body.split(/\n{2,}|\r\n\r\n/).map((p) => p.trim()).filter(Boolean);
  const minutes = Math.max(1, Math.round(body.trim().split(/\s+/).length / 230));
  return (
    <>
      <button type="button" className="lread__open" onClick={() => setOpen(true)}>
        <Icon name="book" size={14} /> Read in reader · ~{minutes} min
      </button>
      {open && createPortal(
        <div className="lread" role="dialog" aria-modal="true" aria-label={`Reading ${title}`}>
          <button type="button" className="lread__close" aria-label="Close the reader" onClick={() => setOpen(false)}>
            <Icon name="close" size={16} />
          </button>
          <article className="lread__page">
            <h1 className="lread__title">{title}</h1>
            <p className="lread__by">{by} · ~{minutes} min read</p>
            {paras.map((p, i) => <p key={i} className="lread__p">{p}</p>)}
          </article>
        </div>,
        document.body,
      )}
    </>
  );
}
