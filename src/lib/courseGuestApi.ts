import { supabase } from './supabase';
import { APP_ORIGIN } from './customDomain';

// GUEST LEARNERS (founder 2026-12-04/05): people off Lichen take a course —
// free or paid — through their own /c/<token> link. The teacher shares one
// course link (/c/join/<link>) that lets in anyone, only invited people, or
// anyone who asks. docs/COURSES_EVENTS.md §12–13.

export type LinkAccess = 'off' | 'anyone' | 'invited' | 'ask';
export type GuestStatus = 'invited' | 'requested' | 'awaiting_payment' | 'enrolled' | 'declined';

export interface CoursePublic {
  id: string; name: string; description: string | null; kind: string;
  level: string | null; format: string | null; length: string | null; for_whom: string | null;
  cover: string | null; price_cents: number | null; price_words: string | null;
  sessions: { date: string; time?: string; durationMin?: number; title?: string }[];
  modules: { title: string; ids: string[] }[];
  lesson_min: Record<string, number>;
  teacher: string; teacher_avatar: string | null; downloadable: boolean;
  lessons: { id: string; title: string }[];
  access?: LinkAccess;
}

export interface GuestLesson { id: string; title: string; body: string | null; media: { type?: string; url?: string }[]; image: string | null }
export interface GuestItem { key: string; type: 'doc' | 'file'; id: string; title: string; kind: string }

export interface GuestCourseInfo extends Omit<CoursePublic, 'lessons'> {
  guest_name: string; status: GuestStatus; done: string[]; published: boolean;
  permits: { used: number; of: number; enforce: boolean };
  pay_pending: boolean; pay_failed: boolean; pay_pending_kind?: string | null;
  pay_methods?: { kind: 'venmo' | 'paypal' | 'cashapp' | 'zelle' | 'other'; value: string }[];
  paid?: boolean; has_email?: boolean;
  /** Days of quiet after which a guest's details are deleted (after an emailed notice). */
  quiet_days?: number;
  ai_open?: boolean;
  notes?: Record<string, string>;
  lessons: (GuestLesson | { id: string; title: string })[];
  materials?: Record<string, string[]>;
  material_download?: Record<string, boolean>;
  credits?: Record<string, { by?: string; gone?: boolean }>;
  items?: GuestItem[];
}

export interface CourseGuestRow {
  id: string; name: string; email: string | null; phone: string | null; status: GuestStatus;
  token: string; done: string[]; opened_at: string | null; enrolled_at: string | null; created_at: string;
}

/** Surface an edge function's own words from a non-2xx answer. */
async function fnError(error: unknown, fallback: string): Promise<never> {
  const ctx = (error as { context?: Response }).context;
  if (ctx) {
    const j = await ctx.json().catch(() => null) as { error?: string } | null;
    if (j?.error) throw new Error(j.error);
  }
  throw new Error(fallback);
}

export const guestCourseUrl = (token: string) => `${APP_ORIGIN}/c/${token}`;
export const courseJoinUrl = (link: string) => `${APP_ORIGIN}/c/join/${link}`;

// ── Guests ──
export async function loadCourseByLink(link: string): Promise<CoursePublic | null> {
  const { data, error } = await supabase.rpc('course_by_link', { p_link: link });
  if (error) throw error;
  return (data as CoursePublic | null) ?? null;
}

export async function joinCourseAsGuest(link: string, name: string, contact: string): Promise<{ token: string; status: GuestStatus; member: boolean }> {
  const { data, error } = await supabase.rpc('guest_course_join', { p_link: link, p_name: name, p_contact: contact });
  if (error) throw new Error(error.message);
  const r = data as { token: string; status: GuestStatus; member: boolean };
  void supabase.functions.invoke('course-guest', { body: { t: r.token, mail: 'link' } }).catch(() => undefined);
  return r;
}

export async function loadGuestCourse(token: string): Promise<GuestCourseInfo | null> {
  const { data, error } = await supabase.rpc('guest_course', { p_token: token });
  if (error) throw error;
  return (data as GuestCourseInfo | null) ?? null;
}

export async function acceptGuestCourse(token: string): Promise<GuestStatus> {
  const { data, error } = await supabase.rpc('guest_course_accept', { p_token: token });
  if (error) throw new Error(error.message);
  return data as GuestStatus;
}

export async function tickGuestLesson(token: string, post: string, done: boolean): Promise<string[]> {
  const { data, error } = await supabase.rpc('guest_course_tick', { p_token: token, p_post: post, p_done: done });
  if (error) throw new Error(error.message);
  return (data as string[]) ?? [];
}

export async function startGuestCheckout(token: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('course-guest', { body: { t: token, checkout: true } });
  if (error) return fnError(error, 'Checkout didn’t open — try again in a moment.');
  return (data as { url: string }).url;
}

