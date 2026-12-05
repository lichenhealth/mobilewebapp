import { canSpeak, openVoiceStream, voiceOn } from './voice';
import { supabase } from './supabase';
import { companionPage } from './companion';

/** A photo pasted into the feed — the same shape chat attachments wear — or
 *  the marker a Claude reply carries after editing a page (founder
 *  2026-08-31): the edit landed in the DRAFT, and the client hangs Preview
 *  and Publish buttons on the reply. `tab` is where the edit landed, so the
 *  smart Preview opens the page on the content in question. */
export type FeedAttachment =
  | { type: 'photo'; url: string }
  | { type: 'page_edit'; subject: 'space' | 'profile'; id: string; tab?: string }
  /** The treasury handoff (founder 2026-10-06): a verified door into a
   *  stewarded space's own Current-cy room — the client's button flips the
   *  member's hat and lands there. */
  | { type: 'space_thread'; room: 'currentcy'; id: string; name: string; kind: string }
  // THE TRANSFER (founder 2026-10-07: "Claude can just transfer you"): a
  // reply hands a real in-app door — path composed server-side from a
  // fixed table, never model-written.
  | { type: 'app_link'; path: string; label: string }
  | { type: 'map_link'; url: string; label: string }
  /** A post the assistant DRAFTED on the member's word (founder 2026-10-15:
   *  "it should be able to draft, post and edit posts for me") — the button
   *  opens the draft in the composer, where THEIR tap on Post publishes. */
  | { type: 'post_draft'; id: string; title: string }
  /** A CONFIRM CARD (founder 2026-11-08): an act the assistant PROPOSED —
   *  money, trust/recommend/weave, join/leave — waiting on the person's tap
   *  (Confirm · Always allow · Not now). */
  | { type: 'confirm'; id: string; kind: string; summary: string; amount?: number }
  /** The consent offer (same message: "would you like to switch that
   *  permission? Then link to letting them do that to turn it on") — the
   *  PERSON taps to re-enable; the model never arms anything. `which` names
   *  the switch: the member's own per-space choice, or the space's own
   *  assistant switch (steward-flippable). */
  | { type: 'space_consent'; room: 'currentcy'; id: string; name: string; kind: string; which: 'member' | 'space' }
  /** THE BRIEFING RIDES THE REPLY (founder 2026-11-02, the Mexico bug: she
   *  replied to a brief summary and the model said "I don't have anything
   *  about a Mexico trip" — the narration she was reading lives only on the
   *  client, never in the conversation). A brief-composer send carries what
   *  was on her screen so the model knows what "it" means. NEVER rendered —
   *  the member saw it as the brief card already. */
  | { type: 'brief_ctx'; section: string; text: string; reply?: boolean }
  /** Voice mode: the channel the reply's text streams on (never rendered). */
  | { type: 'voice_stream'; id: string }
  /** The page the member was on when they wrote from the companion panel
   *  (never rendered). */
  | { type: 'page_ctx'; path: string; title: string }
  /** CONVERSATION MODE (2026-12-04): what the member is looking at when
   *  they speak from anywhere — never rendered. */
  | { type: 'screen_ctx'; screen: ScreenCtx }
  | { type: 'doc_ctx'; doc_id: string; title: string; voice?: boolean }
  | { type: 'mailref'; account_id: string; account: string; thread_id: string; subject: string; from: string }
  /** GOOGLE DRIVE → LICHEN (2026-11-15): files the brain picked; the card's
   *  tap re-creates each as a Lichen file through the member's own session. */
  /** SHARE MY CALENDAR (2026-11-15): the brain made a private share row; the
   *  card's tap sends it by Lichen chat, text or email. */
  | { type: 'cal_share'; share_id: string }
  | { type: 'calfeed'; url: string; name?: string }
  | { type: 'gdrive_import'; account_id: string; account: string; then_trash?: boolean; into_id?: string; into_path?: string; rename_to?: string; files: { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string }[] }
  | { type: 'mail_reconnect'; accounts: string[] }
  /** An email the brain DRAFTED (founder 2026-11-15) — the card carries Send; the person's tap sends it. */
  | { type: 'mail_draft'; account_id: string; account: string; thread_id: string; message_id: string; to: string; cc?: string; subject: string; body: string; reply?: boolean }
  | { type: 'allow_mail_reply'; draft?: { account_id: string; account: string; message_id: string; to: string } }
  /** A COPYABLE VALUE (founder 2026-11-02, the feed-URL reply overflowing
   *  its bubble in broken code fences: "just have a copy button and have it
   *  check when its copied"): the reply hands a real Copy button instead of
   *  pasting a long URL into prose. Text is composed server-side (the
   *  app_link rule — never model-written). */
  | { type: 'copy_text'; text: string; label: string }
  | { type: 'ping_feedback'; about: string; wish?: string; mail?: boolean }
  // A drafted reply to someone at the door (founder 2026-11-10) — the
  // member edits and taps Send; nothing goes out on the model's word.
  | { type: 'knock_reply'; knock_id: string; name: string; email: string; message: string }
  | { type: 'chat_draft'; profile_id: string; name: string; body: string }
  | { type: 'cal_invite'; event_id: string; title: string; members: { id: string; name: string }[]; emails: { email: string; name: string }[]; calendar: boolean }
  /** THE HAND-OFF (founder 2026-11-02: "the briefing of whats been done
   *  manually should be a sent message to claude, not a composed one…
   *  how about its from claude to claude?"): marks a DELIVERED
   *  Claude-authored note carrying the manual-mode state — minted only by
   *  the post_assistant_handoff RPC, dressed as a baton pass in the feed. */
  | { type: 'handoff' };

/** What's on the member's screen when they speak in conversation mode —
 *  read in their own browser, never stored beyond the message it rides. */
