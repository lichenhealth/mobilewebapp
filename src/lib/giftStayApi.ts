import { supabase } from './supabase';
import { addDays, todayISO } from './conciergeApi';
import { pluralIdentity } from './identityScope';

// GIFTED STAYS (founder 2026-12-05, docs/WANTS_AND_REWARDS.md piece 5):
// "people can donate their spaces… a vacation home in Hawaii… donate any
// unbooked space to… veterans and first responders… gift things, but with
// conditions." The host's choices live on the stay post as details.gift;
// a gifted ask always goes through request_gifted_stay, which re-reads the
// rules server-side and always waits for the host's yes.

export interface StayGift {
  on: boolean;
  /** Identity NAMES (the identity_tags doctrine). Empty + anyone = anyone in need. */
  forIdentities: string[];
  anyone: boolean;
  /** Only nights still open this many days out are gifts — paying guests first. */
  leadDays: number;
  maxNights: number;
  note: string;
  /** The giver lets qualifying members book instantly (founder 2026-12-05, default OFF). */
  instant: boolean;
}

export const GIFT_LEAD_CHOICES = [3, 7, 14, 30, 60] as const;
export const GIFT_MAX_CHOICES = [1, 2, 3, 5, 7, 14, 30] as const;

export function blankGift(): StayGift {
  return { on: false, forIdentities: [], anyone: false, leadDays: 14, maxNights: 7, note: '', instant: false };
}

/** Whatever rides in details.gift, made safe. Null when it isn't switched on. */
export function readStayGift(details: Record<string, unknown> | null | undefined): StayGift | null {
  const g = details?.gift as Partial<StayGift> | undefined;
  if (!g || typeof g !== 'object' || g.on !== true) return null;
  const names = Array.isArray(g.forIdentities) ? g.forIdentities.filter((n): n is string => typeof n === 'string' && !!n.trim()) : [];
  const anyone = g.anyone === true;
  if (!anyone && names.length === 0) return null;
  const lead = Number(g.leadDays); const max = Number(g.maxNights);
  return {
    on: true, forIdentities: names, anyone,
    leadDays: Number.isFinite(lead) ? Math.min(365, Math.max(0, Math.round(lead))) : 14,
    maxNights: Number.isFinite(max) ? Math.min(90, Math.max(1, Math.round(max))) : 7,
    note: typeof g.note === 'string' ? g.note.slice(0, 200) : '',
    instant: g.instant === true,
  };
}

/** What Compose writes into details.gift (nothing when off or empty). */
export function giftForDetails(g: StayGift): StayGift | null {
  if (!g.on || (!g.anyone && g.forIdentities.length === 0)) return null;
  return { ...g, note: g.note.trim().slice(0, 200) };
}

/** Who it's for, in words: "veterans and first responders" / "anyone in need". */
export function giftAudience(g: StayGift): string {
  if (g.anyone) return 'anyone in need';
  const n = g.forIdentities.map(pluralIdentity);
  return n.length <= 1 ? (n[0] ?? '') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}

/** Does this member's own identity list carry one the gift names? */
export function giftQualifies(g: StayGift | null, myTags: string[] | null | undefined): boolean {
  if (!g) return false;
  if (g.anyone) return true;
  const mine = new Set((myTags ?? []).map((t) => t.trim().toLowerCase()));
  return g.forIdentities.some((n) => mine.has(n.trim().toLowerCase()));
}

/** The gift window as dates: today through today + leadDays (viewer's clock;
 *  the server checks against the host's own). */
export function giftWindow(g: StayGift): { from: string; to: string } {
  const from = todayISO();
  return { from, to: addDays(from, g.leadDays) };
}

export function nightsWord(n: number): string { return `${n} night${n === 1 ? '' : 's'}`; }

/** The signed-in member's own identity tags (public column). */
export async function myIdentityTags(me: string): Promise<string[]> {
  const { data, error } = await supabase.from('profiles').select('identity_tags').eq('id', me).maybeSingle();
  if (error) return [];
  const t = (data as { identity_tags?: string[] | null } | null)?.identity_tags;
  return Array.isArray(t) ? t : [];
}

/** Ask for gifted nights — always a request; the host says yes. */
export async function requestGiftedStay(postId: string, start: string, end: string, note: string): Promise<void> {
  const { error } = await supabase.rpc('request_gifted_stay', {
    p_post: postId, p_start: start, p_end: end, p_note: note.trim() || null,
  });
  if (error) throw error;
}

export interface StayRequestRow {
  id: string;
  requester_id: string;
  start_date: string; end_date: string;
  note: string | null;
  gift_post_id: string | null;
  requester?: { full_name: string | null } | null;
}

/** The host's queue for one bookable area: every pending ask, gifted or not
 *  (RLS: only the area's stewards and the askers read these rows). */
export async function listStayRequests(resourceId: string): Promise<StayRequestRow[]> {
  const { data, error } = await supabase.from('resource_bookings')
    .select('id, requester_id, start_date, end_date, note, gift_post_id, requester:profiles!resource_bookings_requester_id_fkey(full_name)')
    .eq('resource_id', resourceId).eq('status', 'pending').order('created_at');
  if (error) return [];
  return (data as unknown as StayRequestRow[] | null) ?? [];
}

/** The member's own pending gifted ask on this stay, if any. */
export async function myPendingGift(postId: string, me: string): Promise<StayRequestRow | null> {
  const { data, error } = await supabase.from('resource_bookings')
    .select('id, requester_id, start_date, end_date, note, gift_post_id')
    .eq('gift_post_id', postId).eq('requester_id', me).eq('status', 'pending').maybeSingle();
  if (error) return null;
  return (data as StayRequestRow | null) ?? null;
}

/** Public travel stays giving nights away (for /travel's "Free for you" band). */
export async function listGiftedStays(): Promise<{ id: string; title: string | null; body: string | null; details: Record<string, unknown> | null; author_id: string; slug: string | null }[]> {
  const { data, error } = await supabase.from('posts')
    .select('id, title, body, details, author_id, slug')
    .contains('service_areas', ['travel'])
    .contains('details', { gift: { on: true } })
    .order('created_at', { ascending: false }).limit(40);
  if (error) return [];
  return (data as { id: string; title: string | null; body: string | null; details: Record<string, unknown> | null; author_id: string; slug: string | null }[] | null) ?? [];
}
