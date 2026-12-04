import { supabase } from './supabase';
import { loadPostsByIds, type FeedPost } from './postsApi';

// Collections — one primitive, two faces: private folders for your Saved
// shelf, or published playlists/anthologies in the Lichen Library (public,
// curator attributed). Items are posts (extensible later).

export type CollectionKind = 'collection' | 'course' | 'path';

/** Legible "offering" metadata for a course/path — all optional. */
export interface OfferingMeta {
  level?: string;    // Intro · Deepening · Advanced (or free text)
  format?: string;   // Live · Self-paced · Mixed
  length?: string;   // "6 weeks", "4 lessons"
  forWhom?: string;  // "New practitioners"
  price?: string;    // "Free", "$120", "Sliding $40–$120"
  /** PAID COURSES (founder 2026-12-04): what Lichen collects to enroll,
   *  in cents ($1–$5,000). Absent = free to enroll. Paying is enrolling. */
  priceCents?: number;
  /** Other ways the teacher takes payment (the booking pay_methods shape):
   *  Venmo, PayPal, Cash App, Zelle, or their own words. Off-platform — the
   *  teacher confirms each one, and that is what enrolls the learner. */
  payMethods?: { kind: 'venmo' | 'paypal' | 'cashapp' | 'zelle' | 'other'; value: string }[];
  /** USE PERMISSIONS (founder 2026-12-04): someone else's item placed in
   *  this course with their yes — keyed 'doc:<id>'. Written server-side by
   *  _grant_item_use / revoke_item_use; gone = they took it back. */
  /** PER-PIECE DOWNLOADS (founder 2026-12-04: "maybe you can download one
   *  PDF but not a different one"): 'doc:<id>'/'file:<id>' → the teacher's
   *  choice for that item. No entry = the course-wide default. */
  materialDownload?: Record<string, boolean>;
  credits?: Record<string, { by: string; profile?: string; cite?: boolean; gone?: boolean }>;
  /** Canvas-style modules: named groups of lesson post ids, in order.
   *  Lessons not named in any module render under the default group. */
  modules?: { title: string; ids: string[] }[];
  /** TIME ESTIMATES (builder shift 2026-12-04, the Coursera move): minutes
   *  per lesson, keyed by lesson post id. The syllabus shows "~12 min" per
   *  row, a module its total, and the card "~2 hr". Absent = no estimate. */
  lessonMin?: Record<string, number>;
  /** LESSON MATERIALS (founder 2026-12-04: "the lessons become repositories
   *  for documents, recordings, etc."): which of the course's docs/files sit
   *  under which lesson. Key = lesson post id (or '_course' for the course as
   *  a whole), value = "doc:<id>" / "file:<id>". The items themselves are
   *  collection_items rows of the course — enrolled learners read them
   *  through the course arm (course_can_read_item). Anything not named here
   *  shows as Course materials. */
  materials?: Record<string, string[]>;
  /** The course's circle — a real Lichen GROUP (chat, events, find-a-time
   *  ride along for free). Set when the owner creates it. */
  circleId?: string;
  /** The teacher's own words on WHY this teaching is held closed — shown
   *  when a student expands the protection line (founder 2026-08-05).
   *  Empty falls back to the platform's standing promise. */
  protectedNote?: string;
  /** Hero image for the course room and the shelf (founder 2026-07-28). */
  coverUrl?: string;
  /** LIVE SESSIONS (founder 2026-10-05: "integrate calendar into the
   *  duration section… put it on cal as cal invites if it's not self
   *  paced"): real dates for a Live/Mixed offering. The course page shows
   *  the schedule and each VIEWER adds sessions to their own calendar
   *  deliberately (the care-plan Add-to-calendar shape — nothing lands on
   *  anyone's calendar by itself). `time` is "HH:MM"; absent = all-day. */
  sessions?: { date: string; time?: string; durationMin?: number; title?: string }[];
  /** WHO IT'S FOR (founder 2026-10-05): a declared audience — all of
   *  Lichen, the leader's web, one community/group, or named IDENTITIES
   *  (stored as NAMES, the identity_tags doctrine) — beside the free-text
   *  profile (forWhom). A declaration for the catalog and the course page,
   *  not a lock: `is_public` stays the read gate. */
  audience?: {
    kind: 'lichen' | 'mycelium' | 'space' | 'identities';
    spaceId?: string; spaceName?: string; spaceKind?: string;
    identities?: string[];
  };
  /** Protected teaching (founder 2026-08-05, the lineage-teacher promise):
   *  downloads off, recordings watermarked with each viewer's name, and the
   *  course never read by any assistant. Shown to students as a standing
   *  promise on the course page. */
  protectedTeaching?: boolean;
  /** The three content promises, split out of the old single
   *  `protectedTeaching` switch (founder 2026-08-15) so a teacher can hold
   *  one thing closed without closing all three. Absent = open; the legacy
   *  bundled flag still closes all three (see `contentPromises`). */
  shareable?: boolean;
  downloadable?: boolean;
  aiReadable?: boolean;
}