export interface ScreenCtx {
  path: string; title: string;
  trail: { path: string; title: string; ago_s: number }[];
  last_tap?: { label: string; area?: string; ago_s: number };
  dialogs?: string[]; headings?: string[]; visible?: string; selection?: string;
  /** Up to three photo addresses in view, the tapped one first. */
  photos?: string[];
  /** A private screenshot of the tab (drive bucket path), read once then deleted. */
  shot?: string;
}

export interface FeedPostRow {
  id: string;
  author: 'member' | 'claude';
  body: string;
  source_post_id: string | null;
  thread: string;
  /** Whose turn this entry belongs to. In a space's build thread several
   *  stewards share the stream (founder 2026-11-08), so a member row whose
   *  profile_id isn't yours is a FELLOW steward speaking. */
  profile_id?: string;
  /** Which CONVERSATION inside the thread this entry belongs to (founder
   *  2026-10-05: a thread is a newest-first list of conversations now, the
   *  email grammar). Minted client-side on a fresh conversation's first
   *  send; replies echo the trigger's; history was backfilled by time gap.
   *  Null = a space build thread's continuous stream (deliberate). */
  convo_id: string | null;
  created_at: string;
  attachments: FeedAttachment[] | null;
  /** Sections this entry pertains to BEYOND its thread (founder 2026-10-07:
   *  "conversations… can have multiple icons attached to them, just like a
   *  post"). The client stamps the originating brief's section (a Maps-brain
   *  exchange files into general but carries 'maps'); assistant-feed stamps
   *  the sections its tools touched on each reply. Null = just its thread. */
  sections: string[] | null;
}

// THREADS (founder 2026-08-11) — "since we're weaving a tapestry": the
// assistant keeps a thread per part of the platform, so work stays where it
// belongs. Press AI inside Marketplace and what you say is logged in the
// Marketplace thread. Each thread weaves into its section's tapestry, and
// those into the whole ecosystem — which is what General reads across.
// (A space-scoped thread — Countryman Stables' Marketplace — is the same
// idea one level in; the column is free text so it needs no migration.)
export interface AssistantThread {
  id: string; label: string; blurb: string;
  /** The section's own mark — the same icon the TopBar wears there. */
  icon: string;
  /** Empty-thread greeting when the member has nothing IN that section yet. */
  emptyAsk: string;
  /** Empty-thread greeting when the section already holds their work. */
  welcome: string;
}

export const ASSISTANT_THREADS: AssistantThread[] = [
  {
    id: 'general', label: 'General', icon: 'brain',
    blurb: 'Anything at all — the whole weave, drawing on every other thread.',
    emptyAsk: 'Say hello — this thread is for anything at all, and I draw on every other one here.',
    welcome: 'Welcome back. Say anything at all — this thread draws on every other one.',
  },
  {
    id: 'profile', label: 'Profile management', icon: 'profile',
    blurb: 'Your presence: page, story, what you offer.',
    emptyAsk: 'No page yet. Tell me about yourself and I’ll draft your profile and public page for you!',
    welcome: 'Welcome back to Profile management. Tell me what to change on your page and I’ll make it happen.',
  },
  {
    id: 'market', label: 'Marketplace', icon: 'store',
    blurb: 'What you’re offering and looking for.',
    emptyAsk: 'No Marketplace listings yet. Describe what you’d like to offer — or find — and I’ll draft the listings for you!',
    welcome: 'Welcome back to Marketplace. Let me know what you want to contribute to the commerce ecosystem.',
  },
  {
    id: 'events', label: 'Events', icon: 'rsvp',
    blurb: 'Gatherings you host or attend.',
    emptyAsk: 'No Events yet. Describe the Event(s) you want to create and I’ll generate them for you!',
    welcome: 'Welcome back to Events. Tell me about the next gathering and I’ll help you shape it.',
  },
  // COURSES (founder 2026-10-05: "I'm wanting the course builder to interact
  // intelligently with the Ai assistant, just like it does for Calendar and
  // Page builder") — describe a course in conversation and it lands in the
  // SAME collections row the Teach builder edits, modules pre-loaded.
  {
    id: 'courses', label: 'Courses', icon: 'graduation-cap',
    blurb: 'Teaching: your courses, their modules and sessions.',
    emptyAsk: 'No courses yet. Describe the course you want to teach — name, modules, who it’s for — and I’ll set it up so the Course Builder opens with it ready.',
    welcome: 'Welcome back to Courses. Tell me what to change on a course — or describe a new one — and it lands in your Course Builder.',
  },
  {
    id: 'calendar', label: 'Calendar', icon: 'calendar',
    blurb: 'Time, bookings, who can see what.',
    emptyAsk: 'Nothing on your Calendar yet. Tell me your hours, or what needs scheduling, and I’ll set it up with you!',
    welcome: 'Welcome back to Calendar. Tell me what to schedule, or how your hours should change.',
  },
  {
    id: 'concierge', label: 'Concierge', icon: 'concierge',
    blurb: 'Care — yours and the people you hold.',
    emptyAsk: 'No Concierge care set up yet. Tell me what wellbeing looks like for you right now, and we’ll begin your Web of Wellbeing together.',
    welcome: 'Welcome back to Concierge. Tell me how care is going, or what needs tending.',
  },
  // The MONEY COACH (founder 2026-09-13: "a money coach feels like a
  // relevant assistant and it can notice inefficiencies or suggest areas
  // to make more current-cy to help the person, financially").
  {
    id: 'currentcy', label: 'Exchange', icon: 'currentcy',
    blurb: 'Your wallet — a money coach for the gift-and-exchange economy.',
    emptyAsk: 'No Current has moved for you yet. Tell me what you offer — or what you need — and we’ll find your first exchange together.',
    welcome: 'Welcome back to Current-cy. Ask what moved, or where you could earn more.',
  },
];

