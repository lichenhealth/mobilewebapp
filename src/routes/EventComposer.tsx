import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import DateRangeCalendar, { DateRange } from '../components/DateRangeCalendar';
import RecurrenceSelect from '../components/RecurrenceSelect';
import TimeField from '../components/TimeField';
import TimeInput from '../components/TimeInput';
import { useAuth } from '../auth/AuthProvider';
import { useActing } from '../acting/ActingProvider';
import { supabase } from '../lib/supabase';
import { colorFor, monogramFor } from '../lib/chatApi';
import { todayISO, formatDateShort, addDays } from '../lib/conciergeApi';
import { Recurrence, recurrenceLabel, occursOn } from '../lib/recurrence';
import { createEvent, updateEvent, loadEvent, listCalendarDrafts, minToLabel, freeBusy, FreeBusyRow, sendCalendarInvites, updateCalendarInvites, loadCalendarSends, setEventLinkAccess, type CalendarSend } from '../lib/calendarApi';
import LocationField from '../components/LocationField';
import type { GeoPoint } from '../lib/geoApi';
import { LinkifiedText } from '../components/CarePostCard';
import { parseFlex, defaultWindow } from '../lib/flexParse';
import { createReminder, getReminder, updateReminder, deleteReminder, loadReminderRecipients, type Recipient } from '../lib/remindersApi';
import { SmartLocation } from './Calendar';
import { classifyCareContact } from '../lib/careTeamApi';
import { listGuestLists, createGuestList, updateGuestList, type GuestList, type ListEntry } from '../lib/guestListsApi';
import EventLinkPanel, { LINK_TIERS, type LinkTier } from '../components/EventLinkPanel';
import ContactPicker from '../components/ContactPicker';
import './Concierge.css';
import './Calendar.css';

interface SpaceOpt { id: string; name: string }
interface MemberOpt { id: string; full_name: string | null }

type DraftState = {
  invitees?: MemberOpt[]; offGuests?: ListEntry[]; sendCal?: boolean; linkOn?: boolean; linkTier?: LinkTier;
};

/** Compose a calendar event: title, which calendar, when (date/times/recurrence),
 *  invitees, location + notes. With an :eventId param it edits in place. */