/** Sum of the lesson estimates (optionally only the given lesson ids). */
export function courseMinutes(meta: OfferingMeta, ids?: string[]): number {
  const m = meta.lessonMin ?? {};
  const keys = ids ?? Object.keys(m);
  return keys.reduce((t, k) => t + (Number(m[k]) > 0 ? Number(m[k]) : 0), 0);
}

/** "~12 min" / "~1 hr 20 min" / "~3 hr" — empty for 0. */
export function minutesLabel(n: number): string {
  if (!(n > 0)) return '';
  if (n < 60) return `~${Math.round(n)} min`;
  const h = Math.floor(n / 60), r = Math.round(n % 60);
  return r >= 5 && h < 5 ? `~${h} hr ${r} min` : `~${Math.round(n / 60)} hr`;
}

export interface CollectionRow {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  is_public: boolean;
  kind: CollectionKind;
  details: OfferingMeta;
  created_at: string;
  owner: { full_name: string | null } | null;
  /** Space-owned collection (a group's Library/Courses) — duty-holders organize it. */
  space_id: string | null;
  space: { name: string | null } | null;
  item_count: number;
  /** NESTED FOLDERS (founder 2026-11-19): the folder this one sits inside;
   *  null = the top of Drive (or of the space's shelf). */
  parent_id: string | null;
}

type RawRow = Omit<CollectionRow, 'item_count' | 'owner' | 'details' | 'space'> & {
  details: OfferingMeta | null;
  owner: { full_name: string | null } | null;
  space?: { name: string | null } | null;
  collection_items: { count: number }[];
};

const COLLECTION_SELECT =
  'id, owner_id, name, description, is_public, kind, details, created_at, space_id, parent_id, space:spaces!collections_space_id_fkey(name), owner:profiles!collections_owner_id_fkey(full_name), collection_items(count)';
// pre-migration fallback (no space_id column yet)
const COLLECTION_SELECT_LEGACY =
  'id, owner_id, name, description, is_public, kind, details, created_at, owner:profiles!collections_owner_id_fkey(full_name), collection_items(count)';

function shape(r: RawRow): CollectionRow {
  return {
    ...r, details: r.details ?? {}, item_count: r.collection_items?.[0]?.count ?? 0,
    space_id: r.space_id ?? null, space: r.space ?? null,
    parent_id: (r as { parent_id?: string | null }).parent_id ?? null,
  };
}

/** Run a collections query, retrying without the space fields when the
 *  migration hasn't landed yet (graceful pre-migration degrade). */
