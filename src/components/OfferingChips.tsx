import { courseMinutes, minutesLabel, type OfferingMeta } from '../lib/collectionsApi';
import './OfferingChips.css';

/** The legible "offering" of a course/path, as small chips: level · format ·
 *  length · price · who-it's-for. Falls back to lesson count for length. */
export default function OfferingChips({ meta, lessonCount, itemWord = 'lesson' }: { meta: OfferingMeta; lessonCount?: number; itemWord?: string }) {
  const chips: { key: string; label: string }[] = [];
  if (meta.level) chips.push({ key: 'level', label: meta.level });
  if (meta.format) chips.push({ key: 'format', label: meta.format });
  if (meta.length) chips.push({ key: 'length', label: meta.length });
  else if (lessonCount != null) chips.push({ key: 'length', label: `${lessonCount} ${itemWord}${lessonCount === 1 ? '' : 's'}` });
  const est = minutesLabel(courseMinutes(meta));
  if (est) chips.push({ key: 'time', label: est });
  if (meta.price) chips.push({ key: 'price', label: meta.price });
  else if (Number.isInteger(meta.priceCents) && (meta.priceCents ?? 0) >= 100) {
    const c = meta.priceCents as number;
    chips.push({ key: 'price', label: '$' + (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2)) });
  }
  // The declared audience (founder 2026-10-05) leads; the free-text
  // profile (forWhom) still shows beside it — different information.
  if (meta.audience) {
    const a = meta.audience;
    const label = a.kind === 'lichen' ? 'For all of Lichen'
      : a.kind === 'mycelium' ? 'For their My-celium'
      : a.kind === 'space' ? (a.spaceName ? `For ${a.spaceName}` : '')
      : a.identities?.length ? `For ${a.identities.join(', ')}` : '';
    if (label) chips.push({ key: 'aud', label });
  }
  if (meta.forWhom) chips.push({ key: 'for', label: `For ${meta.forWhom}` });
  if (chips.length === 0) return null;
  return (
    <div className="offer-chips">
      {chips.map((c) => <span key={c.key} className={`offer-chip offer-chip--${c.key}`}>{c.label}</span>)}
    </div>
  );
}
