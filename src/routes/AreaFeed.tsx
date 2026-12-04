import { useTrustLens } from '../lib/useTrustLens';
import { parseTravelQuery, isRouteQuery, matchesTravel, describeTravelQuery } from '../lib/travelRoute';
import { trashPost } from '../lib/trashApi';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { webAuthorFilter, posterTrustKey, trustPostPoster } from '../lib/myceliumApi';
import { Icon, IconName } from '../components/Icon';
import ScopeBack from '../components/ScopeBack';
import AssistantDoor from '../components/AssistantDoor';
import { ScopeEmpty, ScopeMore } from '../components/ScopeEscape';
import { possessive } from '../lib/names';
import FeedCard from '../components/FeedCard';
import { ScrollHintRow } from '../components/ScrollHintRow';
import type { MyceliumSignals } from '../components/EngagementFooter';
import { useAuth } from '../auth/AuthProvider';
import { ensureDirectChat, chatPathForPost } from '../lib/chatApi';
import ShareToClaudeSheet from '../components/ShareToClaudeSheet';
import { loadMySaved, setSaved } from '../lib/savedApi';
import { useCollect } from '../collections/CollectPrompt';
import { listPublicCollections, listSpaceCollections, createCollection, type CollectionRow, type CollectionKind } from '../lib/collectionsApi';
import { myDutiesIn, holdsDuty, listApprovedSectionShares } from '../lib/spacesApi';
import ListingTile from '../components/ListingTile';
import ListingRow from '../components/ListingRow';
import ViewToggle from '../components/ViewToggle';
import OfferingChips from '../components/OfferingChips';
import { setHidden } from '../lib/hiddenApi';
import { loadFeed, loadAuthorFeed, loadForIdentity, deletePost, postAreas, type FeedPost, type ServiceArea } from '../lib/postsApi';
import { resolveIdentityScope } from '../lib/identityScope';
import { postOpenPath, postToCard, postMedium, weaveProps, type PostMedium } from '../lib/feedMapping';
import {
  loadMyWeb, loadMyRecommendations, loadEndorsements, setTrust, setRecommend,
} from '../lib/myceliumApi';
import './Marketplace.css';   // shares the mkt__ section vocabulary
import { loadSpaceNames } from '../lib/postsApi';

/** A real service-area section (Courses, Library, …): every post shared to
 *  the area, standard feed cards under the trust lens, its own Add + Search
 *  doors. The pattern the Marketplace proved, reusable per area. */
const MEDIA_LENSES: { medium: PostMedium; label: string; icon: IconName }[] = [
  { medium: 'read',   label: 'Read',   icon: 'book' },
  { medium: 'look',   label: 'Look',   icon: 'image' },
  { medium: 'listen', label: 'Listen', icon: 'mic' },
  { medium: 'watch',  label: 'Watch',  icon: 'video' },
];

/** What's missing, in words that read right after "No … here yet."
 *  ("No library here yet" doesn't; "No pieces here yet" does.) */
const EMPTY_NOUN: Record<string, string> = {
  library: 'pieces', courses: 'courses', work: 'work',
  art: 'art', food: 'food', travel: 'trips',
};

