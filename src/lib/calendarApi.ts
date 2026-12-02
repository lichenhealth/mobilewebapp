import { supabase } from './supabase';
import type { Recurrence } from './recurrence';

// ─── Types ────────────────────────────────────────────────────────────────────
export type RsvpStatus = 'invited' | 'going' | 'tentative' | 'declined';

export interface EventAttendee {
  profile_id: string;
  status: RsvpStatus;
  profile?: { full_name: string | null; avatar_url?: string | null } | null;
}

export interface EventRow {
  id: string;
  creator_id: string;
  owner_profile_id: string | null;
  owner_space_id: string | null;
  title: string;
  description: string;
  location: string;
  lat: number | null;              // set when the composer's autocomplete was picked
  lng: number | null;
  start_date: string;              // yyyy-mm-dd, local
  end_date: string;
  all_day: boolean;
  start_min: number | null;        // minutes since local midnight
  end_min: number | null;
  recurrence: Recurrence | null;
  /** Whose wall clock the minutes are (IANA); null = the creator's zone. */
  timezone?: string | null;
  zoom_unique?: boolean;
  /** A DRAFT event's time-hold (2026-11-09) — opens back into Compose. */
  is_draft?: boolean;
  /** A draft that holds its time (the Block button) — unblocked drafts never count as busy. */
  draft_blocks?: boolean;
  /** A calendar draft's unsent invitees + choices (never seated until Save). */
  draft_state?: Record<string, unknown> | null;
  draft_id?: string | null;
  /** The event's own cap over calendar sharing: null = follow it. */
  share_level?: 'busy' | 'hidden' | null;
  /** The shareable link's own permission (null = follow the event's visibility). */
  link_access?: 'anyone' | 'invited' | 'invited_only' | 'members' | 'circles' | null;
  link_space_ids?: string[] | null;
  /** TIME POLL (2026-11-09): 'open' while guests vote; the row holds the
   *  provisional (first) option until it's decided. */
  poll_status?: 'open' | 'decided' | null;
  poll_deadline?: string | null;
  poll_wait_all?: boolean;
  poll_auto?: boolean;
  poll_rules?: string | null;
  poll_suggested?: string | null;
  poll_reason?: string | null;
  created_at: string;
  attendees?: EventAttendee[];
  /** Synthetic row imported from an external calendar (owner's view only). */
  external?: boolean;
  /** Per-source hue for layered-calendar rendering (external rows). */
  tint?: string;
  /** Direct link back to this event where it actually lives (Google's
   *  htmlLink, or an ICS URL) — "edit it there" needs a there to go to
   *  (founder 2026-08-14). */
  sourceUrl?: string | null;
  /** A MULTI-DAY event drawn as one bar across the top of the week
   *  (founder 2026-11-13, Google's top bar). */
  spanBar?: boolean;
  /** Which imported calendar this row came from (external rows only). */
  extCalId?: string;
  /** Which Google calendar inside the connected account (sub_settings key). */
  subCal?: string | null;
  /** A CARE-PLAN entry overlaid on the calendar (founder 2026-09-24:
   *  "overlay your care plan… just like a google cal") — read-only here,
   *  edited on the Concierge board. */
  carePlan?: boolean;
  /** A TIMED TASK placed at its hour on the grid (founder 2026-10-03:
   *  "add tasks to calendar either as a list at the top of the day; or,
   *  at a specific time") — untimed tasks keep the top-of-day lane. */
  task?: boolean;
}

const EVENT_COLS =
  'id, creator_id, owner_profile_id, owner_space_id, title, description, location, lat, lng, ' +
  'start_date, end_date, all_day, start_min, end_min, recurrence, timezone, zoom_unique, is_draft, draft_blocks, draft_id, draft_state, share_level, link_access, link_space_ids, poll_status, poll_deadline, poll_wait_all, poll_auto, poll_rules, poll_suggested, poll_reason, created_at';
// event_attendees has TWO FKs to profiles (profile_id + invited_by) — the
// embed must name the one it means (house rule; see CLAUDE.md).
const ATTENDEE_EMBED =
  'attendees:event_attendees(profile_id, status, profile:profiles!event_attendees_profile_id_fkey(full_name, avatar_url))';

// ─── Time helpers (minutes since midnight ↔ labels) ──────────────────────────
export function minToLabel(min: number): string {
  const h24 = Math.floor(min / 60), m = min % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const ampm = h24 < 12 ? 'am' : 'pm';
  return m === 0 ? `${h12}${ampm}` : `${h12}:${String(m).padStart(2, '0')}${ampm}`;
}
/** 15-minute steps across the day, for TimeField options. */
export const TIME_STEPS: number[] = Array.from({ length: 96 }, (_, i) => i * 15);

// ─── Load ─────────────────────────────────────────────────────────────────────
// Window filter: candidate if it starts on/before the window's end AND either
// ends on/after its start OR recurs (open-ended); the view decides exact days
// via occursOn().
const WINDOW_OR = (from: string) => `end_date.gte.${from},recurrence.not.is.null`;