/** Which sections the member has actually SET UP (founder 2026-08-31: the
 *  thread rail's icons go gray for a section with nothing in it yet, and its
 *  greeting offers to create rather than welcoming back). "Set up" means real
 *  content in the section itself, not thread chatter about it. Any read that
 *  fails counts as not-set-up — gray is the honest fallback. */
export async function loadSectionPresence(me: string): Promise<Record<string, boolean>> {
  const any = async (q: PromiseLike<{ count: number | null }>) => {
    const { count } = await q;
    return (count ?? 0) > 0;
  };
  const [prof, market, events, avail, remind, care, ledger, teach] = await Promise.all([
    supabase.from('profiles').select('headline, bio, page').eq('id', me).maybeSingle(),
    any(supabase.from('posts').select('id', { count: 'exact', head: true })
      .eq('author_id', me).contains('service_areas', ['marketplace'])),
    any(supabase.from('posts').select('id', { count: 'exact', head: true })
      .eq('author_id', me).contains('service_areas', ['events'])),
    any(supabase.from('availability_windows').select('id', { count: 'exact', head: true })
      .eq('profile_id', me)),
    any(supabase.from('reminders').select('id', { count: 'exact', head: true })
      .eq('profile_id', me)),
    any(supabase.from('care_team_members').select('id', { count: 'exact', head: true })
      .or(`patient_id.eq.${me},caregiver_id.eq.${me}`)),
    any(supabase.from('ledger_entries').select('id', { count: 'exact', head: true })
      .or(`and(from_type.eq.profile,from_id.eq.${me}),and(to_type.eq.profile,to_id.eq.${me})`)),
    any(supabase.from('collections').select('id', { count: 'exact', head: true })
      .eq('owner_id', me).in('kind', ['course', 'path'])),
  ]);
  const p = (prof.data ?? null) as { headline: string | null; bio: string | null; page: Record<string, unknown> | null } | null;
  const pageBegun = !!(p && (p.headline || p.bio || (p.page && Object.keys(p.page).length > 0)));
  return {
    general: true,          // the front door is always open
    profile: pageBegun,
    market,
    events,
    calendar: avail || remind,
    concierge: care,
    // Lit once any Current has ever moved for them — a wallet with history.
    currentcy: ledger,
    // Lit once they TEACH something — a course or ordered collection of
    // their own (enrolling elsewhere is participation, not setup).
    courses: teach,
  };
}

export const threadLabel = (id: string) =>
  ASSISTANT_THREADS.find((t) => t.id === id)?.label ?? 'General';

/** THE ONE RAIL — a FIXED order, selection lights IN PLACE (founder
 *  2026-11-02, superseding the 2026-10-21 offRail call: "let's have the sub
 *  section we've selected be orange but put it to the right of the feed
 *  screen and keep them all in a consistent order - with the low navs
 *  always showing up in the list (which means we'll have 2 rows)"): every
 *  brain surface — the brief's section rail AND the feed's thread rail —
 *  renders exactly this list, the whole-brain Feed circle first, then each
 *  section in one standing order with the bottom-nav sections (Concierge ·
 *  Drive · Maps · Current-cy) always present; at phone width the row wraps
 *  to two. The CURRENT section lights where it stands, never prepended; a
 *  section outside the list (my-celium, a kind directory…) appends at the
 *  END lit. `thread` names the feed thread a circle badges/continues —
 *  absent means a brief-only brain (Drive, Maps). Chat stays merged into
 *  the whole brain (her same-day call — no chat circle). */
export interface BrainRailItem { section: string; icon: string; label: string; thread?: string }
export const BRAIN_RAIL: BrainRailItem[] = [
  { section: 'home', icon: 'newsfeed', label: 'All conversations', thread: 'general' },
  { section: 'profile', icon: 'profile', label: 'Profile management', thread: 'profile' },
  { section: 'market', icon: 'store', label: 'Marketplace', thread: 'market' },
  { section: 'events', icon: 'rsvp', label: 'Events', thread: 'events' },
  { section: 'courses', icon: 'graduation-cap', label: 'Courses', thread: 'courses' },
  { section: 'calendar', icon: 'calendar', label: 'Calendar', thread: 'calendar' },
  { section: 'concierge', icon: 'concierge', label: 'Concierge', thread: 'concierge' },
  // The Inbox's own brain (founder 2026-11-14) — brief-only, tags 'chat'.
  { section: 'chat', icon: 'inbox', label: 'Inbox' },
  // Drive's brain door says section="saved" (Saved.tsx) — the rail matches it.
  { section: 'saved', icon: 'drive', label: 'Drive' },
  { section: 'maps', icon: 'maps', label: 'Maps' },
  { section: 'currentcy', icon: 'currentcy', label: 'Exchange', thread: 'currentcy' },
];

/** TOPIC ROWS (founder 2026-11-26: "have food become one of the brain rows
 *  now that I've asked a food question"): a section without a standing
 *  rail circle joins the rail once a conversation of theirs is ABOUT it —
 *  tagged by the Brain (assistant-feed stamps food talk 'food') or born on
 *  that section's own brief. Appended after the fixed rail, never reordering
 *  it. */
export const TOPIC_RAIL: BrainRailItem[] = [
  { section: 'food', icon: 'fork-spoon', label: 'Food' },
  { section: 'travel', icon: 'plane', label: 'Travel' },
  { section: 'art', icon: 'palette', label: 'Art' },
  { section: 'work', icon: 'briefcase', label: 'Work' },
  { section: 'library', icon: 'book', label: 'Library' },
];

/** Which topic rows this member has earned — sections tagged on any of
 *  their own conversations. */