export default function AreaFeed({ area, icon, crumb, title, italic, sub, addLabel, emptyHint, mediaLenses, travelLenses, collections, structuredKind, browse, browseStyle = 'tiles', topSlot, originLenses, postFilter, trustLens }: {
  area: ServiceArea;
  icon: IconName;
  crumb: string;
  title: string;        // leading (roman) part of the headline
  italic: string;       // display-italic tail
  sub: string;
  addLabel: string;     // the + chip label, e.g. "Offer a course"
  emptyHint: string;
  /** Read/Look/Listen/Watch circles (Library, Courses) — derived per post. */
  mediaLenses?: boolean;
  /** A section's own band under the tools row (Library's shelf toggle +
   *  pick-up rail, builder shift 2026-12-04). */
  topSlot?: ReactNode;
  /** Made here · Found (Library build e): a member's own work vs a link to
   *  something hosted elsewhere (`details.isResource`). */
  originLenses?: boolean;
  /** A section's own narrowing (Food build b — Recipes / To share tabs). */
  postFilter?: (p: FeedPost) => boolean;
  /** The who-you'd-work-with safety lens without the travel lenses (Work). */
  trustLens?: boolean;
  // Rides | Stays lenses for Travel (founder 2026-10-06) — same signal
  // grammar as the media lenses; untagged posts show while both are on.
  travelLenses?: boolean;
  /** Published collections strip (Library): playlists & anthologies. */
  collections?: boolean;
  /** Structured offerings shelf + create chooser: 'course' (Courses) or 'path' (Library). */
  structuredKind?: CollectionKind;
  /** Browse-first section: cover-tile grid default, card feed one toggle away. */
  browse?: boolean;
  /** Browse renderer: 'tiles' (cover grid — marketplace idiom) or 'rows'
   *  (job-board rows — Work). Default tiles. */
  browseStyle?: 'tiles' | 'rows';
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Scoped sections: /courses?member=<id> = "Melanie's Courses" (founder
  // 2026-07-22); /courses?space=<id> = "WAG's Courses" (founder 2026-07-24 —
  // space area icons open the REAL section, not an inline sub-feed).
  const member = params.get('member');
  const space = params.get('space');
  // /courses?identity=<catId> = "Courses for Veterans" (founder 2026-08-21):
  // the identity page's door opens the REAL section, filtered to content
  // aimed at that identity.
  const identity = params.get('identity');
  const scoped = member || space || identity;
  const [memberName, setMemberName] = useState('');
  const [spaceNames, setSpaceNames] = useState<Map<string, string>>(new Map());
  const { promptSaved, openPicker } = useCollect();
  const { user } = useAuth();
  const me = user?.id ?? '';

  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [shareTarget, setShareTarget] = useState<FeedPost | null>(null);
  // Provenance names: the spaces these posts were routed into.
  useEffect(() => {
    const ids = posts.flatMap((p) => p.audience_space_ids ?? []);
    if (!ids.length) { setSpaceNames(new Map()); return; }
    let live = true;
    void loadSpaceNames(ids).then((m) => { if (live) setSpaceNames(m); });
    return () => { live = false; };
  }, [posts]);
  const [ready, setReady] = useState(false);
  const [myWebSet, setMyWebSet] = useState<Set<string>>(new Set());
  const [myMyc, setMyMyc] = useState<Set<string>>(new Set());
  const [myRecs, setMyRecs] = useState<Set<string>>(new Set());
  const [mySaves, setMySaves] = useState<Set<string>>(new Set());
  const [overlays, setOverlays] = useState<Record<string, MyceliumSignals>>({});
  const [showSearch, setShowSearch] = useState(false);
  // All lenses start ON (founder): everything shows; deselect to narrow.
  const [media, setMedia] = useState<PostMedium[]>(MEDIA_LENSES.map((m) => m.medium));
  const [origins, setOrigins] = useState<('made' | 'found')[]>(['made', 'found']);
  const [travelKinds, setTravelKinds] = useState<('ride' | 'flight' | 'stay')[]>(['ride', 'flight', 'stay']);
  const [publicCols, setPublicCols] = useState<CollectionRow[]>([]);
  const [structuredCols, setStructuredCols] = useState<CollectionRow[]>([]);
  const [query, setQuery] = useState('');
  // The + shares a post; Organize (both structured sections — founder
  // 2026-07-25: Courses gets the door too) reveals the inline create panel.
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [creating, setCreating] = useState(false);
  // Space-scoped sections: do I steward this space's library/courses?
  const [spaceDuty, setSpaceDuty] = useState(false);
  // Browse grid default (per-device choice persists), feed one toggle away.
  const [view, setView] = useState<'browse' | 'feed'>(
    () => (browse && localStorage.getItem(`view-${area}`) !== 'feed' ? 'browse' : 'feed'));
  const pickView = (v: 'browse' | 'feed') => { setView(v); localStorage.setItem(`view-${area}`, v); };

  useEffect(() => {
    let live = true;
    setReady(false);
    (async () => {
      let idScope = null as Awaited<ReturnType<typeof resolveIdentityScope>>;
      if (identity) idScope = await resolveIdentityScope(identity);
      const raw = member ? await loadAuthorFeed({ profileId: member })
        : space ? await loadAuthorFeed({ spaceId: space })
        : idScope ? await loadForIdentity(idScope.name)
        : await loadFeed(200);
      let feed = raw.filter((p) => postAreas(p).includes(area));
      if (identity && live) setMemberName(idScope?.plural ?? '');
      // ?web=1 — arrived from My-celium, so stay inside it (founder 2026-08-07).
      if (params.get('web') === '1') {
        const inWeb = await webAuthorFilter();
        feed = feed.filter(inWeb);
      }
      // Curated sections are stewarded (founder 2026-07-26): a space's
      // Courses/Library show its own voice + APPROVED member shares only.
      // (Pre-migration the query errors and we keep the open wall.)
      if (space && (area === 'courses' || area === 'library')) {
        const approved = await listApprovedSectionShares(space, area);
        if (approved.ok) {
          feed = feed.filter((p) => p.author_space_id === space || approved.ids.has(p.id));
        }
      }
      if (member) {
        const { data } = await supabase.from('profiles').select('full_name').eq('id', member).maybeSingle();
        if (live) setMemberName((data as { full_name: string | null } | null)?.full_name ?? '');
      } else if (space) {
        const { data } = await supabase.from('spaces').select('name').eq('id', space).maybeSingle();
        if (live) setMemberName((data as { name: string | null } | null)?.name ?? '');
      }
      if (collections && !scoped) setPublicCols(await listPublicCollections(12, 'collection'));
      if (structuredKind) {
        // The shelf follows the scope: a space's own collections (private ones
        // included for its members via RLS), a member's published ones, or the
        // whole platform's.
        if (space) setStructuredCols(await listSpaceCollections(space, structuredKind));
        else if (member) setStructuredCols(await listPublicCollections(12, structuredKind, member));
        else setStructuredCols(await listPublicCollections(12, structuredKind));
      }
      if (space && structuredKind && me) {
        const mine = await myDutiesIn(space);
        if (live) setSpaceDuty(holdsDuty(mine?.role, mine?.duties, structuredKind === 'course' ? 'courses' : 'library'));
      } else {
        setSpaceDuty(false);
      }
      const [{ web, vouched: myc }, recs, saves] = await Promise.all([loadMyWeb(), loadMyRecommendations(), loadMySaved()]);
      const ov = await loadEndorsements(feed, { web, vouched: myc });
      if (!live) return;
      setMyWebSet(web); setMyMyc(myc); setMyRecs(recs); setMySaves(saves); setOverlays(ov); setPosts(feed); setReady(true);
    })();
    return () => { live = false; };
  }, [area, member, space, identity]);

  // Route-aware search on /travel (builder shift 2026-12-04): "ride to Santa
  // Fe" reads as From · To · kind instead of a plain word filter.
  const routeQ = useMemo(() => {
    if (!travelLenses || !query.trim()) return null;
    const t = parseTravelQuery(query);
    return isRouteQuery(t) ? t : null;
  }, [travelLenses, query]);

  const trust = useTrustLens(posts, me ?? null);
  const showTrust = !!(travelLenses || trustLens);

  const filtered = useMemo(() => {
    let list = posts;
    if (postFilter) list = list.filter(postFilter);
    if (mediaLenses) list = list.filter((p) => media.includes(postMedium(p)));
    if (originLenses && origins.length < 2) {
      list = list.filter((p) => origins.includes((p.details as { isResource?: unknown } | null)?.isResource ? 'found' : 'made'));
    }
    if (travelLenses && travelKinds.length < 3) {
      // One lens off = a real narrowing; a post that never declared a kind
      // only shows while all three are on (the whole-shelf view). A legacy
      // ride whose vehicle is a Plane/Helicopter reads as a flight — the
      // kinds split 2026-10-06 and older posts never chose.
      list = list.filter((p) => {
        const d = (p.details ?? {}) as { travelKind?: unknown; vehicle?: unknown };
        let k = d.travelKind;
        if (k === 'ride' && (d.vehicle === 'Plane' || d.vehicle === 'Helicopter')) k = 'flight';
        return (k === 'ride' || k === 'flight' || k === 'stay') && travelKinds.includes(k);
      });
    }
    if (travelLenses && routeQ) {
      list = list.filter((p) => matchesTravel(p, routeQ));
    } else if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((p) =>
        (p.title ?? '').toLowerCase().includes(q)
        || p.body.toLowerCase().includes(q)
        || (p.author?.full_name ?? '').toLowerCase().includes(q)
        || (p.author_space?.name ?? '').toLowerCase().includes(q));
    }
    if (showTrust && trust.on) list = list.filter(trust.passes);
    return list;
  }, [posts, media, travelLenses, travelKinds, query, originLenses, origins, routeQ, trust, postFilter, showTrust]);

  const toggleMedium = (m: PostMedium) =>
    setMedia((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m]));
  const toggleTravelKind = (k: 'ride' | 'flight' | 'stay') =>
    setTravelKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  // One rule for every feed's chat door (founder 2026-08-17): a post in a
  // space's voice opens the conversation WITH that space, answered by the
  // admin who wrote it; a personal post opens the DM. The post rides along.
  async function messageAbout(post: { id: string; author_id: string; author_space_id?: string | null }) {
    try { navigate(await chatPathForPost(post)); }
    catch (e) { console.error(e); alert('Could not open the chat: ' + (e instanceof Error ? e.message : String(e))); }
  }

  // In a space's section, a duty-holder creates FOR the space; anywhere else
  // the collection is personal.
  const createForSpace = !!space && spaceDuty;
  // Who may create here: personal contexts = any signed-in member; a space's
  // section = only its duty-holders (members suggest instead).
  const canCreate = !!structuredKind && !!me && (!space || spaceDuty);

  // Create a structured course/collection, then open it (curator drops into edit mode).
  async function createStructured() {
    const nm = createName.trim();
    if (!structuredKind || !me || !nm || creating) return;
    setCreating(true);
    try { navigate(`/collections/${await createCollection(nm, structuredKind, createForSpace ? space! : undefined)}`); }
    catch (e) { console.error(e); setCreating(false); }
  }

  const composeHref = `/compose?area=${area}${space ? `&space=${space}` : ''}`;

  return (
    <div className="mkt">
      <header className="mkt__head">
        {/* One implementation of the way back (founder 2026-08-15 made this a
            platform rule) — AreaFeed's bespoke version was its precedent. */}
        <ScopeBack sectionLabel={crumb} />
        {/* No glyph: the top bar's section mark is already this section's
            icon, so the crumb was showing it twice (founder 2026-08-16, on
            Drive — same duplication across every area). */}
        <p className="mkt__crumb">
          <span>{crumb}</span>
        </p>
        <h1 className="mkt__title">
          {identity
            ? <><span className="display-italic">{crumb}</span> for {memberName || '…'}</>
            : scoped
            ? <>{possessive(memberName)} <span className="display-italic">{crumb}</span></>
            : <>{title} <span className="display-italic">{italic}</span></>}
        </h1>
        {!scoped && <p className="mkt__sub">{sub}</p>}
      </header>

      {/* Icon-only Search and + — the home-feed vocabulary (founder 2026-07-24);
          the + carries creation too via the chooser below. */}
      <ScrollHintRow className="mkt__actions h-scroll" role="toolbar" ariaLabel="Tools and lenses" gutter>
        <button
          className={'mkt__action' + (showSearch ? ' is-active' : '')}
          aria-label="Search"
          data-tip="Search"
          onClick={() => { setShowSearch((s) => !s); if (showSearch) setQuery(''); }}
        >
          <span className="mkt__action-circle"><Icon name="search" size={14} /></span>
        </button>
        <button
          className="mkt__action"
          aria-label={addLabel}
          data-tip={addLabel}
          onClick={() => navigate(composeHref)}
        >
          <span className="mkt__action-circle"><Icon name="plus" size={14} /></span>
        </button>
        {/* Every section wears its brain (founder 2026-11-26: Food asked for
            one) — search · + · brain, the platform order. */}
        <AssistantDoor section={area} size={30} />
        {/* The third door: Curate, visible and labeled — creation deserves
            its own front door, not a hiding spot in the + (Library 2026-07-24;
            Courses joined 2026-07-25, retiring the +'s two-way chooser).
            A queue glyph, not the page's own crumb icon (founder 2026-08-10)
            — this door files pieces into order, it doesn't represent the
            section itself. Equal gap to Search and + — same flex gap, no
            spacer before it (the spacer moves to sit before the lenses). */}
        {structuredKind && canCreate && (
          <button
            className={'mkt__action' + (createOpen ? ' is-active' : '')}
            onClick={() => setCreateOpen((o) => !o)}
          >
            <span className="mkt__action-circle"><Icon name="queue" size={14} /></span>
            <span className="mkt__action-label">Curate</span>
          </button>
        )}
        {mediaLenses && (
          <>
            <div className="mkt__action-spacer" />
            {/* Read/Look/Listen/Watch read as signals, not doors — same
                vocabulary as Marketplace's mode lenses and Events' type
                filters (founder 2026-08-10): text + icon, no circle, a
                check when it's on. */}
            {MEDIA_LENSES.map((m) => {
              const on = media.includes(m.medium);
              return (
                <button
                  key={m.medium}
                  className={'mkt__lens' + (on ? ' is-on' : '')}
                  onClick={() => toggleMedium(m.medium)}
                  aria-pressed={on}
                >
                  <Icon name={m.icon} size={16} />
                  {m.label}{on ? ' ✓' : ''}
                </button>
              );
            })}
          </>
        )}
        {originLenses && (
          <>
            <div className="mkt__action-spacer" />
            {([['made', 'Made here', 'sparkle'], ['found', 'Found', 'link']] as const).map(([k, label, ic]) => {
              const on = origins.includes(k);
              return (
                <button key={k} className={'mkt__lens' + (on ? ' is-on' : '')} aria-pressed={on}
                  onClick={() => setOrigins((cur) => cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k])}>
                  <Icon name={ic} size={16} />
                  {label}{on ? ' ✓' : ''}
                </button>
              );
            })}
          </>
        )}
        {travelLenses && (
          <>
            <div className="mkt__action-spacer" />
            {/* Rides wear the CAR, flights the plane (founder 2026-10-06:
                "rides should have a car"). */}
            {([['ride', 'Rides', 'car'], ['flight', 'Flights', 'plane'], ['stay', 'Stays', 'home']] as const).map(([k, label, ic]) => {
              const on = travelKinds.includes(k);
              return (
                <button
                  key={k}
                  className={'mkt__lens' + (on ? ' is-on' : '')}
                  onClick={() => toggleTravelKind(k)}
                  aria-pressed={on}
                >
                  <Icon name={ic} size={16} />
                  {label}{on ? ' ✓' : ''}
                </button>
              );
            })}
          </>
        )}
      </ScrollHintRow>

      {showSearch && (
        <div className="mkt__search">
          <Icon name="search" size={14} />
          <input
            autoFocus
            className="mkt__search-input"
            placeholder={travelLenses ? 'Where to? — "ride to Santa Fe", "stay in Taos"' : `Search ${crumb.toLowerCase()} — or use smart search for trust & distance`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="mkt__search-smartlink" onClick={() => navigate(`/search?area=${area}`)}>
            <Icon name="sliders" size={12} /> Smart
          </button>
          {query && (
            <button className="mkt__search-clear" onClick={() => setQuery('')} aria-label="Clear">
              <Icon name="close" size={12} />
            </button>
          )}
        </div>
      )}

      {showTrust && me && !scoped && (
        <ScrollHintRow className="mkt__trustlens h-scroll" role="group" ariaLabel={travelLenses ? "Who you'll travel with" : "Who you'll work with"} fade>
          <button className={'mkt__trustlens-chip' + (!trust.on ? ' is-on' : '')} onClick={trust.clear}>Anyone</button>
          {([
            ['first', 'Trusted / Recommended (1st)', travelLenses ? 'The driver or host is someone you trust, or this is recommended by someone you trust' : 'The person posting is someone you trust, or this is recommended by someone you trust'],
            ['second', 'Trusted / Recommended (2nd)', 'One hop out: trusted or recommended by someone trusted by someone you trust'],
          ] as const).map(([v, l, title]) => {
            const lit = trust.lenses.has(v);
            return <button key={v} className={'mkt__trustlens-chip' + (lit ? ' is-on' : '')} onClick={() => trust.toggle(v)} title={title}>{l}{lit ? ' ✓' : ''}</button>;
          })}
        </ScrollHintRow>
      )}

      {showSearch && routeQ && (
        <p className="afeed__routeread">Reading: <strong>{describeTravelQuery(routeQ)}</strong></p>
      )}

      {!scoped && topSlot}

      {/* Inline create for a course/collection — explains the shape, no browser prompt. */}
      {createOpen && structuredKind && (
        <div className="afeed__create">
          <p className="afeed__create-hint">
            {structuredKind === 'course'
              ? 'A course is an ordered set of lessons you teach — members enroll, follow along, and track their progress. You’ll add lessons and details on the next screen.'
              : 'Organize pieces of the Library into an ordered collection — things to read, watch, or listen to in sequence, like a reading list. You’ll add the pieces and details on the next screen.'}
            {createForSpace && <> It will belong to <strong>{memberName || 'this space'}</strong> — its stewards organize it together.</>}
          </p>
          <div className="afeed__create-row">
            <input
              autoFocus
              className="afeed__create-input"
              placeholder={structuredKind === 'course' ? 'Name your course…' : 'Name your collection…'}
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void createStructured(); }}
            />
            <button
              className="btn btn-primary afeed__create-btn"
              disabled={!createName.trim() || creating}
              onClick={() => void createStructured()}
            >
              {creating ? 'Creating…' : 'Create'}
            </button>
          </div>
        </div>
      )}

      {/* Structured offerings — courses (Courses) / paths (Library). */}
      {structuredKind && structuredCols.length > 0 && (
        <>
          <p className="afeed__shelf-label">
            {scoped && memberName
              ? `${memberName}’s ${structuredKind === 'course' ? 'courses' : 'organized collections'}`
              : structuredKind === 'course' ? 'Courses to follow' : 'Organized collections'}
          </p>
          {(() => {
            const cards = structuredCols.map((c) => (
              <button key={c.id} className="afeed__course" onClick={() => navigate(`/collections/${c.id}`)}>
                {c.details?.coverUrl && (
                  <img className="afeed__course-cover" src={c.details.coverUrl} alt="" loading="lazy" />
                )}
                <span className="afeed__course-name">{c.name}</span>
                <span className="afeed__course-by">
                  <span
                    role="link" tabIndex={0}
                    className="afeed__course-author"
                    onClick={(e) => { e.stopPropagation(); navigate(`/members/${c.owner_id}`); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); navigate(`/members/${c.owner_id}`); } }}
                  >
                    {c.owner?.full_name ?? 'a member'}
                  </span>
                  {' · '}{c.item_count}{' '}
                  {structuredKind === 'course'
                    ? (c.item_count === 1 ? 'lesson' : 'lessons')
                    : (c.item_count === 1 ? 'piece' : 'pieces')}
                </span>
                <OfferingChips meta={c.details} lessonCount={c.item_count} itemWord={structuredKind === 'course' ? 'lesson' : 'piece'} />
              </button>
            ));
            // Browse mode, Courses: the Skillshare idiom — offerings WRAP as a
            // grid, they ARE the page. Library keeps the shelf (Spotify rows).
            return view === 'browse' && structuredKind === 'course'
              ? <div className="afeed__courses-grid">{cards}</div>
              : <ScrollHintRow className="afeed__courses h-scroll" gutter>{cards}</ScrollHintRow>;
          })()}
        </>
      )}

      {/* Published playlists & anthologies — curation as contribution. */}
      {collections && publicCols.length > 0 && (
        <ScrollHintRow className="afeed__cols h-scroll" gutter>
          {publicCols.map((c) => (
            <button key={c.id} className="afeed__col" onClick={() => navigate(`/collections/${c.id}`)}>
              <span className="afeed__col-name">{c.name}</span>
              <span className="afeed__col-by">
                {c.owner?.full_name ?? 'a member'} · {c.item_count} {c.item_count === 1 ? 'piece' : 'pieces'}
              </span>
            </button>
          ))}
        </ScrollHintRow>
      )}

      <p className="mkt__count">
        <span className="mkt__count-n">{filtered.length}</span>{' '}
        {filtered.length === 1 ? 'post' : 'posts'}
        {browse && <ViewToggle view={view} onChange={pickView} />}
      </p>

      {!ready && <p className="mkt__empty-sub">Loading…</p>}
      {ready && filtered.length === 0 && scoped && posts.length === 0 && (
        <ScopeEmpty
          icon={icon}
          section={crumb}
          who={memberName || 'them'}
          prep={identity ? 'for' : 'from'}
          to={`/${area}`}
          label={`Visit the Lichen ${crumb}`}
        />
      )}
      {ready && filtered.length === 0 && !(scoped && posts.length === 0) && (
        <div className="mkt__empty">
          <Icon name={icon} size={20} />
          <p><span className="display-italic">Nothing here yet.</span></p>
          <p className="mkt__empty-sub">
            {posts.length === 0 || (postFilter && !posts.some(postFilter)) ? emptyHint
              : mediaLenses && media.length === 0 ? 'All lenses are off — tap one to see that kind of piece.'
              : travelLenses && travelKinds.length < 3 ? 'Nothing under that lens yet — turn the others back on to see the whole shelf.'
              : showTrust && trust.on && !query.trim() ? 'Nothing from your web under that lens yet — tap Anyone to see everything.'
              : 'Try a different search or turn a lens back on.'}
          </p>
        </div>
      )}

      {/* Browse: cover-tile grid (things on a shelf) or job-board rows (Work)
          — pieces read as what they are, not a timeline. */}
      {ready && view === 'browse' && filtered.length > 0 && (
        <section className={browseStyle === 'rows' ? 'row-list' : 'tile-grid'}>
          {filtered.map((p) => {
            const eyebrow = postToCard(p, me || undefined, spaceNames).eyebrow;
            const shared = {
              post: p,
              offer: eyebrow === 'Mycelium' ? undefined : eyebrow,
              endorsed: !!overlays[p.id]
                && ((overlays[p.id].trusted?.length ?? 0) + (overlays[p.id].recommended?.length ?? 0) > 0),
              onOpen: () => navigate(postOpenPath(p)),
              onHide: me
                ? () => { void setHidden(p.id, true).then(() => setPosts((cur) => cur.filter((x) => x.id !== p.id))).catch(console.error); }
                : undefined,
            };
            return browseStyle === 'rows'
              ? <ListingRow key={p.id} {...shared} />
              : <ListingTile key={p.id} {...shared} />;
          })}
        </section>
      )}

      {view === 'feed' && <section className="mkt__list">
        {filtered.map((p) => (
          <FeedCard
            key={p.id}
            {...postToCard(p, me || undefined, spaceNames)}
            {...weaveProps(p, myWebSet, me || undefined)}
            trusted={myMyc.has(posterTrustKey(p))}
            recommended={myRecs.has('post:' + p.id)}
            mycelium={overlays[p.id]}
            availability={{ trust: !!me && p.author_id !== me }}
            onTrust={(on) => { void trustPostPoster(p, on).catch(console.error); }}
            onRecommend={(on) => { void setRecommend('post', p.id, on).catch(console.error); }}
            saved={mySaves.has('post:' + p.id)}
            onSave={(on) => { void setSaved('post', p.id, on).then(() => { if (on) promptSaved(p.id); }).catch(console.error); }}
            onShareToClaude={me ? () => setShareTarget(p) : undefined}
            viewerIsAuthor={p.author_id === me}
            onManage={p.linked_event_id ? () => navigate(`/events/${p.id}`) : undefined}
            onEdit={!p.linked_event_id ? () => navigate(`/compose?post=${p.id}`) : undefined}
            onDelete={!p.linked_event_id ? () => { void trashPost(p.id).then(() => setPosts((cur) => cur.filter((x) => x.id !== p.id))).catch(console.error); } : undefined}
            onHide={me ? () => { void setHidden(p.id, true).then(() => setPosts((cur) => cur.filter((x) => x.id !== p.id))).catch(console.error); } : undefined}
            onMessage={me ? () => messageAbout(p) : undefined}
            onOpen={() => navigate(postOpenPath(p))}
            onAuthor={() => navigate(p.author_space_id ? `/spaces/${p.author_space_id}` : `/members/${p.author_id}`)}
          />
        ))}
      </section>}

      {/* Same pointer when the shelf is thin, not only when it's bare. */}
      {ready && scoped && (
        <ScopeMore
          count={filtered.length}
          section={crumb}
          who={memberName || 'they'}
          phrase={identity ? `for ${memberName || 'this identity'}` : undefined}
          to={`/${area}`}
          label={`Browse the Lichen ${crumb}`}
        />
      )}

      {/* Only claim the end of a list that HAS loaded and HAS something in
          it (founder's audit, 2026-08-16): this rendered unconditionally, so
          an empty section read "0 posts · Loading… · End of art" all at
          once — three contradictory states stacked. */}
      {ready && filtered.length > 0 && (
        <footer className="mkt__end">
          <span className="eyebrow">{`End of ${crumb.toLowerCase()}`}</span>
          <Icon name="sparkle" size={14} />
        </footer>
      )}

      <ShareToClaudeSheet post={shareTarget} onClose={() => setShareTarget(null)} />
    </div>
  );
}