/** My calendar in a date window: events I own/created + events I'm invited to.
 *  Two queries (PostgREST can't OR across an attendee join), merged by id. */
export async function loadMyEvents(me: string, from: string, to: string): Promise<EventRow[]> {
  const [mineRes, attendingRes] = await Promise.all([
    supabase.from('events')
      .select(`${EVENT_COLS}, ${ATTENDEE_EMBED}`)
      .or(`owner_profile_id.eq.${me},creator_id.eq.${me}`)
      .lte('start_date', to)
      .or(WINDOW_OR(from)),
    supabase.from('events')
      .select(`${EVENT_COLS}, ${ATTENDEE_EMBED}, my:event_attendees!inner(profile_id)`)
      .eq('my.profile_id', me)
      .lte('start_date', to)
      .or(WINDOW_OR(from)),
  ]);
  if (mineRes.error) console.warn('loadMyEvents (mine):', mineRes.error.message);
  if (attendingRes.error) console.warn('loadMyEvents (attending):', attendingRes.error.message);
  const byId = new Map<string, EventRow>();
  for (const row of [...((mineRes.data as unknown as EventRow[] | null) ?? []),
                     ...((attendingRes.data as unknown as EventRow[] | null) ?? [])]) {
    byId.set(row.id, row);
  }
  return [...byId.values()].sort((a, b) => a.start_date.localeCompare(b.start_date));
}

/** A space calendar's events in a window (member-only via RLS). */
export async function loadSpaceEvents(spaceId: string, from: string, to: string): Promise<EventRow[]> {
  const { data, error } = await supabase
    .from('events')
    .select(`${EVENT_COLS}, ${ATTENDEE_EMBED}`)
    .eq('owner_space_id', spaceId)
    .lte('start_date', to)
    .or(WINDOW_OR(from))
    .order('start_date');
  if (error) console.warn('loadSpaceEvents:', error.message);
  return (data as unknown as EventRow[] | null) ?? [];
}

// ─── Create / delete / RSVP ───────────────────────────────────────────────────
export interface EventInput {
  ownerProfileId?: string;         // exactly one of these two
  ownerSpaceId?: string;
  title: string;
  description: string;
  location: string;
  lat?: number | null;             // from a picked LocationField suggestion
  lng?: number | null;
  startDate: string;
  endDate: string;
  allDay: boolean;
  startMin?: number;
  endMin?: number;
  recurrence?: Recurrence | null;
  inviteeIds: string[];
  timezone?: string | null;
  zoomUnique?: boolean;
  /** null/undefined = follow calendar sharing; 'busy' | 'hidden' narrow it. */
  shareLevel?: 'busy' | 'hidden' | null;
  /** Open a time poll on this event (the row holds the first option). */
  poll?: { deadline: string | null; waitAll: boolean; auto: boolean; rules: string } | null;
}

export async function createEvent(me: string, input: EventInput): Promise<string> {
  const recurring = !!input.recurrence;
  const { data, error } = await supabase.from('events').insert({
    creator_id: me,
    owner_profile_id: input.ownerProfileId ?? null,
    owner_space_id: input.ownerSpaceId ?? null,
    title: input.title,
    description: input.description,
    location: input.location,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    start_date: input.startDate,
    end_date: recurring ? input.startDate : input.endDate,
    all_day: input.allDay,
    start_min: input.allDay ? null : input.startMin,
    end_min: input.allDay ? null : input.endMin,
    recurrence: input.recurrence ?? null,
    ...(input.timezone ? { timezone: input.timezone } : {}),
    ...(input.zoomUnique ? { zoom_unique: true } : {}),
    share_level: input.shareLevel ?? null,
    ...(input.poll ? { poll_status: 'open', poll_deadline: input.poll.deadline, poll_wait_all: input.poll.waitAll,
      poll_auto: input.poll.auto, poll_rules: input.poll.rules.trim() || null } : {}),
  }).select('id').single();
  if (error) throw error;
  const id = (data as { id: string }).id;
  if (input.inviteeIds.length) {
    const rows = input.inviteeIds.map((profile_id) => ({ event_id: id, profile_id, invited_by: me }));
    const { error: aErr } = await supabase.from('event_attendees').insert(rows);
    if (aErr) throw aErr;
  }
  return id;
}

export async function deleteEvent(id: string): Promise<void> {
  const { error } = await supabase.from('events').delete().eq('id', id);
  if (error) throw error;
}

/** One event with attendees (for the edit screen). */
export async function loadEvent(id: string): Promise<EventRow | null> {
  const { data, error } = await supabase
    .from('events')
    .select(`${EVENT_COLS}, ${ATTENDEE_EMBED}`)
    .eq('id', id)
    .maybeSingle();
  if (error) console.warn('loadEvent:', error.message);
  return (data as unknown as EventRow | null) ?? null;
}

/** Update ONLY the event's own fields — attendees and owner untouched.
 *  (updateEvent below syncs invitees, so handing it an empty list would wipe
 *  the guest list and everyone's RSVPs; Compose's event editing must not.) */
