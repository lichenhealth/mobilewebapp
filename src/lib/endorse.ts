import { supabase } from './supabase';

/** ENDORSEMENT (founder 2026-12-04): trusting and recommending are both
 *  endorsements. The My-celium filter's two inner layers read them:
 *  Trusted = what YOU endorse directly; One step out = what's endorsed by
 *  the people you endorse. Keys are 'profile:<id>' / 'space:<id>' /
 *  'post:<id>'. Viewer-relative, never a count. */
export interface EndorseState {
  mine: Set<string>;                    // everything I trust or recommend
  people: Set<string>;                  // profile ids I endorse
  byTarget: Map<string, Set<string>>;   // target key → profile ids endorsing it
}

export const EMPTY_ENDORSE: EndorseState = { mine: new Set(), people: new Set(), byTarget: new Map() };

export async function loadEndorseState(
  me: string, targets: { type: 'profile' | 'space' | 'post'; id: string }[],
): Promise<EndorseState> {
  const [myTrust, myRecs] = await Promise.all([
    supabase.from('mycelium').select('target_type, target_id')
      .eq('truster_id', me).is('truster_space_id', null).eq('vouched', true),
    supabase.from('recommendations').select('target_type, target_id')
      .eq('recommender_id', me).is('recommender_space_id', null),
  ]);
  const mine = new Set<string>();
  for (const r of [...(myTrust.data ?? []), ...(myRecs.data ?? [])] as { target_type: string; target_id: string }[]) {
    mine.add(`${r.target_type}:${r.target_id}`);
  }
  const people = new Set([...mine].filter((k) => k.startsWith('profile:')).map((k) => k.slice(8)));
  people.delete(me);
  const byTarget = new Map<string, Set<string>>();
  const add = (k: string, who: string) => {
    if (who === me) return;
    const s = byTarget.get(k) ?? new Set<string>(); s.add(who); byTarget.set(k, s);
  };
  const uniq = [...new Map(targets.map((t) => [`${t.type}:${t.id}`, t])).values()];
  if (uniq.length && people.size) {
    const byType = (ty: string) => uniq.filter((t) => t.type === ty).map((t) => t.id);
    const [edges, ...recRes] = await Promise.all([
      supabase.rpc('trust_edges_for_targets', { p_targets: uniq.filter((t) => t.type !== 'post').map((t) => ({ type: t.type, id: t.id })) }),
      ...(['profile', 'space', 'post'] as const).filter((ty) => byType(ty).length).map((ty) =>
        supabase.from('recommendations').select('recommender_id, target_type, target_id')
          .eq('target_type', ty).in('target_id', byType(ty)).is('recommender_space_id', null)
          .in('recommender_id', [...people])),
    ]);
    for (const e of (edges.data ?? []) as { target_type: string; target_id: string; truster_id: string }[]) add(`${e.target_type}:${e.target_id}`, e.truster_id);
    for (const r of recRes) for (const x of (r.data ?? []) as { recommender_id: string; target_type: string; target_id: string }[]) add(`${x.target_type}:${x.target_id}`, x.recommender_id);
  }
  return { mine, people, byTarget };
}

/** You endorse any of these keys directly. */
export const endorsedByMe = (st: EndorseState, keys: string[]) => keys.some((k) => st.mine.has(k));
/** Someone you endorse endorses any of these keys. */
export const endorsedOneOut = (st: EndorseState, keys: string[]) =>
  keys.some((k) => [...(st.byTarget.get(k) ?? [])].some((id) => st.people.has(id)));

/** The keys a post answers to: the post itself and the voice it speaks in. */
export const postKeys = (p: { id: string; author_id: string; author_space_id?: string | null }) =>
  ['post:' + p.id, p.author_space_id ? 'space:' + p.author_space_id : 'profile:' + p.author_id];
