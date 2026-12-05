import { supabase } from './supabase';

// Undo anything the AI changed (founder 2026-12-04). One row per AI reply —
// a "step" — read from ai_edit_history through my_ai_edits.
export type AiStep = { batch: string | null; at: string; changes: number; labels: string[] | null; tables: string[]; undone: boolean };

export async function listAiSteps(limit = 10): Promise<AiStep[]> {
  const { data, error } = await supabase.rpc('my_ai_edits', { p_limit: limit });
  if (error) return [];
  return (data ?? []) as AiStep[];
}

export async function undoAiStep(me: string, batch: string | null): Promise<{ undone: string[]; failed: string[] }> {
  const { data, error } = await supabase.rpc('undo_ai_batch', { p_profile: me, p_batch: batch });
  if (error) return { undone: [], failed: [error.message] };
  return data as { undone: string[]; failed: string[] };
}

const PLACE: Record<string, string> = {
  booking_types: 'session type', booking_type_conditions: 'session rule', booking_type_meetings: 'video link',
  availability_windows: 'hours', reminders: 'task', budget_items: 'budget line', collections: 'folder',
  collection_items: 'folder', chat_docs: 'doc', contacts: 'contact', guest_lists: 'guest list',
  post_drafts: 'draft', posts: 'post', events: 'calendar item', coupons: 'coupon', care_posts: 'care entry',
  practitioner_streams: 'revenue stream', assistant_memory: 'note', library_shelf: 'shelf', true_values: 'true value',
};
export const placeWord = (t: string) => PLACE[t] ?? t.replace(/_/g, ' ');