export async function updateEventDetails(
  id: string,
  input: Pick<EventInput, 'title' | 'description' | 'location' | 'lat' | 'lng' | 'startDate' | 'endDate' | 'allDay' | 'startMin' | 'endMin' | 'timezone' | 'zoomUnique' | 'shareLevel'>,
): Promise<void> {
  const { error } = await supabase.from('events').update({
    ...(input.shareLevel !== undefined ? { share_level: input.shareLevel } : {}),
    ...(input.zoomUnique !== undefined ? { zoom_unique: input.zoomUnique } : {}),
    ...(input.timezone ? { timezone: input.timezone } : {}),
    title: input.title,
    description: input.description,
    location: input.location,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    start_date: input.startDate,
    end_date: input.endDate,
    all_day: input.allDay,
    start_min: input.allDay ? null : input.startMin,
    end_min: input.allDay ? null : input.endMin,
  }).eq('id', id);
  if (error) throw error;
}

/** Update an event in place and sync invitees: newly added people are invited
 *  (their notification fires via the DB trigger), removed people are uninvited,
 *  everyone kept keeps their RSVP status. */
export async function updateEvent(me: string, id: string, input: EventInput): Promise<void> {
  const recurring = !!input.recurrence;
  const { error } = await supabase.from('events').update({
    ...(input.shareLevel !== undefined ? { share_level: input.shareLevel } : {}),
    owner_profile_id: input.ownerProfileId ?? null,
    owner_space_id: input.ownerSpaceId ?? null,
    title: input.title,
    description: input.description,
    location: input.location,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    start_date: input.startDate,
    end_date: recurring ? input.startDate : input.endDate,
    all_day: input.allDay,
    start_min: input.allDay ? null : input.startMin,
    end_min: input.allDay ? null : input.endMin,
    recurrence: input.recurrence ?? null,
  }).eq('id', id);
  if (error) throw error;

  const { data: curRows } = await supabase
    .from('event_attendees').select('profile_id').eq('event_id', id);
  const current = new Set(((curRows as { profile_id: string }[] | null) ?? []).map((r) => r.profile_id));
  const wanted = new Set(input.inviteeIds);
  const toAdd = input.inviteeIds.filter((p) => !current.has(p));
  const toRemove = [...current].filter((p) => !wanted.has(p));
  if (toAdd.length) {
    const { error: aErr } = await supabase.from('event_attendees')
      .insert(toAdd.map((profile_id) => ({ event_id: id, profile_id, invited_by: me })));
    if (aErr) throw aErr;
  }
  if (toRemove.length) {
    const { error: rErr } = await supabase.from('event_attendees')
      .delete().eq('event_id', id).in('profile_id', toRemove);
    if (rErr) throw rErr;
  }
}

export async function rsvp(eventId: string, me: string, status: Exclude<RsvpStatus, 'invited'>): Promise<void> {
  const { error } = await supabase
    .from('event_attendees')
    .update({ status })
    .eq('event_id', eventId)
    .eq('profile_id', me);
  if (error) throw error;
}

// ─── Availability windows (declared hours; kind 'on_call' feeds Concierge) ───
/** 'available' = work hours you'd take a booking in. 'social' = hours you'd
 *  welcome a chat in — what Home's "N are available" counts (founder
 *  2026-08-13: the two are different hours, and conflating them makes both a
 *  lie). 'on_call' = the care rota, deliberately not subtracted by bookings. */
export type AvailabilityKind = 'available' | 'social' | 'on_call';
export interface AvailabilityWindow {
  id: string;
  profile_id: string;
  weekday: number;          // 0=Mon … 6=Sun (matches recurrence.ts)
  start_min: number;
  end_min: number;
  kind: AvailabilityKind;
  valid_from: string | null;
  valid_to: string | null;
}

export async function loadMyAvailability(me: string): Promise<AvailabilityWindow[]> {
  const { data, error } = await supabase
    .from('availability_windows')
    .select('id, profile_id, weekday, start_min, end_min, kind, valid_from, valid_to')
    .eq('profile_id', me)
    // A booking type's OWN hours (kind='custom', founder 2026-10-03) are
    // the event's, not the member's — they live in the type editor only.
    .is('booking_type_id', null)
    .order('weekday').order('start_min');
  if (error) console.warn('loadMyAvailability:', error.message);
  return (data as AvailabilityWindow[] | null) ?? [];
}

export async function addAvailability(me: string, w: { weekday: number | number[]; startMin: number; endMin: number; kind: AvailabilityKind }): Promise<void> {
  // A batch day choice (Monday – Friday, Saturday & Sunday, Every day) still
  // stores one row PER DAY — the storage never learns about batches, so every
  // row stays individually removable and every reader stays unchanged.
  const days = Array.isArray(w.weekday) ? w.weekday : [w.weekday];
  const { error } = await supabase.from('availability_windows')
    .insert(days.map((d) => ({ profile_id: me, weekday: d, start_min: w.startMin, end_min: w.endMin, kind: w.kind })));
  if (error) throw error;
}

