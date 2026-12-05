import { trashPost } from '../lib/trashApi';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHead } from '../components/PageHead';
import { Icon, type IconName } from '../components/Icon';
import SiteHeader from '../components/SiteHeader';
import FeedCard from '../components/FeedCard';
import type { MyceliumSignals } from '../components/EngagementFooter';
import { useAuth } from '../auth/AuthProvider';
import { loadTrustWeb, loadTrustEdgesFor, trustPathTo, namesFor } from '../lib/trustPath';
import { chatPathForPost } from '../lib/chatApi';
import { loadMySaved, setSaved } from '../lib/savedApi';
import { listBudgetPostIds, addBudgetPost, removeBudgetPost } from '../lib/budgetApi';
import { useCollect } from '../collections/CollectPrompt';
import { setHidden } from '../lib/hiddenApi';
import {
  loadPost, deletePost, postAreas, SERVICE_AREAS, type FeedPost, type ServiceArea,
} from '../lib/postsApi';
import { postToCard, weaveProps, postOpenPath } from '../lib/feedMapping';
import {
  loadMyWeb, loadMyRecommendations, loadEndorsements, setRecommend, posterTrustKey, trustPostPoster,
} from '../lib/myceliumApi';
import './PostPage.css';
import { loadSpaceNames } from '../lib/postsApi';
import ShelfControl from '../components/ShelfControl';
import LibraryReader from '../components/LibraryReader';
import ExchangePanel from '../components/ExchangePanel';
import RecipeIngredients, { readRecipe } from '../components/RecipeIngredients';
import StayDates from '../components/StayDates';
import { readWork, isHelpWanted, workPayOf, WORK_PAY } from '../lib/work';
import GuestSharePanel from '../components/GuestSharePanel';
import { loadRelatedPosts, railArea } from '../lib/relatedPosts';

/** Where each service area lives — the frozen bar's "relevant places" doors. */
const AREA_HOME: Partial<Record<ServiceArea, string>> = {
  marketplace: '/market', courses: '/courses', library: '/library',
  events: '/events', work: '/work', places: '/places',
  art: '/art', food: '/food', travel: '/travel',
};

/** The post's own page (Figma 286-6331/286-6469): the full read — complete
 *  body, full-height media — under a FROZEN action bar: back, the areas the
 *  post lives in, and its engagement actions, pinned while you read. */