async function queryCollections(
  run: (select: string, hasSpace: boolean) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<RawRow[]> {
  let { data, error } = await run(COLLECTION_SELECT, true);
  if (error) ({ data, error } = await run(COLLECTION_SELECT_LEGACY, false));
  if (error) { console.warn('collections:', error.message); return []; }
  return (data as RawRow[] | null) ?? [];
}

/** My PERSONAL folders/playlists, newest first (space-owned excluded — those
 *  live on their space's sections, not the Saved shelf). */
export async function listMyCollections(): Promise<CollectionRow[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const rows = await queryCollections((sel, hasSpace) => {
    let q = supabase.from('collections').select(sel)
      .eq('owner_id', user.id)
      .order('created_at', { ascending: false });
    if (hasSpace) q = q.is('space_id', null);
    return q;
  });
  return rows.map(shape);
}

/** Published collections for the Library strip, newest first. Optionally scoped
 *  to a kind ('course' | 'path') for the section shelves, or to one owner
 *  (member-scoped sections: "Melanie's courses to follow"). */
export async function listPublicCollections(limit = 12, kind?: CollectionKind, ownerId?: string): Promise<CollectionRow[]> {
  const rows = await queryCollections((sel) => {
    let q = supabase.from('collections').select(sel)
      .eq('is_public', true)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (kind) q = q.eq('kind', kind);
    if (ownerId) q = q.eq('owner_id', ownerId);
    return q;
  });
  return rows.map(shape);
}

/** A space's own collections (its Library/Courses). RLS shows members the
 *  private ones too; everyone else sees only the published. */
export async function listSpaceCollections(spaceId: string, kind?: CollectionKind): Promise<CollectionRow[]> {
  const rows = await queryCollections((sel, hasSpace) => {
    if (!hasSpace) return Promise.resolve({ data: [], error: null });
    let q = supabase.from('collections').select(sel)
      .eq('space_id', spaceId)
      .order('created_at', { ascending: false });
    if (kind) q = q.eq('kind', kind);
    return q;
  });
  return rows.map(shape);
}

export async function createCollection(name: string, kind: CollectionKind = 'collection', spaceId?: string, parentId?: string | null): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { data, error } = await supabase
    .from('collections')
    .insert({ owner_id: user.id, name: name.trim(), kind, ...(spaceId ? { space_id: spaceId } : {}), ...(parentId ? { parent_id: parentId } : {}) })
    .select('id').single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export async function updateCollection(id: string, patch: {
  name?: string; description?: string | null; is_public?: boolean;
  kind?: CollectionKind; details?: OfferingMeta;
}): Promise<void> {
  const { error } = await supabase.from('collections').update(patch).eq('id', id);
  if (error) throw error;
}

/** Reorder lessons: write each post's position to match the given order. */
export async function reorderItems(collectionId: string, orderedPostIds: string[]): Promise<void> {
  await Promise.all(orderedPostIds.map((pid, i) =>
    supabase.from('collection_items')
      .update({ position: i })
      .eq('collection_id', collectionId).eq('target_type', 'post').eq('target_id', pid)));
}

// ── Learner loop: enrollment + per-lesson progress (private to each learner) ──

/** Am I enrolled, and which lessons have I finished? */
export async function loadProgress(collectionId: string): Promise<{ enrolled: boolean; done: Set<string>; lastDoneAt?: string }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { enrolled: false, done: new Set() };
  const [enr, prog] = await Promise.all([
    supabase.from('collection_enrollments').select('collection_id')
      .eq('profile_id', user.id).eq('collection_id', collectionId).maybeSingle(),
    supabase.from('collection_progress').select('post_id, done_at')
      .eq('profile_id', user.id).eq('collection_id', collectionId),
  ]);
  const rows = (prog.data as { post_id: string; done_at: string }[] | null) ?? [];
  const done = new Set(rows.map((r) => r.post_id));
  const lastDoneAt = rows.reduce<string | undefined>((m, r) => (!m || r.done_at > m ? r.done_at : m), undefined);
  return { enrolled: !!enr.data, done, lastDoneAt };
}

/** The learner's own shelf for the Courses catalog (2026-10-05, the
 *  Canvas-dashboard piece of the courses rebuild): every course/path I'm
 *  enrolled in, with how far along I am — one batched read per table,
 *  never a query per course. */
export interface EnrolledCourse { meta: CollectionRow; total: number; done: number }
export async function listMyEnrolledCourses(): Promise<EnrolledCourse[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data: enr } = await supabase.from('collection_enrollments')
    .select('collection_id').eq('profile_id', user.id);
  const ids = ((enr as { collection_id: string }[] | null) ?? []).map((r) => r.collection_id);
  if (!ids.length) return [];
  const [rows, prog] = await Promise.all([
    queryCollections((select) =>
      supabase.from('collections').select(select).in('id', ids).in('kind', ['course', 'path'])),
    supabase.from('collection_progress').select('collection_id')
      .eq('profile_id', user.id).in('collection_id', ids),
  ]);
  const doneBy = new Map<string, number>();
  (((prog.data as { collection_id: string }[] | null) ?? [])).forEach((r) =>
    doneBy.set(r.collection_id, (doneBy.get(r.collection_id) ?? 0) + 1));
  return rows.map(shape).map((meta) => ({
    meta, total: meta.item_count, done: Math.min(doneBy.get(meta.id) ?? 0, meta.item_count),
  }));
}

/** UP NEXT (builder shift 2026-12-04, Courses build b — Duolingo's "you never
 *  wonder what to do next", without streaks): the ONE next lesson across your
 *  enrolled courses — the course you touched most recently, its first
 *  unfinished lesson in the syllabus's own order — plus the next live session
 *  of any enrolled course within the coming week. Private by construction:
 *  reads only your own enrollments/progress. */