export async function loadTopicSections(me: string): Promise<string[]> {
  const ids = TOPIC_RAIL.map((t) => t.section);
  const { data } = await supabase.from('assistant_feed_posts')
    .select('sections').eq('profile_id', me).overlaps('sections', ids).limit(200);
  const seen = new Set<string>();
  for (const r of (data as { sections: string[] | null }[] | null) ?? []) for (const x of r.sections ?? []) if (ids.includes(x)) seen.add(x);
  return ids.filter((x) => seen.has(x));
}

/** Non-thread sections that can tag a conversation (founder 2026-10-07:
 *  a Maps-brain exchange wears the maps icon) — each with the mark its own
 *  surface already wears, so the icon can never say something new. */
const EXTRA_SECTION_ICONS: Record<string, { icon: string; label: string }> = {
  home: { icon: 'home', label: 'Home' },
  maps: { icon: 'maps', label: 'Maps' },
  mail: { icon: 'mail', label: 'Mail' },
  mycelium: { icon: 'leaf', label: 'My-celium' },
  drive: { icon: 'drive', label: 'Drive' },
  saved: { icon: 'drive', label: 'Drive' },
  search: { icon: 'search', label: 'Search' },
  chat: { icon: 'inbox', label: 'Inbox' },
  library: { icon: 'book', label: 'Library' },
  work: { icon: 'briefcase', label: 'Work' },
  food: { icon: 'fork-spoon', label: 'Food' },
  art: { icon: 'palette', label: 'Art' },
  travel: { icon: 'plane', label: 'Travel' },
  communities: { icon: 'user-multiple', label: 'Communities' },
  groups: { icon: 'groups', label: 'Groups' },
  organizations: { icon: 'building', label: 'Organizations' },
  places: { icon: 'location', label: 'Places' },
};

/** A section id → the icon its rows and rails wear. Threads first, then the
 *  non-thread sections; sparkle is the honest unknown. */
export const sectionIcon = (id: string): string =>
  ASSISTANT_THREADS.find((t) => t.id === id)?.icon
    ?? EXTRA_SECTION_ICONS[id]?.icon ?? 'sparkle';

export const sectionLabel = (id: string): string =>
  ASSISTANT_THREADS.find((t) => t.id === id)?.label
    ?? EXTRA_SECTION_ICONS[id]?.label ?? id;

/** A section key (sections.ts) → the thread its work belongs in. Anything
 *  without a thread of its own lands in general rather than inventing one. */
export function threadForSection(section?: string | null): string {
  if (!section) return 'general';
  const known = ASSISTANT_THREADS.some((t) => t.id === section);
  return known ? section : 'general';
}

/** The member's own feed relationship with Claude, oldest → newest.
 *  `thread` narrows to one thread; omit it for the whole relationship. */
export async function loadAssistantFeed(profileId: string, thread?: string): Promise<FeedPostRow[]> {
  let q = supabase
    .from('assistant_feed_posts')
    .select('id, profile_id, author, body, source_post_id, thread, convo_id, created_at, attachments, sections');
  // A space's BUILD thread is shared by its stewards (founder 2026-11-08:
  // "keep all conversations in there for all admins to see") — RLS's
  // steward arm decides who reads it, so it isn't narrowed to your own rows.
  // Every other thread stays yours alone.
  if (!(thread && isSharedSpaceThread(thread))) q = q.eq('profile_id', profileId);
  if (thread) q = q.eq('thread', thread);
  const { data, error } = await q.order('created_at', { ascending: true });
  if (error) throw error;
  return (data as FeedPostRow[] | null) ?? [];
}

/** UNSEEN REPLIES per thread (founder 2026-10-05: the rail's old tallies
 *  were LIFETIME entry counts wearing the notification-badge grammar —
 *  "old/stale notifications" that never cleared, promising news and opening
 *  onto history). A badge now means exactly one thing: Claude said something
 *  in that thread that you haven't been back for. Unseen = Claude entries
 *  newer than the LATER of your read cursor and your own last message there
 *  — the member-entry arm self-seeds threads from before the cursor table
 *  existed, so nothing badges retroactively. Opening a thread clears it via
 *  markThreadRead (the chat last_read_at pattern). */
/** A failed reply is not news (founder 2026-11-08: the profile circle wore
 *  a "1" that opened onto "nothing to notify" — the unseen row was the
 *  "I hit a snag" fallback, a reply that never happened). Badges and
 *  unread pills skip it everywhere. */
export function isSnagNote(body: string | null | undefined): boolean {
  return /^I hit a snag putting an answer together/.test((body ?? '').trim());
}

export async function loadThreadBadges(profileId: string): Promise<Record<string, number>> {
  const [rowsRes, readsRes] = await Promise.all([
    supabase.from('assistant_feed_posts')
      .select('thread, author, body, created_at').eq('profile_id', profileId),
    supabase.from('assistant_thread_reads')
      .select('thread, read_at').eq('profile_id', profileId),
  ]);
  const reads = new Map(
    (((readsRes.data as { thread: string; read_at: string }[] | null) ?? []))
      .map((r) => [r.thread, new Date(r.read_at).getTime()]));
  const rows = (rowsRes.data as { thread: string; author: string; body: string | null; created_at: string }[] | null) ?? [];
  const lastMine = new Map<string, number>();
  rows.forEach((r) => {
    if (r.author !== 'member') return;
    const t = new Date(r.created_at).getTime();
    if (t > (lastMine.get(r.thread) ?? 0)) lastMine.set(r.thread, t);
  });
  // No cursor yet (history from before the table existed): only a RECENT
  // unanswered reply counts as news — a weeks-old last word is history, and
  // badging it would be the exact stale feeling this replaces. With a
  // cursor, the count is exact and persists like a chat pill should.
  const seededFloor = Date.now() - 7 * 86_400_000;
  const badges: Record<string, number> = {};
  rows.forEach((r) => {
    if (r.author !== 'claude' || isSnagNote(r.body)) return;
    const cursor = reads.get(r.thread);
    const seenUpTo = cursor !== undefined
      ? Math.max(cursor, lastMine.get(r.thread) ?? 0)
      : Math.max(lastMine.get(r.thread) ?? 0, seededFloor);
    if (new Date(r.created_at).getTime() > seenUpTo) {
      badges[r.thread] = (badges[r.thread] ?? 0) + 1;
    }
  });
  return badges;
}

