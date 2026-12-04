// ASK, DON'T DENY — USE PERMISSIONS (founder 2026-12-04, a platform rule;
// docs/COURSES_EVENTS.md §10–11). Using someone else's doc, file or post in
// your course sends them a chat message carrying a request card; nothing is
// placed until they say yes (optionally with conditions). Their standing yes
// (profile default or per item) attaches at once. Either side can take it
// back. Courses are the first user; use_kind leaves room for art/library.
import { supabase } from './supabase';

export type UseStatus = 'pending' | 'approved' | 'declined' | 'withdrawn' | 'revoked';
export type UseCondition = { kind: 'cite' | 'discount' | 'other'; text?: string };
export interface UseRequest {
  id: string;
  requester_id: string;
  owner_id: string;
  collection_id: string | null;
  lesson_key: string | null;
  target_type: 'doc' | 'file' | 'post';
  target_id: string;
  item_title: string | null;
  message: string | null;
  status: UseStatus;
  conditions: UseCondition[];
  standing: boolean;
  created_at: string;
  decided_at: string | null;
  requester?: { full_name: string | null } | null;
  owner?: { full_name: string | null } | null;
  collection?: { name: string } | null;
}

const SEL = 'id, requester_id, owner_id, collection_id, lesson_key, target_type, target_id, item_title, message, status, conditions, standing, created_at, decided_at,'
  + ' requester:profiles!item_use_requests_requester_id_fkey(full_name), owner:profiles!item_use_requests_owner_id_fkey(full_name), collection:collections(name)';

/** Ask to use an item in a course you make. 'approved' when the owner's
 *  standing yes covered it (it's in the course already), else 'pending'. */
export async function requestItemUse(collectionId: string, lessonKey: string | null, type: 'doc' | 'file' | 'post', id: string, message?: string)
  : Promise<{ status: UseStatus; request_id: string; chat_id?: string }> {
  const { data, error } = await supabase.rpc('request_item_use', {
    p_collection: collectionId, p_lesson: lessonKey, p_type: type, p_id: id, p_message: message?.trim() || null,
  });
  if (error) throw new Error(error.message);
  return data as { status: UseStatus; request_id: string; chat_id?: string };
}

/** The owner's answer. always = let anyone on Lichen use THIS item in courses. */
export async function answerItemUse(requestId: string, yes: boolean, conditions: UseCondition[] = [], always = false): Promise<UseStatus> {
  const { data, error } = await supabase.rpc('answer_item_use', { p_request: requestId, p_yes: yes, p_conditions: conditions, p_always: always });
  if (error) throw new Error(error.message);
  return data as UseStatus;
}

/** Owner takes it back, or the asker withdraws. */
export async function revokeItemUse(requestId: string): Promise<UseStatus> {
  const { data, error } = await supabase.rpc('revoke_item_use', { p_request: requestId });
  if (error) throw new Error(error.message);
  return data as UseStatus;
}

export async function loadUseRequest(id: string): Promise<UseRequest | null> {
  const { data } = await supabase.from('item_use_requests').select(SEL).eq('id', id).maybeSingle();
  return (data as unknown as UseRequest) ?? null;
}

/** The asks I've made for one course (pending + answered). */
export async function listUseRequestsForCollection(collectionId: string): Promise<UseRequest[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data } = await supabase.from('item_use_requests').select(SEL)
    .eq('collection_id', collectionId).eq('requester_id', user.id).order('created_at', { ascending: false });
  return (data as unknown as UseRequest[]) ?? [];
}

/** Others using (or asking to use) my content. */
export async function listMyContentUses(): Promise<UseRequest[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data } = await supabase.from('item_use_requests').select(SEL)
    .eq('owner_id', user.id).in('status', ['pending', 'approved']).order('created_at', { ascending: false });
  return (data as unknown as UseRequest[]) ?? [];
}

export type UseDefault = 'ask' | 'lichen';
export async function loadContentUseDefault(): Promise<UseDefault> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return 'ask';
  const { data } = await supabase.from('profiles').select('content_use_default').eq('id', user.id).maybeSingle();
  return ((data as { content_use_default?: UseDefault } | null)?.content_use_default) ?? 'ask';
}
export async function setContentUseDefault(v: UseDefault): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Sign in first.');
  const { error } = await supabase.from('profiles').update({ content_use_default: v }).eq('id', user.id);
  if (error) throw error;
}

export function conditionWords(c: UseCondition, ownerName: string): string {
  if (c.kind === 'cite') return ownerName === 'you' ? 'Cite you and link to your profile' : `Cite ${ownerName} and link to their profile`;
  if (c.kind === 'discount') return c.text ? `Discount: ${c.text}` : 'Offer a discount';
  return c.text || 'A condition';
}
