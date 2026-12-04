import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/** YOUR OWN POSTS SHOW COUNTS, NEVER NAMES (founder 2026-12-04): how many
 *  people trust you (or the space the post speaks for) and how many
 *  recommended this post. Numbers only — a list of names would out who
 *  DIDN'T endorse. The RPC answers only the post's author. Cards ask one at
 *  a time; this batches every card on screen into one call. */
export type OwnCounts = { trust: number; recommend: number };

const cache = new Map<string, OwnCounts>();
const waiting = new Map<string, ((c: OwnCounts | null) => void)[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  const ids = [...waiting.keys()];
  const cbs = new Map(waiting);
  waiting.clear();
  void supabase.rpc('my_post_endorsement_counts', { p_post_ids: ids }).then(({ data, error }) => {
    if (error) console.error(error);
    const got = new Map<string, OwnCounts>();
    for (const r of (data ?? []) as { post_id: string; trust_count: number; recommend_count: number }[]) {
      const c = { trust: r.trust_count, recommend: r.recommend_count };
      cache.set(r.post_id, c); got.set(r.post_id, c);
    }
    for (const [id, fns] of cbs) fns.forEach((fn) => fn(got.get(id) ?? null));
  });
}

export function useOwnPostCounts(postId: string | undefined, enabled: boolean): OwnCounts | null {
  const [c, setC] = useState<OwnCounts | null>(postId ? cache.get(postId) ?? null : null);
  useEffect(() => {
    if (!enabled || !postId) return;
    let live = true;
    const fn = (v: OwnCounts | null) => { if (live && v) setC(v); };
    waiting.set(postId, [...(waiting.get(postId) ?? []), fn]);
    if (!timer) timer = setTimeout(flush, 40);
    return () => { live = false; };
  }, [postId, enabled]);
  return c;
}
