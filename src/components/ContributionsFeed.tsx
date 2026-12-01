import { trashPost } from '../lib/trashApi';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import FeedCard from './FeedCard';
import { Icon, IconName } from './Icon';
import { ScopeEmpty } from './ScopeEscape';
import { aiDoorOn, setAiDoor } from './AssistantDoor';
import { consentOn, setConsent } from '../lib/assistantConsentApi';
import { ensureDirectChat, chatPathForPost } from '../lib/chatApi';
import { formatDateShort, localDate } from '../lib/conciergeApi';
import { recurrenceLabel } from '../lib/recurrence';
import { minToLabel } from '../lib/calendarApi';
import {
  loadAuthorFeed, deletePost, postAreas, SERVICE_AREAS,
  type FeedPost, type ServiceArea,
} from '../lib/postsApi';
import { loadMyWeb, loadMyRecommendations, loadEndorsements, setRecommend, posterTrustKey, trustPostPoster } from '../lib/myceliumApi';
import { loadMySaved, setSaved } from '../lib/savedApi';
import { useCollect } from '../collections/CollectPrompt';
import { setHidden } from '../lib/hiddenApi';
import type { MyceliumSignals } from './EngagementFooter';
import { postOpenPath, postToCard, weaveProps } from '../lib/feedMapping';
import './ContributionsFeed.css';
import './IconRow.css';
import { loadSpaceNames } from '../lib/postsApi';

// ALL / SOCIAL / ACTIONABLE RETIRED (founder 2026-08-07): the area circles
// below already say what this entity does, and a second row of abstract
// content words on top of them was noise. content_type stays in the database.

/** "when" eyebrow for event posts (same rendering as the Events feed). */
function whenLabel(p: FeedPost): string | undefined {
  const ev = p.linked_event;
  if (!ev) return undefined;
  if (ev.recurrence) return recurrenceLabel(ev.recurrence, ev.start_date);
  const day = localDate(ev.start_date).toLocaleDateString(undefined, { weekday: 'short' });
  const date = ev.start_date === ev.end_date
    ? `${day} ${formatDateShort(ev.start_date)}`
    : `${formatDateShort(ev.start_date)} – ${formatDateShort(ev.end_date)}`;
  if (ev.all_day || ev.start_min == null) return date;
  return `${date} · ${minToLabel(ev.start_min)} – ${minToLabel(ev.end_min ?? ev.start_min)}`;
}

/** A profile IS a feed (Figma 286-16377 / 286-11770): the entity's stream
 *  under the standard content-type tabs, plus service-area icon toggles that
 *  only appear for areas present in the stream. People (profileId) show what
 *  they authored; spaces (spaceId) show their wall. `leading` prepends
 *  space-anatomy action circles (Chat, Members) to the icon row. */
