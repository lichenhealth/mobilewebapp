import { useEffect, useState } from 'react';
import { loadEndorseState, endorsedByMe, endorsedOneOut, postKeys, EMPTY_ENDORSE, type EndorseState } from './endorse';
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
  // on, three layers — My web (the poster is in your web) · Trusted (you
  // endorse the post or poster directly — trust or recommend) · One step out
  // (adds what the people you endorse endorse).
  const [on, setOn] = useState(false);
  const [degree, setDegree] = useState<NetworkDegree>('web');
  const [myWeb, setMyWeb] = useState<Set<string>>(new Set());
  const [endorse, setEndorse] = useState<EndorseState>(EMPTY_ENDORSE);

  useEffect(() => {
    if (!me) return;
    let live = true;
    void loadMyWeb().then(({ web: w }) => { if (live) setMyWeb(w); });
    return () => { live = false; };
  }, [me]);

  useEffect(() => {
    if (!me || !on || !posts.length) return;
    let live = true;
    const targets = posts.flatMap((p) => [
      { type: 'post' as const, id: p.id },
      p.author_space_id ? { type: 'space' as const, id: p.author_space_id } : { type: 'profile' as const, id: p.author_id },
    ]);
    void loadEndorseState(me, targets).then((st) => { if (live) setEndorse(st); });
    return () => { live = false; };
  }, [me, posts, on]);

  const passes = (p: FeedPost) => {
    if (!on || p.author_id === me) return true;
    const keys = postKeys(p);
    if (degree === 'web') return myWeb.has(keys[1]);
    if (degree === 'trusted') return endorsedByMe(endorse, keys);
    return endorsedByMe(endorse, keys) || endorsedOneOut(endorse, keys);
  };
  const webSize = [...myWeb].filter((k) => k.startsWith('profile:')).length;
  return { on, setOn, degree, setDegree, passes, webSize };
}
