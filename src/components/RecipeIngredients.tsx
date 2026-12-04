import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from './Icon';
import { createShoppingList } from '../lib/remindersApi';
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

  async function addList() {
    if (!me || busy) return;
    setBusy(true); setErr('');
    try {
      const id = await createShoppingList(me, `Shopping: ${title}`, tomorrowIso(), recipe.ingredients);
      setMade(id);
    } catch (e) {
      setErr((e as Error).message || 'Couldn\'t make the list.');
    } finally { setBusy(false); }
  }

  return (
    <section className="recipe" aria-label="Recipe">
      {(recipe.serves || recipe.time) && (
        <div className="recipe__facts">
          {recipe.serves && <span className="recipe__fact"><Icon name="user-multiple" size={13} /> Serves {recipe.serves}</span>}
          {recipe.time && <span className="recipe__fact"><Icon name="calendar" size={13} /> {recipe.time}</span>}
        </div>
      )}
      {recipe.ingredients.length > 0 && (<>
        <h2 className="recipe__h">Ingredients</h2>
        <ul className="recipe__list">
          {recipe.ingredients.map((t, i) => <li key={i}>{t}</li>)}
        </ul>
        {me && (made
          ? <p className="recipe__done">On your calendar for tomorrow ✓{' '}
              <button className="recipe__go link-cue" onClick={() => navigate(`/tasks/${made}`)}>Open the list ›</button></p>
          : <button className="recipe__add" onClick={addList} disabled={busy}>
              <Icon name="check" size={14} /> {busy ? 'Making the list…' : 'Add to a shopping list ›'}
            </button>)}
        {err && <p className="recipe__err">{err}</p>}
      </>)}
    </section>
  );
}
