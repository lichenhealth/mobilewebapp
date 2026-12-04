import { useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AreaFeed from './AreaFeed';
import type { FeedPost } from '../lib/postsApi';
import { readRecipe } from '../components/RecipeIngredients';
import './Art.css';

const MANNERS = ['gift', 'free', 'trade', 'lend', 'borrow', 'rent', 'sale', 'paid', 'sliding'];

/** A Food post offered in an exchange manner whose pick-up date (if any)
 *  hasn't passed — food someone is sharing right now. */
export function isFoodToShare(p: FeedPost): boolean {
  const d = (p.details ?? {}) as { modes?: unknown; pickupBy?: unknown };
  const modes = Array.isArray(d.modes) ? d.modes as string[] : [];
  if (!modes.some((m) => MANNERS.includes(m))) return false;
  if (typeof d.pickupBy === 'string' && d.pickupBy < new Date().toLocaleDateString('en-CA')) return false;
  return true;
}

type View = 'all' | 'recipes' | 'share';
const TABS: { v: View; label: string; to: string }[] = [
  { v: 'all', label: 'All', to: '/food' },
  { v: 'recipes', label: 'Recipes', to: '/food?view=recipes' },
  { v: 'share', label: 'To share', to: '/food?view=share' },
];

/** THE FOOD HOME (builder shift 2026-12-04, Food build b — NYT Cooking's
 *  recipe box + Olio's food to share): the same live AreaFeed, with an
 *  All | Recipes | To share word toggle under the tools. Recipes = posts that
 *  carry an ingredients list; To share = food offered in an exchange manner
 *  that hasn't passed its pick-up date. Scoped arrivals stay untouched. */
export default function Food() {
  const [params] = useSearchParams();
  const raw = params.get('view');
  const view: View = raw === 'recipes' || raw === 'share' ? raw : 'all';
  const filter = useCallback((p: FeedPost) =>
    view === 'recipes' ? !!readRecipe(p.details) : view === 'share' ? isFoodToShare(p) : true, [view]);

  const toggle = (
    <div className="art__views" role="tablist" aria-label="Food view">
      {TABS.map((t) => t.v === view
        ? <span key={t.v} className="art__viewtab is-on" role="tab" aria-selected="true">{t.label}</span>
        : <Link key={t.v} className="art__viewtab" role="tab" aria-selected="false" to={t.to}>{t.label}</Link>)}
    </div>
  );

  return (
    <AreaFeed area="food" icon="fork-spoon" crumb="Food"
      title="Lichen" italic="Food."
      sub="Meals, harvests, recipes, and nourishment."
      addLabel="Share food"
      emptyHint={view === 'recipes' ? 'No recipes yet — share one with its ingredients and others can turn it into a shopping list.'
        : view === 'share' ? 'Nothing to share right now — offer a harvest or a meal as a gift or trade.'
        : 'Be the first — share a harvest, a recipe, a meal.'}
      mediaLenses postFilter={view === 'all' ? undefined : filter}
      topSlot={<div className="art__band">{toggle}</div>} />
  );
}