export default function ContributionsFeed({ profileId, spaceId, handle, me, leading = [], afterGap = [], assistantSection, assistantMember, assistantSpace, assistantOff, trailing = [], hideAreas = [], entityName, feedDoor, listHidden, interactive = true, onLoaded, navSlot, signals, emptyEscape }: {
  profileId?: string;
  spaceId?: string;
  /** The entity's handle — area doors then open /<section>/<handle>, the
   *  friendly address (founder 2026-11-06), instead of ?member=<uuid>. */
  handle?: string | null;
  me: string;
  /** Circles BEFORE the hairline: search, add — the doors that are about you
   *  acting, not about this entity (founder 2026-08-05). */
  leading?: { icon: IconName; label: string; onClick: () => void }[];
  /** Circles right AFTER the hairline, ahead of the area lenses — the
   *  entity's own rooms (Chat). */
  afterGap?: { icon: IconName; label: string; onClick: () => void }[];
  /** When set, an assistant door closes the leading group — quiet when this
   *  section's consent is off, exactly like Home's brain. */
  assistantSection?: string;
  /** On ANOTHER member's profile the brain briefs you about THEM — the
   *  relationship to date, like your assistant prepping you for a meeting
   *  (founder 2026-08-14). Carries their id into /assistant. */
  assistantMember?: string;
  /** On a SPACE's page the brain briefs you about THAT space (founder
   *  2026-08-22 — "Your organizations" from a space's own page briefed
   *  everything except where you were standing). Carries its id. */
  assistantSpace?: string;
  /** This profile or space has opted out of the assistant (founder
   *  2026-08-05). The door still opens — a member always reaches their own
   *  assistant — it just reads as switched off for everyone who visits. */
  assistantOff?: boolean;
  /** Far-right action circles AFTER the area icons — Members sits at the end
   *  of every space row, mirroring Home's Directory-at-the-far-right
   *  (founder 2026-07-25). */
  /** `on` lights a trailing circle that toggles something open below the
   *  row (the Identities circle, founder 2026-11-07) — the lit-lens look. */
  trailing?: { icon: IconName; label: string; onClick: () => void; on?: boolean }[];
  /** Area lenses to leave out because a trailing door already opens that
   *  section properly — a space's Events tab beats an events-only filter,
   *  and two identical circles side by side read as a bug. */
  hideAreas?: string[];
  /** The entity's display name — lets a single area lens read as a PLACE:
   *  tap Library on Melanie's profile and the feed declares "Melanie's
   *  Library" (destination feeling, no navigation cost — founder 2026-07-19). */
  entityName?: string;
  /** A Feed door in Home's exact slot — right after the hairline, before the
   *  area lenses, lit peach when `here` (founder 2026-08-11: the newsfeed
   *  circle lives in the icon row on every profile, like Home/My-celium's).
   *  `onClick` brings the feed tab back when you've wandered to another. */
  feedDoor?: { here: boolean; onClick: () => void };
  /** Row-only mode: the icon row stays up as the profile's section switcher
   *  while another tab (About, Services) owns the content below. */
  listHidden?: boolean;
  /** False when rendering for the open web (a guest, or the owner
   *  previewing as one — founder 2026-08-11): cards read-only, no member
   *  actions. The doors themselves are the CALLER's to strip. */
  interactive?: boolean;
  /** Fires once the stream loads, with how many posts it holds. */
  onLoaded?: (count: number) => void;
  /** Rendered between the icon row and the list — the page template's word
   *  tabs land here so every screen reads icons-above, toggles-below
   *  (founder 2026-08-14: "I would prefer consistency"). */
  navSlot?: React.ReactNode;
  /** Your relationship with this entity (Member ✓ / My-celium ✓ /
   *  Recommended ✓) — it rides the END of the icon row (founder 2026-08-15
   *  mockup) rather than floating above the masthead. */
  signals?: React.ReactNode;
  /** Where an EMPTY feed sends the viewer. An entity page kicks them UP to
   *  its own Home tab ("No feed content yet — visit the homepage"), never
   *  away to the global feed (founder 2026-08-14). */
  emptyEscape?: { label: string; onGo: () => void };
}) {
  const navigate = useNavigate();
  const { promptSaved, openPicker } = useCollect();
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [spaceNames, setSpaceNames] = useState<Map<string, string>>(new Map());

  // Provenance names: the spaces these posts were routed into.
  useEffect(() => {
    const ids = posts.flatMap((p) => p.audience_space_ids ?? []);
    if (!ids.length) { setSpaceNames(new Map()); return; }
    let live = true;
    void loadSpaceNames(ids).then((m) => { if (live) setSpaceNames(m); });
    return () => { live = false; };
  }, [posts]);
  const [ready, setReady] = useState(false);
  const [areas, setAreas] = useState<ServiceArea[]>([]);
  const [myWebSet, setMyWebSet] = useState<Set<string>>(new Set());
  const [myMyc, setMyMyc] = useState<Set<string>>(new Set());
  const [myRecs, setMyRecs] = useState<Set<string>>(new Set());
  const [mySaves, setMySaves] = useState<Set<string>>(new Set());
  const [overlays, setOverlays] = useState<Record<string, MyceliumSignals>>({});

  useEffect(() => {
    let live = true;
    (async () => {
      const feed = await loadAuthorFeed({ profileId, spaceId });
      const [{ web, vouched: myc }, recs, saves] = await Promise.all([loadMyWeb(), loadMyRecommendations(), loadMySaved()]);
      const ov = await loadEndorsements(feed, { web, vouched: myc });
      if (!live) return;
      setPosts(feed); setMyWebSet(web); setMyMyc(myc); setMyRecs(recs); setMySaves(saves); setOverlays(ov); setReady(true);
      onLoaded?.(feed.length);
    })();
    return () => { live = false; };
  }, [profileId, spaceId]);

  // Only offer toggles for areas this entity actually contributes to —
  // an icon appears the moment the first post lands in that area — and in
  // HOME's icon-row order, so every profile reads the same (founder
  // 2026-07-25): Marketplace · Events · Work · Education · Food · Creative ·
  // Places · Library.
  const HOME_ORDER: ServiceArea[] = ['marketplace', 'events', 'work', 'courses', 'food', 'art', 'places', 'library', 'people'];
  // Off when the owner has opted out, or when the viewer has switched this
  // section — or, on a space's page, THIS space (founder 2026-08-17:
  // per-identity consent) — off for themselves. Either way the door opens.
  const [, setAiTick] = useState(0);
  const aiOn = !assistantOff && !!assistantSection && aiDoorOn(assistantSection)
    && (!spaceId || consentOn('space', spaceId));
  const briefPath = assistantSection
    ? `/assistant?section=${assistantSection}${assistantMember ? `&member=${assistantMember}` : ''}${assistantSpace ? `&space=${assistantSpace}` : ''}`
    : '';
  // THE CIRCLE RULE (founder 2026-11-04, re-audited 2026-11-14): the brain
  // toggles this page's AI on one press; the peach › tab, standing only
  // while it's on, is the way into the briefing. A space whose stewards
  // switched AI off can't be toggled from here — that press explains.
  const toggleAi = () => {
    if (!assistantSection) return;
    if (assistantOff) { navigate(briefPath); return; }
    if (aiOn) {
      if (spaceId) setConsent('space', spaceId, false); else setAiDoor(assistantSection, false);
    } else {
      setAiDoor(assistantSection, true);
      if (spaceId) setConsent('space', spaceId, true);
    }
    setAiTick((n) => n + 1);
  };

  // An entity's area icon opens the REAL section, scoped to it ("Melanie's
  // Courses", "Pine Valley Grange's Marketplace" — founder 2026-07-24/25:
  // every area with a section of its own opens that section, never a search
  // hand-off; only sectionless areas (places) fall back to scoped search.
  const SECTION_ROUTES: Partial<Record<ServiceArea, string>> = {
    courses: '/courses', library: '/library', work: '/work', art: '/art',
    food: '/food', marketplace: '/market', events: '/events',
  };

  const areasPresent = useMemo(() => {
    const present = new Set<ServiceArea>();
    posts.forEach((p) => postAreas(p).forEach((a) => present.add(a)));
    // Presence-gated: a door appears the moment the entity's first post
    // lands in that area, and not before (founder 2026-08-14, reversing the
    // 08-13 always-on: a row of doors into empty rooms read as clutter, not
    // invitation — ScopeEmpty/ScopeMore still catch anyone who arrives at a
    // thin section by other routes).
    return SERVICE_AREAS.filter((a) =>
      present.has(a.value) && !hideAreas.includes(a.value))
      .sort((a, b) => HOME_ORDER.indexOf(a.value) - HOME_ORDER.indexOf(b.value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, profileId, spaceId]);

  const toggleArea = (a: ServiceArea) =>
    setAreas((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]));

  const scopeQS = profileId ? `member=${profileId}` : `space=${spaceId}`;
  const areaDest = (a: ServiceArea) => {
    const route = SECTION_ROUTES[a];
    if (route && handle) return `${route}/${handle}`;
    return route ? `${route}?${scopeQS}` : `/search?${scopeQS}&area=${a}`;
  };
  const onArea = (a: ServiceArea) => {
    if (profileId || spaceId) navigate(areaDest(a));
    else toggleArea(a);
  };

  const visible = useMemo(() => {
    return posts.filter((p) => (areas.length === 0 || postAreas(p).some((a) => areas.includes(a))));
  }, [posts, areas]);

  // One rule for every feed's chat door (founder 2026-08-17): a post in a
  // space's voice opens the conversation WITH that space, answered by the
  // admin who wrote it; a personal post opens the DM. The post rides along.
  async function messageAbout(post: { id: string; author_id: string; author_space_id?: string | null }) {
    try { navigate(await chatPathForPost(post)); }
    catch (e) { console.error(e); alert('Could not open the chat: ' + (e instanceof Error ? e.message : String(e))); }
  }

  if (!ready) return <p className="cfeed__empty">Loading…</p>;
  // Space anatomy (Chat/Members) stays visible even before the first post.
  if (posts.length === 0 && leading.length === 0 && afterGap.length === 0) {
    return (
      <ScopeEmpty
        icon="newsfeed" section="Feed" who={entityName || 'them'}
        to="/home" label={emptyEscape?.label ?? 'Visit the Lichen feed'} onGo={emptyEscape?.onGo}
      />
    );
  }

  return (
    <div className="cfeed">
      {(leading.length > 0 || trailing.length > 0 || areasPresent.length > 0 || !!feedDoor) && (
        <div className="cfeed__rows">
        {/* HOME'S STACKED GRAMMAR (founder 2026-12-01: "smaller icons and
            having 2 lines for all of them, versus a messy scroll"): the tools
            ride their own line over a hairline seam, the section circles wrap
            below — never a sideways scroll. */}
        {(leading.length > 0 || assistantSection || signals) && (
        <div className="cfeed__areas cfeed__areas--tools">
          {leading.map((l) => (
            <button key={l.label} className="cfeed__area" onClick={l.onClick}>
              <span className="cfeed__area-circle"><Icon name={l.icon} size={16} /></span>
              <span className="cfeed__area-label">{l.label}</span>
            </button>
          ))}
          {assistantSection && (
            <span className="cfeed__aiwrap">
            <button
              className={'cfeed__area cfeed__area--ai' + (aiOn ? ' is-ai-on' : ' is-ai-off')}
              onClick={toggleAi}
              aria-pressed={aiOn}
              title={aiOn
                ? 'AI on — tap to turn off · the arrow opens your briefing'
                : assistantOff
                  ? 'This one works without the assistant. Your own is still a tap away.'
                  : 'AI off — tap to turn on'}
            >
              <span className="cfeed__area-circle">
                <Icon name="brain" size={16} />
                {!aiOn && <span className="cfeed__area-slash" aria-hidden />}
              </span>
              <span className="cfeed__area-label">AI</span>
            </button>
            {aiOn && (
              <button className="icon-row__door cfeed__aidoor" onClick={() => navigate(briefPath)}
                aria-label="Open the briefing" data-tip="Work with AI">
                <Icon name="chevron-right" size={14} />
              </button>
            )}
            </span>
          )}
          {signals && <span className="cfeed__signals">{signals}</span>}
        </div>
        )}
        {(!!feedDoor || afterGap.length > 0 || areasPresent.length > 0 || trailing.length > 0) && (
        <div className="cfeed__areas cfeed__areas--lenses">
          {feedDoor && (
            <button
              className={'cfeed__area cfeed__area--feed' + (feedDoor.here ? ' is-here' : '')}
              onClick={feedDoor.onClick}
              title={feedDoor.here ? 'You’re on the feed' : 'Back to the feed'}
            >
              <span className="cfeed__area-circle"><Icon name="newsfeed" size={16} /></span>
              <span className="cfeed__area-label">Feed</span>
            </button>
          )}
          {afterGap.map((l) => (
            <button key={l.label} className="cfeed__area" onClick={l.onClick}>
              <span className="cfeed__area-circle"><Icon name={l.icon} size={16} /></span>
              <span className="cfeed__area-label">{l.label}</span>
            </button>
          ))}
          {areasPresent.map((a) => (
            <button
              key={a.value}
              className={'cfeed__area' + (!profileId && areas.includes(a.value) ? ' is-active' : '')}
              onClick={() => onArea(a.value)}
            >
              <span className="cfeed__area-circle"><Icon name={a.icon} size={16} /></span>
              <span className="cfeed__area-label">{a.label}</span>
            </button>
          ))}
          {trailing.map((l) => (
            <button key={l.label} className={'cfeed__area' + (l.on ? ' is-here' : '')} onClick={l.onClick}
              aria-pressed={l.on === undefined ? undefined : l.on}>
              <span className="cfeed__area-circle"><Icon name={l.icon} size={16} /></span>
              <span className="cfeed__area-label">{l.label}</span>
            </button>
          ))}
        </div>
        )}
        </div>
      )}
      {navSlot}

      {!listHidden && entityName && areas.length === 1 && (
        <h2 className="cfeed__shelf">
          {entityName}&rsquo;s <span className="display-italic">
            {areasPresent.find((a) => a.value === areas[0])?.label ?? areas[0]}
          </span>
        </h2>
      )}

      {!listHidden && <div className="cfeed__list">
        {posts.length === 0 && (
          <ScopeEmpty
            icon="newsfeed" section="Feed" who={entityName || 'them'}
            to="/home" label={emptyEscape?.label ?? 'Visit the Lichen feed'} onGo={emptyEscape?.onGo}
          />
        )}
        {posts.length > 0 && visible.length === 0 && <p className="cfeed__empty">Nothing here under these filters.</p>}
        {visible.map((p) => (
          <FeedCard
            key={p.id}
            {...postToCard(p, me, spaceNames)}
            {...weaveProps(p, myWebSet, me)}
            eyebrow={whenLabel(p) ?? postToCard(p, me, spaceNames).eyebrow}
            onOpen={() => navigate(postOpenPath(p))}
            onAuthor={() => navigate(p.author_space_id ? `/spaces/${p.author_space_id}` : `/members/${p.author_id}`)}
            trusted={interactive && myMyc.has(posterTrustKey(p))}
            recommended={interactive && myRecs.has('post:' + p.id)}
            mycelium={interactive ? overlays[p.id] : undefined}
            // On the open web every Lichen action grays out rather than
            // vanishing (founder 2026-08-11: "grayed out unless someone
            // logs in") — the page reads as a real Lichen page you could
            // join, not a stripped one.
            availability={interactive
              ? { trust: !!me && p.author_id !== me }
              : { trust: false, recommend: false, share: false, save: false, chat: false }}
            onTrust={interactive ? (on) => { void trustPostPoster(p, on).catch(console.error); } : undefined}
            onRecommend={interactive ? (on) => { void setRecommend('post', p.id, on).catch(console.error); } : undefined}
            saved={interactive && mySaves.has('post:' + p.id)}
            onSave={interactive ? (on) => { void setSaved('post', p.id, on).then(() => { if (on) promptSaved(p.id); }).catch(console.error); } : undefined}
            viewerIsAuthor={interactive && p.author_id === me}
            onManage={interactive && p.linked_event_id ? () => navigate(`/events/${p.id}`) : undefined}
            onEdit={interactive && !p.linked_event_id ? () => navigate(`/compose?post=${p.id}`) : undefined}
            onDelete={interactive && !p.linked_event_id ? () => { void trashPost(p.id).then(() => setPosts((cur) => cur.filter((x) => x.id !== p.id))).catch(console.error); } : undefined}
            onHide={interactive && me ? () => { void setHidden(p.id, true).then(() => setPosts((cur) => cur.filter((x) => x.id !== p.id))).catch(console.error); } : undefined}
            onMessage={interactive && me ? () => messageAbout(p) : undefined}
          />
        ))}
      </div>}
    </div>
  );
}