/** You've seen this thread up to now — opening it (and staying on it while
 *  a reply lands) bumps the cursor so its badge never lies. */
export async function markThreadRead(thread: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('assistant_thread_reads')
    .upsert({ profile_id: user.id, thread, read_at: new Date().toISOString() });
}

/** Post into a thread of your own feed — the assistant_on_feed_post trigger
 *  answers in the same thread. `images` are already-uploaded URLs (pasted
 *  photos, founder 2026-08-22); they ride the existing attachments column
 *  in chat's {type:'photo', url} shape.
 *
 *  RETURNS THE INSERTED ROW (founder 2026-10-05: "I just typed to you and
 *  it disappeared"): the feed used to rely on the realtime echo alone to
 *  show your own message, so a dropped websocket made a safely-stored send
 *  vanish from the screen. The caller appends this row itself; the realtime
 *  handler's id-dedup makes the echo harmless when it does arrive. */
/** WHERE AM I, FOR DIRECTIONS (founder 2026-11-17: "ping your current
 *  location and give directions from that by default if you don't put a start
 *  and finish location"). Only a message that asks for directions/drive time
 *  asks the device; the browser's own permission prompt is the consent, a no
 *  or a slow answer (5s) just means the brain falls back to their home. The
 *  point rides this one message — nothing is stored anywhere else. */
const ROUTE_ASK = /\b(directions?|drive time|driving time|travel time|commute|eta|traffic|how (long|far)\b[^?]*\b(to|from|get|drive|take|is|away)|how far|route to|when (should|do|must) (i|we) (leave|head out|go)|leave (by|at) what time|what time (should|do) (i|we) leave)\b/i;
async function hereForRouteAsk(body: string): Promise<[number, number] | null> {
  if (!ROUTE_ASK.test(body) || typeof navigator === 'undefined' || !navigator.geolocation) return null;
  return new Promise((resolve) => {
    const done = window.setTimeout(() => resolve(null), 5000);
    navigator.geolocation.getCurrentPosition(
      (p) => { window.clearTimeout(done); resolve([Math.round(p.coords.latitude * 1e5) / 1e5, Math.round(p.coords.longitude * 1e5) / 1e5]); },
      () => { window.clearTimeout(done); resolve(null); },
      { enableHighAccuracy: false, timeout: 4500, maximumAge: 120000 },
    );
  });
}

/** When THIS tab last sent the AI Partner a message — the app only lets a
 *  reply's "open it for you" walk the screen on the device that asked
 *  (founder 2026-12-05). Never another phone or a background watch. */
let lastSentAt = 0;
export function sentToPartnerRecently(ms = 5 * 60_000): boolean { return Date.now() - lastSentAt < ms; }

export async function postToAssistantFeed(
  body: string, sourcePostId?: string, thread = 'general', images?: string[],
  /** The conversation to continue. Omit to START a fresh conversation (an
   *  id is minted — the default for every door that opens a new exchange:
   *  brief composers, Share to Claude, search escalations). Pass null
   *  explicitly for a space build thread's continuous stream. */
  convoId?: string | null,
  /** The section this exchange pertains to when it isn't the thread itself
   *  (founder 2026-10-07): a Maps-brain send files into general wearing
   *  ['maps'], so the Maps-filtered list can find it and its row can wear
   *  the maps icon. */
  sections?: string[],
  /** The brief narration on screen when this was sent (founder 2026-11-02):
   *  rides as a brief_ctx attachment so the reply knows what the member was
   *  reading — the client never renders it. */
  briefCtx?: { section: string; text: string; reply?: boolean },
  /** An email thread attached from Mail (founder 2026-11-14). */
  mailRef?: { account_id: string; account: string; thread_id: string; subject: string; from: string },
  /** A doc asked about from the doc itself (founder 2026-11-26); voice =
   *  the reply will be read aloud. The server reads the doc, never the client. */
  docCtx?: { doc_id: string; title: string; voice?: boolean },
  /** Conversation mode: what's on their screen as they speak. */
  screen?: ScreenCtx,
): Promise<FeedPostRow> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const convo = convoId === undefined ? crypto.randomUUID() : convoId;
  const here = await hereForRouteAsk(body);
  // SPEAK AS IT WRITES (2026-11-27): in voice mode the reply streams to the
  // phone sentence by sentence (voice.ts openVoiceStream). A doc's own
  // Claude panel speaks its answers itself, so it never streams.
  // THE BRAIN THAT FOLLOWS YOU (2026-11-27): a send from the companion
  // panel carries the page the member is on, and a doc page carries the doc.
  const page = companionPage();
  if (page?.doc_id && !docCtx) docCtx = { doc_id: page.doc_id, title: page.title };
  const vsId = voiceOn() && canSpeak() && !(docCtx?.voice) ? crypto.randomUUID() : null;
  if (vsId) await openVoiceStream(vsId).catch(() => {});
  const atts = [
    ...(vsId ? [{ type: 'voice_stream', id: vsId } as const] : []),
    ...(here ? [{ type: 'here', lat: here[0], lng: here[1] } as const] : []),
    ...(images ?? []).map((url) => ({ type: 'photo', url } as const)),
    ...(briefCtx?.text.trim()
      ? [{ type: 'brief_ctx', section: briefCtx.section, text: briefCtx.text.slice(0, 2000), ...(briefCtx.reply ? { reply: true } : {}) } as const]
      : []),
    ...(mailRef ? [{ type: 'mailref', ...mailRef, subject: mailRef.subject.slice(0, 200), from: mailRef.from.slice(0, 200) } as const] : []),
    ...(page ? [{ type: 'page_ctx', path: page.path, title: page.title } as const] : []),
    ...(screen ? [{ type: 'screen_ctx', screen } as const] : []),
    ...(docCtx ? [{ type: 'doc_ctx', doc_id: docCtx.doc_id, title: docCtx.title.slice(0, 160), voice: !!docCtx.voice } as const] : []),
  ];
  const { data, error } = await supabase.from('assistant_feed_posts').insert({
    profile_id: user.id, author: 'member', body,
    source_post_id: sourcePostId ?? null, thread, convo_id: convo,
    attachments: atts.length ? atts : null,
    sections: sections?.length ? sections : null,
  }).select('id, author, body, source_post_id, thread, convo_id, created_at, attachments, sections').single();
  if (error) throw error;
  lastSentAt = Date.now();
  return data as FeedPostRow;
}