/** "I've sent it" — a guest paid the teacher's own way (Venmo, Zelle…). */
export async function claimGuestPayment(token: string, kind: string, note?: string): Promise<void> {
  const { error } = await supabase.rpc('guest_course_claim_payment', { p_token: token, p_kind: kind, p_note: note?.trim() || null });
  if (error) throw new Error(error.message);
}
/** A guest's private note beside a lesson (post null = the whole course). Empty clears it. */
export async function saveGuestNote(token: string, post: string | null, body: string): Promise<void> {
  const { error } = await supabase.rpc('guest_course_note_save', { p_token: token, p_post: post, p_body: body });
  if (error) throw new Error(error.message);
}
/** The AI Partner for a guest — answers from the course's own words. Nothing is stored. */
export async function askGuestPartner(token: string, ask: string, history: { role: 'user' | 'assistant'; text: string }[]): Promise<string> {
  const { data, error } = await supabase.functions.invoke('course-guest', { body: { t: token, ask, history } });
  if (error) return fnError(error, 'Your AI Partner couldn’t answer just now — try again in a moment.');
  return (data as { answer: string }).answer;
}

export interface GuestDoc { id: string; kind: string; title: string; body: string | null; data: Record<string, unknown> | null; imgs: Record<string, string>; downloadable: boolean }
export interface GuestFile { title: string; kind: string; path: string; url: string; downloadable: boolean }

export async function openGuestDoc(token: string, id: string): Promise<GuestDoc> {
  const { data, error } = await supabase.functions.invoke('course-guest', { body: { t: token, open: 'doc', id } });
  if (error) return fnError(error, 'That didn’t open — try again.');
  return data as GuestDoc;
}
export async function openGuestFile(token: string, id: string): Promise<GuestFile> {
  const { data, error } = await supabase.functions.invoke('course-guest', { body: { t: token, open: 'file', id } });
  if (error) return fnError(error, 'That didn’t open — try again.');
  return data as GuestFile;
}

// ── Makers ──
export async function loadCourseLink(collection: string): Promise<{ token: string; access: LinkAccess } | null> {
  const { data } = await supabase.from('course_links').select('token, access').eq('collection_id', collection).maybeSingle();
  return (data as { token: string; access: LinkAccess } | null) ?? null;
}
export async function setCourseLink(collection: string, access: LinkAccess, rotate = false): Promise<string> {
  const { data, error } = await supabase.rpc('set_course_link', { p_collection: collection, p_access: access, p_rotate: rotate });
  if (error) throw new Error(error.message);
  return data as string;
}
export async function listCourseGuests(collection: string): Promise<CourseGuestRow[]> {
  const { data } = await supabase.from('course_guests')
    .select('id, name, email, phone, status, token, done, opened_at, enrolled_at, created_at')
    .eq('collection_id', collection).order('created_at', { ascending: false });
  return (data as CourseGuestRow[] | null) ?? [];
}
export async function inviteCourseGuest(collection: string, name: string, contact: string): Promise<CourseGuestRow | null> {
  const { data, error } = await supabase.rpc('invite_course_guest', { p_collection: collection, p_name: name, p_contact: contact });
  if (error) throw new Error(error.message);
  const id = data as string;
  const rows = await listCourseGuests(collection);
  const row = rows.find((r) => r.id === id) ?? null;
  if (row?.email) await mailCourseGuest(id, 'invite');
  return row;
}
export async function mailCourseGuest(guest: string, mail: 'invite' | 'approved' | 'declined'): Promise<void> {
  const { error } = await supabase.functions.invoke('course-guest', { body: { guest, mail } });
  if (error) await fnError(error, 'The email didn’t send — try again.');
}
export async function decideCourseGuest(guest: string, ok: boolean): Promise<GuestStatus> {
  const { data, error } = await supabase.rpc('decide_course_guest', { p_guest: guest, p_ok: ok });
  if (error) throw new Error(error.message);
  void mailCourseGuest(guest, ok ? 'approved' : 'declined').catch(() => undefined);
  return data as GuestStatus;
}
export async function removeCourseGuest(guest: string): Promise<void> {
  const { error } = await supabase.from('course_guests').delete().eq('id', guest);
  if (error) throw new Error(error.message);
}
/** A text the teacher sends from their own phone — no SMS provider. */
export function courseGuestSmsHref(phone: string, courseName: string, token: string, teacher: string): string {
  const body = `${teacher} invited you to take "${courseName}" on Lichen — no account needed: ${guestCourseUrl(token)}`;
  return `sms:${phone.replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(body)}`;
}

/** The course's group chat — opens (and seats you in) it; teacher, members taking it, and signed-in guests. */
export async function openCourseRoom(collection: string): Promise<string> {
  const { data, error } = await supabase.rpc('ensure_course_room', { p_collection: collection });
  if (error) throw new Error(error.message);
  return data as string;
}
