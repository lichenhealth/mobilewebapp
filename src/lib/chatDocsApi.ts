import { supabase } from './supabase';
import type { IconName } from '../components/Icon';
import type { SheetTab } from './formula';

/** Docs, polls and spreadsheets born in a chat room's composer (founder
 *  2026-10-21). A row IS the room-drive item: chat_id is the room whose
 *  drive holds it, space_id (trigger-stamped from the chat, never written
 *  here) nests that drive under the group's greater drive.
 *  ai_enabled=false is the per-ITEM AI consent — the gray slashed-brain
 *  decal in every rendering, and a hard filter for any future assistant
 *  read path (none reads chat_docs today; keep it that way without one). */

export type ChatDocKind = 'doc' | 'poll' | 'sheet' | 'slides';
export interface Slide { title: string; body: string; body2?: string; layout?: string; notes?: string; image?: string }

export interface ChatDocRow {
  id: string;
  /** Null = a PERSONAL doc — born from Drive's +, no room, owner-only. */
  chat_id: string | null;
  space_id: string | null;
  kind: ChatDocKind;
  title: string;
  body: string | null;
  data: { options?: string[]; cells?: string[][]; slides?: Slide[]; sheets?: SheetTab[]; html?: string; theme?: string } | null;
  ai_enabled: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  /** Personal docs only: who else may open it by link (2026-11-26). */
  link_access?: 'lichen' | 'anyone' | null;
  share_token?: string | null;
}

export interface PollVote { doc_id: string; profile_id: string; option_idx: number }

export const DOC_KIND_LABEL: Record<ChatDocKind, string> = { doc: 'Doc', poll: 'Poll', sheet: 'Spreadsheet', slides: 'Presentation' };
export const DOC_KIND_ICON: Record<ChatDocKind, IconName> = { doc: 'book', poll: 'check', sheet: 'sheet', slides: 'slides' };

const DOC_COLS = 'id, chat_id, space_id, kind, title, body, data, ai_enabled, created_by, created_at, updated_at, updated_by, link_access, share_token';

export async function createChatDoc(
  me: string,
  chatId: string,
  kind: ChatDocKind,
  title: string,
  opts: { ai?: boolean; options?: string[] } = {},
): Promise<ChatDocRow> {
  const data = kind === 'poll'
    ? { options: (opts.options ?? []).map((o) => o.trim()).filter(Boolean) }
    : kind === 'sheet'
      ? { cells: [['', '', ''], ['', '', ''], ['', '', '']] }
      : null;
  const { data: row, error } = await supabase
    .from('chat_docs')
    .insert({ chat_id: chatId, kind, title: title.trim(), data, ai_enabled: opts.ai !== false, created_by: me })
    .select(DOC_COLS)
    .single();
  if (error) throw new Error(error.message);
  return row as unknown as ChatDocRow;
}

export async function loadChatDoc(id: string): Promise<ChatDocRow | null> {
  const { data, error } = await supabase.from('chat_docs').select(DOC_COLS).eq('id', id).maybeSingle();
  if (error) { console.warn('loadChatDoc:', error.message); return null; }
  return (data as unknown as ChatDocRow | null) ?? null;
}

/** Collaborative save — any room member may edit words/cells; the server
 *  trigger keeps identity columns and the AI switch honest. */