/** The thread's read cursor, for the conversation list's unread pills —
 *  a conversation is "unread" when it holds Claude entries newer than the
 *  later of this and your own last message in it. */
export async function loadThreadCursor(thread: string): Promise<number> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return 0;
  const { data } = await supabase.from('assistant_thread_reads')
    .select('read_at').eq('profile_id', user.id).eq('thread', thread).maybeSingle();
  const row = data as { read_at: string } | null;
  return row ? new Date(row.read_at).getTime() : 0;
}

/** Every thread's cursor at once — the General history log shows OTHER
 *  threads' conversations (founder 2026-10-06: "The general brain should
 *  cover all conversations"), and each pill must measure against ITS
 *  thread's cursor, not General's. */
export async function loadThreadCursors(): Promise<Record<string, number>> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return {};
  const { data } = await supabase.from('assistant_thread_reads')
    .select('thread, read_at').eq('profile_id', user.id);
  const out: Record<string, number> = {};
  (((data as { thread: string; read_at: string }[] | null) ?? []))
    .forEach((r) => { out[r.thread] = new Date(r.read_at).getTime(); });
  return out;
}

/** One conversation, grouped for a list row. */
export interface ConvoGroup {
  id: string;            // convo_id, or `loose:<thread>` for pre-id rows
  thread: string;
  entries: FeedPostRow[];
  title: string;
  last: FeedPostRow;
  /** Every section this conversation pertains to — its own thread plus any
   *  stamped tags, like a post's areas (founder 2026-10-07: "both icons
   *  will show up and it will populate in the Maps filtered Brain chat"). */
  sections: string[];
}

/** The self-organizing gap: entries closer together than this belong to one
 *  exchange (the backfill's rule, and the brief composer's continue rule —
 *  founder 2026-10-06: toggling away and back must not orphan the history). */
export const CONVO_GAP_MS = 6 * 3600 * 1000;

// NAME A CONVERSATION LIKE A FILE (founder 2026-10-12: "maybe you can name
// a convo, like you can name a file? So we can organize them?"): chosen
// titles live in assistant_convo_names (owner-only, migration 20261012220000).
// A row means a CHOSEN name; absent, the self-organizing first-words title
// stands — so clearing a name deletes the row, never stores an empty one.
export async function loadConvoNames(): Promise<Record<string, string>> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return {};
  const { data } = await supabase.from('assistant_convo_names')
    .select('convo_id, title').eq('profile_id', user.id);
  const out: Record<string, string> = {};
  (((data as { convo_id: string; title: string }[] | null) ?? []))
    .forEach((r) => { out[r.convo_id] = r.title; });
  return out;
}

/** THE HAND-OFF DOOR (founder 2026-11-02): lands the manual-mode summary in
 *  a personal thread as a DELIVERED Claude note — a fresh conversation the
 *  member walks straight into, composer empty for their actual ask. Rides
 *  the post_assistant_handoff RPC (the one door to a client-triggered
 *  claude-authored row — plain INSERTs stay author='member' by RLS), which
 *  deliberately never fires the reply trigger: the note just stands, and
 *  the member's next message carries it as conversation context (the edge
 *  fn already reads claude rows as the assistant's own prior words). */