/** Edit a standing window in place (founder 2026-11-01: "We should have an
 *  edit next to the 'x' so we can just edit what we already have, not just
 *  add"). One row, one day — a batch choice is an ADD gesture. */
export async function updateAvailability(
  id: string,
  w: { weekday: number; startMin: number; endMin: number; kind: AvailabilityKind },
): Promise<void> {
  const { error } = await supabase.from('availability_windows')
    .update({ weekday: w.weekday, start_min: w.startMin, end_min: w.endMin, kind: w.kind })
    .eq('id', id);
  if (error) throw error;
}

export async function deleteAvailability(id: string): Promise<void> {
  const { error } = await supabase.from('availability_windows').delete().eq('id', id);
  if (error) throw error;
}

// ─── Visibility rules (who sees my calendar; most-specific wins) ─────────────
export type ShareLevel = 'hidden' | 'busy' | 'details';
export interface ShareRule {
  id: string;
  audience_type: 'everyone' | 'space' | 'profile';
  audience_space_id: string | null;
  audience_profile_id: string | null;
  level: ShareLevel;
  /** null/undefined = the Lichen calendar; set = rules for that imported calendar */
  external_calendar_id?: string | null;
  space?: { name: string } | null;
  profile?: { full_name: string | null } | null;
}

export async function loadMyShares(me: string): Promise<ShareRule[]> {
  const { data, error } = await supabase
    .from('calendar_shares')
    .select('*, space:spaces(name), profile:profiles!calendar_shares_audience_profile_id_fkey(full_name)')
    .eq('owner_id', me)
    .order('created_at');
  if (error) console.warn('loadMyShares:', error.message);
  return (data as unknown as ShareRule[] | null) ?? [];
}

export async function upsertShare(
  me: string,
  audience: { type: 'everyone' } | { type: 'space'; spaceId: string } | { type: 'profile'; profileId: string },
  level: ShareLevel,
  externalCalendarId: string | null = null,   // null = the Lichen calendar
): Promise<void> {
  const row = {
    owner_id: me,
    audience_type: audience.type,
    audience_space_id: audience.type === 'space' ? audience.spaceId : null,
    audience_profile_id: audience.type === 'profile' ? audience.profileId : null,
    level,
    external_calendar_id: externalCalendarId,
  };
  // Delete-then-insert keeps the "one rule per audience per calendar" index simple.
  let del = supabase.from('calendar_shares').delete().eq('owner_id', me).eq('audience_type', audience.type);
  if (audience.type === 'space') del = del.eq('audience_space_id', audience.spaceId);
  if (audience.type === 'profile') del = del.eq('audience_profile_id', audience.profileId);
  del = externalCalendarId
    ? del.eq('external_calendar_id', externalCalendarId)
    : del.is('external_calendar_id', null);
  await del;
  const { error } = await supabase.from('calendar_shares').insert(row);
  if (error) throw error;
}

/** Unset an imported calendar's 'everyone' rule → it falls back to following
 *  your Lichen rules, capped at busy. */
export async function deleteEveryoneShare(me: string, externalCalendarId: string): Promise<void> {
  const { error } = await supabase.from('calendar_shares').delete()
    .eq('owner_id', me).eq('audience_type', 'everyone')
    .eq('external_calendar_id', externalCalendarId);
  if (error) throw error;
}

export async function deleteShare(id: string): Promise<void> {
  const { error } = await supabase.from('calendar_shares').delete().eq('id', id);
  if (error) throw error;
}

// ─── Group availability (find-a-time) ─────────────────────────────────────────
/** Sanitized event fragment from the free_busy RPC — satisfies Schedulable, so
 *  the client expands recurrence with occursOn(). */
export interface FreeBusyRow {
  profile_id: string;
  level: Exclude<ShareLevel, 'hidden'>;
  start_date: string;
  end_date: string;
  all_day: boolean;
  start_min: number | null;
  end_min: number | null;
  recurrence: import('./recurrence').Recurrence | null;
  title: string | null;   // only at 'details'
}

export async function freeBusy(profileIds: string[], from: string, to: string): Promise<FreeBusyRow[]> {
  if (profileIds.length === 0) return [];
  const { data, error } = await supabase.rpc('free_busy', { p_profiles: profileIds, p_from: from, p_to: to });
  if (error) console.warn('freeBusy:', error.message);
  return (data as FreeBusyRow[] | null) ?? [];
}

export interface MemberWindow {
  profile_id: string; weekday: number; start_min: number; end_min: number;
  kind: AvailabilityKind; valid_from: string | null; valid_to: string | null;
}
export async function availabilityOf(profileIds: string[]): Promise<MemberWindow[]> {
  if (profileIds.length === 0) return [];
  const { data, error } = await supabase.rpc('availability_of', { p_profiles: profileIds });
  if (error) console.warn('availabilityOf:', error.message);
  return (data as MemberWindow[] | null) ?? [];
}