export default function PostPage(props: { postId?: string } = {}) {
  // A vanity link renders this page IN PLACE with the resolved id, so the
  // friendly address stays in the bar (founder 2026-11-06).
  const { postId: routeId = '' } = useParams();
  const postId = props.postId ?? routeId;
  const navigate = useNavigate();
  const { user } = useAuth();
  // The mutual-friend line at the decision moment (founder 2026-07-28).
  const [trustLine, setTrustLine] = useState<string | undefined>(undefined);
  const [spaceNames, setSpaceNames] = useState<Map<string, string>>(new Map());
  const me = user?.id ?? '';
  const { promptSaved, openPicker } = useCollect();

  const [post, setPost] = useState<FeedPost | null>(null);
  // Provenance names for this one post.
  useEffect(() => {
    const ids = post?.audience_space_ids ?? [];
    if (!ids.length) return;
    let live = true;
    void loadSpaceNames(ids).then((m) => { if (live) setSpaceNames(m); });
    return () => { live = false; };
  }, [post?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [ready, setReady] = useState(false);
  const [myWebSet, setMyWebSet] = useState<Set<string>>(new Set());
  const [myMyc, setMyMyc] = useState<Set<string>>(new Set());
  const [myRecs, setMyRecs] = useState<Set<string>>(new Set());
  const [mySaves, setMySaves] = useState<Set<string>>(new Set());
  const [myBudget, setMyBudget] = useState<Set<string>>(new Set());
  // EVERY TAP ON THE ACTION CIRCLES SPEAKS (founder 2026-10-21, tapping the
  // lit bolt: "When I click on it, nothing happens" — it was toggling her
  // budget silently): a short receipt under the row names what just changed
  // and doors to where it lives, then steps away.
  const [actNote, setActNote] = useState<{ text: string; to?: { label: string; path: string } } | null>(null);
  const noteTimer = useRef<number | null>(null);
  useEffect(() => () => { if (noteTimer.current) window.clearTimeout(noteTimer.current); }, []);
  const [overlay, setOverlay] = useState<MyceliumSignals | undefined>(undefined);

  useEffect(() => {
    // Trust stays person-only (founder 2026-08-07) — a space-authored post
    // has no trust path, only its author (a person) can.
    if (!user?.id || !post || post.author_space_id) { setTrustLine(undefined); return; }
    let live = true;
    void (async () => {
      const web = await loadTrustWeb(user.id);
      // mycelium's RLS only returns MY OWN edges now — fetch the author's
      // own edges too, scoped to just this one post, for the 2-hop check.
      const extra = await loadTrustEdgesFor([{ type: 'profile', id: post.author_id }]);
      const hit = trustPathTo({ ...web, edges: [...web.edges, ...extra] }, 'profile', post.author_id);
      if (!hit || !live) return;
      if (hit.degree === 'mine') { setTrustLine(post.author_id === user.id ? undefined : 'Someone you trust'); return; }
      const names = hit.via ? await namesFor([hit.via]) : new Map();
      if (live) setTrustLine(hit.via && names.get(hit.via)
        ? `Trusted by ${names.get(hit.via)} — someone you trust`
        : 'Trusted by someone you trust');
    })();
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, post?.id]);

  useEffect(() => {
    let live = true;
    setReady(false);
    (async () => {
      const p = await loadPost(postId);
      if (!live) return;
      if (p?.linked_event_id) { navigate(`/events/${p.id}`, { replace: true }); return; }
      setPost(p);
      if (p && me) {
        const [{ web, vouched: myc }, recs, saves, budg] = await Promise.all([
          loadMyWeb(), loadMyRecommendations(), loadMySaved(), listBudgetPostIds(me),
        ]);
        const ov = await loadEndorsements([p], { web, vouched: myc });
        if (!live) return;
        setMyWebSet(web); setMyMyc(myc); setMyRecs(recs); setMySaves(saves);
        setMyBudget(budg);
        setOverlay(ov[p.id]);
      }
      setReady(true);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId, me]);

  // THE CLICK-THROUGH CONTINUES THE SECTION (founder 2026-10-23: "The click
  // through shows the post you clicked thru at top, with a gray line before,
  // then all the other marketplace posts, in relevant order") — the rest of
  // this post's section below, ranked against it; see relatedPosts.ts.
  // Loads after the post so the read never blocks it.
  const [related, setRelated] = useState<FeedPost[]>([]);
  const [relOverlays, setRelOverlays] = useState<Record<string, MyceliumSignals>>({});
  useEffect(() => {
    setRelated([]); setRelOverlays({});
    if (!post || !railArea(post) || post.linked_event_id) return;
    let live = true;
    void (async () => {
      const rows = await loadRelatedPosts(post, me || null);
      if (!live || rows.length === 0) { if (live) setRelated(rows); return; }
      const { web, vouched } = await loadMyWeb();
      const ov = await loadEndorsements(rows, { web, vouched });
      if (!live) return;
      setRelated(rows); setRelOverlays(ov);
    })().catch(console.error);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post?.id, me]);

  const back = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/home');
  };

  // Signed-out readers get the website chrome (founder 2026-07-30).
  useEffect(() => {
    if (me) return;
    document.documentElement.classList.add('is-public-page');
    return () => document.documentElement.classList.remove('is-public-page');
  }, [me]);

  if (!ready) {
    return <div className="postp"><p className="postp__muted">Loading…</p></div>;
  }
  if (!post) {
    return (
      <div className="postp">
        <PageHead onBack={back} />
        <p className="postp__muted">This post isn&rsquo;t here anymore.</p>
      </div>
    );
  }

  const p = post;
  const saved = mySaves.has('post:' + p.id);
  const budgeted = myBudget.has(p.id);
  const recommended = myRecs.has('post:' + p.id);
  const speak = (text: string, to?: { label: string; path: string }) => {
    setActNote({ text, to });
    if (noteTimer.current) window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setActNote(null), 6000);
  };
  const isMarket = postAreas(p).includes('marketplace') && !p.linked_event_id;
  // TRAVEL IS AN EXCHANGE (founder 2026-10-06): a ride or a stay gets the
  // same exchange door and facts panel a marketplace listing gets — the
  // SF-apartment-for-French-villa trade closes here, not in a DM.
  const isTravel = postAreas(p).includes('travel') && !p.linked_event_id;
  // LEND A REAL COPY (builder shift 2026-12-04, Library build d — Libby +
  // the Little Free Library): a Library piece offered in an exchange manner
  // (a book to lend, a zine to gift) closes through the same exchange door.
  const LIB_MANNERS = ['gift', 'free', 'trade', 'lend', 'borrow', 'rent', 'sale', 'paid', 'sliding'];
  const libModes = Array.isArray((p.details as { modes?: unknown })?.modes) ? (p.details as { modes: string[] }).modes : [];
  const isLibLend = postAreas(p).includes('library') && !p.linked_event_id
    && libModes.some((m) => LIB_MANNERS.includes(m));
  // AN ORIGINAL CAN CHANGE HANDS (builder shift 2026-12-04, Art build b —
  // Artsy's Inquire, Etsy, Saatchi): an Art piece offered in an exchange
  // manner closes through the same exchange door.
  const isArt = postAreas(p).includes('art') && !p.linked_event_id;
  const isArtExchange = isArt && libModes.some((m) => LIB_MANNERS.includes(m));
  // FOOD TO SHARE (builder shift 2026-12-04, Food build a — Olio / Too Good
  // To Go): a Food post offered in an exchange manner closes through the same
  // exchange door; its pick-up-by date rides as a chip.
  const isFood = postAreas(p).includes('food') && !p.linked_event_id;
  const isFoodExchange = isFood && libModes.some((m) => LIB_MANNERS.includes(m));
  const recipe = isFood ? readRecipe(p.details) : null;
  // THE WORK (builder shift 2026-12-04, Work build a — LinkedIn's chips,
  // TaskRabbit's one tap to a helper): help wanted opens a conversation;
  // help offered in an exchange manner closes through the exchange door.
  const isWork = postAreas(p).includes('work') && !p.linked_event_id;
  const helpWanted = isWork && isHelpWanted(p);
  const isWorkExchange = isWork && !helpWanted && libModes.some((m) => LIB_MANNERS.includes(m));
  const work = isWork ? readWork(p.details as Record<string, unknown>) : null;

  // The five fields Compose has written since 2026-07-28 with no reader.
  const d = (p.details ?? {}) as Record<string, unknown>;
  const CONDITION: Record<string, string> = {
    new: 'New', like_new: 'Like new', good: 'Good', fair: 'Fair',
  };
  const FULFILMENT: Record<string, string> = {
    pickup: 'Pick up', deliver: 'Delivered', ship: 'Shipped', in_store: 'In store', digital: 'Digital',
  };
  const listOf = (v: unknown, map: Record<string, string>) =>
    Array.isArray(v) ? (v as string[]).map((x) => map[x] ?? x).join(' · ') : '';
  const when = [d.availFrom, d.availTo].filter(Boolean) as string[];
  const route = [d.routeFrom, d.routeTo].filter((x) => typeof x === 'string' && x) as string[];
  const facts: { label: string; value: string }[] = [
    { label: 'Kind', value: d.travelKind === 'ride' ? 'Ride / transport' : d.travelKind === 'flight' ? 'Flight' : d.travelKind === 'stay' ? 'Stay / place' : '' },
    { label: 'Route', value: route.join(' → ') },
    { label: 'Vehicle', value: typeof d.vehicle === 'string' ? d.vehicle : '' },
    { label: 'Seats', value: typeof d.seats === 'number' ? String(d.seats) : '' },
    { label: 'Sleeps', value: typeof d.sleeps === 'number' ? String(d.sleeps) : '' },
    { label: 'Condition', value: listOf(d.condition, CONDITION) },
    {
      label: when.length === 2 ? 'Available' : 'Available',
      value: when.length === 2 ? `${when[0]} – ${when[1]}` : (when[0] ?? ''),
    },
    {
      // No label — the values say it themselves (founder 2026-10-23: "The
      // gray text is redundant so let's get rid of it").
      label: '',
      value: [listOf(d.fulfillment, FULFILMENT),
        d.deliverRadiusMi ? `within ${d.deliverRadiusMi} mi` : '']
        .filter(Boolean).join(' · '),
    },
    { label: 'Payment', value: (d.paymentPlan as string) ?? '' },
  ].filter((f) => f.value);
  // THE TERMS LEAD (founder 2026-10-23: "the conditions should be in the
  // post … right below the gift and then the description. Conditions of
  // sale, gift, lend, etc should always sit before description, in case they
  // change someone's interest"): the facts fold into the card as plain
  // lines, between the mode line and the words.
  // TRIP FACTS AS ICONS (builder shift 2026-12-04, Travel build b): on a
  // travel post the physical facts ride as chips; the other terms stay lines.
  const TRIP_LABELS = new Set(['Kind', 'Route', 'Vehicle', 'Seats', 'Sleeps', 'Available']);
  const shortDay = (iso: string) => {
    const t = new Date(`${iso}T12:00:00`);
    return Number.isNaN(t.getTime()) ? iso : t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  const tripFacts: { icon: IconName; text: string }[] = isTravel ? [
    d.travelKind === 'ride' ? { icon: 'car' as IconName, text: 'Ride' } : d.travelKind === 'flight' ? { icon: 'plane' as IconName, text: 'Flight' } : d.travelKind === 'stay' ? { icon: 'home' as IconName, text: 'Stay' } : null,
    route.length ? { icon: 'location' as IconName, text: route.join(' → ') } : null,
    !route.length && typeof d.location === 'string' && d.location && !/^https?:/i.test(d.location) ? { icon: 'location' as IconName, text: d.location } : null,
    typeof d.vehicle === 'string' && d.vehicle ? { icon: (d.vehicle === 'Plane' || d.vehicle === 'Helicopter' ? 'plane' : 'car') as IconName, text: d.vehicle } : null,
    typeof d.seats === 'number' ? { icon: 'user-multiple' as IconName, text: `${d.seats} ${d.seats === 1 ? 'seat' : 'seats'}` } : null,
    typeof d.sleeps === 'number' ? { icon: 'home' as IconName, text: `Sleeps ${d.sleeps}` } : null,
    when.length ? { icon: 'calendar' as IconName, text: when.map(shortDay).join(' – ') } : null,
  ].filter((x): x is { icon: IconName; text: string } => !!x) : [];
  // THE PIECE'S FACTS (Art build c — Artsy's medium · size · year block).
  const artFacts: { icon: IconName; text: string }[] = isArt ? [
    typeof d.artMedium === 'string' && d.artMedium.trim() ? { icon: 'palette' as IconName, text: d.artMedium.trim() } : null,
    typeof d.artSize === 'string' && d.artSize.trim() ? { icon: 'image' as IconName, text: d.artSize.trim() } : null,
    typeof d.artYear === 'string' && d.artYear.trim() ? { icon: 'calendar' as IconName, text: d.artYear.trim() } : null,
    d.commissions === true ? { icon: 'sparkle' as IconName, text: 'Open to commissions' } : null,
  ].filter((x): x is { icon: IconName; text: string } => !!x) : [];
  const pickupBy = typeof d.pickupBy === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.pickupBy) ? d.pickupBy : null;
  const pickupGone = !!pickupBy && pickupBy < new Date().toLocaleDateString('en-CA');
  const foodFacts: { icon: IconName; text: string }[] = isFood && pickupBy ? [
    { icon: 'calendar' as IconName, text: pickupGone ? 'Gone by now' : `Pick up by ${new Date(`${pickupBy}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}` },
  ] : [];
  const workFacts: { icon: IconName; text: string }[] = work ? [
    work.kind ? { icon: 'briefcase' as IconName, text: work.kind } : null,
    work.where ? { icon: 'location' as IconName, text: work.where } : null,
    work.when ? { icon: 'calendar' as IconName, text: work.when } : null,
    ...work.skills.map((sk) => ({ icon: 'sparkle' as IconName, text: sk })),
  ].filter((x): x is { icon: IconName; text: string } => !!x) : [];
  // How it's paid leads the work's chips (founder 2026-12-04, the pay bubbles).
  if (isWork) {
    const pay = workPayOf(p.details as Record<string, unknown>);
    workFacts.unshift(...WORK_PAY.filter((w) => pay.includes(w.v) && !(w.v === 'hourly' && work?.kind === 'Hourly'))
      .map((w) => ({ icon: w.icon as IconName, text: w.label })));
  }
  const factChips = isTravel ? tripFacts : isArt ? artFacts : isWork ? workFacts : foodFacts;
  const condLines = (isMarket || isTravel)
    ? facts.filter((f) => !(isTravel && TRIP_LABELS.has(f.label))).map((f) => (f.label ? `${f.label}: ${f.value}` : f.value))
    : [];

  return (
    <>
    {!me && <SiteHeader />}
    <div className="postp">
      {/* Frozen bar: back to where you were + the areas this post lives in +
          its actions — pinned below the TopBar while the body scrolls. */}
      <div className="postp__pin">
        <PageHead onBack={back} />
        {/* The area PILLS retired 2026-10-23 (founder, crossing out
            "Marketplace": "Instead of saying Marketplace when you click
            through, just click thru to marketplace") — the page itself
            continues into the section below, and the rail's heading is the
            door. The top-right action circles retired 2026-10-21. */}
      </div>
      <FeedCard
        {...postToCard(p, me || undefined, spaceNames)}
        trustLine={trustLine}
        {...weaveProps(p, myWebSet, me || undefined)}
        expanded
        conditions={condLines.length > 0 ? condLines : undefined}
        tripFacts={factChips.length > 0 ? factChips : undefined}
        trusted={myMyc.has(posterTrustKey(p))}
        recommended={recommended}
        mycelium={overlay}
        availability={{ trust: !!me && p.author_id !== me }}
        onTrust={(on) => { void trustPostPoster(p, on).catch(console.error); }}
        onRecommend={(on) => {
          void setRecommend('post', p.id, on).catch(console.error);
          speak(on ? 'Recommended ✓ — your network can see you stand behind it.' : 'Recommendation withdrawn.');
        }}
        saved={saved}
        onSave={(on) => {
          void setSaved('post', p.id, on).then(() => { if (on) promptSaved(p.id); }).catch(console.error);
          speak(on ? 'Saved to your Drive ✓' : 'Removed from your Drive.',
            on ? { label: 'Open Drive', path: '/drive' } : undefined);
        }}
        budgeted={budgeted}
        onBudget={me ? (on) => {
          setMyBudget((cur) => {
            const n = new Set(cur);
            if (on) n.add(p.id); else n.delete(p.id);
            return n;
          });
          void (on ? addBudgetPost(me, p.id) : removeBudgetPost(me, p.id)).catch(console.error);
          speak(on
            ? 'On your Budget ✓ — a planning note in Current-cy with its live price. Not a purchase.'
            : 'Off your budget.',
            on ? { label: 'See your budget', path: '/currentcy' } : undefined);
        } : undefined}
        extraMenuItems={me ? [{ label: 'Add to collection…', onClick: () => openPicker(p.id) }] : undefined}
        viewerIsAuthor={p.author_id === me}
        onEdit={() => navigate(`/compose?post=${p.id}`)}
        onDelete={() => { void trashPost(p.id).then(back).catch(console.error); }}
        onHide={me ? () => { void setHidden(p.id, true).then(back).catch(console.error); } : undefined}
        onMessage={me ? async () => {
          try { navigate(await chatPathForPost(p)); } catch (e) { console.error(e); }
        } : undefined}
        onAuthor={() => navigate(p.author_space_id ? `/spaces/${p.author_space_id}` : `/members/${p.author_id}`)}
      />

      {/* The receipt for the footer's actions — names what just changed and
          doors to where it lives, then steps away (founder 2026-10-21:
          "When I click on it, nothing happens"). */}
      {actNote && (
        <p className="postp__actnote" role="status">
          {actNote.text}
          {actNote.to && (
            <>
              {' '}
              <button className="postp__actnote-go link-cue" onClick={() => navigate(actNote.to!.path)}>
                {actNote.to.label} ›
              </button>
            </>
          )}
        </p>
      )}

      {/* MY SHELF (builder shift 2026-12-04): a Library piece can sit on the
          member's private shelf — Want to · In progress · Finished. */}
      {postAreas(p).includes('library') && !p.linked_event_id && (p.body ?? '').trim().split(/\s+/).length >= 250 && (
        <LibraryReader title={p.title?.trim() || 'A Library piece'}
          by={p.author_space?.name ?? p.author?.full_name ?? 'A Lichen member'} body={p.body ?? ''} />
      )}
      {me && postAreas(p).includes('library') && !p.linked_event_id && (
        <ShelfControl postId={p.id} onChange={(s) => speak(
          s ? `On your shelf ✓ — ${s === 'want' ? 'Want to' : s === 'reading' ? 'In progress' : 'Finished'}. Only you see it.` : 'Off your shelf.',
          s ? { label: 'Open your shelf', path: '/library?view=shelf' } : undefined)} />
      )}

      {/* THE EXCHANGE (founder 2026-08-05). A marketplace listing finally has
          a door forward that isn't a pasted URL: ask for it, then a live strip
          showing what it's waiting on. */}
      {isTravel && d.travelKind === 'stay' && typeof d.resourceId === 'string' && me && (
        <StayDates resourceId={d.resourceId} isHost={p.author_id === me} postId={p.id} details={d} me={me}
          hostName={p.author_space?.name ?? p.author?.full_name ?? null} />
      )}

      {/* OPEN TO COMMISSIONS (Art build c — Saatchi/Etsy made-to-order): the
          maker's own door, opening their chat with this piece pinned. */}
      {isArt && d.commissions === true && me && p.author_id !== me && (
        <button className="postp__commission" onClick={async () => {
          try { navigate(await chatPathForPost(p)); } catch (e) { console.error(e); }
        }}>
          <Icon name="sparkle" size={14} /> Commission {(p.author_space?.name ?? p.author?.full_name ?? 'the maker').split(' ')[0]} ›
        </button>
      )}

      {/* THE WORK'S DOOR (Work build a): a real conversation with whoever
          posted it, the post pinned — never an applicant count. */}
      {isWork && me && p.author_id !== me && (
        <button className="postp__commission" onClick={async () => {
          try { navigate(await chatPathForPost(p)); } catch (e) { console.error(e); }
        }}>
          <Icon name="chat" size={14} /> {helpWanted ? 'I can help' : 'Ask about it'} ›
        </button>
      )}

      {recipe && (
        <RecipeIngredients recipe={recipe} me={me ?? null}
          title={p.title?.trim() || (p.body ?? '').trim().split('\n')[0].slice(0, 60) || 'a recipe'} />
      )}

      {(isMarket || isTravel || isLibLend || isArtExchange || (isFoodExchange && !pickupGone) || isWorkExchange) && me && (
        <ExchangePanel post={p} me={me} />
      )}

      {/* SHARE PRIVATELY + SELL OFF LICHEN (founder 2026-11-06): the seller's
          own panel — private /p/ links for people without an account, and
          their purchase requests. Renders only for the post's host. */}
      {me && !p.linked_event_id && (
        <GuestSharePanel postId={p.id} me={me}
          title={p.title?.trim() || (p.body ?? '').trim().slice(0, 60) || 'A listing'}
          sellerName={p.author_space?.name ?? p.author?.full_name ?? 'A Lichen member'}
          priced={(() => { const m = /[0-9]+(?:\.[0-9]{1,2})?/.exec(String((p.details as { price?: string } | null)?.price ?? '').replace(/,/g, '')); return !!m && Number(m[0]) >= 1; })()} />
      )}

      {/* The physical facts moved INTO the card (founder 2026-10-23: "the
          conditions should be in the post, not a separate one") — see
          condLines above; the separate labeled card is gone. */}

      {/* Visual style, stage 1: what the listing photo looks like, in the
          controlled vocabulary — helps a seeker feel whether it's their
          aesthetic before a single message is sent. */}
      {Array.isArray((p.details as { styleTags?: string[] })?.styleTags) &&
        ((p.details as { styleTags: string[] }).styleTags.length > 0) && (
        <div className="postp__style">
          {(p.details as { styleTags: string[] }).styleTags.map((t) => (
            <span className="postp__style-tag" key={t}>{t}</span>
          ))}
        </div>
      )}

      {/* THE SECTION CONTINUES BELOW (founder 2026-10-23): a gray line, then
          the rest of this post's section as the SAME cards the feed wears,
          ranked against the opened post — identity-targeted posts only for
          viewers who qualify. The heading is the door to the whole room. */}
      {related.length > 0 && railArea(p) && (
        <section className="postp__moreposts">
          <p className="postp__moreposts-lead">
            <button
              className="postp__moreposts-door link-cue"
              onClick={() => navigate(AREA_HOME[railArea(p)!] ?? '/market')}
            >
              More from {SERVICE_AREAS.find((s) => s.value === railArea(p))?.label ?? 'the Marketplace'}
            </button>
            {' ›'}
          </p>
          {related.map((rp) => (
            <FeedCard
              key={rp.id}
              {...postToCard(rp, me || undefined, spaceNames)}
              {...weaveProps(rp, myWebSet, me || undefined)}
              trusted={myMyc.has(posterTrustKey(rp))}
              recommended={myRecs.has('post:' + rp.id)}
              mycelium={relOverlays[rp.id]}
              availability={{ trust: !!me && rp.author_id !== me }}
              onTrust={(on) => { void trustPostPoster(rp, on).catch(console.error); }}
              onRecommend={(on) => { void setRecommend('post', rp.id, on).catch(console.error); }}
              saved={mySaves.has('post:' + rp.id)}
              onSave={(on) => { void setSaved('post', rp.id, on).then(() => { if (on) promptSaved(rp.id); }).catch(console.error); }}
              viewerIsAuthor={rp.author_id === me}
              onMessage={me ? async () => {
                try { navigate(await chatPathForPost(rp)); } catch (e) { console.error(e); }
              } : undefined}
              onOpen={() => navigate(postOpenPath(rp))}
              onAuthor={() => navigate(rp.author_space_id ? `/spaces/${rp.author_space_id}` : `/members/${rp.author_id}`)}
            />
          ))}
        </section>
      )}

      {/* The growth loop (founder 2026-07-29): a signed-out reader who
          liked what they read gets the door, right where they finished. */}
      {!user && (
        <section className="postp__join">
          <p className="postp__join-lead">This lives on <strong>Lichen</strong>.</p>
          <p className="postp__join-sub">
            A member owned and operated network for health care, community and commerce, coordinated via a reciprocal economy — where trust is a path through real relationships, not a
            star rating. Lichen grows by invitation; introduce yourself and a
            real person writes back.
          </p>
          <div className="postp__join-acts">
            <button className="btn btn-primary" onClick={() => navigate('/signup')}>Request an invitation</button>
            <button className="btn" onClick={() => navigate('/about')}>What is Lichen?</button>
          </div>
        </section>
      )}
    </div>
    </>
  );
}