export async function postAssistantHandoff(
  thread: string, body: string,
): Promise<{ id: string; convoId: string }> {
  const { data, error } = await supabase.rpc('post_assistant_handoff', {
    p_thread: thread, p_body: body,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as { id: string; convo_id: string };
  return { id: row.id, convoId: row.convo_id };
}

export async function renameConvo(convoId: string, title: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const t = title.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!t) {
    await supabase.from('assistant_convo_names').delete()
      .match({ profile_id: user.id, convo_id: convoId });
    return;
  }
  const { error } = await supabase.from('assistant_convo_names')
    .upsert({ profile_id: user.id, convo_id: convoId, title: t, updated_at: new Date().toISOString() });
  if (error) throw error;
}

/** DELETE A CONVERSATION (founder 2026-11-15: "lets create the capacity to
 *  delete old chats"). Removes the member's OWN rows of that exchange (both
 *  sides — the relationship is theirs) and any chosen name. Real delete,
 *  confirmed by a second tap at the call site. Returns the ids removed. */
export async function deleteConvo(group: ConvoGroup): Promise<string[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const ids = group.entries.filter((e) => !e.profile_id || e.profile_id === user.id).map((e) => e.id);
  if (ids.length) {
    const { error } = await supabase.from('assistant_feed_posts').delete()
      .in('id', ids).eq('profile_id', user.id);
    if (error) throw error;
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(group.id)) {
    await supabase.from('assistant_convo_names').delete()
      .match({ profile_id: user.id, convo_id: group.id });
  }
  return ids;
}

/** A GUESSED NAME, LIKE GOOGLE DOCS (founder 2026-12-05, superseding the
 *  2026-10-12 Untitled filler: "auto name the conversation as a guess…
 *  the first line or two of what you type in if you don't create a
 *  title"): the member's first message, its first line, trimmed to a few
 *  words. Untitled «Thread» N stays only when they haven't written yet. */
export function guessTitle(g: { entries: FeedPostRow[] }): string | null {
  const first = g.entries.find((e) => e.author === 'member' && (e.body || '').trim());
  if (!first) return null;
  const line = first.body.trim().split(/\n+/)[0].replace(/\s+/g, ' ').replace(/^(hey|hi|hello|ok|okay|so|um+|uh+)[,!.\s]+/i, '').trim();
  if (!line) return null;
  const words = line.split(' ');
  let out = '';
  for (const w of words) { if ((out + ' ' + w).trim().length > 52) break; out = (out + ' ' + w).trim(); }
  if (!out) out = line.slice(0, 52);
  out = out.replace(/[,;:\-–—\s]+$/, '');
  const cut = out.length < line.length;
  return out.charAt(0).toUpperCase() + out.slice(1) + (cut ? '…' : '');
}

/** Group feed rows into conversations, newest activity first — the ONE
 *  grouping both the feed's list and the brief's history log render.
 *  `names` overlays the member's chosen titles (loadConvoNames). */
export function groupConvos(rows: FeedPostRow[], names?: Record<string, string>): ConvoGroup[] {
  const by = new Map<string, FeedPostRow[]>();
  rows.forEach((p) => {
    const k = p.convo_id ?? `loose:${p.thread}`;
    const arr = by.get(k);
    if (arr) arr.push(p); else by.set(k, [p]);
  });
  const groups = [...by.entries()].map(([id, entries]) => {
    // The icon set: the filing thread (general stays unmarked — it's the
    // log, not a subject) plus every stamped tag, in first-seen order.
    const thread = entries[0].thread;
    const sections: string[] = [];
    if (thread !== 'general' && ASSISTANT_THREADS.some((t) => t.id === thread)) sections.push(thread);
    entries.forEach((e) => (e.sections ?? []).forEach((s) => {
      if (s !== 'general' && !sections.includes(s)) sections.push(s);
    }));
    return { id, thread, entries, title: '', last: entries[entries.length - 1], sections };
  });
  // UNTITLED-N FILLER NAMES (founder 2026-10-12: "Instead of a long type
  // ahead, can we have a pre-organized filler name, kinda like untitled?…
  // I want to urge people to organize their chats"): an unnamed
  // conversation reads "Untitled Marketplace 3" — the first-words title is
  // retired. Numbering is per THREAD by birth order over ALL of the
  // thread's conversations, named ones included, so a rename never
  // renumbers its neighbours and a new exchange simply takes the next slot.
  const byThread = new Map<string, ConvoGroup[]>();
  groups.forEach((g) => {
    const arr = byThread.get(g.thread);
    if (arr) arr.push(g); else byThread.set(g.thread, [g]);
  });
  // A REPLY TO A SUMMARY READS "Summary N" (founder 2026-11-30: "the name
  // is summary like 57… and then you can rename it"): a conversation whose
  // first message carried a brief_ctx with reply:true is numbered among the
  // member's summary replies; everything else keeps Untitled «Thread» N.
  const isSummaryReply = (g: ConvoGroup) => {
    const first = g.entries.find((e) => e.author === 'member');
    return !!first?.attachments?.some((a) => a.type === 'brief_ctx' && (a as { reply?: boolean }).reply);
  };
  const summaries = groups.filter(isSummaryReply)
    .sort((a, b) => +new Date(a.entries[0].created_at) - +new Date(b.entries[0].created_at));
  summaries.forEach((g, i) => { g.title = names?.[g.id] ?? `Summary ${i + 1}`; });
  byThread.forEach((list) => {
    list.sort((a, b) => +new Date(a.entries[0].created_at) - +new Date(b.entries[0].created_at));
    let n = 0;
    list.forEach((g) => {
      if (isSummaryReply(g)) return;
      n += 1;
      g.title = names?.[g.id] ?? guessTitle(g) ?? `Untitled ${threadLabel(g.thread)} ${n}`;
    });
  });
  return groups.sort((a, b) => +new Date(b.last.created_at) - +new Date(a.last.created_at));
}

/** The thread's newest entry — the brief composer continues a FRESH
 *  conversation instead of always starting a new one. */
export async function latestConvoIn(
  thread: string,
  /** Only consider entries TAGGED with this section — a Maps-brain send
   *  continues the latest maps conversation, never whatever unrelated
   *  exchange happens to be freshest in the general thread. */
  taggedSection?: string,
): Promise<{ convoId: string | null; at: number } | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  let q = supabase.from('assistant_feed_posts')
    .select('convo_id, created_at').eq('profile_id', user.id).eq('thread', thread);
  if (taggedSection) q = q.contains('sections', [taggedSection]);
  const { data } = await q
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  const row = data as { convo_id: string | null; created_at: string } | null;
  return row ? { convoId: row.convo_id, at: new Date(row.created_at).getTime() } : null;
}

/** What Claude is working from, when it works on your page — a receipt of its
 *  OWN inputs, not a description of you (founder 2026-08-11: "show the user
 *  the context Claude already has on the subject"). Read straight from the
 *  same rows the assistant's tools write to, so the card can't drift from
 *  what's actually there. */
export interface ProfileContext {
  tagline: string | null;
  storyWords: number;
  homeSummary: boolean;
  categories: string[];
  contactFilled: string[];
  contactEmpty: string[];
  canEdit: boolean;
}