// ─── External calendars (secret iCal import — calendar thread 7a) ────────────
// A member pastes their Google/Apple/Outlook secret iCal URL; the
// sync-external-calendar edge function expands it into per-day busy blocks
// (external_busy) which free_busy() unions in. Titles are owner-only.

export interface ExternalCalendar {
  id: string;
  name: string;
  url: string;
  last_synced_at: string | null;
  last_error: string | null;
  event_count: number;
  /** Google only: every calendar on the account + its Show/Busy switches. */
  sub_settings?: Record<string, SubCalSetting> | null;
}

export async function listExternalCalendars(me: string): Promise<ExternalCalendar[]> {
  const { data, error } = await supabase
    .from('external_calendars')
    .select('*')   // tolerant of share_titles not existing pre-migration
    .eq('profile_id', me)
    .order('created_at');
  if (error) { console.warn('listExternalCalendars:', error.message); return []; }
  return (data as ExternalCalendar[] | null) ?? [];
}

export async function addExternalCalendar(me: string, name: string, url: string): Promise<void> {
  const { error } = await supabase.from('external_calendars')
    .insert({ profile_id: me, name: name.trim() || 'Calendar', url: url.trim() });
  if (error) throw error;
}

export async function removeExternalCalendar(id: string): Promise<void> {
  const { error } = await supabase.from('external_calendars').delete().eq('id', id);
  if (error) throw error;
}

/** Ask the edge function to refresh imported busy blocks. Fire-and-forget on
 *  Calendar load (the function skips calendars synced <30 min ago); pass
 *  force for the settings "Sync now" button. */
export async function syncExternalCalendars(opts: { force?: boolean; calendarId?: string } = {}): Promise<void> {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { error } = await supabase.functions.invoke('sync-external-calendar', {
    body: { timezone, ...opts },
  });
  if (error) throw error;
}

/** One-tap Google connection: ask the edge function for a consent URL and
 *  send the browser there; Google bounces back to Calendar settings. */
export async function startGoogleConnect(): Promise<void> {
  const { data, error } = await supabase.functions.invoke('google-oauth-start', {
    body: { returnTo: window.location.origin },
  });
  if (error || !data?.url) throw new Error('Google connection isn’t configured yet');
  window.location.href = data.url as string;
}

export async function disconnectGoogle(accountId: string): Promise<void> {
  const { error } = await supabase.functions.invoke('google-oauth-start', {
    body: { action: 'disconnect', accountId },
  });
  if (error) throw error;
}

/** external_calendars rows whose url is 'google:<id>' are OAuth connections. */
export const googleAccountId = (url: string): string | null =>
  url.startsWith('google:') ? url.slice(7) : null;

export interface ExternalBusyRow {
  id: string;
  calendar_id: string;
  on_date: string;
  all_day: boolean;
  start_min: number | null;
  end_min: number | null;
  title: string | null;
  source_url?: string | null;
  /** Which Google calendar on the account (2026-11-13) + its colour. */
  sub_cal?: string | null;
  color?: string | null;
  /** A multi-day event: the same id on every day it touches. */
  span_id?: string | null;
  span_start?: string | null;
  span_end?: string | null;
  span_label?: string | null;
  /** From a calendar shown but NOT counted as busy (external_show). */
  showOnly?: boolean;
}

const EXT_COLS = 'id, calendar_id, on_date, all_day, start_min, end_min, title, source_url, sub_cal, color, span_id, span_start, span_end, span_label';

/** The owner's own imported blocks (titles included) for the calendar grid —
 *  busy calendars AND shown-only ones (a partner's shared calendar, holidays). */
export async function loadMyExternalBusy(me: string, from: string, to: string): Promise<ExternalBusyRow[]> {
  const [busy, show] = await Promise.all([
    supabase.from('external_busy').select(EXT_COLS).eq('profile_id', me).gte('on_date', from).lte('on_date', to),
    supabase.from('external_show').select(EXT_COLS).eq('profile_id', me).gte('on_date', from).lte('on_date', to),
  ]);
  if (busy.error) console.warn('loadMyExternalBusy:', busy.error.message);
  return [
    ...((busy.data as ExternalBusyRow[] | null) ?? []),
    ...((show.data as ExternalBusyRow[] | null) ?? []).map((r) => ({ ...r, showOnly: true })),
  ];
}

/** Every calendar on a connected Google account, with its two switches. */
export type SubCalSetting = { name: string; color: string | null; primary: boolean; include: boolean; busy: boolean };
export async function saveSubCalSettings(calendarId: string, subs: Record<string, SubCalSetting>): Promise<void> {
  const { error } = await supabase.from('external_calendars').update({ sub_settings: subs }).eq('id', calendarId);
  if (error) throw error;
}

// ─── Pinned calendar overlays (cross-device; founder 2026-07-17) ─────────────
// The pin is a bookmark, not a permission: what an overlay renders is always
// resolved per-viewer by free_busy()/calendar_shares.

export interface CalendarPin {
  id: string;
  target_kind: 'profile' | 'space';
  target_id: string;
  name: string;
}

/** null = the pins table isn't reachable (e.g. migration not run yet) —
 *  callers keep device-local behavior rather than clobbering anything. */
