import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './Icon';
import './ConnectMenu.css';

// HOW YOU'RE CONNECTED — ONE PILL (founder 2026-12-01, circling a space page
// whose Member ✓ · In your My-celium ✓ · Trust · Recommended ✓ wrapped onto
// two lines: "Is there a better way to show these? Makes it messy. Maybe a
// drop down where you can select and de-select trusted, mycelium, etc?").
// One pill wears a small icon for each connection you hold (or reads
// "Connect" when there are none) and opens a checklist — ticking a row does
// exactly what the old button did. Message stays its own door beside it.

export type ConnectItem = {
  key: string;
  label: string;          // "Member", "In my My-celium", "Trust", "Recommend"
  onLabel?: string;       // what a lit row says, when it differs ("Requested")
  icon: IconName;
  on: boolean;
  note: string;           // one plain line on what it means
  onToggle: () => void;
  disabled?: boolean;
};

export default function ConnectMenu({ items }: { items: ConnectItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  // Keep the checklist on screen: centred under the pill unless that would
  // run off either edge (a pill near the right of a row did, on phones).
  const popRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!open) { setShift(0); return; }
    const el = popRef.current; if (!el) return;
    const r = el.getBoundingClientRect(); const W = document.documentElement.clientWidth;
    const right = r.right - shift, left = r.left - shift;
    setShift(right > W - 12 ? (W - 12) - right : left < 12 ? 12 - left : 0);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const lit = items.filter((i) => i.on);
  const summary = lit.map((i) => i.onLabel ?? i.label).join(', ');
  return (
    <div className="cmenu" ref={ref}>
      <button
        type="button"
        className={'cmenu__pill' + (lit.length ? ' is-on' : '')}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={lit.length ? `Your connection: ${summary}. Change it` : 'Connect'}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="web" size={15} />
        {lit.length ? (
          <span className="cmenu__lit" aria-hidden="true">
            {lit.map((i) => <Icon key={i.key} name={i.icon} size={14} />)}
          </span>
        ) : (
          <span>Connect</span>
        )}
        <span className={'cmenu__caret' + (open ? ' is-open' : '')} aria-hidden="true">
          <Icon name="chevron-right" size={12} />
        </span>
      </button>
      {open && (
        <div className="cmenu__pop" role="menu" ref={popRef}
          style={shift ? { transform: `translateX(calc(-50% + ${shift}px))` } : undefined}>
          {items.map((i) => (
            <button
              key={i.key}
              type="button"
              role="menuitemcheckbox"
              aria-checked={i.on}
              className={'cmenu__row' + (i.on ? ' is-on' : '')}
              disabled={i.disabled}
              onClick={i.onToggle}
            >
              <span className="cmenu__box" aria-hidden="true">{i.on && <Icon name="check" size={12} />}</span>
              <Icon name={i.icon} size={15} />
              <span className="cmenu__words">
                <span className="cmenu__label">{i.on ? (i.onLabel ?? i.label) : i.label}</span>
                <span className="cmenu__note">{i.note}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
