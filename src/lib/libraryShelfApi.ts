import { supabase } from './supabase';
import { loadPostsByIds, type FeedPost } from './postsApi';

// MY SHELF (builder shift 2026-12-04, Library build a) — a member's private
// Want to · In progress · Finished for Library pieces. Owner-only RLS: no
// count, no signal, invisible to the author and everyone else.
export type ShelfStatus = 'want' | 'reading' | 'done';

export const SHELF_LABEL: Record<ShelfStatus, string> = {
  want: 'Want to', reading: 'In progress', done: 'Finished',
};

/** The shelf state of one piece for the signed-in member (null = not shelved). */
export async function loadShelfStatus(postId: string): Promise<ShelfStatus | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from('library_shelf')
    .select('status').eq('profile_id', user.id).eq('post_id', postId).maybeSingle();
  return (data?.status as ShelfStatus | undefined) ?? null;
}

/** Put a piece on the shelf in a state, or take it off (null). */
export async function setShelfStatus(postId: string, status: ShelfStatus | null): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  if (status === null) {
    const { error } = await supabase.from('library_shelf')
      .delete().eq('profile_id', user.id).eq('post_id', postId);
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from('library_shelf').upsert(
    { profile_id: user.id, post_id: postId, status, updated_at: new Date().toISOString() },
    { onConflict: 'profile_id,post_id' },
  );
  if (error) throw error;
}

export interface ShelfItem { status: ShelfStatus; updatedAt: string; post: FeedPost }

/** The whole shelf, newest touch first; pieces the member can no longer
 *  read (deleted, made private) simply drop out. */
export async function loadMyShelf(): Promise<ShelfItem[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data } = await supabase.from('library_shelf')
    .select('post_id, status, updated_at').eq('profile_id', user.id)
    .order('updated_at', { ascending: false }).limit(200);
  const rows = (data ?? []) as { post_id: string; status: ShelfStatus; updated_at: string }[];
  if (!rows.length) return [];
  const posts = await loadPostsByIds(rows.map((r) => r.post_id));
  const byId = new Map(posts.map((p) => [p.id, p]));
  return rows.flatMap((r) => {
    const post = byId.get(r.post_id);
    return post ? [{ status: r.status, updatedAt: r.updated_at, post }] : [];
  });
}
