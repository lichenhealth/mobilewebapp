import { useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AreaFeed from './AreaFeed';
import type { FeedPost } from '../lib/postsApi';
import { isHelpWanted } from '../lib/work';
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
  const filter = useCallback((p: FeedPost) =>
    view === 'wanted' ? isHelpWanted(p) : view === 'offering' ? !isHelpWanted(p) : true, [view]);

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
      emptyHint={view === 'wanted' ? 'Nobody is asking for help right now — post what you need as In search of.'
        : view === 'offering' ? 'Nobody is offering help yet — offer your hands, your craft, your hours.'
        : 'Be the first — offer your hands or ask for help.'}
      browse browseStyle="rows" trustLens postFilter={view === 'all' ? undefined : filter}
      topSlot={<div className="art__band">{toggle}</div>} />
  );
}
