// PHOTO CREDITS (Unsplash API guidelines, founder 2026-12-05): a photo found
// on Unsplash loads from Unsplash's own address and always says whose it is —
// "Photo by «name» on Unsplash", linking the photographer and Unsplash.
// A credit rides on the photo itself: `{ name, url, source: 'unsplash' }`.
import './PhotoCredit.css';
import { readCredit, UNSPLASH_HOME, type PhotoCreditInfo } from '../lib/photoCredit';

/** One line per distinct photographer. Links never open the card under them. */
export default function PhotoCredit({ credits, className }: { credits: unknown[]; className?: string }) {
  const seen = new Set<string>();
  const list = credits.map(readCredit).filter((c): c is PhotoCreditInfo => {
    if (!c || seen.has(c.url)) return false;
    seen.add(c.url); return true;
  });
  if (!list.length) return null;
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <p className={'photo-credit' + (className ? ' ' + className : '')}>
      {list.map((c, i) => (
        <span key={c.url}>
          {i > 0 && ' · '}
          Photo by <a href={c.url} target="_blank" rel="noopener noreferrer" onClick={stop}>{c.name}</a> on{' '}
          <a href={UNSPLASH_HOME} target="_blank" rel="noopener noreferrer" onClick={stop}>Unsplash</a>
        </span>
      ))}
    </p>
  );
}
