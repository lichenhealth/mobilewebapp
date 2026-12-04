import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MyceliumMark } from './MyceliumMark';
import { Icon } from './Icon';
import { loadPrompts, markPrompt, promptSeen } from '../lib/promptsApi';
import './NetworkLens.css';

/** THE NETWORK LENS (founder 2026-12-04, Dunbar's framing: you hold 5–8 close
 *  people, they hold theirs, and that's how a circle reaches ~150 where real
 *  collaboration still happens). One circle — "Your network" — narrows a
 *  section to what your web vouches for; off = everyone (the default, never
 *  remembered). On, a two-way choice: "My web" (1st degree) or "One step
 *  out" (2nd). It replaces the old Anyone / Trusted / Recommended (1st)/(2nd)
 *  word chips; Search keeps the fine-grained controls. */

/** Three layers (founder 2026-12-04, second pass): everyone in my web ·
 *  those I trust · those trusted by the people I trust. The circle wears the
 *  My-celium mark — the filter IS your mycelium. */
export type NetworkDegree = 'web' | 'trusted' | 'out';

const TOPIC = 'network-lens';
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export function NetworkCircle({ on, onToggle, className = 'mkt__action mkt__action--door', circleClass = 'mkt__action-circle', size = 16 }: {
  on: boolean; onToggle: () => void; className?: string; circleClass?: string; size?: number;
}) {
  return (
    // The tip hugs the right edge (the circle sits there), and once the filter
    // is on it says nothing — on a phone a tapped circle keeps its tip, which
    // covered the line explaining the filter (founder 2026-12-04 screenshot).
    <button className={className + ' tip-right' + (on ? ' is-active is-on' : '')} onClick={onToggle}
      aria-pressed={on} aria-label={on ? 'My-celium filter — on' : 'Filter by your My-celium'} data-tip={on ? undefined : 'Filter by your My-celium'}>
      <span className={circleClass + ' netcircle'}><MyceliumMark size={size + 18} label="" /></span>
    </button>
  );
}

/** The My web | One step out choice on its own, so a screen can seat it in
 *  its tools row beside the circle (founder 2026-12-04: search, + and AI on
 *  the left; trust filtering on the right). */
export function NetworkSeg({ degree, onDegree }: { degree: NetworkDegree; onDegree: (d: NetworkDegree) => void }) {
  // THREE MARKS, NOT THREE WORDS (founder 2026-12-04: "mycelium and then the
  // shield with a plus, and then the shield with a plus +1"): your web · your
  // direct endorsements · endorsed by those you endorse. The words ride the
  // platform tooltip and the line under the row.
  const sides: [NetworkDegree, string][] = [['web', 'My web'], ['trusted', 'Your endorsements'], ['out', 'Endorsed by those you endorse']];
  return (
    <div className="netlens__seg netlens__seg--marks" role="radiogroup" aria-label="How far into your My-celium">
      {sides.map(([d, word]) => (
        <button key={d} role="radio" aria-checked={degree === d} aria-label={word} data-tip={degree === d ? undefined : word}
          className={'netlens__side netlens__mark tip-right' + (degree === d ? ' is-on' : '')}
          onClick={() => onDegree(d)}>
          {d === 'web'
            ? <span className="netlens__myc"><MyceliumMark size={26} label="" /></span>
            : <Icon name="shield-thumb" size={15} />}
          {d === 'out' && <span className="netlens__plus1">+1</span>}
        </button>
      ))}
    </div>
  );
}

export function NetworkLensBar({ me, degree, onDegree, webSize, what = 'offerings', firstLine, trustedLine, outLine, className = '', hideSeg = false, onCustom }: {
  me: string; degree: NetworkDegree; onDegree: (d: NetworkDegree) => void;
  webSize?: number; what?: string; firstLine?: string; trustedLine?: string; outLine?: string; className?: string;
  hideSeg?: boolean; onCustom?: () => void;
}) {
  const navigate = useNavigate();
  const [teach, setTeach] = useState(false);
  useEffect(() => {
    let live = true;
    void loadPrompts(me).then(() => { if (live && !promptSeen(TOPIC)) setTeach(true); });
    return () => { live = false; };
  }, [me]);
  const dismiss = () => { setTeach(false); void markPrompt(me, TOPIC); };

  return (
    <div className={'netlens ' + className}>
      {!hideSeg && <NetworkSeg degree={degree} onDegree={onDegree} />}
      <p className="netlens__line">
        {degree === 'web'
          ? (firstLine ?? `${cap(what)} from those in your network.`)
          : degree === 'trusted'
          ? (trustedLine ?? `${cap(what)} you endorse directly.`)
          : (outLine ?? `${cap(what)} endorsed by those you endorse.`)}
      </p>
      {teach && (
        <div className="netlens__teach" role="note">
          <p>
            <strong>Your My-celium is your filter.</strong> Trusting or recommending is an endorsement. The My-celium mark is everyone you've woven in; the shield with a thumb is what you endorse directly; +1 adds what those you endorse endorse. Most of us can really know 5 to 8 people well —
            and through who they trust, a circle grows to about 150, where real collaboration still happens.
            Trusting or recommending someone on Lichen is what fills this view.
            
          </p>
          <button className="netlens__ok" onClick={dismiss}>Got it</button>
        </div>
      )}
      {onCustom && (
        <button className="netlens__grow link-cue" onClick={onCustom}>Want to get more specific? Use search ›</button>
      )}
      {typeof webSize === 'number' && webSize < 8 && (
        <button className="netlens__grow link-cue" onClick={() => navigate('/directory')}>
          {webSize === 0 ? 'Your web is empty so far.' : `Your web has ${webSize} ${webSize === 1 ? 'person' : 'people'}.`} Grow it ›
        </button>
      )}
    </div>
  );
}

/** MY-CELIUM'S OWN REACH (founder 2026-12-04: "when you're in the mycelium, we
 *  don't need to have the mycelium on the right… the shield with the thumbs
 *  up in it, and the shield with the thumbs up in it +1… that's how you can
 *  expand your mycelium view or constrict"). The page already IS your web, so
 *  no My-celium mark — just the two endorsement marks, neither lit = your
 *  whole web. Shield = narrow to what you endorse directly; +1 = widen to
 *  what those you endorse endorse. Tap a lit one to go back to your web. */
export function EndorseReach({ degree, onDegree }: { degree: NetworkDegree; onDegree: (d: NetworkDegree) => void }) {
  const sides: [NetworkDegree, string][] = [['trusted', 'Only what you endorse'], ['out', 'Widen: endorsed by those you endorse']];
  return (
    <div className="netreach" role="group" aria-label="Narrow or widen your My-celium">
      {sides.map(([d, word]) => {
        const on = degree === d;
        return (
          <button key={d} aria-pressed={on} aria-label={word}
            data-tip={on ? word + ' — tap again for your whole web' : word}
            className={'mkt__action netreach__btn' + (on ? ' is-active' : '') + ' tip-right tip-wrap'}
            onClick={() => onDegree(on ? 'web' : d)}>
            <span className="mkt__action-circle">
              <Icon name="shield-thumb" size={d === 'out' ? 17 : 20} />
              {d === 'out' && <span className="netlens__plus1">+1</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
