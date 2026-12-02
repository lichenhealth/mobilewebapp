import { useEffect, useState } from 'react';
import { colorFor, monogramFor } from '../lib/chatApi';
import { Icon } from './Icon';
import './Avatar.css';

/** WHICH KIND OF MIND (founder 2026-08-17: "their profile picture should have
 *  the heart on it for a place steward, and the chip on it for the Ai
 *  assistant"). The same transparency the help room established, generalised:
 *  wherever an avatar appears you can see whether you're looking at a human
 *  who answers for something, or at an assistant. `pulse` = carbon, a steward;
 *  `chip` = silicon. Absent on ordinary members — a badge means a ROLE, not a
 *  decoration, so most people wear none. */
export type MindMark = 'pulse' | 'chip' | 'brain';
// 'brain' (founder 2026-11-15): a PERSON's own face with a little brain over
// its upper right — "Galyn's Brain", the AI writing on that member's behalf.
// Their face says whose; the brain says it's their AI, not them.

/** Identity avatar: the member's photo when they have one, else their colored
 *  monogram. One component so the photo rolls out everywhere consistently. */
export default function Avatar({
  id, name, url, size, className = '', mark, markTitle, stewardFace,
}: {
  id: string;
  name: string;
  url?: string | null;
  size: number;
  className?: string;
  mark?: MindMark;
  markTitle?: string;
  /** The human who answers for this entity. Their face fills the badge slot
   *  when they have one; a `pulse` mark is the fallback when they don't. */
  stewardFace?: { id: string; name: string; url?: string | null };
}) {
  // A photo that fails to load must degrade to the monogram, never to an
  // invisible box — a face is load-bearing in the personification grammar
  // (founder 2026-09-13: "it doesn't have the profile"), and a broken <img>
  // renders as a 30px hole.
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  const style = { width: size, height: size };
  const face = url && !broken
    ? <img className={`avatar ${className}`} style={style} src={url} alt={name} onError={() => setBroken(true)} />
    : (
      <span
        className={`avatar avatar--mono ${className}`}
        style={{ ...style, background: colorFor(id), fontSize: Math.max(10, Math.round(size * 0.4)) }}
        aria-hidden="true"
      >
        {monogramFor(name)}
      </span>
    );
  if (!mark && !stewardFace) return face;
  // Below ~28px any badge is a smudge; the avatar stands alone there.
  if (size < 28) return face;
  // The person in FRONT, lower right, at least half the logo, and hanging a
  // little past its edge — a face on a space, not a pin in it (founder
  // 2026-08-18 mockup). Marks (pulse/chip) keep the small corner badge.
  const badge = (stewardFace && !mark) || mark === 'brain' ? Math.round(size * 0.5) : Math.round(size * 0.42);
  return (
    <span className={'avatar-wrap' + (stewardFace && !mark ? ' avatar-wrap--face' : '') + (mark === 'brain' ? ' avatar-wrap--brain' : '')} style={style}>
      {face}
      {/* WHO answers beats THAT someone answers (founder 2026-08-17): when the
          steward has a face, show it — it's the same move the TopBar already
          makes, overlaying a scoping entity's avatar on the section mark. The
          pulse glyph is the fallback for a steward with no photo, so the slot
          always says something. Silicon has no face and never gets one: an
          assistant is a mark, deliberately, so the two can't be confused. */}
      {stewardFace && !mark ? (
        <span className="avatar__mark avatar__mark--face" style={{ width: badge, height: badge }}
          title={markTitle ?? `Stewarded by ${stewardFace.name}`}>
          {stewardFace.url
            ? <img src={stewardFace.url} alt="" />
            : <span className="avatar__mark-mono" style={{ background: colorFor(stewardFace.id), fontSize: Math.max(8, Math.round(badge * 0.5)) }}>
                {monogramFor(stewardFace.name)}
              </span>}
        </span>
      ) : mark ? (
        <span
          className={`avatar__mark avatar__mark--${mark}`}
          style={{ width: badge, height: badge }}
          title={markTitle ?? (mark === 'chip' ? 'An assistant — silicon' : mark === 'brain' ? `${name}'s AI Partner — AI on ${name}'s behalf` : 'A steward — carbon')}
        >
          <Icon name={mark} size={Math.max(8, Math.round(size * (mark === 'brain' ? 0.34 : 0.26)))} />
        </span>
      ) : null}
    </span>
  );
}