export async function saveChatDoc(id: string, patch: { title?: string; body?: string | null; data?: ChatDocRow['data'] }): Promise<void> {
  const { error } = await supabase.from('chat_docs').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

/** The author's (or a space admin's) switch — the server refuses anyone else. */
export async function setChatDocAi(id: string, on: boolean): Promise<void> {
  const { error } = await supabase.from('chat_docs').update({ ai_enabled: on }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteChatDoc(id: string): Promise<void> {
  const { error } = await supabase.from('chat_docs').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** One room's drive, newest first. */
export async function listChatDocs(chatId: string): Promise<ChatDocRow[]> {
  const { data, error } = await supabase
    .from('chat_docs').select(DOC_COLS)
    .eq('chat_id', chatId)
    .order('created_at', { ascending: false });
  if (error) { console.warn('listChatDocs:', error.message); return []; }
  return (data as unknown as ChatDocRow[] | null) ?? [];
}

/** EVERY item across a space's rooms — the whole-group drive view (founder
 *  2026-10-21, the Google-Drive zoom-out; RLS scopes to rooms the viewer is in). */
export async function listSpaceDocs(spaceId: string): Promise<ChatDocRow[]> {
  const { data, error } = await supabase
    .from('chat_docs').select(DOC_COLS)
    .eq('space_id', spaceId)
    .order('created_at', { ascending: false });
  if (error) { console.warn('listSpaceDocs:', error.message); return []; }
  return (data as unknown as ChatDocRow[] | null) ?? [];
}

/** How many items each of a space's rooms holds — the greater drive's
 *  folder counts (RLS scopes to rooms the viewer is in). */
export async function countSpaceDocsByChat(spaceId: string): Promise<Map<string, number>> {
  const { data, error } = await supabase.from('chat_docs').select('chat_id').eq('space_id', spaceId);
  if (error) { console.warn('countSpaceDocsByChat:', error.message); return new Map(); }
  const m = new Map<string, number>();
  for (const r of (data as { chat_id: string }[] | null) ?? []) m.set(r.chat_id, (m.get(r.chat_id) ?? 0) + 1);
  return m;
}

export async function loadVotes(docId: string): Promise<PollVote[]> {
  const { data, error } = await supabase
    .from('chat_poll_votes').select('doc_id, profile_id, option_idx')
    .eq('doc_id', docId);
  if (error) { console.warn('loadVotes:', error.message); return []; }
  return (data as PollVote[] | null) ?? [];
}

/** Cast or change my vote (one per member, the pk's rule). */
export async function castVote(me: string, docId: string, optionIdx: number): Promise<void> {
  const { error } = await supabase
    .from('chat_poll_votes')
    .upsert({ doc_id: docId, profile_id: me, option_idx: optionIdx }, { onConflict: 'doc_id,profile_id' });
  if (error) throw new Error(error.message);
}

export async function retractVote(me: string, docId: string): Promise<void> {
  const { error } = await supabase.from('chat_poll_votes').delete().eq('doc_id', docId).eq('profile_id', me);
  if (error) throw new Error(error.message);
}

/** A doc or spreadsheet born in DRIVE, no room (founder 2026-10-21: Drive's
 *  + carries the composer's creators). Owner-only by RLS; polls stay
 *  room-born — a poll with no voters is not a poll. */
export async function createPersonalDoc(
  kind: 'doc' | 'sheet' | 'slides',
  title: string,
  init?: { body?: string | null; data?: ChatDocRow['data'] },
): Promise<ChatDocRow> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const data = init?.data ?? (kind === 'sheet' ? { sheets: [{ name: 'Sheet1', cells: [['']] }], cells: [['']] }
    : kind === 'slides' ? { theme: 'paper', slides: [{ title: '', body: '', layout: 'title' }] } : {});
  const fallback = kind === 'doc' ? 'Untitled doc' : kind === 'sheet' ? 'Untitled spreadsheet' : 'Untitled presentation';
  const { data: row, error } = await supabase.from('chat_docs')
    .insert({ chat_id: null, kind, title: title.trim() || fallback, data, body: init?.body ?? null, created_by: user.id })
    .select(DOC_COLS).single();
  if (error) throw error;
  return row as ChatDocRow;
}

export async function listMyPersonalDocs(): Promise<ChatDocRow[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  // created_by matters since 2026-11-26: RLS now also returns docs shared
  // with me and every linked doc — "mine" must stay mine.
  const { data } = await supabase.from('chat_docs')
    .select(DOC_COLS)
    .is('chat_id', null)
    .eq('created_by', user.id)
    .order('updated_at', { ascending: false });
  return (data as ChatDocRow[] | null) ?? [];
}

/* ── SHARING A DOC LIKE GOOGLE (founder 2026-11-26) ─────────────────────── */

export type ShareLevel = 'view' | 'edit';
export interface DocShare { profile_id: string; level: ShareLevel; name: string; avatar_url: string | null }

export async function listDocShares(docId: string): Promise<DocShare[]> {
  const { data } = await supabase.from('chat_doc_shares')
    .select('profile_id, level, profiles!chat_doc_shares_profile_id_fkey(full_name, avatar_url)')
    .eq('doc_id', docId).order('created_at');
  return ((data ?? []) as unknown as { profile_id: string; level: ShareLevel; profiles: { full_name: string | null; avatar_url: string | null } | null }[])
    .map((r) => ({ profile_id: r.profile_id, level: r.level, name: r.profiles?.full_name ?? 'Member', avatar_url: r.profiles?.avatar_url ?? null }));
}

/** Is this doc material inside a course the viewer can read, and does any such
 *  course keep its material from being taken away (Privacy → Downloadable off,
 *  or the legacy protectedTeaching)? Read through RLS — a learner sees the
 *  published course they're enrolled in. */
export async function docCourseHold(docId: string): Promise<{ inCourse: boolean; noTake: boolean }> {
  const { data } = await supabase.from('collection_items')
    .select('collections!inner(kind, details)')
    .eq('target_type', 'doc').eq('target_id', docId);
  const rows = ((data ?? []) as unknown as { collections: { kind: string; details: Record<string, unknown> | null } | null }[])
    .map((r) => r.collections).filter((c): c is { kind: string; details: Record<string, unknown> | null } => !!c && (c.kind === 'course' || c.kind === 'path'));
  return {
    inCourse: rows.length > 0,
    // Per-piece first: details.materialDownload["doc:<id>"] (true/false) is the
    // teacher's choice for THIS item; absent, the course-wide promise decides.
    noTake: rows.some((c) => {
      const per = (c.details?.materialDownload as Record<string, unknown> | undefined)?.['doc:' + docId];
      if (typeof per === 'boolean') return !per;
      return c.details?.downloadable === false || !!c.details?.protectedTeaching;
    }),
  };
}

/** Share with a member (or change their level). They get a bell. */
export async function shareDoc(docId: string, profileId: string, level: ShareLevel): Promise<void> {
  const { data: existing } = await supabase.from('chat_doc_shares').select('profile_id').eq('doc_id', docId).eq('profile_id', profileId).maybeSingle();
  const { error } = existing
    ? await supabase.from('chat_doc_shares').update({ level }).eq('doc_id', docId).eq('profile_id', profileId)
    : await supabase.from('chat_doc_shares').insert({ doc_id: docId, profile_id: profileId, level });
  if (error) throw error;
}

export async function unshareDoc(docId: string, profileId: string): Promise<void> {
  const { error } = await supabase.from('chat_doc_shares').delete().eq('doc_id', docId).eq('profile_id', profileId);
  if (error) throw error;
}

/** Restricted (null) · anyone on Lichen with the link · anyone at all. */
export async function setDocLink(docId: string, access: 'lichen' | 'anyone' | null): Promise<{ link_access: 'lichen' | 'anyone' | null; share_token: string | null }> {
  const { data, error } = await supabase.from('chat_docs').update({ link_access: access })
    .eq('id', docId).select('link_access, share_token').single();
  if (error) throw error;
  return data as { link_access: 'lichen' | 'anyone' | null; share_token: string | null };
}

/** The address to send: members open the doc itself; "anyone" opens the
 *  read-only public page. */
export function docShareUrl(doc: Pick<ChatDocRow, 'id' | 'link_access' | 'share_token'>): string {
  const origin = window.location.origin;
  return doc.link_access === 'anyone' && doc.share_token ? `${origin}/d/${doc.share_token}` : `${origin}/docs/${doc.id}`;
}

/** Docs other members shared with me, newest first. */
export async function listDocsSharedWithMe(): Promise<(ChatDocRow & { owner_name: string; level: ShareLevel })[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data: sh } = await supabase.from('chat_doc_shares').select('doc_id, level').eq('profile_id', user.id);
  const rows = (sh ?? []) as { doc_id: string; level: ShareLevel }[];
  if (!rows.length) return [];
  const { data } = await supabase.from('chat_docs')
    .select(DOC_COLS + ', owner:profiles!chat_docs_created_by_fkey(full_name)')
    .in('id', rows.map((r) => r.doc_id)).order('updated_at', { ascending: false });
  return ((data ?? []) as unknown as (ChatDocRow & { owner: { full_name: string | null } | null })[])
    .map((d) => ({ ...d, owner_name: d.owner?.full_name ?? 'A member', level: rows.find((r) => r.doc_id === d.id)?.level ?? 'view' }));
}
