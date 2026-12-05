import { revealBelow } from '../lib/smartReveal';
import { voiceReply, speak, stopSpeaking, canSpeak } from '../lib/voice';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { isAppleMapsUrl, isGoogleMapsUrl, outsideOrder, rememberNavApp } from '../lib/navApp';
import { renderBold } from '../lib/inlineBold';
import { inCompanion } from '../lib/companion';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import ConfirmCard from '../components/ConfirmCard';
import Avatar from '../components/Avatar';
import MailRefCard from '../components/MailRefCard';
import MailReconnectCard from '../components/MailReconnectCard';
import AssistantComposer from '../components/AssistantComposer';
import { useAuth } from '../auth/AuthProvider';
import { useActing, type SpaceKind } from '../acting/ActingProvider';
import { useTopIdentityFor } from '../lib/topIdentity';
import { SPACE_KIND_ICON } from '../lib/spaceKindIcon';
import { useTopBackFor } from '../lib/topBack';
import { supabase } from '../lib/supabase';
import { CLAUDE_PROFILE_ID } from '../lib/chatApi';
import {
  loadAssistantFeed, postToAssistantFeed, loadThreadBadges, markThreadRead, loadThreadCursors, isSnagNote,
  loadProfileContext, loadSpaceContext, spaceIdOfThread, spaceRoomOfThread, spaceThreadId, isSharedSpaceThread,
  loadSectionPresence, groupConvos, type ConvoGroup, loadConvoNames, renameConvo, deleteConvo,
  ASSISTANT_THREADS, BRAIN_RAIL, TOPIC_RAIL, loadTopicSections, threadLabel, sectionIcon, sectionLabel,
  type FeedPostRow, type ProfileContext, type SpaceContext,
} from '../lib/assistantFeedApi';
import { setConsent } from '../lib/assistantConsentApi';
import type { IconName } from '../components/Icon';
import { possessive } from '../lib/names';
import { readDraft, publishDraft } from '../lib/pageDrafts';
import SnapshotPanel from '../components/SnapshotPanel';
import BuildModeSplit from '../components/BuildModeSplit';
import { ScrollHintRow } from '../components/ScrollHintRow';
import { loadPostsByIds, type FeedPost } from '../lib/postsApi';
import KnockDraftCard from '../components/KnockDraftCard';
import MailDraftCard from '../components/MailDraftCard';
import AllowRepliesCard from '../components/AllowRepliesCard';
import GDriveImportCard from '../components/GDriveImportCard';
import CalFeedCard from '../components/CalFeedCard';
import CalShareCard from '../components/CalShareCard';
import CalInviteCard from '../components/CalInviteCard';
import ChatDraftCard from '../components/ChatDraftCard';
import PingFeedback from '../components/PingFeedback';
import './AssistantFeed.css';

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins === 1) return '1 minute ago';
  if (mins < 60) return `${mins} minutes ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return hrs === 1 ? '1 hour ago' : `${hrs} hours ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

/** Your relationship with Claude, as a feed rather than a chat thread
 *  (founder, 2026-08-09: typing into a thread felt redundant with a
 *  relationship that's really about gathering context over time). Every
 *  door that used to open a Claude DM lands here instead. */