export interface UpNext {
  lesson: { courseId: string; courseName: string; postId: string; title: string; minutes: number } | null;
  session: { courseId: string; courseName: string; date: string; time?: string; title?: string } | null;
}
export async function loadUpNext(enrolled: EnrolledCourse[]): Promise<UpNext> {
  const out: UpNext = { lesson: null, session: null };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !enrolled.length) return out;

  // Next live session within 7 days (local calendar dates; time optional).
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const from = iso(today);
  const until = iso(new Date(today.getTime() + 7 * 864e5));
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const soon = enrolled.flatMap(({ meta }) => (meta.details.sessions ?? [])
    .filter((s) => s.date >= from && s.date <= until)
    .filter((s) => s.date > from || !s.time || (Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3, 5))) >= nowMin)
    .map((s) => ({ courseId: meta.id, courseName: meta.name, ...s })));
  soon.sort((a, b) => (a.date + (a.time ?? '00:00')).localeCompare(b.date + (b.time ?? '00:00')));
  out.session = soon[0] ?? null;

  // The course to continue: unfinished, most recently touched first.
  const open = enrolled.filter((c) => c.total > 0 && c.done < c.total);
  if (!open.length) return out;
  const ids = open.map((c) => c.meta.id);
  const { data: prog } = await supabase.from('collection_progress')
    .select('collection_id, post_id, done_at').eq('profile_id', user.id).in('collection_id', ids);
  const rows = (prog as { collection_id: string; post_id: string; done_at: string }[] | null) ?? [];
  const last = new Map<string, string>();
  rows.forEach((r) => { if ((last.get(r.collection_id) ?? '') < r.done_at) last.set(r.collection_id, r.done_at); });
  const pick = [...open].sort((a, b) =>
    (last.get(b.meta.id) ?? '').localeCompare(last.get(a.meta.id) ?? ''))[0];
  const doneSet = new Set(rows.filter((r) => r.collection_id === pick.meta.id).map((r) => r.post_id));
  const { data: items } = await supabase.from('collection_items')
    .select('target_id, position').eq('collection_id', pick.meta.id)
    .eq('target_type', 'post').order('position');
  const order = ((items as { target_id: string }[] | null) ?? []).map((r) => r.target_id);
  const nextId = order.find((pid) => !doneSet.has(pid));
  if (!nextId) return out;
  const [post] = await loadPostsByIds([nextId]);
  if (!post) return out;
  out.lesson = {
    courseId: pick.meta.id, courseName: pick.meta.name, postId: nextId,
    title: post.title || (post.body ?? '').split('\n')[0].slice(0, 80) || 'Your next lesson',
    minutes: courseMinutes(pick.meta.details, [nextId]),
  };
  return out;
}

/** The course-wide download default (Privacy's switch; legacy protectedTeaching closes it). */
export function courseDownloadDefault(d: OfferingMeta | null | undefined): boolean {
  const x = (d ?? {}) as OfferingMeta & { protectedTeaching?: boolean };
  return x.downloadable !== false && !x.protectedTeaching;
}
/** May learners download THIS piece? Its own entry first, else the course default.
 *  docCourseHold (chatDocsApi) reads the same rule for docs. */
export function itemDownloadable(d: OfferingMeta | null | undefined, key: string): boolean {
  const per = d?.materialDownload?.[key];
  return typeof per === 'boolean' ? per : courseDownloadDefault(d);
}
/** Set one piece's choice; equal to the course default clears the entry so
 *  the course switch keeps meaning "default". Returns the new details. */
export function withItemDownload(d: OfferingMeta, key: string, on: boolean): OfferingMeta {
  const map = { ...(d.materialDownload ?? {}) };
  if (on === courseDownloadDefault(d)) delete map[key]; else map[key] = on;
  return { ...d, materialDownload: map };
}

/** The course's charge in cents, or null when free (the SQL twin is
 *  course_price_cents — keep in step). */
export function coursePriceCents(d: OfferingMeta | null | undefined): number | null {
  const n = Number(d?.priceCents);
  return Number.isInteger(n) && n >= 100 && n <= 500000 ? n : null;
}
export function dollarsLabel(cents: number): string {
  return '$' + (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
}

/** My standing payment for a course: a bank transfer on its way, or one that bounced. */
export type CoursePayState = { status: 'pending' | 'failed' | 'paid'; method: 'card' | 'currentcy' | 'direct'; payKind: string | null } | null;
export async function myCoursePayment(collectionId: string): Promise<CoursePayState> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from('course_payments').select('status, method, pay_kind')
    .eq('collection_id', collectionId).eq('profile_id', user.id)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  const d = data as { status: 'pending' | 'failed' | 'paid'; method: 'card' | 'currentcy' | 'direct'; pay_kind: string | null } | null;
  return d ? { status: d.status, method: d.method, payKind: d.pay_kind } : null;
}

/** "I've sent it" — a payment made outside Lichen (Venmo, Zelle…). The
 *  teacher confirms it, and that is what enrolls. */
