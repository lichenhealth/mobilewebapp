import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { loadTrustWeb, loadTrustEdgesFor, trustPathTo, type TrustWeb } from './trustPath';
import { loadMyWeb } from './myceliumApi';
import type { NetworkDegree } from '../components/NetworkLens';
import type { FeedPost } from './postsApi';


/** THE SAFETY LENS as a hook (builder shift 2026-12-04, Travel build e) —
 *  Marketplace's "who you'll do business with" rule for any area feed: an
 *  empty set is Anyone (the default, never sticky); 'first' = the poster is
 *  someone you trust or the post is recommended by someone you trust;
 *  'second' = the same one hop out. Viewer-relative, never a score.
 *  (Marketplace keeps its own inline copy — same rule.) */
export function useTrustLens(posts: FeedPost[], me: string | null) {
  // THE MY-CELIUM FILTER (founder 2026-12-04): off by default every visit;
  // on, three layers — My web · Trusted · One step out.
  const [on, setOn] = useState(false);
  const [degree, setDegree] = useState<NetworkDegree>('web');
  const [web, setWeb] = useState<TrustWeb | null>(null);
  const [myWeb, setMyWeb] = useState<Set<string>>(new Set());
  const [recs, setRecs] = useState<Map<string, string[]>>(new Map());

  useEffect(() => {
    if (!me) return;
    let live = true;
    void loadMyWeb().then(({ web: w }) => { if (live) setMyWeb(w); });
    return () => { live = false; };
  }, [me]);

  useEffect(() => {
    if (!me || !on) return;
    let live = true;
    void loadTrustWeb(me).then(async (w) => {
      const targets = posts.filter((p) => !p.author_space_id).map((p) => ({ type: 'profile' as const, id: p.author_id }));
      const extra = await loadTrustEdgesFor(targets);
      if (live) setWeb({ ...w, edges: [...w.edges, ...extra] });
    });
    void supabase.from('recommendations').select('recommender_id, target_id')
      .eq('target_type', 'post').in('target_id', posts.map((p) => p.id))
      .then(({ data }) => {
        if (!live) return;
        const m = new Map<string, string[]>();
        for (const r of (data ?? []) as { recommender_id: string; target_id: string }[]) m.set(r.target_id, [...(m.get(r.target_id) ?? []), r.recommender_id]);
        setRecs(m);
      });
    return () => { live = false; };
  }, [me, posts, on]);

  const degreeOf = useMemo(() => {
    const m = new Map<string, 'mine' | 'second'>();
    if (!web) return m;
    for (const p of posts) {
      let best: 'mine' | 'second' | null = null;
      if (p.author_space_id) { if (web.myVouched.has('space:' + p.author_space_id)) best = 'mine'; }
      else best = trustPathTo(web, 'profile', p.author_id)?.degree ?? null;
      for (const rid of recs.get(p.id) ?? []) {
        if (best === 'mine') break;
        const d = trustPathTo(web, 'profile', rid)?.degree;
        if (d === 'mine') best = 'mine'; else if (d && !best) best = 'second';
      }
      if (best) m.set(p.id, best);
    }
    return m;
  }, [web, recs, posts]);

  const passes = (p: FeedPost) => {
    if (!on || p.author_id === me) return true;
    const d = degreeOf.get(p.id);
    if (degree === 'trusted') return d === 'mine';
    if (degree === 'out') return !!d;
    const key = p.author_space_id ? 'space:' + p.author_space_id : 'profile:' + p.author_id;
    return d === 'mine' || myWeb.has(key) || (recs.get(p.id) ?? []).some((r) => myWeb.has('profile:' + r));
  };
  const webSize = [...myWeb].filter((k) => k.startsWith('profile:')).length;
  return { on, setOn, degree, setDegree, passes, webSize };
}