const CONTACT_FIELDS = ['website', 'email', 'phone', 'booking', 'hours', 'address', 'instagram', 'facebook'];

export async function loadProfileContext(me: string): Promise<ProfileContext | null> {
  const { data } = await supabase.from('profiles')
    .select('page, contact, assistant_can_edit').eq('id', me).maybeSingle();
  if (!data) return null;
  const row = data as {
    page: { tagline?: string; story?: string; homeSummary?: string } | null;
    contact: Record<string, string> | null;
    assistant_can_edit?: boolean;
  };
  const page = row.page ?? {};
  const contact = row.contact ?? {};

  const { data: catRows } = await supabase.from('profile_categories')
    .select('categories(name)').eq('profile_id', me);
  const categories = ((catRows as { categories: { name: string } | null }[] | null) ?? [])
    .map((r) => r.categories?.name).filter((n): n is string => !!n);

  const story = (page.story ?? '').trim();
  return {
    tagline: page.tagline?.trim() || null,
    storyWords: story ? story.split(/\s+/).length : 0,
    homeSummary: !!page.homeSummary?.trim(),
    categories,
    contactFilled: CONTACT_FIELDS.filter((f) => contact[f]?.trim()),
    contactEmpty: CONTACT_FIELDS.filter((f) => !contact[f]?.trim()),
    canEdit: !!row.assistant_can_edit,
  };
}

// A SPACE'S BUILD THREAD (founder 2026-08-22, cashing in the note above):
// `space:<uuid>` in the same free-text thread column. Still the MEMBER's own
// rows by RLS — each admin holds their own private thread about the space;
// the shared, entity-owned thread is the per-entity AI Partner fabric, later.
// `space:<uuid>:currentcy` is the space's own Current-cy room (founder
// 2026-10-06: "link to the Ai assistant in countryman stable's account,
// which it will switch you to and then drop you in their current-cy chat")
// — the same free-text column, the same consent stack, money on the table
// instead of the page.
export const spaceThreadId = (spaceId: string, room?: 'currentcy') =>
  `space:${spaceId}${room ? `:${room}` : ''}`;
const SPACE_THREAD_RE = /^space:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?::(currentcy))?$/i;
export function spaceIdOfThread(thread: string): string | null {
  const m = SPACE_THREAD_RE.exec(thread);
  return m ? m[1] : null;
}
/** A space's BUILD thread (`space:<uuid>`, no room suffix) — the one stream
 *  every current steward of the space reads together (founder 2026-11-08). */
export function isSharedSpaceThread(thread: string): boolean {
  return !!spaceIdOfThread(thread) && spaceRoomOfThread(thread) === null;
}
/** Which ROOM of the space a thread is — null = the build thread. */
export function spaceRoomOfThread(thread: string): 'currentcy' | null {
  const m = SPACE_THREAD_RE.exec(thread);
  return m?.[2]?.toLowerCase() === 'currentcy' ? 'currentcy' : null;
}

/** What Claude works from in a space's build thread — the space-side twin of
 *  ProfileContext, read from the same rows the space tools write to. */
export interface SpaceContext {
  name: string;
  kind: string;
  avatarUrl: string | null;
  tagline: string | null;
  storyWords: number;
  homeSummary: boolean;
  hasDescription: boolean;
  contactFilled: string[];
  contactEmpty: string[];
  /** The space's own assistant switch (backstage → Privacy). */
  aiEnabled: boolean;
  /** Steward of this space — participation-only help otherwise. */
  isAdmin: boolean;
  /** The member's hand-that-writes flag AND the space's switch, together. */
  canEdit: boolean;
}

export async function loadSpaceContext(me: string, spaceId: string): Promise<SpaceContext | null> {
  const [spRes, memRes, meRes] = await Promise.all([
    supabase.from('spaces')
      .select('name, kind, avatar_url, description, page, contact, assistant_enabled')
      .eq('id', spaceId).maybeSingle(),
    supabase.from('space_members')
      .select('role').eq('space_id', spaceId).eq('profile_id', me).maybeSingle(),
    supabase.from('profiles').select('assistant_can_edit').eq('id', me).maybeSingle(),
  ]);
  const sp = spRes.data as {
    name: string; kind: string; avatar_url: string | null; description: string | null;
    page: { tagline?: string; story?: string; homeSummary?: string } | null;
    contact: Record<string, string> | null;
    assistant_enabled: boolean | null;
  } | null;
  if (!sp) return null;
  const role = (memRes.data as { role?: string } | null)?.role;
  const isAdmin = role === 'admin' || role === 'super_admin';
  const page = sp.page ?? {};
  const contact = sp.contact ?? {};
  const story = (page.story ?? '').trim();
  const aiEnabled = sp.assistant_enabled !== false;
  return {
    name: sp.name,
    kind: sp.kind,
    avatarUrl: sp.avatar_url,
    tagline: page.tagline?.trim() || null,
    storyWords: story ? story.split(/\s+/).length : 0,
    homeSummary: !!page.homeSummary?.trim(),
    hasDescription: !!sp.description?.trim(),
    contactFilled: CONTACT_FIELDS.filter((f) => contact[f]?.trim()),
    contactEmpty: CONTACT_FIELDS.filter((f) => !contact[f]?.trim()),
    aiEnabled,
    isAdmin,
    canEdit: aiEnabled && isAdmin
      && !!(meRes.data as { assistant_can_edit?: boolean } | null)?.assistant_can_edit,
  };
}

/** Whether the member has actually used their Claude feed — a real post,
 *  not just having seen the row. */
export async function hasClaudeFeedActivity(me: string): Promise<boolean> {
  const { data } = await supabase.from('assistant_feed_posts').select('id').eq('profile_id', me).limit(1).maybeSingle();
  return !!data;
}