export async function claimCoursePayment(collectionId: string, kind: string, note?: string): Promise<void> {
  const { error } = await supabase.rpc('claim_course_payment', { p_collection: collectionId, p_kind: kind, p_note: note?.trim() || null });
  if (error) throw new Error(error.message);
}
export interface PendingCoursePayment { id: string; name: string; pay_kind: string | null; note: string | null; amount_cents: number; created_at: string }
export async function listPendingCoursePayments(collectionId: string): Promise<PendingCoursePayment[]> {
  const { data, error } = await supabase.rpc('course_pending_payments', { p_collection: collectionId });
  if (error) return [];
  return (data as PendingCoursePayment[]) ?? [];
}
/** The teacher: got it (they're in) or didn't see it (they're told). */
export async function confirmCoursePayment(paymentId: string, received: boolean): Promise<void> {
  const { error } = await supabase.rpc('confirm_course_payment', { p_payment: paymentId, p_received: received });
  if (error) throw new Error(error.message);
}

/** Pay by card: opens Lichen's Stripe checkout. The amount is the course's own. */
export async function startCourseCheckout(collectionId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('course-checkout', { body: { collection: collectionId } });
  if (error) {
    let msg = error.message;
    try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error; } catch { /* keep */ }
    throw new Error(msg);
  }
  if (!data?.url) throw new Error(data?.error ?? 'Checkout didn’t open — try again.');
  return data.url as string;
}

/** Pay from my own Current-cy — the member's tap. Refuses if the price moved. */
export async function payCourseWithCurrentcy(collectionId: string, expectedCents: number): Promise<void> {
  const { error } = await supabase.rpc('pay_course_with_currentcy', { p_collection: collectionId, p_expected_cents: expectedCents });
  if (error) throw new Error(error.message);
}

/** Start a course/path (idempotent). */
export async function enroll(collectionId: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { error } = await supabase.from('collection_enrollments')
    .upsert({ profile_id: user.id, collection_id: collectionId }, { onConflict: 'profile_id,collection_id' });
  if (error) throw error;
}

/** Tick / untick a lesson for myself. */
export async function setLessonDone(collectionId: string, postId: string, done: boolean): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  if (done) {
    const { error } = await supabase.from('collection_progress')
      .upsert({ profile_id: user.id, collection_id: collectionId, post_id: postId }, { onConflict: 'profile_id,collection_id,post_id' });
    if (error) throw error;
  } else {
    const { error } = await supabase.from('collection_progress').delete()
      .eq('profile_id', user.id).eq('collection_id', collectionId).eq('post_id', postId);
    if (error) throw error;
  }
}

// ── Suggestions: members propose a piece or an organizational note; the
//    curators (owner + duty-holding space admins) accept or decline. ──────────

export interface CollectionSuggestionRow {
  id: string;
  collection_id: string;
  post_id: string | null;   // null = a free-text organizational note
  note: string | null;
  suggested_by: string;
  status: 'pending' | 'accepted' | 'declined';
  created_at: string;
  suggester: { full_name: string | null } | null;
}

/** Suggest an addition (postId) and/or an organizational change (note). */
export async function suggestToCollection(
  collectionId: string, opts: { postId?: string; note?: string },
): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { error } = await supabase.from('collection_suggestions').insert({
    collection_id: collectionId,
    post_id: opts.postId ?? null,
    note: opts.note?.trim() || null,
    suggested_by: user.id,
  });
  if (error) throw error;
}

/** Pending suggestions on a collection — curators see all, others their own. */
export async function listPendingSuggestions(collectionId: string): Promise<CollectionSuggestionRow[]> {
  const { data, error } = await supabase
    .from('collection_suggestions')
    .select('id, collection_id, post_id, note, suggested_by, status, created_at, suggester:profiles!collection_suggestions_suggested_by_fkey(full_name)')
    .eq('collection_id', collectionId)
    .eq('status', 'pending')
    .order('created_at');
  if (error) { console.warn('listPendingSuggestions:', error.message); return []; }
  return ((data as unknown as CollectionSuggestionRow[] | null) ?? []);
}

/** Curator accepts (piece appended) or declines (quietly). */
export async function resolveSuggestion(id: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('resolve_collection_suggestion', {
    p_id: id, p_accept: accept,
  });
  if (error) throw error;
}

/** Move a folder inside another (or to the top with null). The database
 *  refuses a loop or a folder from another home in plain words. */
export async function moveCollection(id: string, parentId: string | null): Promise<void> {
  const { error } = await supabase.from('collections').update({ parent_id: parentId }).eq('id', id);
  if (error) throw new Error(error.message);
}

/** The chain of folders from the top down to (not including) this one. */
export function folderAncestors(rows: { id: string; name: string; parent_id: string | null }[], id: string) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: { id: string; name: string }[] = [];
  let cur = byId.get(id)?.parent_id ?? null;
  let guard = 0;
  while (cur && guard++ < 14) {
    const r = byId.get(cur);
    if (!r) break;
    out.unshift({ id: r.id, name: r.name });
    cur = r.parent_id;
  }
  return out;
}

