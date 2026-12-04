import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { setRecommend } from '../lib/myceliumApi';
import './RecommendFor.css';

/** RECOMMEND… FOR WHAT? (founder 2026-12-04: "it shows you all the things you
 *  could recommend and allows you to checkbox those things so that there's a
 *  clear reason to recommend… it could be all, or boarding, lessons, etc.").
 *  Trust is for who; a recommendation names WHAT. A person's offerings are
 *  the goods & services they list; a space's are its Marketplace listings.
 *  Each tick saves at once — no Save button. */
type Item = { key: string; label: string; target: 'profile' | 'post'; id: string; category?: string };

export default function RecommendFor({ me, poster, posterName, exceptPost }: {
  me: string;
  poster: { type: 'profile' | 'space'; id: string };
  posterName: string;
  /** The post this pop is on — its own Recommend button already covers it. */
  exceptPost?: string;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      let list: Item[] = [];
      if (poster.type === 'profile') {
        const { data } = await supabase.from('profile_categories')
          .select('category_id, categories(name, domain)').eq('profile_id', poster.id);
        list = ((data as unknown as { category_id: string; categories: { name: string; domain: string } | null }[] | null) ?? [])
          .filter((r) => r.categories && r.categories.domain !== 'identity')
          .map((r) => ({ key: 'c:' + r.category_id, label: r.categories!.name, target: 'profile' as const, id: poster.id, category: r.category_id }))
          .sort((a, b) => a.label.localeCompare(b.label));
        const { data: recs } = await supabase.from('recommendations').select('offering_category')
          .eq('recommender_id', me).is('recommender_space_id', null)
          .eq('target_type', 'profile').eq('target_id', poster.id).not('offering_category', 'is', null);
        if (live) setMine(new Set(((recs as { offering_category: string }[] | null) ?? []).map((r) => 'c:' + r.offering_category)));
      } else {
        const { data } = await supabase.from('posts').select('id, title, service_areas')
          .eq('author_space_id', poster.id).order('created_at', { ascending: false }).limit(40);
        list = ((data as { id: string; title: string | null; service_areas: string[] | null }[] | null) ?? [])
          .filter((p) => p.id !== exceptPost && p.title && (p.service_areas ?? []).some((a) => a !== 'events'))
          .map((p) => ({ key: 'p:' + p.id, label: p.title!, target: 'post' as const, id: p.id }));
        const ids = list.map((i) => i.id);
        if (ids.length) {
          const { data: recs } = await supabase.from('recommendations').select('target_id')
            .eq('recommender_id', me).is('recommender_space_id', null)
            .eq('target_type', 'post').in('target_id', ids);
          if (live) setMine(new Set(((recs as { target_id: string }[] | null) ?? []).map((r) => 'p:' + r.target_id)));
        }
      }
      if (live) setItems(list);
    })();
    return () => { live = false; };
  }, [me, poster.type, poster.id, exceptPost]);

  if (!items || items.length === 0) return null;
  const shown = all ? items : items.slice(0, 6);
  const everyOn = items.every((i) => mine.has(i.key));

  const write = (i: Item, on: boolean) => setRecommend(i.target, i.id, on, i.category);
  const toggle = (i: Item) => {
    const on = !mine.has(i.key);
    setMine((s) => { const n = new Set(s); if (on) n.add(i.key); else n.delete(i.key); return n; });
    void write(i, on).catch(() => setMine((s) => { const n = new Set(s); if (on) n.delete(i.key); else n.add(i.key); return n; }));
  };
  const toggleAll = async () => {
    const on = !everyOn;
    setBusy(true);
    const change = items.filter((i) => mine.has(i.key) !== on);
    setMine(on ? new Set(items.map((i) => i.key)) : new Set());
    await Promise.allSettled(change.map((i) => write(i, on)));
    setBusy(false);
  };

  return (
    <div className="recfor" onClick={(e) => e.stopPropagation()}>
      <p className="recfor__q">Recommend {posterName} for…</p>
      <label className="recfor__row recfor__row--all">
        <input type="checkbox" checked={everyOn} disabled={busy} onChange={() => void toggleAll()} />
        <span>All of it</span>
      </label>
      <div className="recfor__list">
        {shown.map((i) => (
          <label key={i.key} className="recfor__row">
            <input type="checkbox" checked={mine.has(i.key)} onChange={() => toggle(i)} />
            <span>{i.label}</span>
          </label>
        ))}
      </div>
      {items.length > 6 && (
        <button type="button" className="recfor__more" onClick={() => setAll((a) => !a)}>
          {all ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </div>
  );
}