export default function AssistantFeed() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const me = user?.id ?? '';
  // Topic rows earned by conversations (Food, Travel…) — 2026-11-26.
  const [topics, setTopics] = useState<string[]>([]);
  useEffect(() => { if (me) void loadTopicSections(me).then(setTopics).catch(() => {}); }, [me]);

  // Rooms that mirror the platform (founder 2026-08-11) — ?thread= is the
  // thread, ?back= the way home to whatever sent you here.
  const [params, setParams] = useSearchParams();
  const thread = params.get('thread') || 'general';
  const back = params.get('back') || '';
  // A BRIEF-ONLY SECTION'S CONVERSATION (founder 2026-11-15: "went into the
  // brain in drive and when i posted a prompt, it took me to the general
  // brain, not the drive brain"): Drive/Maps/Inbox have no thread of their
  // own — their exchanges file into general wearing the section's tag. ?sec=
  // carries that section so the rail lights it, the head names it, the back
  // arrow returns to its brief, and every send keeps the tag.
  const secRaw = params.get('sec') || '';
  const litSec = [...BRAIN_RAIL, ...TOPIC_RAIL].some((it) => it.section === secRaw && !it.thread) ? secRaw : '';
  // THE UNIVERSAL BACK (founder 2026-11-02, crossing out the "← Back" pill:
  // "have the universal back button be a circle in the upper left with a
  // carrot"): the feed broadcasts its back to the TopBar's arrow beside the
  // ☰ — the AssistantBrief precedent — carrying the same ?back= meaning the
  // worded chip held (a door errand's "Back to manual mode" included).
  useTopBackFor(() => {
    if (back) { navigate(back); return; }
    // From an OPEN conversation the arrow returns to the list + the
    // status update — the section's brief (founder 2026-11-02, retiring
    // the "← All Calendar conversations" chip: "a back button in the top
    // left and it goes back to the list of convos and the current status
    // update, like when you click into a signal thread").
    if (!listMode && personal && openConvo) {
      navigate(`/assistant?section=${litSec || (thread === 'general' ? 'home' : thread)}`);
      return;
    }
    navigate(-1);
  });
  // A space's build thread (founder 2026-08-22): `space:<id>` — Build with
  // Claude on a space's builder lands here, ABOUT that space, instead of the
  // member's own profile thread.
  const spaceId = spaceIdOfThread(thread);
  // Which ROOM of the space (founder 2026-10-06): null = the build thread,
  // 'currentcy' = the space's own Current-cy room — same stream shape, no
  // page panels, the treasury on the table server-side.
  const spaceRoom = spaceRoomOfThread(thread);
  // CONVERSATIONS, THE EMAIL GRAMMAR (founder 2026-10-05: "it feels weird
  // to be dropped midway between two chat bubbles… dropped at a
  // chronological order (maybe most recent to oldest, like email) of only
  // chats that pertain to Marketplace"). A personal thread is a LIST of
  // conversations now, newest first; opening one shows just that exchange.
  // ?convo= carries the open conversation ('new' = a fresh one, composer
  // ready); no param + several conversations = the list. Space build
  // threads deliberately keep the continuous working-session stream.
  const convoParam = params.get('convo');
  const personal = !spaceId;
  // BUILDER MODE (founder 2026-08-31, third pass: even with the page beside
  // the chat, the six personal thread icons and the generic Claude header
  // made this read as "the Lichen profile build"). Arriving through a page
  // builder's Build-with-Claude door (`page=1`), this screen IS the Public
  // Profile Builder in its Claude mode: it says so in the header, and the
  // personal thread rail steps out — Back to manual mode is the one exit,
  // the same way the manual builder is a full screen with one way back.
  const builderMode = !!spaceId && params.get('page') === '1';

  // THE PROFILE THREAD FOLLOWS THE HAT (founder 2026-08-31, the same bug's
  // third face: acting as Countryman Stables, the profile thread showed
  // GALYN's page). /profile already redirects to the space's backstage while
  // a hat is on — the assistant's profile-management thread is the same door,
  // so wearing a space's hat it opens that space's BUILD thread instead of
  // the person's. One choke point: rail clicks, section brains, and direct
  // ?thread=profile arrivals all pass through here. Waits on acting `ready`
  // (the standing rule) so a boot-default "self" never decides. Beings stay
  // personal — a being's page is its steward's work, and build threads are
  // space-shaped server-side.
  const { actor, ready: actingReady, setActor } = useActing();
  const hatSpace = actingReady && actor.type === 'space' ? (actor as { id: string; name: string; avatarUrl?: string | null }) : null;
  useEffect(() => {
    if (!actingReady) return;
    if (thread === 'profile' && actor.type === 'space') {
      const next = new URLSearchParams(params);
      next.set('thread', `space:${actor.id}`);
      setParams(next, { replace: true });
    }
    // THE CURRENT-CY THREAD FOLLOWS THE HAT TOO (founder 2026-10-06, the
    // same rule as profile above): wearing a space's hat, the money room
    // is the SPACE's own Current-cy room, never the person's wallet thread.
    // Beings stay personal — a being holds no treasury room yet.
    if (thread === 'currentcy' && actor.type === 'space') {
      const next = new URLSearchParams(params);
      next.set('thread', spaceThreadId(actor.id, 'currentcy'));
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actingReady, actor, thread]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  // A thread id IS its brief's section key — general's brief is Home, the
  // whole brain (founder 2026-10-13).
  const sectionForThread = (t: string) => (t === 'general' ? 'home' : t);
  // Which sections hold real content (founder 2026-08-31): an icon goes gray
  // until the member has something IN that section — the AI-off gray, minus
  // the slash: "it isn't turned off, it's just not been enlivened with
  // content" — and the thread's greeting offers to create instead of
  // welcoming back. null = still checking, and nothing is called empty
  // before we know. (The re-check effect lives below the posts state: it
  // watches Claude's replies so a post born IN the conversation lights the
  // icon the moment it lands.)
  const [setup, setSetup] = useState<Record<string, boolean> | null>(null);
  // Your page beside Claude (founder 2026-08-11: "toggle between their
  // public profile and claude to speak to claude about what to change").
  // The page is the real thing in an iframe, so it always shows the truth —
  // and reloads the moment a change lands. The split no longer auto-opens
  // (founder 2026-08-31: "the split screen is too busy") — previewing lives
  // in a NEW TAB now, via the Preview button under Claude's edits.
  const [showPage, setShowPage] = useState(false);
  const [pageNonce, setPageNonce] = useState(0);

  // The receipt of what Claude is working from, at the top of the profile
  // thread — its own inputs, so there's no mystery about what it knows.
  const [ctx, setCtx] = useState<ProfileContext | null>(null);
  useEffect(() => {
    if (!me || thread !== 'profile') { setCtx(null); return; }
    let live = true;
    void loadProfileContext(me).then((c) => { if (live) setCtx(c); });
    return () => { live = false; };
  }, [me, thread, pageNonce]);
  // The space-side twin of the receipt above, for a space's build thread.
  const [sctx, setSctx] = useState<SpaceContext | null>(null);
  useEffect(() => {
    if (!me || !spaceId) { setSctx(null); return; }
    let live = true;
    void loadSpaceContext(me, spaceId).then((c) => { if (live) setSctx(c); });
    return () => { live = false; };
  }, [me, spaceId, pageNonce]);

  // WHOSE SCREEN IS THIS (founder 2026-08-28: "it shows me in the top right,
  // versus countryman stables, but in the chat it shows me as steward").
  // A space's build thread is one of ITS screens — every write here lands on
  // its page — so it wears the space's mark. The right-hand chip is a
  // different question and stays: it says who you are ACTING as, and the
  // honest answer is yourself, stewarding.
  useTopIdentityFor(spaceId && sctx
    ? { id: spaceId, name: sctx.name, avatarUrl: sctx.avatarUrl, kind: 'space', badge: SPACE_KIND_ICON[sctx.kind as SpaceKind] }
    : null);

  // "Let me change it directly" flips the hand-that-writes switch IN PLACE
  // (founder 2026-08-22: the old link navigated to /profile#privacy — while
  // wearing a space's hat that landed on the PERSON's admin page, pure
  // identity whiplash). One flag covers their own page and pages they
  // steward; a one-line confirm keeps it deliberate.
  const [armConfirm, setArmConfirm] = useState(false);
  const [arming, setArming] = useState(false);
  async function armEditing() {
    if (!me) return;
    setArming(true);
    try {
      await supabase.from('profiles').update({ assistant_can_edit: true }).eq('id', me);
      setArmConfirm(false);
      setPageNonce((n) => n + 1);   // both context cards reload on this
    } finally { setArming(false); }
  }
  const armOffer = armConfirm ? (
    <p className="afeed__ctx-off">
      I&rsquo;ll make changes myself and name every one — your page, and pages you
      steward. You can switch this off anytime in Privacy.{' '}
      <button className="afeed__ctx-link" disabled={arming} onClick={() => void armEditing()}>
        {arming ? 'Switching on…' : 'Yes, let Claude edit'}
      </button>{' '}
      <button className="afeed__ctx-link" onClick={() => setArmConfirm(false)}>
        Not now
      </button>
    </p>
  ) : (
    <p className="afeed__ctx-off">
      Ask and I&rsquo;ll write you a draft to paste in.{' '}
      <button className="afeed__ctx-link" onClick={() => setArmConfirm(true)}>
        Let me change it directly
      </button>{' '}
      and I&rsquo;ll make the change myself, and tell you exactly what I did.
    </p>
  );

  const [posts, setPosts] = useState<FeedPostRow[]>([]);
  const [loading, setLoading] = useState(true);
  // THE CONVERSATION OPENS AT ITS NEWEST WORDS (founder 2026-09-09; the
  // effect itself lives below, after viewEntries exists). On open/switch:
  // an instant snap to the foot. On a new entry arriving: follow it — but
  // only when the reader is already near the foot or the newest entry is
  // their own send, so someone scrolled up reading history is never
  // yanked. The LIST never scrolls — newest sits at the top, email's way.
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const feedSeen = useRef(0);
  const [sourcePosts, setSourcePosts] = useState<Map<string, FeedPost>>(new Map());
  const [searchOpen, setSearchOpen] = useState(false);
  // A brief's search circle lands here with the field already open
  // (?search=1 — consumed, so Back and reloads stay clean).
  useEffect(() => {
    if (params.get('search') === '1') {
      setSearchOpen(true);
      const next = new URLSearchParams(params);
      next.delete('search');
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  // THE BRIEF IS THE BRAIN'S LANDING (founder 2026-10-13, the click audit:
  // "Always a summary, then the gray line, then the list of old convos…
  // one click from each flow"): a PLAIN arrival on a personal thread hands
  // off to that section's brief — summary first, every conversation under
  // the seam — so there is ONE subsection brain page, not two. The feed
  // keeps what is really its own: open conversations (?convo=), a fresh
  // one (convo=new), search digs (?search=1), the door errands (?ask=,
  // ?build=1, ?page=1), space streams, and builder mode. The hat redirects
  // (profile/currentcy → a space's room) still go first.
  useEffect(() => {
    if (!personal || builderMode) return;
    // A FRESH conversation lands on the brief too (founder 2026-11-30: the
    // brief IS the new-conversation screen now — Summary button, the box,
    // every conversation below). The companion's frame and a person
    // briefing's own window (keep=1) still open a blank conversation here.
    if (convoParam && (convoParam !== 'new' || inCompanion() || params.get('keep') === '1')) return;
    if (params.get('ask') || params.get('build') === '1' || params.get('page') === '1') return;
    if (params.get('search') === '1' || searchOpen) return;
    // Beings stay personal — only a SPACE hat rewrites these threads.
    if ((thread === 'profile' || thread === 'currentcy') && (!actingReady || actor.type === 'space')) return;
    const back = params.get('back');
    const sec = params.get('sec');
    navigate(`/assistant?section=${sec || sectionForThread(thread)}${back ? `&back=${encodeURIComponent(back)}` : ''}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personal, builderMode, convoParam, thread, searchOpen, actingReady, actor, params]);
  const [q, setQ] = useState('');
  const [avatars, setAvatars] = useState<{ me?: string | null; claude?: string | null }>({});
  // Every thread's read cursor as of load — frozen, so opening one
  // conversation doesn't silently clear the others' pills (the cursors
  // themselves still bump). A map because General's list spans ALL threads
  // now (founder 2026-10-06) and each row measures against its own.
  const [cursors, setCursors] = useState<Record<string, number>>({});
  // General is the HISTORY LOG: every personal thread's rows ride here so
  // its list can show every conversation, section-labeled. Other threads
  // keep allRows === their own rows.
  const [allRows, setAllRows] = useState<FeedPostRow[]>([]);
  const [seenConvos, setSeenConvos] = useState<Set<string>>(new Set());
  // Auto-opens are STATE, not URL (no history step for a decision the
  // member didn't make): one conversation → straight in; none → a fresh
  // one; several → the list, which is the whole point.
  const [autoConvo, setAutoConvo] = useState<string | null>(null);
  useEffect(() => { setAutoConvo(null); setSeenConvos(new Set()); }, [thread]);
  const openConvo = personal ? (convoParam ?? autoConvo) : null;
  const openConvoRef = useRef<string | null>(null);
  useEffect(() => { openConvoRef.current = openConvo; }, [openConvo]);

  // THE DESKTOP BRAIN IS ONE WIDE COLUMN (founder 2026-10-19: "can the chat
  // go under the icons, like with mobile — maybe on desktop the right can be
  // used for preview, if there is one? Or just have a wider chat, if not?",
  // superseding the 2026-10-12 two-column nav shape): every width walks the
  // same stacked order — tools, icon rail, then the list or the open
  // conversation — and the column simply breathes wider from 1100px (CSS).
  // The page PREVIEW (.afeed--paged) stays the one two-pane dress.

  // CHOSEN CONVERSATION NAMES (founder 2026-10-12: "name a convo, like you
  // can name a file") — overlay the self-organizing first-words titles.
  const [convoNames, setConvoNames] = useState<Record<string, string>>({});
  const [nameEdit, setNameEdit] = useState(false);
  // Which LIST row is renaming in place (founder 2026-10-12) — one at a time.
  const [rowRename, setRowRename] = useState<string | null>(null);
  // Delete asks twice — the first tap arms, the second deletes (founder 2026-11-15).
  const [rowDel, setRowDel] = useState<string | null>(null);
  async function removeConvo(c: ConvoGroup) {
    try {
      const gone = new Set(await deleteConvo(c));
      setAllRows((cur) => cur.filter((r) => !gone.has(r.id)));
      setPosts((cur) => cur.filter((r) => !gone.has(r.id)));
      setRowDel(null);
      if (c.id === openConvo) {
        const next = new URLSearchParams(params);
        next.delete('convo');
        setParams(next, { replace: true });
      }
    } catch (e) { console.error(e); setRowDel(null); }
  }
  useEffect(() => { setNameEdit(false); setRowRename(null); }, [thread, openConvo]);

  const load = async () => {
    if (!me) return;
    // Every PERSONAL thread loads the whole relationship now (founder
    // 2026-10-07): a section's list must also find conversations filed
    // elsewhere that are TAGGED with it — a maps+marketplace exchange in
    // general belongs in Marketplace's list too. Space threads stay scoped.
    const all = await loadAssistantFeed(me, personal ? undefined : thread);
    const rows = personal ? all.filter((r) => r.thread === thread) : all;
    setPosts(rows);
    setAllRows(personal ? all.filter((r) => !spaceIdOfThread(r.thread)) : rows);
    if (personal) {
      setCursors(await loadThreadCursors().catch(() => ({})));
      void loadConvoNames().then(setConvoNames).catch(() => {});
    }
    setLoading(false);
    // A personal thread's cursor bumps when a CONVERSATION opens (the
    // effect below) — arriving on the list leaves the pills telling the
    // truth. A space build thread is one continuous exchange, so opening
    // it still counts as seeing it.
    if (!personal) await markThreadRead(thread).catch(() => {});
    void loadThreadBadges(me).then(setCounts);
    const sourceIds = [...new Set(rows.map((r) => r.source_post_id).filter((id): id is string => !!id))];
    if (sourceIds.length) {
      const sp = await loadPostsByIds(sourceIds);
      setSourcePosts(new Map(sp.map((p) => [p.id, p])));
    }
  };
  useEffect(() => { setLoading(true); void load(); }, [me, thread]);

  // CONVERSATIONS, derived (personal threads): one shared grouping
  // (groupConvos). General groups over EVERY personal thread's rows — the
  // history log (founder 2026-10-06: "The general brain should cover all
  // conversations"); section threads carry only their own.
  const convos = useMemo(() => {
    if (!personal) return [];
    const groups = groupConvos(allRows, convoNames);
    if (thread === 'general') return groups;
    // A section's list: its own thread's conversations PLUS anything
    // tagged with it from elsewhere (founder 2026-10-07: "it will populate
    // in the Maps filtered Brain chat" — same rule for every section).
    return groups.filter((g) => g.thread === thread || g.sections.includes(thread));
  }, [personal, thread, allRows, convoNames]);

  // Opened or arrived: pick the right first view once the rows are in.
  // A door's errand (?ask= prefill, ?build=1) opens a conversation ONCE —
  // consumed, so "← All conversations" afterwards really shows the list.
  const doorUsed = useRef('');
  useEffect(() => {
    if (!personal || loading || convoParam || autoConvo) return;
    if ((params.get('ask') || params.get('build') === '1') && doorUsed.current !== thread) {
      doorUsed.current = thread;
      setAutoConvo(params.get('ask') ? 'new' : (convos[0]?.id ?? 'new'));
      return;
    }
    // Arrived SEARCHING (the brief's search circle, ?search=1 — founder
    // 2026-10-12: "I pressed the search button in marketplace brain and it
    // took me to the middle of a conversation"): the auto-open stands down
    // so the LIST shows under the open field — a search lands on something
    // search-shaped, never inside an old exchange.
    if (searchOpen) return;
    if (convos.length === 0) setAutoConvo('new');
    else if (convos.length === 1 && convos[0].thread === thread) setAutoConvo(convos[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personal, loading, convoParam, autoConvo, convos.length, thread, searchOpen]);

  // Opening a conversation IS seeing it: bump the thread cursor, refresh
  // the rail badges, and remember this one as seen so its own pill drops
  // while the frozen cursorAt keeps the other pills honest.
  useEffect(() => {
    if (!personal || loading || !openConvo || openConvo === 'new' || !me) return;
    setSeenConvos((cur) => (cur.has(openConvo) ? cur : new Set(cur).add(openConvo)));
    void markThreadRead(thread).then(() => loadThreadBadges(me)).then(setCounts).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personal, loading, openConvo, me, thread]);

  // The page-beside-conversation split (profile/space threads) is the one
  // two-pane dress — "on desktop the right can be used for preview, if
  // there is one" (founder 2026-10-19).
  const paged = showPage && (thread === 'profile' || !!spaceId);
  const listMode = personal && !openConvo && !loading;
  const viewEntries = useMemo(() => {
    if (!personal) return posts;
    if (!openConvo) return [];
    if (openConvo === 'new') return [];
    // The loose fallback MUST match groupConvos' key (`loose:<thread>`) —
    // a bare 'loose' here is how the founder clicked a row and got an EMPTY
    // pane (2026-10-12: the dev-report announcement row had no convo_id;
    // every proactive note mints one now, but a legacy null row still opens).
    return posts.filter((p) => (p.convo_id ?? `loose:${p.thread}`) === openConvo);
  }, [personal, posts, openConvo]);
  const convoUnread = (c: { id: string; thread: string; entries: FeedPostRow[] }): number => {
    if (seenConvos.has(c.id)) return 0;
    const cursorAt = cursors[c.thread] ?? 0;
    const lastMine = Math.max(0, ...c.entries.filter((e) => e.author === 'member').map((e) => +new Date(e.created_at)));
    const floor = cursorAt > 0
      ? Math.max(cursorAt, lastMine)
      : Math.max(lastMine, Date.now() - 7 * 86_400_000);
    return c.entries.filter((e) => e.author === 'claude' && !isSnagNote(e.body) && +new Date(e.created_at) > floor).length;
  };

  useEffect(() => { feedSeen.current = 0; }, [thread, openConvo]);
  useEffect(() => {
    if (loading || listMode || viewEntries.length === 0) return;
    const first = feedSeen.current === 0;
    const grew = viewEntries.length > feedSeen.current;
    feedSeen.current = viewEntries.length;
    if (!first && !grew) return;
    const end = feedEndRef.current;
    if (!end) return;
    const nearFoot = end.getBoundingClientRect().top - window.innerHeight < 600;
    const lastIsMine = viewEntries[viewEntries.length - 1]?.author === 'member';
    // EVERY OPEN LANDS AT THE NEWEST WORDS (founder 2026-11-02: "in brain
    // convos, go to the bottom of the convo, instead of the top and making
    // the person scroll down" — reversing her 2026-10-12 open-at-top call;
    // the title + Rename stay one scroll up). Streams always landed here;
    // new entries while you watch still follow to the foot only when the
    // reader is near it or the newest words are their own send. ⚠ The
    // app's scroller is #root, not window.
    // The composer must stand WHOLE above the bottom nav (founder 2026-12-01:
    // "have the full say something above the fold and only as much of the
    // conversation as you can see above it") — scrollIntoView alone parks
    // the foot behind the fixed nav.
    const box = end.parentElement?.querySelector<HTMLElement>('.assist-composer') ?? null;
    if (first) {
      end.scrollIntoView({ block: 'end' });
      revealBelow(box, 'auto');
      // …BUT NEVER PAST THE START OF WHAT'S NEW (founder 2026-11-17: "it
      // should scroll to the unread message that the notification is
      // indicating"): if the first unseen reply's top was carried above the
      // fold by the bottom landing, start there instead.
      const c = { id: openConvo ?? thread, thread, entries: viewEntries };
      if (personal && convoUnread(c) > 0) {
        const cursorAt = cursors[thread] ?? 0;
        const lastMine = Math.max(0, ...viewEntries.filter((e) => e.author === 'member').map((e) => +new Date(e.created_at)));
        const floor = cursorAt > 0 ? Math.max(cursorAt, lastMine) : Math.max(lastMine, Date.now() - 7 * 86_400_000);
        const firstNew = viewEntries.find((e) => e.author === 'claude' && !isSnagNote(e.body) && +new Date(e.created_at) > floor);
        const el = firstNew ? document.querySelector<HTMLElement>(`[data-entry="${firstNew.id}"]`) : null;
        const topH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) || 64;
        if (el && el.getBoundingClientRect().top < topH) el.scrollIntoView({ block: 'start' });
      }
    }
    else if (nearFoot || lastIsMine) { end.scrollIntoView({ block: 'end', behavior: 'smooth' }); window.setTimeout(() => revealBelow(box, 'smooth'), 450); }
  }, [loading, listMode, viewEntries, thread, openConvo]);

  // THE DRAFT'S STATE, FOR THE BUTTONS (founder 2026-08-31): a Claude reply
  // that edited a page carries a page_edit marker, and the newest such reply
  // wears Preview + Publish. Whether a draft still EXISTS decides which —
  // published (or discarded) elsewhere, the buttons say "see it live"
  // instead of offering to publish nothing.
  const lastPageEdit = (() => {
    // Scans the entries ON SCREEN — in a conversation view, buttons never
    // hang on a reply the member isn't looking at.
    for (let i = viewEntries.length - 1; i >= 0; i--) {
      const p = viewEntries[i];
      if (p.author !== 'claude') continue;
      const mark = (p.attachments ?? []).find((a) => a.type === 'page_edit');
      if (mark && mark.type === 'page_edit') return { postId: p.id, mark };
    }
    return null;
  })();
  const [chatDraft, setChatDraft] = useState<'has' | 'none' | null>(null);
  const [pubBusy, setPubBusy] = useState(false);
  const [pubErr, setPubErr] = useState('');
  useEffect(() => {
    setPubErr('');
    if (!lastPageEdit) { setChatDraft(null); return; }
    let live = true;
    void readDraft(lastPageEdit.mark.subject, lastPageEdit.mark.id)
      .then((d) => { if (live) setChatDraft(d ? 'has' : 'none'); })
      .catch(() => { if (live) setChatDraft(null); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastPageEdit?.postId]);
  const editPageUrl = (draft: boolean) => {
    if (!lastPageEdit) return '';
    const { subject, id: sid, tab } = lastPageEdit.mark;
    const base = subject === 'space' ? `/spaces/${sid}` : `/members/${sid}`;
    return `${base}?preview=1${draft ? '&draft=1' : ''}${tab ? `&ptab=${encodeURIComponent(tab)}` : ''}`;
  };
  async function publishFromChat() {
    if (!lastPageEdit) return;
    setPubBusy(true); setPubErr('');
    try {
      const res = await publishDraft(lastPageEdit.mark.subject, lastPageEdit.mark.id);
      if (res.ok) setChatDraft('none');
      else setPubErr(res.error ?? 'Could not publish.');
    } finally { setPubBusy(false); }
  }

  // THE TREASURY DOOR (founder 2026-10-06: "link to the Ai assistant in
  // countryman stable's account, which it will switch you to and then drop
  // you in their current-cy chat"). The button flips the hat IN PLACE (the
  // never-navigate-to-a-personal-page-mid-act rule) and lands in the
  // space's own Current-cy room. The consent variant first turns the named
  // switch back on — the PERSON taps; the server only ever offered.
  const [doorBusy, setDoorBusy] = useState(false);
  const [doorErr, setDoorErr] = useState('');
  // Which copy_text button last copied (founder 2026-11-02: "have it check
  // when its copied to clipboard") — the check is the receipt.
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  async function enterTreasury(att: Extract<NonNullable<FeedPostRow['attachments']>[number], { type: 'space_thread' | 'space_consent' }>) {
    if (doorBusy) return;
    setDoorBusy(true); setDoorErr('');
    try {
      if (att.type === 'space_consent') {
        if (att.which === 'member') {
          // Their own per-space switch: all-on is the absence of rows, so
          // turning back on DELETES — awaited here, so the room's first
          // message never races the consent it rides on.
          const { error } = await supabase.from('assistant_consent').delete()
            .match({ profile_id: me, scope_type: 'space', scope_id: att.id });
          if (error) throw error;
          setConsent('space', att.id, true);   // keep the local cache honest
        } else {
          // The space's own switch — steward-flippable (they are one, the
          // server checked before offering this door).
          const { error } = await supabase.from('spaces')
            .update({ assistant_enabled: true }).eq('id', att.id);
          if (error) throw error;
        }
      }
      const { data } = await supabase.from('spaces').select('avatar_url').eq('id', att.id).maybeSingle();
      setActor({
        type: 'space', id: att.id, name: att.name,
        kind: att.kind as SpaceKind,
        avatarUrl: (data as { avatar_url?: string | null } | null)?.avatar_url ?? null,
      });
      const next = new URLSearchParams(params);
      next.set('thread', spaceThreadId(att.id, 'currentcy'));
      next.delete('convo'); next.delete('page'); next.delete('ask');
      setParams(next);   // a push — stepping into the space's room IS a step
    } catch (e) {
      console.error(e);
      setDoorErr('Could not open the room — try once more.');
    } finally { setDoorBusy(false); }
  }

  // ENLIVENED IN THE MOMENT (founder 2026-08-31: "once the conversation
  // generates an actual content post to the section, even if done via the
  // claude builder, it goes from gray to darker gray"): re-check section
  // presence on every Claude reply, since a reply is when created content
  // would have just landed. Six head-count reads — cheap enough to re-ask.
  const claudeReplies = posts.filter((p) => p.author === 'claude').length;
  useEffect(() => {
    if (!me) return;
    let live = true;
    void loadSectionPresence(me).then((s) => { if (live) setSetup(s); }).catch(() => {});
    return () => { live = false; };
  }, [me, claudeReplies]);

  // FELLOW STEWARDS in a space's shared build thread (founder 2026-11-08):
  // whoever else wrote here is named and faced, so every admin can see who
  // asked for what — the thread belongs to the space's stewards together.
  const [peers, setPeers] = useState<Record<string, { name: string; url: string | null }>>({});
  const peerIds = useMemo(() => [...new Set(posts
    .filter((p) => p.author === 'member' && p.profile_id && p.profile_id !== me)
    .map((p) => p.profile_id as string))].sort().join(','), [posts, me]);
  useEffect(() => {
    if (!peerIds) return;
    void supabase.from('profiles').select('id, full_name, avatar_url').in('id', peerIds.split(','))
      .then(({ data }) => {
        const next: Record<string, { name: string; url: string | null }> = {};
        for (const r of (data as { id: string; full_name: string | null; avatar_url: string | null }[] | null) ?? []) {
          next[r.id] = { name: r.full_name || 'A fellow steward', url: r.avatar_url };
        }
        setPeers(next);
      });
  }, [peerIds]);

  useEffect(() => {
    if (!me) return;
    void supabase.from('profiles').select('id, avatar_url').in('id', [me, CLAUDE_PROFILE_ID])
      .then(({ data }) => {
        const rows = (data as { id: string; avatar_url: string | null }[] | null) ?? [];
        setAvatars({
          me: rows.find((r) => r.id === me)?.avatar_url,
          claude: rows.find((r) => r.id === CLAUDE_PROFILE_ID)?.avatar_url,
        });
      });
  }, [me]);

  const [readingId, setReadingId] = useState<string | null>(null);
  // Realtime: Claude's reply lands without a manual refresh.
  useEffect(() => {
    if (!me) return;
    const channel = supabase
      .channel(`assistant-feed:${me}`)
      .on(
        'postgres_changes',
        // A space's shared build thread listens to the THREAD — a fellow
        // steward's words (and Claude's answer to them) land live too.
        { event: 'INSERT', schema: 'public', table: 'assistant_feed_posts',
          filter: isSharedSpaceThread(thread) ? `thread=eq.${thread}` : `profile_id=eq.${me}` },
        (payload) => {
          const row = payload.new as FeedPostRow;
          if ((row.thread ?? 'general') !== thread) {
            // Another thread's business — the rail's badge speaks, and
            // General's history log stays live (it lists every thread).
            if (thread === 'general' && !spaceIdOfThread(row.thread)) {
              setAllRows((cur) => (cur.some((p) => p.id === row.id) ? cur : [...cur, row]));
            }
            void loadThreadBadges(me).then(setCounts);
            return;
          }
          // Landing in the CONVERSATION on screen: you're seeing it, so the
          // cursor follows and no badge ever claims it later. Landing in
          // another conversation of this thread — list or elsewhere — the
          // pill is exactly what should speak.
          const seeing = !spaceId
            ? openConvoRef.current !== null && openConvoRef.current === (row.convo_id ?? `loose:${row.thread}`)
            : true;
          if (seeing) void markThreadRead(thread).then(() => loadThreadBadges(me)).then(setCounts).catch(() => {});
          else void loadThreadBadges(me).then(setCounts);
          setPosts((cur) => (cur.some((p) => p.id === row.id) ? cur : [...cur, row]));
          setAllRows((cur) => (cur.some((p) => p.id === row.id) ? cur : [...cur, row]));
          // Claude has just spoken in a page-building thread (yours or a
          // space's) — reload the frame beside the conversation so you SEE
          // the change rather than being told about it.
          if ((thread === 'profile' || spaceId) && row.author === 'claude') setPageNonce((n) => n + 1);
          // VOICE MODE: the reply is read aloud, then the box listens again.
          if (row.author === 'claude' && seeing && !isSnagNote(row.body)) void voiceReply(row.body);
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [me, thread]);

  // CTRL-F IN AN OPEN CONVERSATION (founder 2026-10-12: "I love how control
  // f allows for highlighting of words"): hits are MARKED in place and the
  // view jumps to the first one — nothing hides, because the words AROUND a
  // hit are the point. The LIST still filters to matching conversations.
  const visible = viewEntries;
  useEffect(() => {
    if (!q.trim() || listMode) return;
    const t = window.setTimeout(() => {
      document.querySelector('.afeed__list .afeed__hl')
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 150);
    return () => window.clearTimeout(t);
  }, [q, listMode, openConvo]);
  // The list searches CONVERSATIONS — title or any words inside.
  const visibleConvos = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return convos;
    return convos.filter((c) => c.title.toLowerCase().includes(needle)
      || c.entries.some((e) => e.body.toLowerCase().includes(needle)));
  }, [q, convos]);

  // THE THINKING WHEEL (founder 2026-08-22: "is he still thinking or is
  // there a bug?"). Derived, not tracked: if the thread's newest entry is
  // the member's and young, Claude is composing — show the pulse. If it's
  // the member's and stale, the reply was LOST (the trigger fires once, no
  // retry) — say so honestly instead of spinning forever. Derivation means
  // reloads and arriving from a brief's composer show the right state too.
  const THINKING_MS = 90_000;          // replies land well inside this
  const STALE_NOTE_MS = 60 * 60_000;   // older than an hour is just history
  const [nowTick, setNowTick] = useState(() => Date.now());
  const lastPost = viewEntries[viewEntries.length - 1];
  const lastIsMine = !!lastPost && lastPost.author === 'member';
  const lastAge = lastIsMine ? nowTick - new Date(lastPost.created_at).getTime() : Infinity;
  const thinking = lastIsMine && lastAge < THINKING_MS;
  const replyLost = lastIsMine && lastAge >= THINKING_MS && lastAge < STALE_NOTE_MS;
  useEffect(() => {
    if (!lastIsMine || lastAge >= STALE_NOTE_MS) return;
    const t = setInterval(() => setNowTick(Date.now()), 3000);
    return () => clearInterval(t);
  }, [lastIsMine, lastAge >= STALE_NOTE_MS, viewEntries.length]);

  async function send(text: string, images?: string[]) {
    // YOUR OWN MESSAGE NEVER RIDES THE WEBSOCKET (founder 2026-10-05: "I
    // just typed to you and it disappeared" — the insert succeeded, but the
    // screen waited for the realtime echo, and a dropped socket showed
    // nothing). Append the stored row directly; the realtime handler's
    // id-dedup makes its later echo a no-op. Claude's reply still arrives
    // by realtime, with the honest reply-lost note as its backstop.
    //
    // CONVERSATIONS: continuing the open one carries its id; a fresh one
    // ('new', or a legacy loose bucket) mints — and the URL then names the
    // real conversation (replace, not push: becoming real isn't a step).
    // Space build threads stay one continuous stream (convo null).
    // A loose bucket (legacy null-convo rows) can't be continued — its id
    // isn't a real uuid, and passing it would fail the insert. A send from
    // one starts a fresh conversation instead.
    const continuing = personal && openConvo && openConvo !== 'new' && !openConvo.startsWith('loose')
      ? openConvo : undefined;
    const row = await postToAssistantFeed(text, undefined, thread, images,
      personal ? continuing : null, litSec ? [litSec] : undefined);
    setPosts((cur) => (cur.some((p) => p.id === row.id) ? cur : [...cur, row]));
    setAllRows((cur) => (cur.some((p) => p.id === row.id) ? cur : [...cur, row]));
    if (personal && row.convo_id && convoParam !== row.convo_id) {
      const next = new URLSearchParams(params);
      next.set('convo', row.convo_id);
      setParams(next, { replace: true });
    }
  }

  // NAMING A CONVERSATION (founder 2026-10-12): the chosen name overlays the
  // first-words title; clearing it hands the title back to the words. An
  // unchanged derived title is never written — only a deliberate choice is.
  async function writeName(convoId: string, value: string) {
    const t = value.trim().replace(/\s+/g, ' ').slice(0, 120);
    const chosen = convoNames[convoId];
    const derived = convos.find((c) => c.id === convoId)?.title ?? '';
    if (t === (chosen ?? '') || (!chosen && t === derived)) return;
    try {
      await renameConvo(convoId, t);
      setConvoNames((cur) => {
        const next = { ...cur };
        if (t) next[convoId] = t; else delete next[convoId];
        return next;
      });
    } catch (e) { console.error(e); }
  }
  async function saveName(value: string) {
    setNameEdit(false);
    if (openConvo) await writeName(openConvo, value);
  }

  const startNewConvo = () => {
    const next = new URLSearchParams(params);
    next.set('convo', 'new');
    setParams(next);
  };
  // The whole brain = the Home brief: summary + every conversation
  // (founder 2026-10-13 — one click, never a bare log).
  const openGeneralLog = () => navigate('/assistant?section=home');
  const openConvoRow = (c: (typeof convos)[number]) => {
    // A foreign-thread row (General's history log) opens IN its own
    // thread — the conversation lives where it was formed.
    const next = new URLSearchParams(params);
    if (c.thread !== thread) next.set('thread', c.thread);
    next.set('convo', c.id);
    setParams(next);
  };
  const convoRow = (c: (typeof convos)[number]) => {
    const unread = convoUnread(c);
    // RENAME ON THE ROW (founder 2026-10-12: "no way to edit the title
    // easily, can we add that in here"): a quiet worded button beside the
    // title — the convohead's grammar, no mystery glyph. The row is a div
    // so the rename button inside stays valid HTML; keyboard opens via
    // Enter/Space on the row itself.
    const renaming = rowRename === c.id;
    const nameable = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(c.id);
    return (
      <div
        className={'afeed__convo' + (c.id === openConvo ? ' is-open' : '')}
        key={c.id}
        role="button"
        tabIndex={0}
        onClick={() => { if (!renaming) openConvoRow(c); }}
        onKeyDown={(e) => {
          if (renaming) return;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openConvoRow(c); }
        }}
      >
        <div className="afeed__convo-main">
          {renaming ? (
            <input
              className="afeed__convo-rename-input"
              autoFocus
              defaultValue={convoNames[c.id] ?? ''}
              maxLength={120}
              placeholder={c.title}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') { void writeName(c.id, (e.target as HTMLInputElement).value); setRowRename(null); }
                if (e.key === 'Escape') setRowRename(null);
              }}
              onBlur={(e) => { void writeName(c.id, e.target.value); setRowRename(null); }}
            />
          ) : (
            <span className="afeed__convo-titlerow">
              <p className="afeed__convo-title">{hl(c.title)}</p>
              {nameable && (
                <button
                  className="afeed__convo-rename"
                  onClick={(e) => { e.stopPropagation(); setRowRename(c.id); }}
                >
                  Rename
                </button>
              )}
              <button
                className={'afeed__convo-rename afeed__convo-del' + (rowDel === c.id ? ' is-armed' : '')}
                onClick={(e) => { e.stopPropagation(); if (rowDel === c.id) void removeConvo(c); else setRowDel(c.id); }}
                onBlur={() => setRowDel((d) => (d === c.id ? null : d))}
              >
                {rowDel === c.id ? 'Delete for good?' : 'Delete'}
              </button>
            </span>
          )}
          <p className="afeed__convo-snippet">
            {(() => {
              // Searching: the row surfaces the words AROUND the hit, the
              // match marked — iPhone-messages' grammar (founder 2026-10-12).
              const snip = matchSnippet(c);
              if (snip) return hl(snip);
              return (c.last.author === 'claude' ? 'Claude: ' : 'You: ')
                + ((c.last.body || '').replace(/\*\*/g, '').trim().replace(/\s+/g, ' ') || 'a photo').slice(0, 90);
            })()}
          </p>
        </div>
        <div className="afeed__convo-side">
          {/* Section marks, several at once — like a post's areas
              (founder 2026-10-07; replaces the text tag). */}
          {c.sections.length > 0 && (
            <span className="afeed__convo-icons" aria-label={c.sections.map(sectionLabel).join(', ')}>
              {c.sections.map((s) => <Icon key={s} name={sectionIcon(s) as IconName} size={13} />)}
            </span>
          )}
          <span className="afeed__convo-when">{timeAgo(c.last.created_at)}</span>
          {unread > 0 && <em className="afeed__convo-pill">{unread}</em>}
        </div>
      </div>
    );
  };

  // The thread doors render in TWO homes — the phone's horizontal rail and
  // the desktop nav column's wrapping grid — one set of buttons, so they
  // can never drift.
  const threadButtons = (
    <>
      {/* THE ONE FIXED RAIL (founder 2026-11-02, superseding the 10-21
          offRail call): every section in one consistent order, the
          bottom-nav sections standing — Drive and Maps ride as brief-only
          brains (no thread, so no badge and never "on" here); the open
          thread's circle lights in place. */}
      {[...BRAIN_RAIL, ...TOPIC_RAIL.filter((x) => topics.includes(x.section) || x.section === litSec)].map((it) => {
        const t = it.thread ? ASSISTANT_THREADS.find((th) => th.id === it.thread) : null;
        const off = t && setup ? !setup[t.id] : false;
        return (
          <button
            key={it.section}
            className={'afeed__thread' + ((litSec ? it.section === litSec : t && t.id === thread) ? ' is-on' : '') + (off ? ' is-off' : '')}
            data-tip={it.label}
            aria-label={it.label}
            onClick={() => {
              // Every brain door lands on that section's BRIEF now —
              // summary, seam, conversations, one click (founder
              // 2026-10-13). A PUSH, never a replace (2026-10-05): Back
              // still returns to the conversation you left, words intact.
              navigate(`/assistant?section=${it.section}`);
            }}
          >
            <Icon name={it.icon as IconName} size={16} />
            {/* No badge on the thread that's on screen — you're reading it. */}
            {t && t.id !== thread && counts[t.id] ? <em>{counts[t.id]}</em> : null}
          </button>
        );
      })}
      {/* A space's build thread joins the rail while you're in it — a
          dynamic room, not one of the six standing ones; it wears the
          space's own face. */}
      {spaceId && (
        <button className="afeed__thread afeed__thread--space is-on" data-tip={sctx?.name ?? 'This space'} aria-label={sctx?.name ?? 'This space'}>
          <Avatar id={spaceId} name={sctx?.name ?? 'This space'} url={sctx?.avatarUrl} size={30} />
          {/* Its thread is the one on screen — no badge on what you're reading. */}
        </button>
      )}
    </>
  );

  // SEARCH DIGS INTO THE WORDS (founder 2026-10-12: "can it dig into and
  // highlight sub text within conversations, like text message searches in
  // iphone?"): every hit of the typed words wears a small peach mark —
  // in list titles, in the matched snippet a row surfaces, and in the open
  // conversation's bubbles.
  const needle = q.trim();
  const hl = (text: string) => {
    if (!needle) return text;
    const out: (string | ReactElement)[] = [];
    const lower = text.toLowerCase(); const ln = needle.toLowerCase();
    let i = 0; let k = 0;
    let idx = lower.indexOf(ln);
    while (idx >= 0) {
      if (idx > i) out.push(text.slice(i, idx));
      out.push(<mark className="afeed__hl" key={k++}>{text.slice(idx, idx + needle.length)}</mark>);
      i = idx + needle.length;
      idx = lower.indexOf(ln, i);
    }
    out.push(text.slice(i));
    return out;
  };
  // The iPhone-messages snippet: when the match lives INSIDE a conversation,
  // the row shows the words around the hit instead of the last message.
  const matchSnippet = (c: (typeof convos)[number]): string | null => {
    if (!needle) return null;
    const ln = needle.toLowerCase();
    for (const e of c.entries) {
      const body = (e.body || '').replace(/\s+/g, ' ');
      const idx = body.toLowerCase().indexOf(ln);
      if (idx >= 0) {
        const start = Math.max(0, idx - 28);
        return (start > 0 ? '…' : '') + body.slice(start, idx + needle.length + 64);
      }
    }
    return null;
  };

  // THE TOOLS LIVE LEFT, HOME'S ORDER (founder 2026-10-12 markup: "Search
  // feels like from a design standpoint it should be on the left, and with
  // a '+' for new convos next to it… have the brain UI look like the main
  // feed and sub section UI"): search · ⊕ as 34px circles leading their own
  // row — the Marketplace/Concierge tool grammar — replacing the lone
  // search circle that sat at the header's right. ONE set, two homes
  // (the threadButtons rule): the phone flow and the desktop nav column.
  const toolsRow = (
    <div className="afeed__tools">
      <button
        className={'afeed__search-btn' + (searchOpen ? ' is-on' : '')}
        onClick={() => setSearchOpen((o) => !o)}
        aria-expanded={searchOpen}
        aria-label="Search this feed" data-tip="Search"
      >
        <Icon name="search" size={16} />
      </button>
      {personal && (
        <button className="afeed__search-btn" onClick={startNewConvo} aria-label="New conversation" data-tip="New conversation">
          <Icon name="plus" size={16} />
        </button>
      )}
      {/* THE LIT BRAIN (founder 2026-11-02: "the brain should be highlighted
          and on the top row") — you're inside the brain, so it reads
          selected; tapping it opens the WHOLE brain (the home brief). */}
      {personal && (
        <button className="afeed__search-btn afeed__brainlit" onClick={() => navigate('/assistant?section=home')}
          aria-label="The whole brain — every conversation" data-tip="Assistant">
          <Icon name="brain" size={16} />
        </button>
      )}
    </div>
  );
  const searchPanel = searchOpen && (
    <>
      <div className="afeed__search">
        <Icon name="search" size={14} />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search your history with Claude…"
        />
        {q && (
          <button onClick={() => setQ('')} aria-label="Clear">
            <Icon name="close" size={13} />
          </button>
        )}
      </div>
      {/* THE SUMMARY DOOR (founder 2026-10-12: "a summary of relevant
          back and forth surrounding stripe throughout the time I've
          been on the platform"): the search FINDS and MARKS; this hands
          the same words to Claude, who reads across every conversation
          (search_my_history) and weaves the summary — as a conversation
          of its own, so it can be continued and named. The composer
          arrives prefilled, unsent: the member presses go. */}
      {personal && q.trim() && (
        <button
          className="afeed__sumbtn"
          onClick={() => {
            const topic = q.trim();
            const next = new URLSearchParams(params);
            next.set('convo', 'new');
            next.set('ask', `Summarize everything we've discussed about "${topic}" — the relevant back and forth across my conversations, with rough dates and where things stand now.`);
            setParams(next);
            setSearchOpen(false);
            setQ('');
          }}
        >
          ✨ Ask Claude to summarize everything about &ldquo;{q.trim()}&rdquo; ›
        </button>
      )}
    </>
  );

  return (
    <div className={'afeed' + (paged ? ' afeed--paged' : '') + (inCompanion() ? ' afeed--companion' : '')}>
      {builderMode ? (
        /* A TRUE TOGGLE, FROZEN (founder 2026-09-09: "let's have a toggle
           back to manual mode frozen in the upper bar, instead of the
           inconsistency now where building with claude disappears the
           manual mode button" — with Back to profile frozen above it, since
           the thread's scroll history gets long). Same segmented control as
           the manual builder, Claude side lit; the manual side switches. */
        <div className="afeed__buildhead">
          <div className="afeed__buildbar">
            <button className="btn" onClick={() => navigate(`/spaces/${spaceId}?manage=1`)}>
              ← Back to profile
            </button>
          </div>
          <BuildModeSplit
            mode="claude"
            back={back ?? `/spaces/${spaceId}?manage=1&build=public`}
            space={{ id: spaceId!, name: sctx?.name ?? 'this space' }}
          />
        </div>
      ) : null}

      {/* YOUR BRAIN, under its mark (founder 2026-12-02: "it says below each of
          the other screens, Concierge, Events… it should say below the brain,
          your AI Partner, in the same beautiful cursive"): the top bar's brain IS
          the picture, so the head is the centred title, no second face. */}
      <header className={'afeed__head' + (builderMode ? '' : ' afeed__head--brain')}>
        {builderMode && <Avatar id={CLAUDE_PROFILE_ID} name="Claude" url={avatars.claude} size={44} />}
        <div className="afeed__head-text">
          <h1 className={builderMode ? 'afeed__title' : 'myc__title'}>{builderMode ? 'Public Profile Builder' : 'Your AI Partner'}</h1>
          {/* The assistant's PROFILE, same grammar as the brief screen
              (founder 2026-09-13: every assistant surface wears the identity
              + the gray blurb — "the profile and chat blurb"). */}
          {/* The weave blurb under "Your AI Partner" is retired (founder
              2026-12-03: "pretty nonsensical, for now, let's remove it");
              only a space's own rooms keep a line naming whose they are. */}
          {(builderMode || spaceId) && (
          <p className="afeed__sub">
            {builderMode
              ? `Build with Claude — ${possessive(sctx?.name ?? 'this space')} website changes beside the conversation.`
              : spaceRoom === 'currentcy'
              ? `${possessive(sctx?.name ?? 'This space')} Current-cy room — its treasury, its moves, kept with the ${sctx?.kind ?? 'space'}.`
              : `${possessive(sctx?.name ?? 'This space')} build thread — its page, its story, kept with the ${sctx?.kind ?? 'space'}.`}
          </p>
          )}
        </div>
      </header>

      {/* Search + ⊕, LEFT, above the rail — the section-tools grammar. */}
      {!builderMode && toolsRow}
      {searchPanel}

      {/* The threads as SECTION DOORS (founder 2026-08-31: "replace the text
          boxes with the icons for each space"): each thread wears its
          section's own mark — the circle grammar, "a circle is something you
          open" — with its message tally at the upper right, TopBar-badge
          style. A section with nothing in it yet reads GRAY until it's set
          up; General is always lit, it's the front door. */}
      {/* The rail SAYS it scrolls now (founder 2026-10-05, circling the
          eighth icon cut at the phone's edge: "have the same scroll prompt
          as homepage, so people know to toggle") — ScrollHintRow in hide
          mode, the icon-circle grammar: no half-cut icon, a chevron BUTTON
          marking each direction that has more. ⚠ Run scripts/check-rows.mjs
          after touching this row. Desktop stacks the SAME rail over the
          conversation (founder 2026-10-19 — the two-column nav is retired;
          the chat goes under the icons at every width). */}
      {!builderMode && (
      <ScrollHintRow className="afeed__threads h-scroll" ariaLabel="Assistant threads">
        {threadButtons}
      </ScrollHintRow>
      )}

      {/* THE WAY BACK TO MANUAL (founder 2026-11-02, with Calendar settings'
          Edit-with-AI hand-off: "you should have a 'return to manual mode'
          link in the Ai chat that returns you to manual with all the Ai
          edits selected in manual mode") — both modes write the same rows
          (the shared-state rule), so the settings screen already holds
          everything the assistant set the moment it loads. */}
      {/* Only the first line is the LINK; the explanation sits under it as
          plain text (founder 2026-11-02 markup: "have the link only apply
          to the first line, everything after the hyphen is just text below
          the link, and you can get rid of the hyphen"). */}
      {/* ONE IDIOM, BOTH SIDES (founder 2026-11-02, resolving her own
          markup: "let's resolve the design inconsistency and do one or the
          other with 'return to manual mode' versus the toggle… I think I
          prefer the toggle"): the calendar thread wears the SAME
          Set-up-manually | Edit-with-AI toggle Calendar settings does — AI
          side lit here, the manual side switching back. Both modes write
          the same rows (the shared-state rule), so the quiet line under it
          stays the honest promise. */}
      {thread === 'calendar' && !spaceRoom && (
        <div className="afeed__manualtoggle">
          <div className="view-toggle-row">
            <span className="view-toggle" role="group" aria-label="How to set up your calendar">
              <button type="button" className="view-toggle__side" onClick={() => navigate('/calendar/settings')}>Set up manually</button>
              <button type="button" className="view-toggle__side is-on">Edit with AI</button>
            </span>
          </div>
          <span className="afeed__manualtoggle-sub">Everything set here is already in your Calendar settings.</span>
        </div>
      )}

      {/* Building your presence happens HERE, in the profile thread, rather
          than off in a screen of its own (founder 2026-08-11). The working
          panels belong to a CONVERSATION — the list stays a clean list. */}
      {thread === 'profile' && !listMode && (
        <>
          <div className="afeed__split">
            <button
              className={'afeed__split-side' + (!showPage ? ' is-on' : '')}
              onClick={() => setShowPage(false)}
            >
              Talk to Claude
            </button>
            <button
              className={'afeed__split-side' + (showPage ? ' is-on' : '')}
              onClick={() => { setShowPage(true); setPageNonce((n) => n + 1); }}
            >
              Your page
            </button>
          </div>
          {showPage ? (
            // The page beside the conversation, the way this session works:
            // ask, and watch it change. The frame is the REAL page, keyed on
            // pageNonce so it reloads the moment Claude reports an edit.
            // Only from the desktop breakpoint up — a whole page squeezed
            // into a phone-width frame teaches nobody anything, so small
            // screens get the honest door instead.
            <div className="afeed__page">
              <iframe
                className="afeed__page-frame"
                key={pageNonce}
                src={`/members/${me}?preview=1&embed=1`}
                title="Your public page"
              />
              <div className="afeed__page-foot">
                <button
                  className="afeed__page-refresh"
                  onClick={() => setPageNonce((n) => n + 1)}
                >
                  Refresh
                </button>
                <button
                  className="afeed__page-refresh"
                  onClick={() => window.open(`/members/${me}?preview=1`, '_blank')}
                >
                  Open in a new tab
                </button>
              </div>
              <p className="afeed__page-note afeed__page-note--wide">
                This is your page as visitors see it. Tell Claude what to change
                and it updates here.
              </p>
              <p className="afeed__page-note afeed__page-note--narrow">
                A whole page doesn&rsquo;t fit beside a conversation on a phone —
                open it in its own tab and flip between the two.
              </p>
            </div>
          ) : (
            <>
              {ctx && (
                <div className="afeed__ctx">
                  <p className="afeed__ctx-lead">
                    What I&rsquo;m working from{ctx.canEdit ? '' : ' — I can suggest, but not change anything yet'}:
                  </p>
                  <ul className="afeed__ctx-list">
                    <li>
                      <span>Tagline</span>
                      {ctx.tagline ? <em>&ldquo;{ctx.tagline}&rdquo;</em> : <em className="afeed__ctx-none">none yet</em>}
                    </li>
                    <li>
                      <span>Story</span>
                      {ctx.storyWords
                        ? <em>{ctx.storyWords} words{ctx.homeSummary ? ', with its own Home welcome' : ', Home opens with its first two paragraphs'}</em>
                        : <em className="afeed__ctx-none">nothing written</em>}
                    </li>
                    <li>
                      <span>What you offer</span>
                      {ctx.categories.length
                        ? <em>{ctx.categories.join(', ')}</em>
                        : <em className="afeed__ctx-none">nothing picked</em>}
                    </li>
                    <li>
                      <span>Contact</span>
                      {ctx.contactFilled.length
                        ? <em>{ctx.contactFilled.join(', ')}{ctx.contactEmpty.length ? ` · empty: ${ctx.contactEmpty.join(', ')}` : ''}</em>
                        : <em className="afeed__ctx-none">all empty</em>}
                    </li>
                  </ul>
                  {!ctx.canEdit && armOffer}
                </div>
              )}
              <SnapshotPanel back={back} openInitially={params.get('build') === '1'} onDone={() => { void load(); setPageNonce((n) => n + 1); }} />
            </>
          )}
        </>
      )}

      {/* A SPACE'S build thread (founder 2026-08-22): the same page-beside-
          conversation shape the profile thread has, about the space. The
          Current-cy room skips all of it — a money room has no page pane,
          no context card, no edit tools (founder 2026-10-06). */}
      {spaceId && !spaceRoom && (
        <>
          {/* In builder mode the split is gone (founder 2026-08-31: "too
              busy") — Preview under Claude's replies opens the page in its
              own tab instead. */}
          {!builderMode && (
          <div className="afeed__split">
            <button
              className={'afeed__split-side' + (!showPage ? ' is-on' : '')}
              onClick={() => setShowPage(false)}
            >
              Talk to Claude
            </button>
            <button
              className={'afeed__split-side' + (showPage ? ' is-on' : '')}
              onClick={() => { setShowPage(true); setPageNonce((n) => n + 1); }}
            >
              {possessive(sctx?.name ?? 'The space')} page
            </button>
          </div>
          )}
          {showPage ? (
            <div className="afeed__page">
              <iframe
                className="afeed__page-frame"
                key={pageNonce}
                src={`/spaces/${spaceId}?preview=1&embed=1`}
                title={`${possessive(sctx?.name ?? 'The space')} public page`}
              />
              <div className="afeed__page-foot">
                <button className="afeed__page-refresh" onClick={() => setPageNonce((n) => n + 1)}>
                  Refresh
                </button>
                <button className="afeed__page-refresh" onClick={() => window.open(`/spaces/${spaceId}?preview=1`, '_blank')}>
                  Open in a new tab
                </button>
              </div>
              <p className="afeed__page-note afeed__page-note--wide">
                This is the page as visitors see it.
              </p>
              <p className="afeed__page-note afeed__page-note--narrow">
                A whole page doesn&rsquo;t fit beside a conversation on a phone —
                open it in its own tab and flip between the two.
              </p>
            </div>
          ) : sctx && (
            <div className="afeed__ctx">
              <p className="afeed__ctx-lead">
                What I&rsquo;m working from{sctx.canEdit ? '' : ' — I can suggest, but not change anything yet'}:
              </p>
              <ul className="afeed__ctx-list">
                <li>
                  <span>Tagline</span>
                  {sctx.tagline ? <em>&ldquo;{sctx.tagline}&rdquo;</em> : <em className="afeed__ctx-none">none yet</em>}
                </li>
                <li>
                  <span>Story</span>
                  {sctx.storyWords
                    ? <em>{sctx.storyWords} words{sctx.homeSummary ? ', with its own Home welcome' : ', Home opens with its first two paragraphs'}</em>
                    : <em className="afeed__ctx-none">nothing written</em>}
                </li>
                <li>
                  <span>Description</span>
                  {sctx.hasDescription ? <em>written</em> : <em className="afeed__ctx-none">none yet</em>}
                </li>
                <li>
                  <span>Contact</span>
                  {sctx.contactFilled.length
                    ? <em>{sctx.contactFilled.join(', ')}{sctx.contactEmpty.length ? ` · empty: ${sctx.contactEmpty.join(', ')}` : ''}</em>
                    : <em className="afeed__ctx-none">all empty</em>}
                </li>
              </ul>
              {!sctx.aiEnabled ? (
                <p className="afeed__ctx-off">
                  {sctx.name} has its assistant switched off, so nothing here is
                  read or written for it. Its stewards can turn that back on in
                  Admin&nbsp;&rarr;&nbsp;Privacy.
                </p>
              ) : !sctx.isAdmin ? (
                <p className="afeed__ctx-off">
                  You&rsquo;re not a steward of {sctx.name} — I can help you take
                  part in it, but its page belongs to its admins.
                </p>
              ) : !sctx.canEdit && armOffer}
            </div>
          )}
        </>
      )}

      {/* THE LIST OF CONVERSATIONS (founder 2026-10-05: the email grammar —
          "a chronological order, most recent to oldest, of only chats that
          pertain to Marketplace"). Each row is one exchange, titled by its
          own first words — the self-organizing part she liked, kept. */}
      {listMode && (
        <div className="afeed__convos">
          {/* The ⊕ lives in the tools row beside Search now (founder
              2026-10-12) — no second new-conversation button in the list. */}
          {loading && <p className="afeed__muted">Loading…</p>}
          {!loading && visibleConvos.length === 0 && q.trim() !== '' && (
            <p className="afeed__muted">No conversations match &ldquo;{q}&rdquo;.</p>
          )}
          {visibleConvos.map(convoRow)}
          {/* THE GENERAL LOG IS ONE CLICK AWAY (founder 2026-10-07: "you
              can also click something to go to the general, chronological
              thread"): every section's list carries the door to the
              everything-log. */}
          {thread !== 'general' && (
            <button className="afeed__alllog" onClick={openGeneralLog}>
              <span className="link-cue">See every conversation — the General log</span> ›
            </button>
          )}
        </div>
      )}

      {/* The worded all-conversations chip retired 2026-11-02 — the TopBar's
          universal arrow carries the same walk (the Signal-thread shape):
          open conversation → the section's brief, list + status update. */}

      {/* THE CONVERSATION'S NAME (founder 2026-10-12: "name a convo, like
          you can name a file? So we can organize them?"): the open exchange
          wears its title — the chosen name, or its own first words — with a
          quiet Rename beside it. A name is organization enough: the list
          sorts by freshness and the sections wear their icons. */}
      {!listMode && personal && openConvo && !loading && (() => {
        const fresh = openConvo === 'new';
        const cur = fresh ? undefined : convos.find((c) => c.id === openConvo);
        const canName = !fresh && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(openConvo);
        const title = fresh ? 'New conversation' : (convoNames[openConvo] ?? cur?.title ?? '');
        if (!title && !nameEdit) return null;
        // WHERE THIS CONVERSATION HAS BEEN (founder 2026-12-05: "I would
        // have the event icon in the upper right. And then if it goes to
        // Marketplace or other places, then you'll pull in all of those
        // icons"): the filing thread or the section it came from, plus
        // every section its replies touched — the list's icon set, here.
        const icons: string[] = [...(cur?.sections ?? [])];
        const origin = litSec || (thread !== 'general' ? thread : '');
        if (origin && !icons.includes(origin)) icons.unshift(origin);
        return (
          <div className="afeed__convohead afeed__convohead--sticky">
            {/* THE OLD CONVERSATIONS ARE ONE TAP AWAY (founder 2026-12-05: "I
                don't know where the historical conversations went") — the
                section's brief lists every one. */}
            <button className="afeed__convohead-all" title="All conversations" aria-label="All conversations"
              onClick={() => navigate(`/assistant?section=${litSec || (thread === 'general' ? 'home' : thread)}#conversations`)}>
              <Icon name="queue" size={15} />
            </button>
            {nameEdit ? (
              <input
                className="afeed__convohead-input"
                autoFocus
                defaultValue={convoNames[openConvo] ?? ''}
                maxLength={120}
                placeholder={title || 'Name this conversation'}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void saveName((e.target as HTMLInputElement).value);
                  if (e.key === 'Escape') setNameEdit(false);
                }}
                onBlur={(e) => { if (nameEdit) void saveName(e.target.value); }}
              />
            ) : (
              <>
                <h2 className="afeed__convoname" title={title}>{title}</h2>
                {canName && (
                  <button className="afeed__convohead-btn" onClick={() => setNameEdit(true)}>
                    Rename
                  </button>
                )}
              </>
            )}
            {icons.length > 0 && !nameEdit && (
              <span className="afeed__convohead-icons" aria-label={'In this conversation: ' + icons.map(sectionLabel).join(', ')}>
                {icons.slice(0, 6).map((sx) => (
                  <span key={sx} className="afeed__convohead-icon" title={sectionLabel(sx)}>
                    <Icon name={sectionIcon(sx) as IconName} size={15} />
                  </span>
                ))}
              </span>
            )}
          </div>
        );
      })()}

      {/* The conversation stays put while the page shows above it — that's
          the point: ask here, watch it change there. (This carried a `hidden`
          attribute that never did anything, since .afeed__list's own
          `display: flex` beats the UA stylesheet's [hidden]. Seeing both is
          what's wanted, so the intent is now stated rather than mis-stated.) */}
      {!listMode && (
      <div className="afeed__list">
        {loading && <p className="afeed__muted">Loading…</p>}
        {/* The greeting knows the section (founder 2026-08-31): an empty
            thread over an empty section offers to CREATE; over a section
            already holding their work, it welcomes them back. */}
        {!loading && visible.length === 0 && posts.length === 0 && (() => {
          const tdef = ASSISTANT_THREADS.find((t) => t.id === thread);
          const line = spaceRoom === 'currentcy'
            ? `Nothing here yet — ask about ${possessive(sctx?.name ?? 'this space')} treasury, its moves, or how it could earn more Current.`
            : spaceId
            ? `Nothing here yet — tell me about ${sctx?.name ?? 'this space'} and we’ll build its page together.`
            : tdef && setup
              ? (setup[thread] ? tdef.welcome : tdef.emptyAsk)
              : 'Nothing here yet — say hello below, or share a post into this feed from anywhere on Lichen.';
          return <p className="afeed__muted">{line}</p>;
        })()}
        {!loading && openConvo === 'new' && posts.length > 0 && (
          <p className="afeed__muted">A fresh conversation — say what&rsquo;s next.</p>
        )}
        {visible.map((p) => {
          const shared = p.source_post_id ? sourcePosts.get(p.source_post_id) : null;
          // THE HAND-OFF NOTE (founder 2026-11-02: "how about its from
          // claude to claude?"): a delivered Claude note carrying the
          // manual-mode state — same left bubble, dressed as a baton pass.
          const handoff = (p.attachments ?? []).some((a) => a.type === 'handoff');
          const peer = p.author === 'member' && !!p.profile_id && p.profile_id !== me
            ? (peers[p.profile_id] ?? { name: 'A fellow steward', url: null }) : null;
          return (
            <div
              className={'afeed__entry' + (p.author === 'claude' ? ' afeed__entry--claude' : '')
                + (peer ? ' afeed__entry--peer' : '')
                + (handoff ? ' afeed__entry--handoff' : '')}
              key={p.id}
              data-entry={p.id}
            >
              {/* In a space's build thread, your entries wear the SPACE's
                  logo with your face as the small peach-ringed dot — the
                  steward-face idiom space chats already use (founder
                  2026-08-22: "the countryman logo and my face as a smaller
                  dot"). The space never speaks itself; you speak for it. */}
              {p.author !== 'claude' && spaceId ? (
                <Avatar
                  id={spaceId}
                  name={sctx?.name ?? 'This space'}
                  url={sctx?.avatarUrl}
                  size={30}
                  stewardFace={peer
                    ? { id: p.profile_id as string, name: peer.name, url: peer.url }
                    : { id: me, name: 'You', url: avatars.me }}
                />
              ) : p.author !== 'claude' && hatSpace ? (
                /* Wearing a group's hat, you speak FOR it (founder 2026-12-01:
                   the Eagle Cohort's steward asking for jars "on the cohort's
                   behalf" — the eagle answers, not his face). */
                <Avatar id={hatSpace.id} name={hatSpace.name} url={hatSpace.avatarUrl ?? undefined} size={30} className="afeed__hatava" />
              ) : (
                <Avatar
                  id={p.author === 'claude' ? CLAUDE_PROFILE_ID : me}
                  name={p.author === 'claude' ? 'Claude' : 'You'}
                  url={p.author === 'claude' ? avatars.claude : avatars.me}
                  size={30}
                />
              )}
              <div className="afeed__entry-body">
                {/* The chat grammar, everywhere (founder 2026-09-13: "make
                    that update everything"): the speaker's name + role above
                    the run, the time inside the bubble, and your OWN entries
                    unlabeled — a peach bubble on the right already says it's
                    you, the way chat does. In a space's build thread the
                    STEWARD speaks — the space never talks to Claude itself
                    (the chat rule: humans answer for a space), so that label
                    stays (founder 2026-08-22). */}
                {(p.author === 'claude' || spaceId) && (
                  <div className="afeed__entry-meta">
                    <span className="afeed__entry-name">
                      {p.author === 'claude' ? 'Claude' : peer ? peer.name : 'You'}
                    </span>
                    <span className="afeed__entry-role">
                      · {p.author === 'claude'
                        ? (handoff ? 'hand-off from manual mode' : 'AI Assistant')
                        : `steward of ${sctx?.name ?? 'this space'}`}
                    </span>
                    {p.author === 'claude' && canSpeak() && (
                      <button type="button" className="afeed__readaloud"
                        onClick={() => { if (readingId === p.id) { stopSpeaking(); setReadingId(null); } else { setReadingId(p.id); void speak(p.body).then(() => setReadingId((cur) => (cur === p.id ? null : cur))); } }}
                        aria-label={readingId === p.id ? 'Stop reading' : 'Read this aloud'}>
                        <Icon name="speaker" size={13} /> {readingId === p.id ? 'Stop' : 'Read aloud'}
                      </button>
                    )}
                  </div>
                )}
                {shared && (
                  <button className="afeed__ref" onClick={() => navigate(`/posts/${shared.id}`)}>
                    {shared.title || shared.body.slice(0, 60)}
                  </button>
                )}
                {/* A reply to the summary quotes it (2026-11-26) — the briefing
                    it answers stands above the words. */}
                {(p.attachments ?? []).flatMap((a) => (a.type === 'brief_ctx' && a.reply ? [a] : [])).map((a, i) => (
                  <blockquote key={i} className="afeed__briefquote">
                    <span className="afeed__briefquote-h">Replying to your summary</span>
                    {a.text.length > 240 ? a.text.slice(0, 240).trimEnd() + '…' : a.text}
                  </blockquote>
                ))}
                {/* An attached email thread rides the bubble as its card. */}
                {(p.attachments ?? []).flatMap((a) => (a.type === 'mailref' ? [a] : [])).map((a) => (
                  <div key={a.thread_id} style={{ marginBottom: 6 }}>
                    <MailRefCard m={a} onOpen={() => navigate(`/mail?thread=${a.account_id}:${encodeURIComponent(a.thread_id)}`)} />
                  </div>
                ))}
                {/* Pasted photos ride the entry (founder 2026-08-22). */}
                {(p.attachments ?? []).some((a) => a.type === 'photo') && (
                  <div className="afeed__entry-shots">
                    {(p.attachments ?? []).flatMap((a) => (a.type === 'photo' ? [a] : [])).map((a) => (
                      <img key={a.url} src={a.url} alt="" loading="lazy"
                        onClick={() => window.open(a.url, '_blank')} />
                    ))}
                  </div>
                )}
                {p.body && (
                  <p className="afeed__entry-text">
                    {/* Searching marks every hit in the bubbles too — the
                        iPhone-messages grammar (founder 2026-10-12). */}
                    {renderBold(p.body, (t) => (needle ? hl(t) : t))}
                    {/* Time rides INSIDE the bubble, lower right — the chat
                        grammar (founder 2026-09-13). */}
                    <span className="afeed__entry-when">{timeAgo(p.created_at)}</span>
                  </p>
                )}
                {!p.body && (
                  <span className="afeed__entry-when afeed__entry-when--bare">{timeAgo(p.created_at)}</span>
                )}
                {/* PREVIEW AND PUBLISH LIVE IN THE TEXT (founder 2026-08-31):
                    the newest reply that edited the page carries the doors.
                    Preview opens a NEW TAB on the draft, landed on the tab
                    the edit touched; Publish makes the draft live. Once
                    published (here or in the builder), the row says so. */}
                {lastPageEdit?.postId === p.id && chatDraft && (
                  <div className="afeed__pubrow">
                    {chatDraft === 'has' ? (
                      <>
                        <span className="afeed__pubstate">In the draft — not live yet</span>
                        <button className="afeed__publink" type="button"
                          onClick={() => window.open(editPageUrl(true), '_blank')}>
                          ↗ Preview
                        </button>
                        <button className="afeed__pubbtn" type="button" disabled={pubBusy}
                          onClick={() => void publishFromChat()}>
                          {pubBusy ? 'Publishing…' : 'Publish changes'}
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="afeed__pubstate afeed__pubstate--live">Published ✓</span>
                        <button className="afeed__publink" type="button"
                          onClick={() => window.open(editPageUrl(false), '_blank')}>
                          ↗ See it live
                        </button>
                      </>
                    )}
                    {pubErr && <span className="afeed__puberr">{pubErr}</span>}
                  </div>
                )}
                {/* THE TREASURY + CONSENT DOORS (founder 2026-10-06): a reply
                    that verified a handoff carries the button that switches
                    the hat and opens the space's Current-cy room; a reply
                    that hit a consent switch carries the turn-it-back-on
                    offer instead — the person taps, nothing flips itself. */}
                {/* THE TRANSFER (founder 2026-10-07: "Claude can just
                    transfer you to that manual section"): a reply can hand
                    a real in-app door — one tap walks you there, never
                    directions to follow. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'app_link' ? [a] : []))
                  .map((a) => (
                    <div className="afeed__pubrow" key={`${p.id}:door:${a.path}`}>
                      <button className="afeed__pubbtn" type="button"
                        onClick={() => navigate(a.path)}>
                        {a.label.replace(/\s*[→›]\s*$/, "")} →
                      </button>
                    </div>
                  ))}
                {/* A ROUTE (founder 2026-11-17): drive_time hands Apple Maps
                    AND Google Maps beside the Lichen door — built server-side,
                    never model-composed — ordered by the member's own last
                    pick, else the device + browser (src/lib/navApp.ts). */}
                {p.author === 'claude' && (() => {
                  const maps = (p.attachments ?? []).flatMap((a) => (a.type === 'map_link'
                    && (isGoogleMapsUrl(a.url) || isAppleMapsUrl(a.url)) ? [a] : []));
                  if (!maps.length) return null;
                  const order = outsideOrder();
                  const rank = (u: string) => order.indexOf(isAppleMapsUrl(u) ? 'apple' : 'google');
                  return [...maps].sort((x, y) => rank(x.url) - rank(y.url)).map((a) => (
                    <div className="afeed__pubrow" key={`${p.id}:map:${a.url}`}>
                      <a className="afeed__pubbtn" href={a.url} target="_blank" rel="noreferrer"
                        onClick={() => rememberNavApp(isAppleMapsUrl(a.url) ? 'apple' : 'google')}>{a.label} ↗</a>
                    </div>
                  ));
                })()}
                {/* A DRAFTED POST (founder 2026-10-15: "draft, post and edit
                    posts for me"): the assistant wrote it into their drafts;
                    this button opens it in the composer, where THEIR tap on
                    Post is what publishes — the page-builder Publish grammar. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'post_draft' ? [a] : []))
                  .map((a) => (
                    <div className="afeed__pubrow" key={`${p.id}:draft:${a.id}`}>
                      <button className="afeed__pubbtn" type="button"
                        onClick={() => navigate(`/compose?draft=${a.id}`)}>
                        Review &amp; post “{a.title}” →
                      </button>
                    </div>
                  ))}
                {/* CONFIRM CARDS (founder 2026-11-08) — the person decides here. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'confirm' ? [a] : []))
                  .map((a) => (
                    <div className="afeed__pubrow" key={`${p.id}:confirm:${a.id}`}>
                      <ConfirmCard id={a.id} kind={a.kind} summary={a.summary} amount={a.amount} />
                    </div>
                  ))}
                {/* A KNOCK REPLY, DRAFTED (founder 2026-11-10) — the person
                    edits and taps Send; the email goes out on their tap. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'knock_reply' ? [a] : []))
                  .map((a) => (
                    <div className="afeed__pubrow" key={`${p.id}:knock:${a.knock_id}`}>
                      <KnockDraftCard knockId={a.knock_id} name={a.name} email={a.email} message={a.message} />
                    </div>
                  ))}
                {/* AN EMAIL, DRAFTED (founder 2026-11-15: "there's no send button") — edit and tap Send. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'mail_draft' ? [a] : []))
                  .map((a) => (
                    <div className="afeed__pubrow" key={`${p.id}:mdraft:${a.message_id}`}>
                      <MailDraftCard accountId={a.account_id} account={a.account} threadId={a.thread_id} messageId={a.message_id}
                        to={a.to} cc={a.cc} subject={a.subject} body={a.body} reply={!!a.reply} />
                    </div>
                  ))}
                {/* THE PERMISSION POP-UP (founder 2026-11-26) — their tap, never the model's. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'allow_mail_reply' ? [a] : []))
                  .slice(0, 1)
                  .map((a) => (
                    <div className="afeed__pubrow" key={`${p.id}:allowreply`}>
                      <AllowRepliesCard draft={a.draft} />
                    </div>
                  ))}
                {/* MESSAGES, DRAFTED (founder 2026-11-19) — the person taps Send. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'chat_draft' ? [a] : []))
                  .map((a, i) => (
                    <div className="afeed__pubrow" key={`${p.id}:cdraft:${i}`}>
                      <ChatDraftCard profileId={a.profile_id} name={a.name} body={a.body} />
                    </div>
                  ))}
                {/* INVITATIONS, DRAFTED (founder 2026-11-13) — the person taps Send. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'cal_invite' ? [a] : []))
                  .map((a) => (
                    <div className="afeed__pubrow" key={`${p.id}:calinv:${a.event_id}`}>
                      <CalInviteCard eventId={a.event_id} title={a.title} members={a.members} emails={a.emails} calendar={a.calendar} />
                    </div>
                  ))}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'calfeed' ? [a] : []))
                  .map((a, i) => (
                    <div className="afeed__pubrow" key={`${p.id}:cfd:${i}`}><CalFeedCard url={a.url} name={a.name} /></div>
                  ))}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'cal_share' ? [a] : []))
                  .map((a, i) => (
                    <div className="afeed__pubrow" key={`${p.id}:csh:${i}`}><CalShareCard shareId={a.share_id} /></div>
                  ))}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'gdrive_import' ? [a] : []))
                  .map((a, i) => (
                    <div className="afeed__pubrow" key={`${p.id}:gdi:${i}`}>
                      <GDriveImportCard accountId={a.account_id} account={a.account} files={a.files} thenTrash={a.then_trash} intoId={a.into_id} intoPath={a.into_path} renameTo={a.rename_to} />
                    </div>
                  ))}
                {/* RECONNECT, ONE TAP EACH (founder 2026-11-14: "i know the
                    brain can't sign in to google for me - but could we make
                    this as easy as possible") — Google's own screen, then
                    straight back to this conversation. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'mail_reconnect' ? [a] : []))
                  .map((a, i) => (
                    <div className="afeed__pubrow" key={`${p.id}:mailrc:${i}`}>
                      <MailReconnectCard accounts={a.accounts} since={p.created_at}
                        onCarryOn={() => void send('I\u2019ve reconnected \u2014 please carry on.')} />
                    </div>
                  ))}
                {/* A COPYABLE VALUE (founder 2026-11-02, the feed URL
                    overflowing its bubble: "just have a copy button and
                    have it check when its copied to clipboard"): the reply
                    hands a Copy button; the tap's receipt is the ✓. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'copy_text' ? [a] : []))
                  .map((a, i) => {
                    const key = `${p.id}:copy:${i}`;
                    return (
                      <div className="afeed__pubrow" key={key}>
                        <button className="afeed__pubbtn" type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(a.text)
                              .then(() => setCopiedKey(key))
                              .catch(() => {
                                // Clipboard refused (rare) — select-and-copy
                                // fallback via a prompt keeps the value reachable.
                                window.prompt('Copy the link:', a.text);
                              });
                          }}>
                          {copiedKey === key ? 'Copied to your clipboard ✓' : a.label}
                        </button>
                      </div>
                    );
                  })}
                {/* TEACH ME (founder 2026-11-25): a ping the brain sent
                    unasked carries two buttons; each answer is a note in
                    the member's notebook the brain reads next time. */}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'ping_feedback' ? [a] : []))
                  .map((a, i) => (
                    <div className="afeed__pubrow" key={`${p.id}:ping:${i}`}>
                      <PingFeedback about={a.about} wish={a.wish} mail={a.mail} />
                    </div>
                  ))}
                {p.author === 'claude' && (p.attachments ?? [])
                  .flatMap((a) => (a.type === 'space_thread' || a.type === 'space_consent' ? [a] : []))
                  .map((a) => (
                    <div className="afeed__pubrow" key={`${p.id}:${a.type}:${a.id}`}>
                      <button className="afeed__pubbtn" type="button" disabled={doorBusy}
                        onClick={() => void enterTreasury(a)}>
                        {doorBusy ? 'Opening…'
                          : a.type === 'space_consent'
                          ? (a.which === 'member'
                            ? `Turn AI back on for you in ${a.name} & open its Current-cy room`
                            : `Turn ${possessive(a.name)} assistant back on & open its Current-cy room`)
                          : `Open ${possessive(a.name)} Current-cy room →`}
                      </button>
                      {doorErr && <span className="afeed__puberr">{doorErr}</span>}
                    </div>
                  ))}
              </div>
            </div>
          );
        })}
        {thinking && (
          <div className="afeed__entry afeed__entry--claude" aria-live="polite">
            <Avatar id={CLAUDE_PROFILE_ID} name="Claude" url={avatars.claude} size={30} />
            <div className="afeed__entry-body">
              <div className="afeed__entry-meta">
                <span className="afeed__entry-name">Claude</span>
                <span className="afeed__entry-role">· AI Assistant</span>
              </div>
              <p className="afeed__thinking" aria-label="Claude is thinking">
                <span /><span /><span />
              </p>
            </div>
          </div>
        )}
        {replyLost && (
          <p className="afeed__lost">
            No reply arrived — something hiccuped on my end, and I won&rsquo;t
            answer this one late. Say it again and I&rsquo;ll take another run.
          </p>
        )}

        {/* THE PERMISSION LIVES WHERE THE ASKING HAPPENS (founder 2026-08-28:
            "if you want claude to build it, you're signaling you want claude
            to have edit access"). This offer already existed — buried in the
            context card above the conversation — so a member who asked Claude
            to change their page was told no while the yes sat off-screen.
            Asking IS the signal; the consent belongs next to it.

            The two-step confirm is kept exactly as it was, and the model
            still cannot grant itself anything: it can say it lacks the
            switch, and the person taps. A model that could arm its own write
            access would make the consent worthless. */}
        {!loading && visible.length > 0
          && (spaceId ? (!spaceRoom && sctx && !sctx.canEdit) : (ctx && !ctx.canEdit)) && (
          <div className="afeed__arm">{armOffer}</div>
        )}
      </div>
      )}

      {/* A door can arrive with its errand via ?ask= (the same prefill
          AssistantBrief carries): it lands unsent, so "write my home summary"
          can become "…and keep it under 100 words, mention the pasture"
          before it goes. Keyed so a new ?ask always lands even if the
          composer is already mounted. The list carries no composer — a new
          exchange starts through its own ⊕ door, email's way. */}
      {!listMode && !(personal && loading) && (
      /* THE BOX IS AS WIDE AS THE BUBBLES (founder 2026-12-01: "have all the
         bubbles you can speak into or type into be as wide as the conversation
         bubbles… have your profile picture to the right"). It steps in by
         Claude's photo column on the left and wears YOUR photo on the right,
         exactly where your sent words will sit. REVERSED the same day (founder:
         "the say something being wider is fine as long as you can see all of
         it") — full width again; the landing scroll keeps it whole. */
      <div className="afeed__composerow">
        <AssistantComposer
          key={params.get('ask') ?? 'blank'}
          onSend={send}
          initialText={params.get('ask') ?? undefined}
          placeholder="How can I help?"
          uploaderId={me || undefined}
        />
      </div>
      )}
      <div ref={feedEndRef} aria-hidden="true" />
    </div>
  );
}