/** "Parent / Sub / Folder" — how a picker names a nested folder. */
export function folderPath(rows: { id: string; name: string; parent_id: string | null }[], id: string): string {
  const me = rows.find((r) => r.id === id);
  return [...folderAncestors(rows, id).map((a) => a.name), me?.name ?? ''].join(' / ');
}

/** This folder and every folder beneath it (what a Move must not land in). */
export function folderAndBelow(rows: { id: string; parent_id: string | null }[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) if (r.parent_id && out.has(r.parent_id) && !out.has(r.id)) { out.add(r.id); grew = true; }
  }
  return out;
}

/** A folder about to go: its sub-folders step up to where it sat (nested
 *  folders, 2026-11-19 — never deleted with it). */
export async function liftSubfolders(id: string): Promise<void> {
  const { data } = await supabase.from('collections').select('parent_id').eq('id', id).maybeSingle();
  const up = (data as { parent_id: string | null } | null)?.parent_id ?? null;
  await supabase.from('collections').update({ parent_id: up }).eq('parent_id', id);
}

/** Deleting a collection frees its posts (they stay saved/published). */
export async function deleteCollection(id: string): Promise<void> {
  await liftSubfolders(id);
  const { error } = await supabase.from('collections').delete().eq('id', id);
  if (error) throw error;
}

/** Append a post (position = current count; duplicates ignored). */
/** The platform sections a folder's pieces span — Drive's rows wear them as
 *  icons (founder 2026-10-21: "one might have the Events Icon and the
 *  Marketplace Icon"). ⚠ collection_items.target_id is polymorphic with NO
 *  FK — ids first, then a separate posts read, never an embed. */
export async function listCollectionAreas(collectionIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (collectionIds.length === 0) return out;
  const { data: items } = await supabase
    .from('collection_items')
    .select('collection_id, target_id, target_type')
    .in('collection_id', collectionIds);
  const rows = (items as { collection_id: string; target_id: string }[] | null) ?? [];
  if (rows.length === 0) return out;
  const { data: posts } = await supabase
    .from('posts')
    .select('id, service_areas')
    .in('id', [...new Set(rows.map((r) => r.target_id))]);
  const areasOf = new Map(((posts as { id: string; service_areas: string[] | null }[] | null) ?? [])
    .map((p) => [p.id, p.service_areas ?? []]));
  for (const r of rows) {
    const cur = out.get(r.collection_id) ?? [];
    for (const a of areasOf.get(r.target_id) ?? []) if (!cur.includes(a)) cur.push(a);
    out.set(r.collection_id, cur);
  }
  return out;
}

/** Duplicate a folder (founder 2026-10-22, the Drive folder menu's Copy):
 *  same name + " copy", same kind/description/details, the same pieces BY
 *  REFERENCE (the weaving doctrine — a copy never re-authors anyone's work).
 *  Always born PRIVATE: publishing is its own deliberate act. */
export async function duplicateCollection(id: string): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { data: src, error } = await supabase
    .from('collections')
    .select('name, description, kind, details')
    .eq('id', id).single();
  if (error) throw error;
  const s = src as { name: string; description: string | null; kind: CollectionKind; details: OfferingMeta };
  const { data: made, error: e2 } = await supabase
    .from('collections')
    .insert({ owner_id: user.id, name: `${s.name} copy`, description: s.description, kind: s.kind, details: s.details, is_public: false })
    .select('id').single();
  if (e2) throw e2;
  const newId = (made as { id: string }).id;
  const { data: items } = await supabase
    .from('collection_items')
    .select('target_type, target_id, position')
    .eq('collection_id', id)
    .order('position', { ascending: true });
  const rows = (items as { target_type: string; target_id: string; position: number }[] | null) ?? [];
  if (rows.length > 0) {
    // One by one so a single piece whose author keeps it out of others'
    // collections (the enforce_weaveable trigger) skips without sinking the
    // rest — your own pieces always weave.
    for (const r of rows) {
      await supabase.from('collection_items')
        .insert({ collection_id: newId, target_type: r.target_type, target_id: r.target_id, position: r.position });
    }
  }
  return newId;
}

/** What a folder can hold (founder 2026-11-14: "docs and presos etc can go
 *  inside folders, not just posts"): posts by reference, plus your own Drive
 *  docs/sheets/presentations ('doc') and uploaded files ('file'). */
export type FolderTarget = 'post' | 'doc' | 'file';