export async function listCalendarPins(me: string): Promise<CalendarPin[] | null> {
  const { data, error } = await supabase
    .from('calendar_pins')
    .select('id, target_kind, target_id, name')
    .eq('profile_id', me)
    .order('created_at');
  if (error) { console.warn('listCalendarPins:', error.message); return null; }
  return (data as CalendarPin[] | null) ?? [];
}

export async function addCalendarPin(
  me: string, kind: 'profile' | 'space', targetId: string, name: string,
): Promise<void> {
  const { error } = await supabase.from('calendar_pins')
    .upsert(
      { profile_id: me, target_kind: kind, target_id: targetId, name },
      { onConflict: 'profile_id,target_kind,target_id' },
    );
  if (error) console.warn('addCalendarPin:', error.message); // session-only until the table exists
}

export async function removeCalendarPin(
  me: string, kind: 'profile' | 'space', targetId: string,
): Promise<void> {
  const { error } = await supabase.from('calendar_pins').delete()
    .eq('profile_id', me).eq('target_kind', kind).eq('target_id', targetId);
  if (error) console.warn('removeCalendarPin:', error.message);
}

// ── Your Lichen calendar, in Google (founder 2026-11-02) ────────────────────
// The OUTBOUND half of calendar sync: a private ICS feed Google/Apple/Outlook
// subscribe to by URL (the calendar-feed edge fn; the token IS the
// authorization, so the UI says keep it private and Rotate kills old links).

/** The member's existing feed token, or null — never mints. */
export async function loadMyCalendarFeedToken(): Promise<string | null> {
  const { data, error } = await supabase.from('calendar_feeds').select('token').maybeSingle();
  if (error) { console.warn('loadMyCalendarFeedToken:', error.message); return null; }
  return (data as { token: string } | null)?.token ?? null;
}

/** Mint-or-read the feed token; rotate replaces it (old links stop working). */
export async function mintCalendarFeedToken(rotate = false): Promise<string> {
  const { data, error } = await supabase.rpc('my_calendar_feed', { p_rotate: rotate });
  if (error) throw error;
  return data as string;
}

export function calendarFeedUrl(token: string): string {
  return `https://mjqnaevertyzgjlpwynr.supabase.co/functions/v1/calendar-feed?t=${token}`;
}

/** The member's own calendar zone (profiles.timezone, stamped from their
 *  device); null when unknown — callers fall back to the browser's. */
export async function myTimezone(): Promise<string | null> {
  const { data } = await supabase.rpc('my_timezone');
  return (data as string | null) ?? null;
}

/** The event's own Zoom room, for its hosts and attendees (RLS-gated). */
export async function loadEventMeetingUrl(eventId: string): Promise<string | null> {
  const { data } = await supabase.from('event_meetings').select('join_url').eq('event_id', eventId).maybeSingle();
  return (data as { join_url: string } | null)?.join_url ?? null;
}

/** DRAFT EVENTS HOLD YOUR TIME (founder 2026-11-09: "Drafts should show up
 *  on cal as well and block your time, if they've chosen the time and want
 *  it added to cal, which should be the default on"). One events row per
 *  post_drafts row (draft_id, ON DELETE CASCADE — posting or deleting the
 *  draft removes the hold by itself). No attendees, no post: only its owner
 *  reads it, others see at most busy (free_busy caps drafts). Pass null to
 *  release the hold. */
export async function syncDraftHold(
  me: string, draftId: string,
  hold: { title: string; startDate: string; endDate: string; allDay: boolean; startMin?: number; endMin?: number; timezone?: string | null; location: string; shareLevel: 'busy' | 'hidden' | null; zoomUnique?: boolean } | null,
): Promise<void> {
  const { data: cur } = await supabase.from('events').select('id').eq('draft_id', draftId).maybeSingle();
  const curId = (cur as { id: string } | null)?.id ?? null;
  if (!hold) {
    if (curId) await supabase.from('events').delete().eq('id', curId);
    return;
  }
  const row = {
    title: hold.title, description: '', location: hold.location,
    start_date: hold.startDate, end_date: hold.endDate, all_day: hold.allDay,
    start_min: hold.allDay ? null : hold.startMin ?? null,
    end_min: hold.allDay ? null : hold.endMin ?? null,
    share_level: hold.shareLevel,
    // The draft holds its own Zoom room (minted by the standing poke; deleted
    // in Zoom when the draft — and so this hold — goes).
    zoom_unique: !!hold.zoomUnique,
    ...(hold.timezone ? { timezone: hold.timezone } : {}),
  };
  if (curId) {
    const { error } = await supabase.from('events').update(row).eq('id', curId);
    if (error) throw error;
  } else {
    const { error } = await supabase.from('events').insert({
      ...row, creator_id: me, owner_profile_id: me, is_draft: true, draft_id: draftId,
    });
    if (error) throw error;
  }
}

