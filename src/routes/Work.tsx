import { useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AreaFeed from './AreaFeed';
import type { FeedPost } from '../lib/postsApi';
import { isHelpWanted, workPayOf, WORK_PAY, type WorkPay } from '../lib/work';
import { Icon } from '../components/Icon';
import './Art.css';

type View = 'all' | 'wanted' | 'offering';
const TABS: { v: View; label: string; to: string }[] = [
  { v: 'all', label: 'All', to: '/work' },
  { v: 'wanted', label: 'Help wanted', to: '/work?view=wanted' },
  { v: 'offering', label: 'Offering', to: '/work?view=offering' },
];

/** THE WORK HOME (builder shift 2026-12-04, Work build b — Upwork's two
 *  sides of one market, Idealist's paid + volunteer side by side): the same
 *  live job-board rows, with an All | Help wanted | Offering word toggle under
 *  the tools. Help wanted = the In-search-of manner; Offering = the rest.
 *  Scoped arrivals stay untouched. */
export default function Work() {
  const [params] = useSearchParams();
  const raw = params.get('view');
  const view: View = raw === 'wanted' || raw === 'offering' ? raw : 'all';
  // HOW IT'S PAID (founder 2026-12-04): Gifted · Salaried · Hourly · Trade
  // as small filter circles hugging the right, ABOVE the All | Help wanted |
  // Offering toggle. Marketplace's rule: all lit by default, tap one off to
  // narrow; a post that never said how it's paid stays while any is lit.
  const [pay, setPay] = useState<WorkPay[]>(WORK_PAY.map((w) => w.v));
  const payNarrowed = pay.length < WORK_PAY.length;
  const filter = useCallback((p: FeedPost) => {
    if (view === 'wanted' && !isHelpWanted(p)) return false;
    if (view === 'offering' && isHelpWanted(p)) return false;
    if (payNarrowed) {
      if (!pay.length) return false;
      const own = workPayOf(p.details as Record<string, unknown>);
      if (own.length && !own.some((x) => pay.includes(x))) return false;
    }
    return true;
  }, [view, pay, payNarrowed]);
  const lenses = WORK_PAY.map((w) => {
    const on = pay.includes(w.v);
    return (
      <button key={w.v} className={'mkt__action' + (on ? ' is-active' : '')} aria-pressed={on}
        aria-label={w.label} data-tip={w.label}
        onClick={() => setPay((cur) => cur.includes(w.v) ? cur.filter((x) => x !== w.v) : [...cur, w.v])}>
        <span className="mkt__action-circle"><Icon name={w.icon} size={13} /></span>
      </button>
    );
  });

  const toggle = (
    <div className="art__views" role="tablist" aria-label="Work view">
      {TABS.map((t) => t.v === view
        ? <span key={t.v} className="art__viewtab is-on" role="tab" aria-selected="true">{t.label}</span>
        : <Link key={t.v} className="art__viewtab" role="tab" aria-selected="false" to={t.to}>{t.label}</Link>)}
    </div>
  );

  return (
    <AreaFeed area="work" icon="briefcase" crumb="Work"
      title="Lichen" italic="Work."
      sub="Help wanted, help offered. Hourly, project-based, and apprenticeships."
      addLabel="Post work"
      emptyHint={payNarrowed ? 'Nothing paid that way yet — turn the other circles back on to see it all.'
        : view === 'wanted' ? 'Nobody is asking for help right now — post what you need as In search of.'
        : view === 'offering' ? 'Nobody is offering help yet — offer your hands, your craft, your hours.'
        : 'Be the first — offer your hands or ask for help.'}
      browse browseStyle="rows" trustLens postFilter={view === 'all' && !payNarrowed ? undefined : filter}
      extraLenses={lenses}
      topSlot={<div className="art__band">{toggle}</div>} />
  );
}
