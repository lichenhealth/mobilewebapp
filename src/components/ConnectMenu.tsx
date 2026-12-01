import { Icon, type IconName } from './Icon';
import { MyceliumMark } from './MyceliumMark';
import './ConnectMenu.css';

// HOW YOU'RE CONNECTED — ONE CIRCLE PER SIGNAL (founder 2026-12-01, two passes
// the same day: the four worded buttons wrapped onto two lines and read as
// mess, then the one-pill checklist that replaced them "doesn't explain to me
// the like, trust, whatever… have them all be circle buttons, and when you put
// your scroller over them, it says mycelium, trust, recommend, just like it
// does when you go over the brain… you can click them on and click them off in
// real time"). Each circle is a stateful toggle in the platform's circle
// grammar: 34px, light peach when on, the word riding the platform tooltip.
// Message stays its own door beside it.

export type ConnectItem = {
  key: string;
  label: string;          // what an unlit circle offers: "Join", "Add to My-celium"
  onLabel?: string;       // what a lit circle says: "Member", "In your My-celium"
  icon: IconName;
  on: boolean;
  note?: string;          // kept for callers; the tooltip carries the words now
  onToggle: () => void;
  disabled?: boolean;
};

export default function ConnectMenu({ items }: { items: ConnectItem[] }) {
  return (
    <div className="cmenu" role="group" aria-label="How you're connected">
      {items.map((i) => {
        const word = i.on ? (i.onLabel ?? i.label) : i.label;
        return (
          <button
            key={i.key}
            type="button"
            className={'cmenu__circle tip-right' + (i.icon === 'web' ? ' cmenu__circle--mark' : '') + (i.on ? ' is-on' : '')}
            aria-pressed={i.on}
            aria-label={word}
            data-tip={word}
            disabled={i.disabled}
            onClick={i.onToggle}
          >
            {/* My-celium wears the platform's own mark, never a stand-in glyph
                (founder 2026-12-01: "use the actual mycelium icon"). */}
            {i.icon === 'web' ? <MyceliumMark size={28} label="" /> : <Icon name={i.icon} size={16} />}
          </button>
        );
      })}
    </div>
  );
}