/** The Zoom room a draft event's hold already carries (null until minted). */
export async function loadDraftMeetingUrl(draftId: string): Promise<string | null> {
  const { data: ev } = await supabase.from('events').select('id').eq('draft_id', draftId).maybeSingle();
  const id = (ev as { id: string } | null)?.id;
  if (!id) return null;
  const { data } = await supabase.from('event_meetings').select('join_url').eq('event_id', id).maybeSingle();
  return (data as { join_url: string } | null)?.join_url ?? null;
}

/** On Post: move the draft's Zoom room onto the live event, then switch the
 *  event's zoom on — the reconcile finds the room and only re-times it (no
 *  room existed? switching on mints one, the standing path). */
export async function carryDraftZoom(draftId: string, eventId: string): Promise<void> {
  await supabase.rpc('adopt_draft_meeting', { p_draft: draftId, p_event: eventId });
  const { error } = await supabase.from('events').update({ zoom_unique: true }).eq('id', eventId);
  if (error) throw error;
}

/** Who the event's shareable link lets in (host/co-host only). */
export async function setEventLinkAccess(eventId: string, access: 'anyone' | 'invited' | 'invited_only' | 'members' | 'circles', spaces?: string[]): Promise<void> {
  const { error } = await supabase.rpc('set_event_link_access', { p_event: eventId, p_access: access, p_spaces: access === 'circles' ? spaces ?? [] : null });
  if (error) throw error;
}

// ── SEND TO THEIR CALENDAR (2026-11-13) ─────────────────────────────────
// Real calendar invitations (iTIP .ics by email) via send-calendar-invite.
// A member's email is resolved server-side and never comes back here.

export interface CalendarSend { profile_id: string | null; email: string | null; sent_at: string }

/** Who already got a calendar invitation for this event (host-only view;
 *  member rows carry profile_id, never their email). */
export async function loadCalendarSends(eventId: string): Promise<CalendarSend[]> {
  const { data } = await supabase.from('event_calendar_send_list')
    .select('profile_id, email, sent_at').eq('event_id', eventId);
  return (data as CalendarSend[] | null) ?? [];
}

async function calInvite(body: Record<string, unknown>): Promise<{ sent: number; failed?: string[] }> {
  const { data, error } = await supabase.functions.invoke('send-calendar-invite', { body });
  if (error) throw error;
  const err = (data as { error?: string } | null)?.error;
  if (err) throw new Error(err);
  return data as { sent: number; failed?: string[] };
}

/** Email invited members and/or outside addresses a calendar invitation. */
export function sendCalendarInvites(eventId: string, members: string[], emails: string[]) {
  return calInvite({ event_id: eventId, mode: 'send', members, emails });
}
/** The event changed — everyone who got one gets the update. */
export function updateCalendarInvites(eventId: string) {
  return calInvite({ event_id: eventId, mode: 'update' });
}
/** The event is going away — call BEFORE deleting so calendars drop it. */
export async function cancelCalendarInvites(eventId: string): Promise<void> {
  try {
    const sent = await loadCalendarSends(eventId);
    if (sent.length) await calInvite({ event_id: eventId, mode: 'cancel' });
  } catch (e) { console.warn('cancelCalendarInvites:', (e as Error).message); }
}

/** Your calendar drafts (events saved as is_draft without a Compose draft) —
 *  what the new-event screen offers to continue. */
export async function listCalendarDrafts(me: string): Promise<{ id: string; title: string; start_date: string; created_at: string }[]> {
  const { data } = await supabase.from('events').select('id, title, start_date, created_at')
    .eq('creator_id', me).eq('is_draft', true).is('draft_id', null)
    .order('created_at', { ascending: false }).limit(6);
  return (data as { id: string; title: string; start_date: string; created_at: string }[] | null) ?? [];
}

// ── SHARE YOUR LICHEN CALENDAR WITH SOMEONE (founder 2026-11-15) ──────────
// Each person gets their OWN feed link (calendar_feed_shares), so one can be
// stopped without touching anyone else's; detail 'details' | 'busy'.
export type FeedShare = {
  id: string; token: string; recipient_profile_id: string | null; recipient_name: string;
  recipient_email: string | null; recipient_phone: string | null; detail: 'details' | 'busy';
  channel: 'chat' | 'text' | 'email' | 'copy' | null; sent_at: string | null; created_at: string;
};
const SHARE_COLS = 'id,token,recipient_profile_id,recipient_name,recipient_email,recipient_phone,detail,channel,sent_at,created_at';

