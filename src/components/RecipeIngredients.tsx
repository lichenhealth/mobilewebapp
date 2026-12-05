import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from './Icon';
import { createShoppingList } from '../lib/remindersApi';
import { baseServings, formatQty, scaleLine } from '../lib/recipeScale';
import { inPantry, listPantry, type PantryItem } from '../lib/pantryApi';
import './RecipeIngredients.css';

export type Recipe = { serves?: string; time?: string; ingredients: string[] };

/** Read a post's details.recipe safely (null when it isn't a recipe). */
export function readRecipe(details: unknown): Recipe | null {
  const r = (details as { recipe?: unknown } | null)?.recipe as { serves?: unknown; time?: unknown; ingredients?: unknown } | undefined;
  if (!r || typeof r !== 'object') return null;
  const ingredients = Array.isArray(r.ingredients) ? r.ingredients.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];
  const serves = typeof r.serves === 'string' && r.serves.trim() ? r.serves.trim() : undefined;
  const time = typeof r.time === 'string' && r.time.trim() ? r.time.trim() : undefined;
  if (!ingredients.length && !serves && !time) return null;
  return { serves, time, ingredients };
}

function tomorrowIso(): string {
  const t = new Date(); t.setDate(t.getDate() + 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/** THE RECIPE ON ITS PAGE (builder shift 2026-12-04, Food build a — NYT
 *  Cooking / Paprika): serves · time, the ingredients, and one tap that turns
 *  them into a checklist task for tomorrow on the member's own calendar. */
export default function RecipeIngredients({ recipe, title, me }: { recipe: Recipe; title: string; me: string | null }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<string | null>(null);
  const [err, setErr] = useState('');
  // Scale the servings (Food next step): only when "Serves" holds a number.
  const base = baseServings(recipe.serves);
  const [serves, setServes] = useState<number | null>(base);
  const factor = base && serves ? serves / base : 1;
  const lines = recipe.ingredients.map((t) => scaleLine(t, factor));
  // WHAT YOU ALREADY HAVE (2026-12-05): lines the member's pantry covers are
  // marked, and the shopping list leaves them off unless they say otherwise.
  const [pantry, setPantry] = useState<PantryItem[]>([]);
  const [includeHave, setIncludeHave] = useState(false);
  useEffect(() => { if (me) listPantry().then(setPantry); }, [me]);
  const have = lines.map((t) => inPantry(t, pantry));
  const haveCount = have.filter(Boolean).length;
  const step = (d: number) => setServes((n) => Math.max(1, Math.min(100, Math.round((n ?? base ?? 1) + d))));

  async function addList() {
    if (!me || busy) return;
    setBusy(true); setErr('');
    try {
      const toBuy = includeHave ? lines : lines.filter((_, i) => !have[i]);
      const id = await createShoppingList(me, factor === 1 ? `Shopping: ${title}` : `Shopping: ${title} (serves ${formatQty(serves ?? 1)})`, tomorrowIso(), toBuy.length ? toBuy : lines);
      setMade(id);
    } catch (e) {
      setErr((e as Error).message || 'Couldn\'t make the list.');
    } finally { setBusy(false); }
  }

  return (
    <section className="recipe" aria-label="Recipe">
      {(recipe.serves || recipe.time) && (
        <div className="recipe__facts">
          {recipe.serves && (base
            ? <span className="recipe__fact recipe__fact--scale">
                <button className="recipe__step" onClick={() => step(-1)} disabled={(serves ?? base) <= 1} aria-label="Fewer servings">−</button>
                <Icon name="user-multiple" size={13} /> Serves {factor === 1 ? recipe.serves : formatQty(serves ?? base)}
                <button className="recipe__step" onClick={() => step(1)} aria-label="More servings">+</button>
              </span>
            : <span className="recipe__fact"><Icon name="user-multiple" size={13} /> Serves {recipe.serves}</span>)}
          {recipe.time && <span className="recipe__fact"><Icon name="calendar" size={13} /> {recipe.time}</span>}
        </div>
      )}
      {recipe.ingredients.length > 0 && (<>
        <h2 className="recipe__h">Ingredients</h2>
        <ul className="recipe__list">
          {lines.map((t, i) => <li key={i}>{t}{have[i] && <span className="recipe__have"> · in your pantry</span>}</li>)}
        </ul>
        {factor !== 1 && <p className="recipe__scaled">Amounts scaled from serves {recipe.serves}.{' '}
          <button className="recipe__go link-cue" onClick={() => setServes(base)}>Back to the original</button></p>}
        {me && (made
          ? <p className="recipe__done">On your calendar for tomorrow ✓{' '}
              <button className="recipe__go link-cue" onClick={() => navigate(`/tasks/${made}`)}>Open the list ›</button></p>
          : <>{haveCount > 0 && (
              <label className="recipe__haveopt">
                <input type="checkbox" checked={includeHave} onChange={(e) => setIncludeHave(e.target.checked)} />
                You have {haveCount} of these already — {includeHave ? 'they’ll go on the list too' : 'they’ll stay off the list'}
              </label>
            )}
            <button className="recipe__add" onClick={addList} disabled={busy}>
              <Icon name="check" size={14} /> {busy ? 'Making the list…' : 'Add to a shopping list ›'}
            </button></>)}
        {err && <p className="recipe__err">{err}</p>}
      </>)}
    </section>
  );
}