export default function EventComposer() {
  const { user } = useAuth();
  const me = user?.id ?? '';
  const { eventId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Back to the day you were editing, not to today (founder 2026-08-16).
  // `range.start` is the event's own date, so this works for a save, a
  // cancel and a delete alike.
  const back = () => navigate(`/calendar?d=${range.start}`);

  // Events vs Reminders (Gabe, 2026-07-18): an event is a social object; a
  // reminder is a private nudge — no guests, no busy weight.
  const reminderId = params.get('reminder');   // edit an existing reminder
  const [kind, setKind] = useState<'event' | 'reminder'>(
    params.get('kind') === 'reminder' || reminderId ? 'reminder' : 'event');
  const [remHasTime, setRemHasTime] = useState(false);
  const [remAtMin, setRemAtMin] = useState(9 * 60);
  const [remLead, setRemLead] = useState(0);   // default: alert exactly at the set time
  // ONE JOB, SHARED by default (founder 2026-08-14): whoever ticks it closes
  // it for everyone. 'each' is the other real shape — "everyone submit your
  // hours" — and only matters once someone else is on the task.
  const [doneEach, setDoneEach] = useState(false);
  // Shared nudge: recipients (people/orgs/groups) who also get this reminder.
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [recQ, setRecQ] = useState('');
  const [recHits, setRecHits] = useState<Recipient[]>([]);

  const [title, setTitle] = useState('');
  const [calendar, setCalendar] = useState('me');            // 'me' | space id
  const [spaces, setSpaces] = useState<SpaceOpt[]>([]);
  const [range, setRange] = useState<DateRange>({ start: todayISO(), end: todayISO() });
  const [allDay, setAllDay] = useState(false);
  const [startMin, setStartMin] = useState(9 * 60);
  const [endMin, setEndMin] = useState(10 * 60);
  const [recurrence, setRecurrence] = useState<Recurrence | null>(null);
  const [members, setMembers] = useState<MemberOpt[]>([]);
  const [query, setQuery] = useState('');
  // GUEST LISTS ride the calendar invite too (founder 2026-11-13: "invite
  // guest lists (e.g. Family…) … so the on platform/off platform ease that
  // we're trying to build is everywhere"). Members on a list take seats;
  // anyone off Lichen on it carries into a formal event's guest list.
  const [guestLists, setGuestLists] = useState<GuestList[]>([]);
  const [offGuests, setOffGuests] = useState<ListEntry[]>([]);
  // PICK FROM YOUR CONTACTS (founder 2026-11-16) — members take a calendar
  // seat; emails/phones join the off-Lichen guests (Send to their calendars
  // carries the emails).
  const [picking, setPicking] = useState(false);
  useEffect(() => { if (me) void listGuestLists(me).then(setGuestLists).catch(() => {}); }, [me]);
  // SEND TO THEIR CALENDAR (founder 2026-11-13): a real calendar invitation
  // by email — members (address resolved server-side, never shown here) and
  // outside email addresses alike. Edits re-send as updates.
  const [sendCal, setSendCal] = useState(false);
  const [calSends, setCalSends] = useState<CalendarSend[]>([]);
  useEffect(() => { if (eventId) void loadCalendarSends(eventId).then((r) => { setCalSends(r); if (r.length) setSendCal(true); }); }, [eventId]);
  // THE INVITE LINK on a new event: chosen here, minted right after save.
  useEffect(() => {
    if (!eventId || params.get('link') !== '1') return;
    const t = window.setTimeout(() => document.querySelector('.evlink')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 900);
    return () => window.clearTimeout(t);
  }, [eventId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [linkOn, setLinkOn] = useState(false);
  const [linkTier, setLinkTier] = useState<LinkTier>('invited');
  const offEmails = offGuests.filter((g): g is Extract<ListEntry, { kind: 'email' }> => g.kind === 'email');
  const offPhones = offGuests.filter((g) => g.kind === 'phone');
  const addOffGuest = (g: ListEntry) => setOffGuests((cur) =>
    cur.some((c) => c.kind === g.kind && 'value' in c && 'value' in g && c.value === g.value) ? cur : [...cur, g]);
  const [invitees, setInvitees] = useState<MemberOpt[]>([]);
  const [location, setLocation] = useState('');
  // Coordinates from a picked LocationField suggestion (null = text-only).
  const [locGeo, setLocGeo] = useState<GeoPoint | null>(null);
  const [description, setDescription] = useState('');
  // Who sees it on your calendar (2026-11-09) — the same cap Events carry.
  const [shareLevel, setShareLevel] = useState<'' | 'busy' | 'hidden'>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // ── CALENDAR-EVENT DRAFTS (founder 2026-11-14: "when i click to another tab
  // and go back to the cal invite compose, the changes seem to be lost… i want
  // there to be draft cal events somewhere if you leave, navigate out or click
  // out of a cal compose. if you click out, it should ask you to save draft or
  // discard"). A new event autosaves as an events row with is_draft=true —
  // it shows DASHED on the calendar ("Draft · …") and re-opens here. People
  // and invitations wait in draft_state, unsent, until Save publishes it.
  const draftRef = useRef<string | null>(null);
  const [loadedDraft, setLoadedDraft] = useState(false);
  const liveId = eventId && !loadedDraft ? eventId : null;
  const savingRef = useRef(false);
  const loadedOnce = useRef(!eventId);
  const lastSavedSig = useRef<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [myDrafts, setMyDrafts] = useState<{ id: string; title: string; start_date: string }[]>([]);
  useEffect(() => { if (me && !eventId) void listCalendarDrafts(me).then(setMyDrafts); }, [me, eventId]);

  const anchor = range.start ?? todayISO();

  // ── Availability (founder sketch 2026-07-18): three date shapes. ──────────
  //    one   — a fixed day; check the chosen time, suggest same-day slots
  //    multi — a fixed stretch (retreat); show per-person conflicts, suggest
  //            other same-length stretches with fewer conflicts
  //    flex  — "we know how long, not when"; search the next 8 weeks
  //    All of it reads free_busy: only what each member shares with you.
  type DateMode = 'one' | 'multi' | 'flex';
  const [dateMode, setDateMode] = useState<DateMode>('one');
  const [flexDays, setFlexDays] = useState(3);
  // Flexible mode's sentence box: "a 3 day retreat between july 1 and
  // august 31 with Gabe and the WAG group" → length, window, invitees.
  const [flexQ, setFlexQ] = useState('');
  const [flexWindow, setFlexWindow] = useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  const [flexChips, setFlexChips] = useState<string[]>([]);
  const [spaceNotes, setSpaceNotes] = useState<string[]>([]);
  const expandedSpaces = useRef(new Set<string>());
  const spanLen = useMemo(() => {
    if (!range.start || !range.end || range.end === range.start) return 1;
    let n = 1; let d = range.start;
    while (d < range.end && n < 60) { d = addDays(d, 1); n += 1; }
    return n;
  }, [range.start, range.end]);

  // A circle's members join the invite list (capped — a huge community
  // belongs in a formal event's audience, not 200 calendar seats).
  async function expandSpace(sid: string) {
    if (expandedSpaces.current.has(sid)) return;
    expandedSpaces.current.add(sid);
    const name = spaces.find((s) => s.id === sid)?.name ?? 'that group';
    const { data } = await supabase.from('space_members')
      .select('profiles(id, full_name)').eq('space_id', sid).limit(26);
    const folks = ((data as unknown as { profiles: MemberOpt | null }[] | null) ?? [])
      .map((r) => r.profiles).filter((x): x is MemberOpt => !!x && x.id !== me);
    if (folks.length > 25) {
      setSpaceNotes((n) => [...n, `${name}: too big to seat one by one — make it a formal event to invite the whole circle`]);
    } else if (folks.length === 0) {
      setSpaceNotes((n) => [...n, `${name}: no other members yet`]);
    } else {
      setInvitees((cur) => {
        const add = folks.filter((f) => !cur.some((i) => i.id === f.id));
        return add.length > 0 ? [...cur, ...add] : cur;
      });
      setSpaceNotes((n) => [...n, `${name} · ${folks.length} member${folks.length > 1 ? 's' : ''} added`]);
    }
  }

  // The sentence, applied: length + window + invitees (groups expand to
  // their members, capped so a huge community doesn't flood the invite list).
  useEffect(() => {
    if (dateMode !== 'flex') return;
    const t = window.setTimeout(async () => {
      const p = parseFlex(
        flexQ,
        members.map((m) => ({ id: m.id, name: m.full_name ?? '' })),
        spaces.map((s) => ({ id: s.id, name: s.name })),
      );
      if (p.days) setFlexDays(p.days);
      setFlexWindow({ from: p.from, to: p.to });
      setFlexChips(p.chips);
      if (p.memberIds.length > 0) {
        setInvitees((cur) => {
          const add = p.memberIds.filter((id) => !cur.some((i) => i.id === id))
            .map((id) => members.find((m) => m.id === id)).filter((m): m is MemberOpt => !!m);
          return add.length > 0 ? [...cur, ...add] : cur;
        });
      }
      for (const sid of p.spaceIds) await expandSpace(sid);
    }, 500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flexQ, dateMode, members, spaces]);

  const [fb, setFb] = useState<FreeBusyRow[]>([]);
  const [fbLoading, setFbLoading] = useState(false);
  const singleTimedDay = dateMode === 'one' && !allDay && (!range.end || range.end === range.start);
  const inviteeKey = invitees.map((i) => i.id).sort().join(',');
  // The stretch the multi/flex search sweeps (flex honors the sentence
  // window; everything else looks 8 weeks out via defaultWindow()).
  const search = useMemo(() => {
    const dflt = defaultWindow();
    if (dateMode !== 'flex' || !flexWindow.from || !flexWindow.to) return dflt;
    const today = todayISO();
    const from = flexWindow.from > today ? flexWindow.from : dflt.from;
    let to = flexWindow.to;
    if (to > addDays(from, 120)) to = addDays(from, 120);  // sanity cap
    return to > from ? { from, to } : dflt;
  }, [dateMode, flexWindow.from, flexWindow.to]);
  useEffect(() => {
    if (!me || invitees.length === 0) { setFb([]); return; }
    if (dateMode === 'one' && !singleTimedDay) { setFb([]); return; }
    let live = true;
    setFbLoading(true);
    const from = dateMode === 'one' ? anchor : search.from;
    const to = dateMode === 'one' ? anchor : search.to;
    const t = window.setTimeout(async () => {
      const rows = await freeBusy([me, ...invitees.map((i) => i.id)], from, to);
      if (live) { setFb(rows); setFbLoading(false); }
    }, 300);
    return () => { live = false; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, anchor, inviteeKey, singleTimedDay, dateMode, search.from, search.to]);

  const people = useMemo(() => [me, ...invitees.map((i) => i.id)], [me, inviteeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const busyAt = (pid: string, iso: string, s: number, e: number) => fb.some((r) =>
    r.profile_id === pid && occursOn(r, iso)
    && (r.all_day || ((r.start_min ?? 0) < e && (r.end_min ?? 1440) > s)));
  const busyOnDay = (pid: string, iso: string) => fb.some((r) => r.profile_id === pid && occursOn(r, iso));
  /** Days within a stretch on which this person has anything at all. */
  const conflictDays = (pid: string, startISO: string, len: number): string[] => {
    const out: string[] = [];
    for (let i = 0, d = startISO; i < len; i += 1, d = addDays(d, 1)) {
      if (busyOnDay(pid, d)) out.push(d);
    }
    return out;
  };

  // ONE DAY: slots where everyone looks free — same day, event's length.
  const daySlots = useMemo(() => {
    if (!singleTimedDay || invitees.length === 0 || fb.length === 0) return [];
    const dur = Math.max(30, endMin - startMin);
    const now = new Date();
    const minStart = anchor === todayISO()
      ? Math.ceil((now.getHours() * 60 + now.getMinutes() + 15) / 30) * 30 : 0;
    const out: number[] = [];
    for (let t = Math.max(7 * 60, minStart); t + dur <= 21 * 60 && out.length < 6; t += 30) {
      if (t === startMin) continue;
      if (!people.some((p) => busyAt(p, anchor, t, t + dur))) out.push(t);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fb, anchor, startMin, endMin, inviteeKey, singleTimedDay]);

  // SEVERAL DAYS / FLEXIBLE: same-length stretches ranked by total conflict
  // person-days (0 = everyone clear all days). Real calendars are busy, so
  // near-misses show with their count instead of vanishing.
  const windowHits = useMemo(() => {
    if (dateMode === 'one' || invitees.length === 0 || fb.length === 0) return [];
    const len = dateMode === 'flex' ? flexDays : spanLen;
    const scored: { start: string; score: number }[] = [];
    const lastStart = addDays(search.to, 1 - len);
    for (let d = search.from, i = 0; d <= lastStart && i < 130; i += 1, d = addDays(d, 1)) {
      if (dateMode === 'multi' && d === range.start) continue;
      let score = 0;
      for (const p of people) score += conflictDays(p, d, len).length;
      scored.push({ start: d, score });
    }
    scored.sort((a, b) => a.score - b.score || (a.start < b.start ? -1 : 1));
    return scored.slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fb, dateMode, flexDays, spanLen, inviteeKey, range.start, search.from, search.to]);

  useEffect(() => {
    if (!me) return;
    (async () => {
      const [spRes, memRes] = await Promise.all([
        supabase.from('space_members').select('spaces(id, name)').eq('profile_id', me),
        supabase.from('profiles').select('id, full_name').neq('id', me).order('full_name').limit(500),
      ]);
      const sp = ((spRes.data as unknown as { spaces: SpaceOpt | null }[] | null) ?? [])
        .map((r) => r.spaces).filter((s): s is SpaceOpt => !!s);
      setSpaces(sp);
      const mem = (memRes.data as MemberOpt[] | null) ?? [];
      setMembers(mem);
      // Hydrate names of any query-prefilled invitees now that we know members.
      setInvitees((cur) => cur.map((i) => i.full_name ? i : (mem.find((m) => m.id === i.id) ?? i)));
    })();
  }, [me, eventId]);

  // Prefill from a slot click/drag or find-a-time link (?date&start&end&space&inv).
  // Synchronous on mount — must never wait on (or be skipped by) network calls.
  const { actor, ready: actingReady } = useActing();
  useEffect(() => {
    if (eventId) return;
    // ⚠ Wait for the hat: defaulting the calendar before the persisted actor
    // restores would pick the person's calendar under a space steward.
    if (!actingReady) return;
    const qSpace = params.get('space'), qDate = params.get('date'), qStart = params.get('start'), qEnd = params.get('end'), qInv = params.get('inv');
    // A to-do typed in the To-Do view carries its words here when you ask
    // for a time or people (founder 2026-08-14: the quick-add box gave no
    // way in).
    const qTitle = params.get('title');
    if (qTitle) setTitle(qTitle);
    // Explicit link target wins; otherwise default to whoever you're acting as.
    if (qSpace) setCalendar(qSpace);
    else if (actor.type === 'space') setCalendar(actor.id);
    if (qDate) setRange({ start: qDate, end: qDate });
    if (qStart) {
      const s = Number(qStart);
      if (Number.isFinite(s)) {
        setStartMin(s); setEndMin(Math.min(s + 60, 1440));
        // A reminder made by tapping a time slot inherits that time.
        setRemAtMin(s); setRemHasTime(true);
      }
    }
    if (qEnd) {
      const en = Number(qEnd);
      if (Number.isFinite(en) && en > 0) setEndMin(Math.min(en, 1440));
    }
    if (qInv) {
      const ids = [...new Set(qInv.split(',').filter(Boolean))];
      setInvitees((cur) => {
        const have = new Set(cur.map((i) => i.id));
        return [...cur, ...ids.filter((id) => !have.has(id)).map((id) => ({ id, full_name: null }))];
      });
    }
  }, [eventId, params, actor, actingReady]);

  // Edit mode: prefill from the existing event.
  useEffect(() => {
    if (!eventId) return;
    (async () => {
      const ev = await loadEvent(eventId);
      if (!ev) { setError('Event not found.'); return; }
      setTitle(ev.title);
      setCalendar(ev.owner_space_id ?? 'me');
      setRange({ start: ev.start_date, end: ev.end_date });
      setAllDay(ev.all_day);
      if (ev.start_min != null) setStartMin(ev.start_min);
      if (ev.end_min != null) setEndMin(ev.end_min);
      setRecurrence(ev.recurrence);
      setLocation(ev.location);
      setLocGeo(ev.lat != null && ev.lng != null ? { lat: ev.lat, lng: ev.lng } : null);
      setDescription(ev.description);
      setShareLevel(ev.share_level ?? '');
      setInvitees((ev.attendees ?? []).map((a) => ({ id: a.profile_id, full_name: a.profile?.full_name ?? null })));
      if (ev.is_draft && !ev.draft_id) {
        // A CALENDAR DRAFT: its unsent people + choices wait in draft_state.
        const ds = (ev.draft_state ?? {}) as DraftState;
        setInvitees(ds.invitees ?? []);
        setOffGuests(ds.offGuests ?? []);
        setSendCal(!!ds.sendCal);
        setLinkOn(!!ds.linkOn);
        if (ds.linkTier) setLinkTier(ds.linkTier);
        draftRef.current = ev.id;
        setLoadedDraft(true);
      }
      lastSavedSig.current = null;
      loadedOnce.current = true;
    })();
  }, [eventId]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return members
      .filter((m) => !invitees.some((i) => i.id === m.id))
      .filter((m) => (m.full_name ?? '').toLowerCase().includes(q))
      .slice(0, 6);
  }, [query, members, invitees]);

  // WHAT YOU ALREADY KNOW ABOUT THEM (founder 2026-11-13: "when you type in
  // Gabe, it shows his lichen profile but also his outside email and phone,
  // if those are known… on any directories/lists you've saved"): emails and
  // phones from the host's OWN guest lists — never a member's private profile
  // contact — offered beside the member, or alone for people off Lichen.
  const listContacts = useMemo(() => {
    const out: { entry: Exclude<ListEntry, { kind: 'member' }>; list: string }[] = [];
    for (const gl of guestLists) for (const e of gl.entries) {
      if (e.kind === 'member') continue;
      if (!out.some((o) => o.entry.kind === e.kind && o.entry.value === e.value)) out.push({ entry: e, list: gl.name });
    }
    return out;
  }, [guestLists]);
  const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');
  const contactsFor = (name: string | null) => {
    const n = norm(name ?? '');
    if (!n) return [];
    const first = n.split(' ')[0];
    // Full name, or a one-word entry that is their first name ("Gabe").
    return listContacts.filter((c) => { const e = norm(c.entry.name); return e === n || (!e.includes(' ') && e === first); });
  };

  // HOW THEY SIGNED UP (founder 2026-11-13: "it should be how he signed up for
  // lichen"): every member has a signup email (and often a phone). The
  // invitation goes there server-side; the host sees it MASKED so the address
  // itself never crosses (member_contact_hints).
  const [hints, setHints] = useState<Record<string, { email: string | null; phone: string | null }>>({});
  useEffect(() => {
    if (kind !== 'event') return;
    const need = matches.map((m) => m.id).filter((id) => !(id in hints));
    if (!need.length) return;
    let live = true;
    void supabase.rpc('member_contact_hints', { p_ids: need }).then(({ data }) => {
      if (!live) return;
      const next: Record<string, { email: string | null; phone: string | null }> = {};
      for (const id of need) next[id] = { email: null, phone: null };
      for (const r of (data as { id: string; email_hint: string | null; phone_hint: string | null }[] | null) ?? [])
        next[r.id] = { email: r.email_hint, phone: r.phone_hint };
      setHints((h) => ({ ...h, ...next }));
    });
    return () => { live = false; };
  }, [matches, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // "+ Another email for Gabe": saved ONCE to the host's own "My contacts"
  // list under the member's name, so it shows under them from then on (and in
  // Drive → Contacts) — the host's own knowledge, never the member's profile.
  const [addFor, setAddFor] = useState<string | null>(null);
  const [addVal, setAddVal] = useState('');
  const [addMsg, setAddMsg] = useState('');
  async function saveContactFor(m: { id: string; full_name: string | null }) {
    const c = classifyCareContact(addVal);
    const nm = m.full_name ?? 'Member';
    if (c.kind !== 'email' && c.kind !== 'phone') { setAddMsg('That doesn’t read as an email or a phone number.'); return; }
    const entry: ListEntry = c.kind === 'email'
      ? { kind: 'email', value: c.email, name: nm }
      : { kind: 'phone', value: c.digits, sms: c.sms, name: nm };
    try {
      const mine = guestLists.find((g) => g.name.trim().toLowerCase() === 'my contacts');
      if (mine) {
        if (!mine.entries.some((e) => e.kind === entry.kind && 'value' in e && e.value === (entry as { value: string }).value))
          await updateGuestList(mine.id, { entries: [...mine.entries, entry] });
      } else if (me) await createGuestList(me, 'My contacts', [entry]);
      if (me) setGuestLists(await listGuestLists(me));
      setInvitees((cur) => cur.some((x) => x.id === m.id) ? cur : [...cur, m as never]);
      if (entry.kind === 'email') { addOffGuest(entry); setSendCal(true); }
      setAddFor(null); setAddVal(''); setAddMsg(''); setQuery('');
    } catch (e) { setAddMsg((e as Error).message || 'That didn’t save.'); }
  }
  const contactMatches = useMemo(() => {
    const q = norm(query);
    if (q.length < 2) return [];
    const memberNames = new Set(matches.map((m) => norm(m.full_name ?? '')));
    return listContacts.filter((c) => !memberNames.has(norm(c.entry.name))
      && (norm(c.entry.name).includes(q) || c.entry.value.toLowerCase().includes(q))
      && !offGuests.some((g) => g.kind === c.entry.kind && 'value' in g && g.value === c.entry.value)).slice(0, 5);
  }, [query, listContacts, matches, offGuests]); // eslint-disable-line react-hooks/exhaustive-deps

  // Your circles answer the same box (the Compose grammar).
  const circleMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return spaces.filter((sp) => sp.name.toLowerCase().includes(q)).slice(0, 4);
  }, [query, spaces]);
  // An email or phone typed here belongs to someone OFF Lichen — a calendar
  // seat can't hold them, a formal event's guest list can.
  const offLichen = useMemo(() => {
    const raw = query.trim();
    if (!raw) return null;
    const c = classifyCareContact(raw);
    const name = raw.replace(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '')
      .replace(/\+?[\d\s().-]{7,}/g, '').replace(/[<>,]/g, ' ').replace(/\s+/g, ' ').trim();
    if (c.kind === 'email') return { kind: 'email' as const, value: c.email, name: name || c.email.split('@')[0], label: c.email };
    if (c.kind === 'phone') return { kind: 'phone' as const, value: c.digits, sms: c.sms, name: name || c.digits, label: raw };
    const tail = /(\+?[\d\s().-]{7,})$/.exec(raw);
    const digits = tail ? tail[1].replace(/\D/g, '') : '';
    if (tail && digits.length >= 7 && digits.length <= 16) {
      return { kind: 'phone' as const, value: digits, sms: tail[1].replace(/[^\d+]/g, ''), name: name || digits, label: raw };
    }
    return null;
  }, [query]);

  // MAKE IT A FORMAL EVENT (founder 2026-11-06: "have cal events have this
  // option, too — with the CTA to create an invite and make this a formal
  // event … so the compose flows are unified, with Events having a fancier,
  // deeper set of info and a pretty invite"): everything typed here rides
  // into Compose's event flow — title, when, where, notes, and the people
  // (members as seats, an off-Lichen email/phone as a guest).
  function addGuestList(gl: GuestList) {
    const seats: MemberOpt[] = gl.entries.filter((e): e is Extract<ListEntry, { kind: 'member' }> => e.kind === 'member' && e.id !== me)
      .map((e) => ({ id: e.id, full_name: e.name } as MemberOpt));
    setInvitees((cur) => [...cur, ...seats.filter((m) => !cur.some((c) => c.id === m.id))]);
    const off = gl.entries.filter((e) => e.kind !== 'member');
    setOffGuests((cur) => [...cur, ...off.filter((e) => !cur.some((c) => c.kind === e.kind && 'value' in c && 'value' in e && c.value === e.value))]);
    for (const sid of gl.space_ids ?? []) void expandSpace(sid);
  }

  // A list is ON when everyone it names is already on this invite.
  const listOn = (gl: GuestList) => {
    const members = gl.entries.filter((e) => e.kind === 'member' && e.id !== me) as Extract<ListEntry, { kind: 'member' }>[];
    const off = gl.entries.filter((e) => e.kind !== 'member');
    if (!members.length && !off.length) return false;
    return members.every((m) => invitees.some((i) => i.id === m.id))
      && off.every((e) => offGuests.some((c) => c.kind === e.kind && 'value' in c && 'value' in e && c.value === e.value));
  };
  function removeGuestList(gl: GuestList) {
    const ids = new Set(gl.entries.filter((e) => e.kind === 'member').map((e) => (e as { id: string }).id));
    const vals = new Set(gl.entries.filter((e) => e.kind !== 'member').map((e) => (e as { value: string }).value));
    setInvitees((cur) => cur.filter((m) => !ids.has(m.id)));
    setOffGuests((cur) => cur.filter((c) => !('value' in c && vals.has(c.value))));
  }
  // GUEST LISTS AS A CHECKBOX DROP-DOWN (founder 2026-11-14: "lets have your
  // guest lists as a drop down with check boxes once you have more than one").
  const [glOpen, setGlOpen] = useState(false);

  function makeFormal(extra?: { kind: 'email'; value: string; name: string } | { kind: 'phone'; value: string; sms: string; name: string }) {
    const q = new URLSearchParams({ area: 'events' });
    if (title.trim()) q.set('title', title.trim());
    if (description.trim()) q.set('body', description.trim());
    if (location.trim()) q.set('where', location.trim());
    if (range.start) q.set('date', range.start);
    if (range.end && range.end !== range.start) q.set('end', range.end);
    if (allDay) q.set('allday', '1');
    else { q.set('start', String(startMin)); q.set('endmin', String(endMin)); }
    const inv: unknown[] = invitees.map((m) => ({ kind: 'member', id: m.id, name: m.full_name ?? 'Member' }));
    inv.push(...offGuests);
    if (extra) inv.push(extra);
    if (inv.length) q.set('invite', JSON.stringify(inv));
    if (calendar !== 'me') q.set('space', calendar);
    navigate(`/compose?${q.toString()}`);
  }

  async function save() {
    if (!me) return;
    if (!title.trim()) { setError('Give the event a title.'); return; }
    if (!range.start) { setError('Pick a day.'); return; }
    if (!allDay && endMin <= startMin && range.start === (range.end ?? range.start)) {
      setError('End time must be after the start.'); return;
    }
    setSaving(true); setError('');
    try {
      const input = {
        ownerProfileId: calendar === 'me' ? me : undefined,
        ownerSpaceId: calendar === 'me' ? undefined : calendar,
        title: title.trim(),
        description: description.trim(),
        location: location.trim(),
        lat: locGeo?.lat ?? null,
        lng: locGeo?.lng ?? null,
        startDate: range.start,
        endDate: range.end ?? range.start,
        allDay,
        startMin, endMin,
        recurrence,
        inviteeIds: invitees.map((i) => i.id),
        shareLevel: calendar === 'me' ? (shareLevel || null) : null,
      };
      savingRef.current = true;
      // An autosave still in flight would finish AFTER this save and leave its
      // draft behind beside the real event (founder 2026-11-15, "it saved the
      // event and also a draft"). Wait for it, so the draft is the one promoted.
      if (writingRef.current) { try { await writingRef.current; } catch { /* the save goes on */ } }
      let id = liveId ?? '';
      const publishing = kind === 'event' && !liveId && !!draftRef.current;
      if (liveId) await updateEvent(me, liveId, input);
      else if (publishing) {
        // The draft becomes the real event — only NOW are people seated and belled.
        id = draftRef.current!;
        const { error: pErr } = await supabase.from('events').update({ is_draft: false, draft_state: null }).eq('id', id);
        if (pErr) throw pErr;
        await updateEvent(me, id, input);
      } else id = await createEvent(me, input);
      draftRef.current = null;
      let note = '';
      if (kind === 'event' && sendCal) {
        try {
          if (liveId && calSends.length) await updateCalendarInvites(liveId);
          const already = new Set(calSends.map((c) => c.profile_id ?? c.email));
          const members = invitees.map((i) => i.id).filter((x) => !already.has(x));
          const emails = offEmails.map((g) => g.value.toLowerCase()).filter((x) => !already.has(x));
          if (members.length || emails.length) {
            const r = await sendCalendarInvites(id, members, emails);
            if (r.failed?.length) note = `Saved — but ${r.failed.length} calendar invitation${r.failed.length === 1 ? '' : 's'} didn’t send.`;
          }
        } catch (e) { note = `Saved — but the calendar invitations didn’t send: ${(e as Error).message}`; }
      }
      if (!liveId && linkOn && id) {
        try { await setEventLinkAccess(id, linkTier, []); } catch { /* the panel can set it */ }
        setSaving(false);
        navigate(`/calendar/edit/${id}?link=1`, { replace: true });
        return;
      }
      if (note) { setError(note); setSaving(false); return; }
      back();
    } catch (e) {
      // Supabase errors are plain objects, not Error instances — read .message either way.
      const msg = (e as { message?: string } | null)?.message;
      setError(msg || 'Could not save.');
      setSaving(false);
      savingRef.current = false;
    }
  }

  // ── Autosave the draft (new events and calendar drafts; a LIVE event's
  // edits stay explicit — autosaving those would re-time a real event).
  const draftable = kind === 'event' && !liveId && !reminderId;
  const draftRow = () => ({
    creator_id: me,
    owner_profile_id: calendar === 'me' ? me : null,
    owner_space_id: calendar === 'me' ? null : calendar,
    title: title.trim(),
    description: description.trim(),
    location: location.trim(),
    lat: locGeo?.lat ?? null, lng: locGeo?.lng ?? null,
    start_date: range.start,
    end_date: recurrence ? range.start : (range.end ?? range.start),
    all_day: allDay,
    start_min: allDay ? null : startMin,
    end_min: allDay ? null : endMin,
    recurrence: recurrence ?? null,
    share_level: calendar === 'me' ? (shareLevel || null) : null,
    is_draft: true,
    draft_state: { invitees, offGuests, sendCal, linkOn, linkTier } as DraftState,
  });
  const draftSig = draftable && me && title.trim() && range.start ? JSON.stringify(draftRow()) : null;
  const sigRef = useRef<string | null>(null);
  sigRef.current = draftSig;
  const writingRef = useRef<Promise<void> | null>(null);
  async function writeDraft(): Promise<void> {
    if (savingRef.current || !loadedOnce.current) return;
    const sig = sigRef.current;
    if (!sig || sig === lastSavedSig.current) return;
    if (writingRef.current) { await writingRef.current; return writeDraft(); }
    const row = JSON.parse(sig) as Record<string, unknown>;
    const run = (async () => {
      if (draftRef.current) {
        const { error: e } = await supabase.from('events').update(row).eq('id', draftRef.current).eq('is_draft', true);
        if (e) { setDraftNote('Couldn’t save the draft just now.'); return; }
      } else {
        const { data, error: e } = await supabase.from('events').insert(row).select('id').single();
        if (e || !data) { setDraftNote('Couldn’t save the draft just now.'); return; }
        draftRef.current = (data as { id: string }).id;
        // The address now names the draft, so Back / a reload re-opens it —
        // without remounting the screen mid-typing.
        try { window.history.replaceState(window.history.state, '', `/calendar/edit/${draftRef.current}`); } catch { /* fine */ }
      }
      lastSavedSig.current = sig;
      setDraftNote('Draft saved ✓ — it waits on your calendar (not blocking your time) until you save it');
    })();
    writingRef.current = run;
    try { await run; } finally { writingRef.current = null; }
  }
  useEffect(() => {
    if (!draftSig || draftSig === lastSavedSig.current) return;
    const t = window.setTimeout(() => void writeDraft(), 1200);
    return () => window.clearTimeout(t);
  }, [draftSig]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the tab / app flushes at once (the debounce must never cost words).
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') void writeDraft(); };
    const hide = () => void writeDraft();
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', hide);
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('pagehide', hide); void writeDraft(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── "Save draft or discard?" when you click OUT. The app router can't block,
  // so a capture-phase listener catches taps on the app's own chrome (bottom
  // nav, side menu, top bar) while there's unpublished work, asks, then
  // replays the tap.
  const [leaveAsk, setLeaveAsk] = useState<HTMLElement | null>(null);
  const bypassRef = useRef(false);
  const hasWork = draftable && !!title.trim();
  const hasWorkRef = useRef(false);
  hasWorkRef.current = hasWork && !savingRef.current;
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (bypassRef.current || !hasWorkRef.current) return;
      const t = e.target as HTMLElement | null;
      const el = t?.closest('a, button') as HTMLElement | null;
      if (!el || !el.closest('.bottom-nav, .side-menu, .top-bar')) return;
      e.preventDefault(); e.stopPropagation();
      setLeaveAsk(el);
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (hasWorkRef.current && sigRef.current !== lastSavedSig.current) { e.preventDefault(); e.returnValue = ''; }
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onUnload);
    return () => { document.removeEventListener('click', onClick, true); window.removeEventListener('beforeunload', onUnload); };
  }, []);
  async function leave(choice: 'keep' | 'discard') {
    const el = leaveAsk;
    setLeaveAsk(null);
    if (choice === 'keep') await writeDraft();
    else {
      savingRef.current = true;   // stop any further autosave
      if (draftRef.current) await supabase.from('events').delete().eq('id', draftRef.current).eq('is_draft', true);
      draftRef.current = null;
    }
    bypassRef.current = true;
    hasWorkRef.current = false;
    el?.click();
    window.setTimeout(() => { bypassRef.current = false; }, 400);
  }
  async function discardDraft() {
    savingRef.current = true;
    if (draftRef.current) await supabase.from('events').delete().eq('id', draftRef.current).eq('is_draft', true);
    draftRef.current = null;
    back();
  }

  // Time + repeat controls: rendered in-flow on mobile, in the right column on
  // desktop (per the founder's layout sketch). Same state either way.
  const whenControls = (
    <>
      <label className="rec__radio">
        <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day
      </label>
      {!allDay && (
        <div className="rec__row">
          <TimeField value={startMin} onChange={(m) => { setStartMin(m); if (endMin <= m) setEndMin(Math.min(m + 60, 1440)); }} ariaLabel="Start time" />
          <span className="rec__lbl">to</span>
          <TimeField value={endMin} onChange={setEndMin} min={range.start === (range.end ?? range.start) ? startMin : undefined} ariaLabel="End time" />
        </div>
      )}
      <RecurrenceSelect
        anchor={anchor} recurrence={recurrence}
        onChange={(r) => { setRecurrence(r); if (r) { setRange({ start: anchor, end: anchor }); setDateMode('one'); } }}
      />
    </>
  );

  // Availability checker (founder's sketch, 2026-07-18): per-invitee free/busy
  // + suggestions, shaped by the date mode. Honest by design — it reads only
  // what each member shares with you (free_busy / calendar_shares).
  const fmtWindow = (startISO: string, len: number) =>
    formatDateShort(startISO) + (len > 1 ? ` – ${formatDateShort(addDays(startISO, len - 1))}` : '');
  const activeLen = dateMode === 'flex' ? flexDays : spanLen;
  const showPanel = invitees.length > 0 && !recurrence
    && (dateMode !== 'one' ? true : singleTimedDay);

  const availabilityPanel = showPanel && (
    <div className="evav">
      <p className="evprev__eyebrow">Availability</p>
      <div className="evprev__card">
        {fbLoading && fb.length === 0 && <p className="evav__note">Checking calendars&hellip;</p>}

        {dateMode === 'flex' && (
          <div className="evav__flexrow">
            <span className="evav__flexlbl">How long?</span>
            <button type="button" className="evav__step" onClick={() => setFlexDays((n) => Math.max(1, n - 1))}>−</button>
            <span className="evav__flexn">{flexDays === 1 ? '1 day' : `${flexDays} days`}</span>
            <button type="button" className="evav__step" onClick={() => setFlexDays((n) => Math.min(14, n + 1))}>+</button>
          </div>
        )}

        {fb.length > 0 && dateMode === 'one' && (
          <div className="evav__people">
            {[{ id: me, full_name: 'You' } as MemberOpt, ...invitees].map((m) => {
              const busy = busyAt(m.id, anchor, startMin, endMin);
              return (
                <span className={'evav__person' + (busy ? ' is-busy' : '')} key={m.id}>
                  <span className="evav__dot" aria-hidden />
                  {m.full_name ?? 'Member'}
                  <em>{busy ? 'busy then' : 'looks free'}</em>
                </span>
              );
            })}
          </div>
        )}

        {fb.length > 0 && dateMode === 'multi' && range.start && (
          <div className="evav__people">
            {[{ id: me, full_name: 'You' } as MemberOpt, ...invitees].map((m) => {
              const days = conflictDays(m.id, range.start as string, spanLen);
              return (
                <span className={'evav__person' + (days.length > 0 ? ' is-busy' : '')} key={m.id}>
                  <span className="evav__dot" aria-hidden />
                  {m.full_name ?? 'Member'}
                  <em>
                    {days.length === 0 ? (spanLen === 1 ? 'looks free' : 'free all days')
                      : `busy ${formatDateShort(days[0])}${days.length > 1 ? ` +${days.length - 1}` : ''}`}
                  </em>
                </span>
              );
            })}
          </div>
        )}

        {dateMode === 'one' && daySlots.length > 0 && (
          <>
            <p className="evav__sub">Times that work for everyone</p>
            <div className="evav__slots">
              {daySlots.map((t) => (
                <button
                  key={t} type="button" className="evav__slot"
                  onClick={() => { const dur = Math.max(30, endMin - startMin); setStartMin(t); setEndMin(Math.min(t + dur, 1440)); }}
                >
                  {minToLabel(t)}
                </button>
              ))}
            </div>
          </>
        )}
        {dateMode === 'one' && daySlots.length === 0 && !fbLoading && fb.length > 0
          && people.some((p) => busyAt(p, anchor, startMin, endMin)) && (
          <p className="evav__note">No open slot fits everyone on this day — try another date.</p>
        )}

        {dateMode !== 'one' && windowHits.length > 0 && (
          <>
            <p className="evav__sub">
              {dateMode === 'flex' ? 'Dates that work' : 'Other dates that work'}
            </p>
            <div className="evav__slots">
              {windowHits.map((w) => (
                <button
                  key={w.start} type="button"
                  className={'evav__slot' + (w.score > 0 ? ' evav__slot--near' : '')}
                  onClick={() => setRange({ start: w.start, end: activeLen > 1 ? addDays(w.start, activeLen - 1) : w.start })}
                >
                  {fmtWindow(w.start, activeLen)}
                  {w.score > 0 && <span className="evav__score">{w.score} conflict{w.score > 1 ? 's' : ''}</span>}
                </button>
              ))}
            </div>
          </>
        )}
        {dateMode !== 'one' && windowHits.length === 0 && !fbLoading && (
          <p className="evav__note">Add people above and I&rsquo;ll look for dates across the next 8 weeks.</p>
        )}

        <p className="evav__fine">Based on what each member shares with you.</p>
      </div>
    </div>
  );

  const kindPills = !eventId && (
    <div className="evav__modes evkind__row">
      {([['event', 'Event'], ['reminder', 'Reminder']] as const).map(([k, label]) => (
        <button
          key={k} type="button"
          className={'evav__mode' + (kind === k ? ' is-on' : '')}
          onClick={() => setKind(k)}
        >
          {label}
        </button>
      ))}
    </div>
  );

  // Editing an existing reminder: load it and prefill the form.
  useEffect(() => {
    if (!reminderId) return;
    let live = true;
    (async () => {
      const r = await getReminder(reminderId);
      if (!live || !r) return;
      setKind('reminder');
      setTitle(r.title);
      setRange({ start: r.start_date, end: r.start_date });
      setRecurrence(r.recurrence);
      if (r.at_min != null) { setRemHasTime(true); setRemAtMin(r.at_min); setRemLead(r.lead_min); }
      else setRemHasTime(false);
      setDoneEach(r.done_mode === 'each');
      const recs = await loadReminderRecipients(reminderId);
      if (live) setRecipients(recs);
    })();
    return () => { live = false; };
  }, [reminderId]);

  // Recipient type-ahead — people + spaces (orgs/groups/communities).
  useEffect(() => {
    const q = recQ.trim();
    if (q.length < 2) { setRecHits([]); return; }
    let live = true;
    const t = window.setTimeout(async () => {
      const [profs, sps] = await Promise.all([
        supabase.from('profiles').select('id, full_name').ilike('full_name', `%${q}%`).limit(4),
        supabase.from('spaces').select('id, name').ilike('name', `%${q}%`).limit(4),
      ]);
      if (!live) return;
      const hits: Recipient[] = [
        ...(((profs.data as { id: string; full_name: string | null }[] | null) ?? []).filter((p) => p.id !== me)
          .map((p) => ({ type: 'profile' as const, id: p.id, name: p.full_name ?? 'Member' }))),
        ...(((sps.data as { id: string; name: string }[] | null) ?? [])
          .map((s) => ({ type: 'space' as const, id: s.id, name: s.name }))),
      ];
      setRecHits(hits.filter((h) => !recipients.some((r) => r.type === h.type && r.id === h.id)));
    }, 250);
    return () => { live = false; window.clearTimeout(t); };
  }, [recQ, me, recipients]);

  async function saveReminder() {
    if (!title.trim()) { setError('Give the reminder a few words.'); return; }
    if (!range.start) { setError('Pick a date.'); return; }
    setSaving(true); setError('');
    try {
      const payload = {
        title: title.trim(), date: range.start,
        atMin: remHasTime ? remAtMin : null,
        leadMin: remHasTime ? remLead : 0,
        recurrence,
        doneMode: (doneEach ? 'each' : 'shared') as 'each' | 'shared',
      };
      if (reminderId) await updateReminder(me, reminderId, payload, recipients);
      else await createReminder(me, payload, recipients);
      if (remHasTime && 'Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission();
      }
      back();
    } catch (e) {
      setError((e as { message?: string } | null)?.message || 'Could not save.');
      setSaving(false);
    }
  }

  async function removeReminder() {
    if (!reminderId) return;
    setSaving(true); setError('');
    try { await deleteReminder(me, reminderId); back(); }
    catch (e) {
      setError((e as { message?: string } | null)?.message || 'Could not delete.');
      setSaving(false);
    }
  }

  if (kind === 'reminder') {
    return (
      <div className="cedit">
        {/* The TopBar's arrow is the one back button (founder 2026-09-24). */}
        <header className="cedit__head cedit__head--noback">
          <h1 className="cedit__title">{reminderId ? 'Edit reminder' : 'New reminder'}</h1>
          <div className="cedit__actions">
            {reminderId && (
              <button className="btn cedit__delete" onClick={removeReminder} disabled={saving}>Delete</button>
            )}
            <button className="btn btn-primary cedit__save" onClick={saveReminder} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </header>
        {error && <p className="cedit__error">{error}</p>}
        <div className="cedit__body">
          {kindPills}
          <input
            className="cedit__input" placeholder="Remind me to… (e.g. Pay rent)"
            value={title} onChange={(e) => setTitle(e.target.value)}
          />
          <div className="cedit__rem-grid">
            <div className="cedit__field">
              <span className="cedit__label">Date</span>
              <DateRangeCalendar
                value={{ start: range.start, end: range.start }}
                onChange={(r) => setRange({ start: r.start, end: r.start })}
              />
            </div>
            <div className="cedit__rem-side">
              <div className="cedit__field">
                <span className="cedit__label">Repeat</span>
                <RecurrenceSelect
                  anchor={anchor} recurrence={recurrence}
                  onChange={(r) => setRecurrence(r)}
                />
                <p className="rec__summary">
                  {recurrence ? recurrenceLabel(recurrence, anchor) : `Once, on ${formatDateShort(anchor)}`}
                </p>
              </div>
              <div className="cedit__field">
                <span className="cedit__label">Alert</span>
                <label className="rec__radio">
                  <input type="checkbox" checked={remHasTime} onChange={(e) => setRemHasTime(e.target.checked)} /> At a time
                </label>
                {remHasTime ? (
                  <div className="rec__row">
                    <TimeInput value={remAtMin} onChange={setRemAtMin} ariaLabel="Reminder time" />
                    <select className="rec__select rec__select--inline" value={remLead} onChange={(e) => setRemLead(Number(e.target.value))} aria-label="How early to alert">
                      <option value={0}>exactly</option>
                      <option value={10}>10 mins before</option>
                      <option value={30}>30 mins before</option>
                      <option value={60}>1 hour before</option>
                      <option value={1440}>1 day before</option>
                    </select>
                  </div>
                ) : (
                  <p className="evav__note">
                    No exact time — a <strong>finish-by</strong> task for that
                    day. You (and anyone you assign) get a morning nudge; it
                    never blocks availability.
                  </p>
                )}
              </div>
              {/* Nudge others rides in the right column beside the tall calendar —
                  fills the gap, keeps the form above the fold (founder design rule). */}
              <div className="cedit__field cedit__nudge">
                <span className="cedit__label">Assign / nudge others (optional)</span>
                <p className="cedit__hint-ev">
                  It lands on their list too — each person ticks their own
                  copy, can step out any time, and nobody is ever marked busy.
                </p>
                {recipients.length > 0 && (
                  <div className="cedit__chips">
                    {recipients.map((r) => (
                      <span className="cedit__chip" key={r.type + r.id}>
                        {r.name}
                        <button aria-label={`Remove ${r.name}`} onClick={() => setRecipients((cur) => cur.filter((x) => !(x.type === r.type && x.id === r.id)))}>×</button>
                      </span>
                    ))}
                  </div>
                )}
                <input
                  className="cedit__input" value={recQ}
                  onChange={(e) => setRecQ(e.target.value)}
                  placeholder="Add a person, group, or org…"
                />
                {recHits.length > 0 && (
                  <div className="cedit__rec-hits">
                    {recHits.map((h) => (
                      <button
                        className="cedit__rec-hit" key={h.type + h.id}
                        onClick={() => { setRecipients((cur) => [...cur, h]); setRecQ(''); setRecHits([]); }}
                      >
                        {h.name}<em>{h.type === 'space' ? 'Group' : 'Person'}</em>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cedit">
      <header className="cedit__head cedit__head--noback">
        <h1 className="cedit__title">{liveId ? 'Edit event' : loadedDraft ? 'Draft event' : 'New event'}</h1>
        <button className="btn btn-primary cedit__save" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </header>

      {error && <p className="cedit__error">{error}</p>}
      {draftable && (draftNote || draftRef.current) && (
        <p className="calp__draftnote">
          {draftNote || 'Draft — it waits on your calendar (not blocking your time) until you save it'}
          {draftRef.current && <> · <button type="button" className="calp__offlink" onClick={() => void discardDraft()}>Discard draft</button></>}
        </p>
      )}
      {!eventId && myDrafts.length > 0 && !title.trim() && (
        <div className="calp__drafts">
          <span className="calp__match-soft">Pick up a draft:</span>
          {myDrafts.map((d) => (
            <button key={d.id} className="calp__glist" onClick={() => navigate(`/calendar/edit/${d.id}`)}>
              {d.title || 'Untitled'} <span className="calp__match-soft">· {formatDateShort(d.start_date)}</span>
            </button>
          ))}
        </div>
      )}
      {leaveAsk && (
        <div className="calp__leave-veil" role="dialog" aria-modal="true" aria-label="Save this draft?">
          <div className="calp__leave">
            <p className="calp__leave-title">Save “{title.trim()}” as a draft?</p>
            <p className="calp__match-soft">A draft waits on your calendar as a dotted outline — it doesn’t block your time unless you tap Block there, and nobody is invited until you save it for real.</p>
            <div className="calp__leave-row">
              <button className="btn btn-primary" onClick={() => void leave('keep')}>Save draft</button>
              <button className="btn" onClick={() => void leave('discard')}>Discard</button>
              <button className="btn calp__leave-stay" onClick={() => setLeaveAsk(null)}>Keep editing</button>
            </div>
          </div>
        </div>
      )}

      <div className="cedit__cols">
      <div className="cedit__body">
        {kindPills}
        <input
          className="cedit__input" placeholder="Event title"
          value={title} onChange={(e) => setTitle(e.target.value)}
        />

        {/* Which calendar */}
        <div className="cedit__field">
          <span className="cedit__label">Organizer</span>
          <select className="rec__select" value={calendar} onChange={(e) => setCalendar(e.target.value)}>
            <option value="me">Me</option>
            {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>

        {/* When (times + repeat) — on desktop this block renders in the right
            column instead (see whenControls below); the DATE picker stays here. */}
        <div className="cedit__field only-mobile">
          <span className="cedit__label">When</span>
          {whenControls}
        </div>
        <div className="cedit__field">
          <span className="cedit__label evav__datehead">
            Date
            {!recurrence && (
              <span className="evav__modes">
                {([['one', 'One day'], ['multi', 'Multi-day'], ['flex', 'Flexible']] as const).map(([m, label]) => (
                  <button
                    key={m} type="button"
                    className={'evav__mode' + (dateMode === m ? ' is-on' : '')}
                    onClick={() => {
                      setDateMode(m);
                      if (m === 'one') setRange({ start: anchor, end: anchor });
                      if (m === 'flex' && spanLen > 1) setFlexDays(spanLen);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </span>
            )}
          </span>
          {dateMode === 'flex' && !recurrence ? (
            <>
              <textarea
                className="cedit__input evflex__q"
                rows={2}
                value={flexQ}
                onChange={(e) => setFlexQ(e.target.value)}
                placeholder="Say it like you'd say it to a friend — &ldquo;a 3 day retreat between July 1 and August 31 with Gabe and the WAG group&rdquo;"
              />
              {(flexChips.length > 0 || spaceNotes.length > 0) && (
                <div className="evflex__chips">
                  <span className="evflex__lbl">Understood:</span>
                  {[...flexChips, ...spaceNotes].map((c, i) => <span className="evflex__chip" key={i}>{c}</span>)}
                </div>
              )}
            </>
          ) : (
            <DateRangeCalendar
              value={recurrence ? { start: range.start, end: range.start } : range}
              onChange={(r) => {
                if (recurrence || dateMode === 'one') setRange({ start: r.start, end: r.start });
                else setRange(r);
              }}
            />
          )}
          <p className="rec__summary">
            {recurrence ? recurrenceLabel(recurrence, anchor)
              : dateMode === 'flex' ? (
                `Looking for ${flexDays === 1 ? 'a day' : `${flexDays} days`} between ${formatDateShort(search.from)} and ${formatDateShort(search.to)}`
                + (range.start && range.end && range.end !== range.start ? ` · picked ${formatDateShort(range.start)} – ${formatDateShort(range.end)}` : '')
              )
              : range.start === (range.end ?? range.start) ? 'One day' : `${spanLen} days`}
          </p>
        </div>

        {/* Invitees */}
        <div className="cedit__field">
          <span className="cedit__label">Who&rsquo;s invited?</span>
          {invitees.length > 0 && (
            <div className="calp__invitees">
              {invitees.map((m) => (
                <button className="calp__invitee" key={m.id} onClick={() => setInvitees((cur) => cur.filter((x) => x.id !== m.id))}>
                  <span className="calp__person-avatar" style={{ background: colorFor(m.id) }}>{monogramFor(m.full_name ?? 'Member')}</span>
                  {m.full_name ?? 'Member'} ×
                </button>
              ))}
            </div>
          )}
          {offGuests.length > 0 && (
            <div className="calp__invitees">
              {offGuests.map((g) => (
                <button className="calp__invitee calp__invitee--off" key={g.kind + ('value' in g ? g.value : '')}
                  onClick={() => setOffGuests((cur) => cur.filter((x) => x !== g))}>
                  {g.name}{g.kind === 'email' ? ` · ${g.value}` : ' · phone'} ×
                </button>
              ))}
            </div>
          )}
          {offPhones.length > 0 && (
            <p className="calp__match-soft">
              {offPhones.length === 1 ? 'A phone number' : `${offPhones.length} phone numbers`} can’t receive a calendar invitation.{' '}
              {kind === 'event' && !liveId
                ? <button className="calp__offlink" onClick={() => makeFormal()}>Make it a formal event to text them an invite ›</button>
                : 'Text them the invite link below instead.'}
            </p>
          )}
          <input
            className="cedit__input" placeholder="Name, circle, email or phone"
            autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={query} onChange={(e) => setQuery(e.target.value)}
          />
          {me && (
            <button type="button" className="cpick-door calp__pickdoor" onClick={() => setPicking(true)}>
              <Icon name="contacts" size={14} /> Pick from your contacts
            </button>
          )}
          {picking && me && (
            <ContactPicker me={me} verb="Invite"
              already={new Set([
                ...invitees.map((m) => `m:${m.id}`),
                ...offGuests.map((g) => g.kind === 'member' ? `m:${g.id}` : `${g.kind}:${g.value}`),
              ])}
              onClose={() => setPicking(false)}
              onAdd={(entries) => {
                const seats = entries.flatMap((e) => (e.kind === 'member' ? [{ id: e.id, full_name: e.name }] : []));
                setInvitees((cur) => [...cur, ...seats.filter((m) => !cur.some((c) => c.id === m.id))]);
                const off = entries.filter((e) => e.kind !== 'member');
                setOffGuests((cur) => [...cur, ...off.filter((e) => !cur.some((c) => c.kind === e.kind && 'value' in c && 'value' in e && c.value === e.value))]);
              }} />
          )}
          {guestLists.length === 1 && !query.trim() && (
            <div className="calp__glists">
              <span className="calp__match-soft">Your guest lists:</span>
              {guestLists.map((gl) => (
                <button key={gl.id} className={'calp__glist' + (listOn(gl) ? ' is-on' : '')} aria-pressed={listOn(gl)}
                  onClick={() => (listOn(gl) ? removeGuestList(gl) : addGuestList(gl))}>
                  <Icon name="user-multiple" size={12} /> {gl.name}{listOn(gl) ? ' ✓' : ''}
                </button>
              ))}
            </div>
          )}
          {guestLists.length > 1 && !query.trim() && (
            <div className="calp__gldrop">
              <button type="button" className={'calp__gldrop-btn' + (glOpen ? ' is-open' : '')} aria-expanded={glOpen}
                onClick={() => setGlOpen((o) => !o)}>
                <Icon name="user-multiple" size={13} />
                <span>Your guest lists</span>
                {guestLists.some(listOn) && (
                  <span className="calp__gldrop-count">{guestLists.filter(listOn).map((g) => g.name).join(', ')}</span>
                )}
                <span className="calp__gldrop-caret"><Icon name="chevron-right" size={13} /></span>
              </button>
              {glOpen && (
                <div className="calp__gldrop-menu" role="group" aria-label="Your guest lists">
                  {guestLists.map((gl) => (
                    <label key={gl.id} className="calp__gldrop-row">
                      <input type="checkbox" checked={listOn(gl)}
                        onChange={(e) => (e.target.checked ? addGuestList(gl) : removeGuestList(gl))} />
                      <span>{gl.name}</span>
                      <em>{gl.entries.length + (gl.space_ids?.length ?? 0)}</em>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
          {circleMatches.map((sp) => (
            <button className="calp__match" key={'sp-' + sp.id}
              onClick={() => { setQuery(''); void expandSpace(sp.id); }}>
              <Icon name="user-multiple" size={14} /> {sp.name} <span className="calp__match-soft">— adds its members</span>
            </button>
          ))}
          {offLichen?.kind === 'email' && kind === 'event' && (
            <button className="calp__match"
              onClick={() => { addOffGuest({ kind: 'email', value: offLichen.value, name: offLichen.name }); setSendCal(true); setQuery(''); }}>
              <Icon name="calendar" size={14} /> Send {offLichen.label} a calendar invitation
              <span className="calp__match-soft"> — lands in Google, Apple or Outlook</span>
            </button>
          )}
          {offLichen && kind === 'event' && !liveId && (
            <button className="calp__match calp__match--formal"
              onClick={() => { const { label: _l, ...g } = offLichen; void _l; makeFormal(g); }}>
              <Icon name="send" size={14} /> Invite {offLichen.label} from off Lichen
              <span className="calp__match-soft"> — make this a formal event with an invitation ›</span>
            </button>
          )}
          {spaceNotes.length > 0 && dateMode !== 'flex' && (
            <p className="calp__match-soft">{spaceNotes[spaceNotes.length - 1]}</p>
          )}
          {matches.map((m) => {
            // ONE TIDY CARD PER PERSON (founder 2026-11-30: "a really kind of
            // ugly organization… but I like the flexibility of being able to
            // identify how you want to contact that person on or off Lichen"):
            // the name + an On Lichen tag lead; under them, each way to reach
            // them is its own short line — their signup email, their phone,
            // addresses from your lists (tap to add) — and a quiet "+ Add".
            const first = (m.full_name ?? 'them').split(' ')[0];
            const h = kind === 'event' ? hints[m.id] : undefined;
            const extra = kind === 'event' ? contactsFor(m.full_name) : [];
            const add = () => { setInvitees((cur) => cur.some((x) => x.id === m.id) ? cur : [...cur, m]); setQuery(''); };
            return (
            <div key={m.id} className="calp__pcard">
              <button className="calp__pcard-head" onClick={add}>
                <span className="calp__person-avatar" style={{ background: colorFor(m.id) }}>{monogramFor(m.full_name ?? 'Member')}</span>
                <span className="calp__pcard-name">{m.full_name ?? 'Member'}</span>
                <span className="calp__pcard-tag">On Lichen</span>
                <span className="calp__pcard-go">Invite ›</span>
              </button>
              {kind === 'event' && (
                <div className="calp__pcard-ways">
                  {h?.email && (
                    <span className="calp__pway"><Icon name="mail" size={13} /> {h.email}<em>signup email · gets the invitation</em></span>
                  )}
                  {h?.phone && (
                    <span className="calp__pway"><Icon name="phone" size={13} /> {h.phone}</span>
                  )}
                  {extra.map((c) => (
                    <button key={c.entry.kind + c.entry.value} className="calp__pway calp__pway--btn"
                      onClick={() => { add(); addOffGuest(c.entry); if (c.entry.kind === 'email') setSendCal(true); }}>
                      <Icon name={c.entry.kind === 'email' ? 'mail' : 'phone'} size={13} />
                      {c.entry.kind === 'email' ? c.entry.value : c.entry.sms}
                      <em>from your {c.list} list · {c.entry.kind === 'email' ? 'send here too' : 'add'}</em>
                    </button>
                  ))}
                  {addFor === m.id ? (
                    <div className="calp__addcontact">
                      <input className="cedit__input" autoFocus value={addVal} placeholder={`Another email or phone for ${first}`}
                        autoCapitalize="none" autoCorrect="off" spellCheck={false}
                        onChange={(e) => { setAddVal(e.target.value); setAddMsg(''); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void saveContactFor(m); } }} />
                      <button className="btn evlink__btn" onClick={() => void saveContactFor(m)} disabled={!addVal.trim()}>Save &amp; add</button>
                      <button className="btn evlink__btn" aria-label="Cancel" onClick={() => { setAddFor(null); setAddVal(''); setAddMsg(''); }}>✕</button>
                      <span className="calp__match-soft">{addMsg || `Saved to your “My contacts” list under ${m.full_name ?? 'their name'}.`}</span>
                    </div>
                  ) : (
                    <button className="calp__pway calp__pway--add" onClick={() => { setAddFor(m.id); setAddVal(''); setAddMsg(''); }}>
                      <Icon name="plus" size={13} /> Add another email or phone
                    </button>
                  )}
                </div>
              )}
            </div>
            );
          })}
          {kind === 'event' && contactMatches.map((c) => (
            <button key={'c-' + c.entry.kind + c.entry.value} className="calp__match"
              onClick={() => { addOffGuest(c.entry); if (c.entry.kind === 'email') setSendCal(true); setQuery(''); }}>
              <Icon name={c.entry.kind === 'email' ? 'calendar' : 'chat'} size={14} />
              {c.entry.name} · {c.entry.kind === 'email' ? c.entry.value : c.entry.sms}
              <span className="calp__match-soft"> — from your {c.list} list</span>
            </button>
          ))}
          {kind === 'event' && (invitees.length > 0 || offEmails.length > 0) && (
            <label className="calp__sendcal">
              <input type="checkbox" checked={sendCal} onChange={(e) => setSendCal(e.target.checked)} />
              <span>
                <strong>{calSends.length ? 'Send updates to their calendars' : 'Send to their calendars'}</strong>
                <em>Each person gets a real calendar invitation by email (Google, Apple, Outlook) with Yes / No / Maybe. It comes from your name, and their answers go to your email. Lichen members’ addresses stay private.</em>
              </span>
            </label>
          )}
        </div>

        {kind === 'event' && !liveId && (
          <button className="calp__formal" onClick={() => makeFormal()}>
            <span className="calp__formal-title">Make it a formal event ›</span>
            <span className="calp__formal-sub">A pretty invitation, RSVPs, guests on and off Lichen, whole circles and a shareable link — your details come along.</span>
          </button>
        )}

        {kind === 'event' && liveId && me && (
          <div className="cedit__field"><EventLinkPanel eventId={liveId} me={me} /></div>
        )}
        {kind === 'event' && !liveId && (
          <div className="cedit__field evlink">
            <label className="calp__sendcal">
              <input type="checkbox" checked={linkOn} onChange={(e) => setLinkOn(e.target.checked)} />
              <span><strong>Make an invite link</strong><em>One link to text, post or email — it lets people in by the rule you choose. You’ll get it to copy right after saving.</em></span>
            </label>
            {linkOn && (
              <div className="evlink__tiers" role="radiogroup" aria-label="Who the link lets in">
                {LINK_TIERS.filter(([k]) => k !== 'circles').map(([k, label, hint]) => (
                  <label key={k} className={'evlink__tier' + (linkTier === k ? ' is-on' : '')}>
                    <input type="radio" name="evlink-new" checked={linkTier === k} onChange={() => setLinkTier(k)} />
                    <span><strong>{label}</strong><em>{hint}</em></span>
                  </label>
                ))}
                <p className="calp__match-soft">Circle rules are on the link panel once the event is saved.</p>
              </div>
            )}
          </div>
        )}

        <div className="only-mobile">{availabilityPanel}</div>

        {/* Location + notes */}
        <div className="cedit__field">
          <span className="cedit__label">Location</span>
          <LocationField
            className="cedit__input"
            value={location}
            geo={locGeo}
            onChange={(text, g) => { setLocation(text); setLocGeo(g); }}
            placeholder="Where (optional)"
          />
        </div>
        <div className="cedit__field">
          <span className="cedit__label">Notes</span>
          <textarea className="cedit__textarea" rows={3} placeholder="Details (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        {calendar === 'me' && (
          <div className="cedit__field">
            <span className="cedit__label">On my calendar, other members see</span>
            <div className="cmp__evshare" role="radiogroup" aria-label="Who sees this on your calendar">
              {([['', 'What my calendar sharing allows'], ['busy', 'Only that I\u2019m busy'], ['hidden', 'Nothing']] as const).map(([v, label]) => (
                <button key={v || 'rules'} type="button" role="radio" aria-checked={shareLevel === v}
                  className={'cmp__evshare-pill' + (shareLevel === v ? ' is-on' : '')} onClick={() => setShareLevel(v)}>{label}</button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right column (desktop): time controls + live invite preview */}
      <aside className="evprev" aria-label="Invite preview">
        <div className="cedit__field only-desktop evprev__when">
          <span className="cedit__label">When</span>
          {whenControls}
        </div>
        <p className="evprev__eyebrow">Invite preview</p>
        <div className="evprev__card">
          <h2 className="calp__sheet-title">{title.trim() || 'Untitled event'}</h2>
          <p className="calp__sheet-when">
            {range.start ? formatDateShort(range.start) : '—'}
            {!recurrence && range.end && range.end !== range.start ? ` – ${formatDateShort(range.end)}` : ''}
            {allDay ? ' · All day' : ` · ${minToLabel(startMin)} – ${minToLabel(endMin)}`}
            {recurrence && range.start && ` · ${recurrenceLabel(recurrence, range.start)}`}
          </p>
          {location.trim() && <SmartLocation loc={location.trim()} className="calp__sheet-loc" />}
          {description.trim() && <p className="calp__sheet-desc"><LinkifiedText text={description} /></p>}
          {invitees.length > 0 && (
            <div className="calp__sheet-people">
              {invitees.map((m) => (
                <span className="calp__person" key={m.id}>
                  <span className="calp__person-avatar" style={{ background: colorFor(m.id) }}>{monogramFor(m.full_name ?? 'Member')}</span>
                  <span className="calp__person-name">{m.full_name ?? 'Member'}</span>
                  <span className="calp__person-status">?</span>
                </span>
              ))}
            </div>
          )}
          <p className="evprev__from">
            {calendar === 'me' ? 'Organized by you' : `Organized by ${spaces.find((s) => s.id === calendar)?.name ?? 'your group'}`}
          </p>
        </div>
        {availabilityPanel}
      </aside>
      </div>
    </div>
  );
}