export async function listFeedShares(): Promise<FeedShare[]> {
  const { data } = await supabase.from('calendar_feed_shares').select(SHARE_COLS).is('revoked_at', null).order('created_at', { ascending: false });
  return (data as FeedShare[] | null) ?? [];
}
export async function loadFeedShare(id: string): Promise<(FeedShare & { revoked_at: string | null }) | null> {
  const { data } = await supabase.from('calendar_feed_shares').select(SHARE_COLS + ',revoked_at').eq('id', id).maybeSingle();
  return (data as (FeedShare & { revoked_at: string | null }) | null) ?? null;
}
export async function createFeedShare(s: { recipientProfileId?: string | null; name: string; email?: string | null; phone?: string | null; detail?: 'details' | 'busy' }): Promise<FeedShare> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Sign in first');
  const { data, error } = await supabase.from('calendar_feed_shares').insert({
    owner_id: user.id, recipient_profile_id: s.recipientProfileId ?? null, recipient_name: s.name.trim().slice(0, 120),
    recipient_email: s.email?.trim().toLowerCase() || null, recipient_phone: s.phone?.trim() || null, detail: s.detail ?? 'details',
  }).select(SHARE_COLS).single();
  if (error) throw error;
  return data as FeedShare;
}
export async function setFeedShareDetail(id: string, detail: 'details' | 'busy'): Promise<void> {
  const { error } = await supabase.from('calendar_feed_shares').update({ detail }).eq('id', id);
  if (error) throw error;
}
export async function revokeFeedShare(id: string): Promise<void> {
  const { error } = await supabase.from('calendar_feed_shares').update({ revoked_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}
export async function markFeedShareSent(id: string, channel: 'chat' | 'text' | 'copy'): Promise<void> {
  await supabase.from('calendar_feed_shares').update({ channel, sent_at: new Date().toISOString() }).eq('id', id);
}
/** Lichen chat: the member's own DM, in their own words. */
export async function sendFeedShareChat(share: FeedShare, text: string): Promise<string> {
  if (!share.recipient_profile_id) throw new Error('They aren\'t on Lichen — send it by text or email instead.');
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Sign in first');
  const { ensureDirectChat } = await import('./chatApi');
  const chatId = await ensureDirectChat(share.recipient_profile_id);
  const { data: me } = await supabase.from('profiles').select('first_name,full_name').eq('id', user.id).maybeSingle();
  const first = ((me as { first_name?: string | null; full_name?: string | null } | null)?.first_name
    || ((me as { full_name?: string | null } | null)?.full_name ?? '').split(' ')[0] || '').trim() || undefined;
  const { error } = await supabase.from('chat_messages').insert({ chat_id: chatId, sender_id: user.id, body: text,
    attachments: [{ type: 'calfeed', url: calendarFeedUrl(share.token), name: first }] });
  if (error) throw error;
  await markFeedShareSent(share.id, 'chat');
  return chatId;
}
/** «FIRST»'S BRAIN SENDS IT (founder 2026-11-15): the brain-errand fn posts
 *  the link + instructions into your DM as YOUR BRAIN (via_brain), then keeps
 *  helping them set it up and bells you if they need you. Returns the chat id. */
export async function sendFeedShareByBrain(shareId: string, text?: string): Promise<{ chatId: string; custom: boolean; already: boolean }> {
  const { data, error } = await supabase.functions.invoke('brain-errand', { body: { mode: 'send', share_id: shareId, text: text ?? '' } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const msg = ctx ? ((await ctx.json().catch(() => null)) as { error?: string } | null)?.error : null;
    throw new Error(msg || 'Your AI Partner couldn\'t send it — try again.');
  }
  const d = data as { error?: string; chat_id?: string; custom?: boolean; already?: boolean } | null;
  if (d?.error) throw new Error(d.error);
  return { chatId: d?.chat_id ?? '', custom: !!d?.custom, already: !!d?.already };
}
/** Does the live brain-errand take an EDITED message? An older deploy answers
 *  "Unknown mode" — then the card shows the Brain's message read-only rather
 *  than letting an edit be silently ignored. */
let brainEditCache: Promise<boolean> | null = null;
export function brainCanEdit(): Promise<boolean> {
  if (!brainEditCache) {
    brainEditCache = supabase.functions.invoke('brain-errand', { body: { mode: 'caps' } })
      .then(({ data, error }) => !error && !!(data as { edit?: boolean } | null)?.edit)
      .catch(() => false);
  }
  return brainEditCache;
}
/** Email: the server reads the address and link off the row. */
export async function sendFeedShareEmail(shareId: string, note?: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('share-calendar', { body: { share_id: shareId, note: note ?? '' } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const msg = ctx ? ((await ctx.json().catch(() => null)) as { error?: string } | null)?.error : null;
    throw new Error(msg || 'The email didn\'t go out — try again.');
  }
  if ((data as { error?: string } | null)?.error) throw new Error((data as { error: string }).error);
}
/** Text: opens the member's OWN Messages (no SMS provider, by doctrine). */
export function feedShareSmsHref(phone: string, text: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  return `sms:${digits}?&body=${encodeURIComponent(text)}`;
}

/** The latest Brain errand for a share — what the card shows after "Let my
 *  Brain send it" (and on any later visit): sent, waiting, needs you, all set. */
export type ShareErrand = { status: 'open' | 'flagged' | 'done' | 'closed'; created_at: string; chat_id: string; last_note: string | null };
export async function loadShareErrand(shareId: string): Promise<ShareErrand | null> {
  const { data } = await supabase.from('brain_errands').select('status,created_at,chat_id,last_note')
    .eq('share_id', shareId).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return (data as ShareErrand | null) ?? null;
}