export async function addToCollection(collectionId: string, targetId: string, targetType: FolderTarget = 'post'): Promise<void> {
  const { count } = await supabase
    .from('collection_items')
    .select('*', { count: 'exact', head: true })
    .eq('collection_id', collectionId);
  const { error } = await supabase.from('collection_items').insert({
    collection_id: collectionId, target_type: targetType, target_id: targetId,
    position: count ?? 0,
  });
  if (error && error.code !== '23505') throw error;
}

export async function removeFromCollection(collectionId: string, targetId: string, targetType: FolderTarget = 'post'): Promise<void> {
  const { error } = await supabase.from('collection_items')
    .delete()
    .eq('collection_id', collectionId).eq('target_type', targetType).eq('target_id', targetId);
  if (error) throw error;
}

/** A folder's docs and files. Each resolves through RLS at read time — a doc
 *  or file only its owner can open comes back as a stub, never a hole. */
export interface FolderFile {
  type: 'doc' | 'file';
  id: string;
  title: string | null;
  kind: string | null;
  updated_at: string | null;
  path?: string | null;
}
export async function loadCollectionFiles(collectionId: string): Promise<FolderFile[]> {
  const { data: items } = await supabase
    .from('collection_items')
    .select('target_type, target_id, position')
    .eq('collection_id', collectionId)
    .in('target_type', ['doc', 'file'])
    .order('position');
  const rows = (items as { target_type: 'doc' | 'file'; target_id: string }[] | null) ?? [];
  if (!rows.length) return [];
  const docIds = rows.filter((r) => r.target_type === 'doc').map((r) => r.target_id);
  const fileIds = rows.filter((r) => r.target_type === 'file').map((r) => r.target_id);
  const [d, f] = await Promise.all([
    docIds.length ? supabase.from('chat_docs').select('id, title, kind, updated_at').in('id', docIds) : Promise.resolve({ data: [] }),
    fileIds.length ? supabase.from('drive_files').select('id, title, kind, created_at, path').in('id', fileIds) : Promise.resolve({ data: [] }),
  ]);
  const docs = new Map(((d.data as { id: string; title: string; kind: string; updated_at: string }[] | null) ?? []).map((x) => [x.id, x]));
  const files = new Map(((f.data as { id: string; title: string | null; kind: string; created_at: string; path: string }[] | null) ?? []).map((x) => [x.id, x]));
  return rows.map((r) => {
    if (r.target_type === 'doc') { const x = docs.get(r.target_id); return { type: 'doc' as const, id: r.target_id, title: x?.title ?? null, kind: x?.kind ?? null, updated_at: x?.updated_at ?? null }; }
    const x = files.get(r.target_id);
    return { type: 'file' as const, id: r.target_id, title: x ? (x.title ?? 'A file') : null, kind: x?.kind ?? null, updated_at: x?.created_at ?? null, path: x?.path ?? null };
  });
}

/** Which folders hold this doc/file (Drive rows say "In Taxes 2026"). */
export async function foldersHolding(targetType: 'doc' | 'file', ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  const { data } = await supabase.from('collection_items')
    .select('target_id, collection:collections(name)')
    .eq('target_type', targetType).in('target_id', ids);
  for (const r of (data as unknown as { target_id: string; collection: { name: string } | null }[] | null) ?? []) {
    if (!r.collection) continue;
    out.set(r.target_id, [...(out.get(r.target_id) ?? []), r.collection.name]);
  }
  return out;
}

/** A collection with its posts in curated order. Null when private + not mine. */
export async function loadCollection(id: string): Promise<{ meta: CollectionRow; posts: FeedPost[] } | null> {
  let { data, error } = await supabase
    .from('collections')
    .select(COLLECTION_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) {
    ({ data, error } = await supabase
      .from('collections').select(COLLECTION_SELECT_LEGACY).eq('id', id).maybeSingle());
  }
  if (error || !data) return null;
  const meta = shape(data as unknown as RawRow);
  const { data: items } = await supabase
    .from('collection_items')
    .select('target_id, position')
    .eq('collection_id', id)
    .eq('target_type', 'post')
    .order('position');
  const ids = ((items as { target_id: string }[] | null) ?? []).map((r) => r.target_id);
  const posts = ids.length ? await loadPostsByIds(ids) : [];
  const order = new Map(ids.map((pid, i) => [pid, i]));
  posts.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  return { meta, posts };
}

/** COURSE NOTES (founder 2026-08-15) — your own notebook, tied to the course
 *  so it's waiting where you left it. Private by construction: RLS is
 *  `profile_id = auth.uid()` with no visibility branching, so there is no
 *  audience to get wrong. A note may point at one lesson or at the course
 *  as a whole. */
export interface CourseNote {
  id: string;
  collection_id: string;
  post_id: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}

