import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MyceliumMark } from './MyceliumMark';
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
    <button className={className + (on ? ' is-active is-on' : '')} onClick={onToggle}
      aria-pressed={on} aria-label="Filter by your My-celium" data-tip={on ? 'My-celium filter — on' : 'Filter by your My-celium'}>
      <span className={circleClass + ' netcircle'}><MyceliumMark size={size + 18} label="" /></span>
    </button>
  );
}

/** The My web | One step out choice on its own, so a screen can seat it in
 *  its tools row beside the circle (founder 2026-12-04: search, + and AI on
 *  the left; trust filtering on the right). */
export function NetworkSeg({ degree, onDegree }: { degree: NetworkDegree; onDegree: (d: NetworkDegree) => void }) {
  const sides: [NetworkDegree, string][] = [['web', 'My web'], ['trusted', 'Trusted'], ['out', 'One step out']];
  return (
    <div className="netlens__seg" role="radiogroup" aria-label="How far into your My-celium">
      {sides.map(([d, word]) => (
        <button key={d} role="radio" aria-checked={degree === d} className={'netlens__side' + (degree === d ? ' is-on' : '')}
          onClick={() => onDegree(d)}>{word}</button>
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
          ? (firstLine ?? `${cap(what)} from people in your web.`)
          : degree === 'trusted'
          ? (trustedLine ?? `${cap(what)} you endorse directly.`)
          : (outLine ?? `${cap(what)} endorsed by people you endorse.`)}
      </p>
      {teach && (
        <div className="netlens__teach" role="note">
          <p>
            <strong>Your My-celium is your filter.</strong> Trusting or recommending is an endorsement. My web is everyone you've woven in; Trusted is what you endorse directly; One step out adds what the people you endorse endorse. Most of us can really know 5 to 8 people well —
            and through who they trust, a circle grows to about 150, where real collaboration still happens.
            Trusting or recommending someone on Lichen is what fills this view.
            {onCustom && <> To see what one person or group vouches for, use search — try “recommended by Rick”.</>}
          </p>
          <button className="netlens__ok" onClick={dismiss}>Got it</button>
        </div>
      )}
      {onCustom && (
        <button className="netlens__grow link-cue" onClick={onCustom}>Someone specific? Search by who vouches ›</button>
      )}
      {typeof webSize === 'number' && webSize < 8 && (
        <button className="netlens__grow link-cue" onClick={() => navigate('/directory')}>
          {webSize === 0 ? 'Your web is empty so far.' : `Your web has ${webSize} ${webSize === 1 ? 'person' : 'people'}.`} Grow it ›
        </button>
      )}
    </div>
  );
}