export async function listCourseNotes(collectionId: string): Promise<CourseNote[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data, error } = await supabase.from('course_notes')
    .select('id, collection_id, post_id, body, created_at, updated_at')
    .eq('collection_id', collectionId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data as CourseNote[] | null) ?? [];
}

export async function addCourseNote(
  collectionId: string, body: string, postId?: string | null,
): Promise<CourseNote> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { data, error } = await supabase.from('course_notes')
    .insert({ profile_id: user.id, collection_id: collectionId, body, post_id: postId ?? null })
    .select('id, collection_id, post_id, body, created_at, updated_at')
    .single();
  if (error) throw error;
  return data as CourseNote;
}

export async function updateCourseNote(id: string, body: string): Promise<void> {
  const { error } = await supabase.from('course_notes').update({ body }).eq('id', id);
  if (error) throw error;
}

export async function deleteCourseNote(id: string): Promise<void> {
  const { error } = await supabase.from('course_notes').delete().eq('id', id);
  if (error) throw error;
}

/** The Drive folder a course made for you on the way in (`details.forCourse`),
 *  if you still have it — deleting it is a real answer, so this may be null. */
export async function courseFolder(collectionId: string): Promise<{ id: string; name: string } | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from('collections')
    .select('id, name, details')
    .eq('owner_id', user.id)
    .contains('details', { forCourse: collectionId })
    .maybeSingle();
  return (data as { id: string; name: string } | null) ?? null;
}

/** PROVIDER STUDIO (builder shift 2026-12-04, Courses build f): every course
 *  or ordered collection I made — published and private, personal and
 *  space-owned — newest first. */
export async function listMyTaughtCourses(): Promise<CollectionRow[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const rows = await queryCollections((sel) =>
    supabase.from('collections').select(sel)
      .eq('owner_id', user.id).in('kind', ['course', 'path'])
      .order('created_at', { ascending: false }));
  return rows.map(shape);
}

/** Who is enrolled in a course I teach — names only, never their progress
 *  (that stays private to each learner). SECURITY DEFINER `course_learners`
 *  checks I'm the owner or a courses-duty steward of its space. */
export interface CourseLearner { profile_id: string; full_name: string | null; enrolled_at: string }
export async function loadCourseLearners(collectionId: string): Promise<CourseLearner[]> {
  const { data, error } = await supabase.rpc('course_learners', { p_collection: collectionId });
  if (error) { console.warn('course_learners:', error.message); return []; }
  return (data as CourseLearner[] | null) ?? [];
}

/* ── LESSON MATERIALS (founder 2026-12-04) ─────────────────────────────── */

export const COURSE_KEY = '_course';
export const materialKey = (f: { type: 'doc' | 'file'; id: string }) => `${f.type}:${f.id}`;

/** The materials under one lesson, in the order they were attached. The
 *  course-level shelf ('_course') also gathers anything no lesson names. */
export function materialsFor(details: OfferingMeta, key: string, files: FolderFile[]): FolderFile[] {
  const map = details.materials ?? {};
  const byKey = new Map(files.map((f) => [materialKey(f), f]));
  const out = (map[key] ?? []).map((k) => byKey.get(k)).filter((f): f is FolderFile => !!f);
  if (key === COURSE_KEY) {
    const named = new Set(Object.values(map).flat());
    for (const f of files) if (!named.has(materialKey(f)) && !out.includes(f)) out.push(f);
  }
  return out;
}

/** Put one of your own docs/files under a lesson (adds it to the course if
 *  it isn't already). Returns the new details to save. */
export async function attachMaterial(
  collectionId: string, details: OfferingMeta, key: string, f: { type: 'doc' | 'file'; id: string },
): Promise<OfferingMeta> {
  await addToCollection(collectionId, f.id, f.type);
  const map = { ...(details.materials ?? {}) };
  const k = materialKey(f);
  for (const lk of Object.keys(map)) map[lk] = map[lk].filter((x) => x !== k);
  map[key] = [...(map[key] ?? []), k];
  for (const lk of Object.keys(map)) if (!map[lk].length) delete map[lk];
  return { ...details, materials: map };
}

/** Take a material off the course (the item itself stays in your Drive). */
export async function detachMaterial(
  collectionId: string, details: OfferingMeta, f: { type: 'doc' | 'file'; id: string },
): Promise<OfferingMeta> {
  await removeFromCollection(collectionId, f.id, f.type);
  const map = { ...(details.materials ?? {}) };
  const k = materialKey(f);
  for (const lk of Object.keys(map)) { map[lk] = map[lk].filter((x) => x !== k); if (!map[lk].length) delete map[lk]; }
  return { ...details, materials: map };
}
