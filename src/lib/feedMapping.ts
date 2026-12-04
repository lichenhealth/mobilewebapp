import { readRootedIn } from './lineageApi';
import type { FeedCardProps } from '../components/FeedCard';
import { serviceAreaIcon, postAreas, SERVICE_AREAS, type FeedPost } from './postsApi';
import { setInWeb } from './myceliumApi';
import type { IconName } from '../components/Icon';

/** How you'd consume a post — derived, never declared: video (or a YouTube
 *  preview) → watch · audio (or Spotify/SoundCloud/Bandcamp links) → listen ·
 *  images → look · plain text → read. Priority: watch > listen > look > read. */
export type PostMedium = 'read' | 'look' | 'listen' | 'watch';
export function postMedium(p: FeedPostLike): PostMedium {
  const media = Array.isArray(p.details?.media)
    ? (p.details.media as { type: string; url: string }[]) : [];
  const previews = Array.isArray(p.details?.previews)
    ? (p.details.previews as { url: string; kind: string }[]) : [];
  if (media.some((m) => m.type === 'video')
    || previews.some((v) => v.kind === 'youtube' || /vimeo\.com/i.test(v.url))) return 'watch';
  if (media.some((m) => m.type === 'audio')
    || previews.some((v) => /spotify\.com|soundcloud\.com|bandcamp\.com/i.test(v.url))) return 'listen';
  if (media.some((m) => m.type === 'photo') || p.image_url) return 'look';
  return 'read';
}
interface FeedPostLike { details: Record<string, unknown>; image_url: string | null }

/** Where a tapped post opens: its event page when it's an event post, else
 *  the post's own page (Figma 286-6331 — every post has a home). */
// The section word a vanity link wears, in precedence order (VanityRoute
// treats it as a door word, not a gate — any of them lands on the piece).
const VANITY_WORD: [string, string][] = [
  ['events', 'events'], ['marketplace', 'market'], ['travel', 'travel'],
  ['courses', 'courses'], ['library', 'library'], ['art', 'art'],
  ['food', 'food'], ['work', 'work'],
];

export function postOpenPath(p: FeedPost): string {
  // A collection's door-post opens the whole collection (founder 2026-08-14).
  const col = (p.details as { collectionId?: string } | null)?.collectionId;
  if (typeof col === 'string' && col) return `/collections/${col}`;
  // FRIENDLY ADDRESSES (founder 2026-11-06: "have all links on the platform
  // keep their friendly addresses"): a post with a link name opens — and
  // shares — at /<section>/<owner handle>/<link-name>. A space's post rides
  // the SPACE's handle (posts_slug_per_owner keys on the space).
  const owner = p.author_space_id ? p.author_space?.handle : p.author?.handle;
  if (p.slug && owner) {
    const areas = p.linked_event_id ? ['events'] : postAreas(p);
    const word = VANITY_WORD.find(([a]) => areas.includes(a as never))?.[1];
    if (word) return `/${word}/${owner}/${p.slug}`;
  }
  if (p.linked_event_id) return `/events/${p.id}`;
  return `/posts/${p.id}`;
}

/** The entity a card's weave mark acts on: the DISPLAYED author — the space
 *  when posted acting-as, else the person. */
export function weaveTarget(p: FeedPost): { type: 'profile' | 'space'; id: string } {
  return p.author_space_id
    ? { type: 'space', id: p.author_space_id }
    : { type: 'profile', id: p.author_id };
}

/** Card props for the 1-click weave mark. Empty for signed-out viewers and
 *  for the viewer's own person-authored posts (you're not in your own web).
 *  (Trust follows the same displayed-author rule — `posterTrustKey` /
 *  `trustPostPoster` in myceliumApi.) */
export function weaveProps(
  p: FeedPost,
  myWeb: Set<string>,
  viewerId?: string,
): Pick<FeedCardProps, 'inWeb' | 'onWeave'> {
  if (!viewerId) return {};
  const t = weaveTarget(p);
  if (t.type === 'profile' && t.id === viewerId) return {};
  return {
    inWeb: myWeb.has(`${t.type}:${t.id}`),
    onWeave: (on) => { void setInWeb(t.type, t.id, on).catch(console.error); },
  };
}

// Map a real DB post into the existing FeedCard shape. Shared by Home + Mycelium.
export function postToCard(
  p: FeedPost, viewerId?: string, spaceNames?: Map<string, string>,
): FeedCardProps {
  // Attribution: a space-authored post ("acting as") displays as the entity.
  // Your own nameless posts read "Me", never the anonymous "Member".
  const isMine = !p.author_space && viewerId != null && p.author_id === viewerId;
  const name = p.author_space?.name || p.author?.full_name || (isMine ? 'Me' : 'Member');
  const handle = p.author_space
    ? '@' + p.author_space.name.toLowerCase().replace(/\s+/g, '-')
    : '@' + (p.author?.handle || name.toLowerCase().replace(/\s+/g, '-'));
  // Every area the post lives in -> a DOOR, top-right: tap the Library icon
  // on Melanie's post and land in Melanie's Library — the real section scoped
  // to her presence (founder 2026-07-24; marketplace/events joined 2026-07-25),
  // never a search page. Only sectionless areas (places) keep the
  // author-scoped search (PR #53).
  const scope = p.author_space_id ? `space=${p.author_space_id}` : `member=${p.author_id}`;
  const SECTION_DOORS: Record<string, string> = {
    courses: '/courses', library: '/library', work: '/work', art: '/art',
    food: '/food', marketplace: '/market', events: '/events', travel: '/travel',
  };
  const areaDoors = postAreas(p)
    .map((a) => {
      const icon = serviceAreaIcon(a);
      if (!icon) return null;
      const areaLabel = SERVICE_AREAS.find((s) => s.value === a)?.label ?? a;
      const to = SECTION_DOORS[a] ? `${SECTION_DOORS[a]}?${scope}` : `/search?${scope}&area=${a}`;
      return { icon, to, label: `${name}'s ${areaLabel}` };
    })
    .filter((d): d is { icon: IconName; to: string; label: string } => d != null);
  const title = p.title || (p.body.length > 64 ? p.body.slice(0, 61) + '\u2026' : p.body);
  const media = Array.isArray(p.details?.media)
    ? (p.details.media as FeedCardProps['media'])
    : undefined;
  const noDownload = p.details?.noDownload === true;
  // Listings wear their offer: "Rent · $20/day", "Gift", "Sliding scale $20–$60".
  // Sliding scale is a pricing style within For sale, not its own category:
  // fixed price → "For sale · $50", sliding → "For sale · sliding $20–$60".
  const MODE_LABEL: Record<string, string> = {
    gift: 'Gift', sale: 'For sale', sliding: 'For sale',
    trade: 'Trade', rent: 'Rent', lend: 'Lend', borrow: 'Looking to borrow', iso: 'In search of',
  };
  // Work speaks work (founder 2026-07-24): a paid gig says "Pays $30/hr",
  // never "For sale"; freely-offered work reads as what it is.
  const WORK_MODE_LABEL: Record<string, string> = {
    ...MODE_LABEL, sale: 'Pays', sliding: 'Pays', gift: 'Offered freely',
  };
  const rawMode = typeof p.details?.mode === 'string' ? (p.details.mode as string) : undefined;
  // Multi-mode offers (founder 2026-07-27): details.modes lists every door —
  // "Gift to Veterans · For sale · $40". Singles fall back to details.mode.
  const rawModes: string[] = Array.isArray(p.details?.modes)
    ? (p.details.modes as unknown[]).filter((m): m is string => typeof m === 'string')
    : rawMode ? [rawMode] : [];
  const isWork = postAreas(p).includes('work');
  const rawIdents = p.details?.forIdentities ?? p.details?.giftToIdentities;   // pre-rename posts
  const forIdents = Array.isArray(rawIdents)
    ? (rawIdents as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const giftFree = typeof p.details?.giftTo === 'string' ? (p.details.giftTo as string) : undefined;
  // Identities lead ("Gift to Firefighters, Nurses"); free text carries what
  // the vocabulary can't.
  const giftTo = [forIdents.join(', '), giftFree].filter(Boolean).join(' · ') || undefined;
  // Each manner wears its mark beside its word (founder 2026-10-15: "the
  // present next to the 'gift' text? so it is easy for people to understand
  // what the exchange manner is") — the same glyphs Marketplace's lens chips
  // and ListingTile's corner badges speak.
  const MODE_GLYPH: Record<string, IconName> = {
    gift: 'gift', sale: 'dollar', sliding: 'dollar', trade: 'trade',
    rent: 'rent', lend: 'lend', borrow: 'repeat', iso: 'search',
  };
  const modeBits: { icon?: IconName; text: string }[] = [];
  const seenLabel = new Set<string>();
  for (const m of rawModes) {
    const base = isWork ? WORK_MODE_LABEL[m] : MODE_LABEL[m];
    if (!base) continue;
    const text = m === 'gift' && giftTo ? `${base} to ${giftTo}` : base;
    if (seenLabel.has(text)) continue;
    seenLabel.add(text);
    modeBits.push({ icon: MODE_GLYPH[m], text });
  }
  // A non-gift offering still says who it's for ("For Veterans, Teachers").
  if (forIdents.length && !rawModes.includes('gift')) modeBits.push({ text: `For ${forIdents.join(', ')}` });
  const labels = modeBits.map((b) => b.text);
  const mode = labels.length ? labels.join(' · ') : undefined;
  const rawPrice = typeof p.details?.price === 'string' ? (p.details.price as string) : undefined;
  const price = rawModes.includes('sliding') && rawPrice
    ? 'sliding ' + rawPrice.replace(/^sliding scale\s*/i, '')
    : rawPrice;
  // Entrusted gifts say so: the giver handed allocation to the mycelium.
  const entrusted = rawModes.includes('gift') && p.details?.allocation === 'lichen';
  // TRAVEL FACTS LEAD (founder 2026-10-06): a ride says its route before its
  // terms — "Ride · Conifer → Santa Fe · Truck · 3 seats · Trade"; a stay
  // says its roof — "Stay · sleeps 6 · Trade".
  const travelBits: string[] = [];
  if (postAreas(p).includes('travel')) {
    const td = (p.details ?? {}) as { travelKind?: unknown; routeFrom?: unknown; routeTo?: unknown; vehicle?: unknown; seats?: unknown; sleeps?: unknown };
    if (td.travelKind === 'ride') travelBits.push('Ride');
    if (td.travelKind === 'flight') travelBits.push('Flight');
    if (td.travelKind === 'stay') travelBits.push('Stay');
    const rf = typeof td.routeFrom === 'string' ? td.routeFrom : '';
    const rt = typeof td.routeTo === 'string' ? td.routeTo : '';
    if (rf || rt) travelBits.push([rf, rt].filter(Boolean).join(' → '));
    if (typeof td.vehicle === 'string' && td.vehicle) travelBits.push(td.vehicle);
    if (typeof td.seats === 'number') travelBits.push(`${td.seats} seats`);
    if (typeof td.sleeps === 'number') travelBits.push(`sleeps ${td.sleeps}`);
  }
  const baseOffer = mode
    ? (price ? `${mode} · ${price}` : entrusted ? `${mode} · Lichen routes` : mode)
    : undefined;
  const offerLine = [travelBits.join(' · '), baseOffer].filter(Boolean).join(' · ') || undefined;
  // The structured twin of offerLine — FeedCard renders these so each manner
  // shows its glyph; travel facts and the price ride along unmarked.
  // ROOTED IN A LINEAGE (founder 2026-11-20): the card names the wisdom
  // tradition an offering draws from, so its source travels with it.
  const rooted = readRootedIn(p.details).map((r) => r.name);
  const rootedText = rooted.length ? `Rooted in ${rooted.join(', ')}` : undefined;
  const eyebrowBits = offerLine || rootedText
    ? [
        ...(offerLine ? [
          ...travelBits.map((t) => ({ text: t })),
          ...modeBits,
          ...(mode && price ? [{ text: price }] : mode && entrusted ? [{ text: 'Lichen routes' }] : []),
        ] : []),
        ...(rootedText ? [{ icon: 'leaf' as IconName, text: rootedText }] : []),
      ]
    : undefined;
  const previews = Array.isArray(p.details?.previews)
    ? (p.details.previews as FeedCardProps['previews'])
    : undefined;
  // ── Provenance (founder 2026-07-28): who made it, and where they put it.
  //    "Melanie Bright → Melanie Bright Community". Acting AS the space you
  //    posted into is redundant — the identity row already says it, so the
  //    route stays silent. A second admin posting into a space they steward
  //    still shows their own name beside it, and so does a member whose
  //    suggestion was approved onto the shelf: attribution follows the person.
  const routeIds = (p.audience_space_ids ?? []).filter((id) => id !== p.author_space_id);
  const routeNames = spaceNames
    ? routeIds.map((id) => spaceNames.get(id)).filter((n): n is string => !!n)
    : [];
  const route = routeNames.length
    ? { to: routeIds.find((id) => spaceNames?.get(id)) ?? '', names: routeNames.slice(0, 2) }
    : undefined;

  return {
    title,
    handle,
    route,
    // The bottom bar's Share needs the post's own address (founder
    // 2026-10-12) — every surface that spreads postToCard gets it for free.
    sharePath: postOpenPath(p),
    postId: p.id,
    // Whose voice the post speaks in — a space's id, or null for a personal
    // post — so the footer knows when it's YOUR post (founder 2026-12-04).
    authorSpaceId: p.author_space_id ?? null,
    authorId: p.author_id,
    authorName: name,
    // Personal posts show the author's photo when they have one; space-authored
    // posts keep the monogram until spaces get their own images.
    // A space's post wears the space's own logo (founder 2026-12-02) — it
    // rendered a bare letter because the feed never asked for it.
    avatar: p.author_space ? (p.author_space.avatar_url ?? undefined) : (p.author?.avatar_url ?? undefined),
    avatarMonogram: name.charAt(0).toUpperCase(),
    body: p.body,
    // Example content wears a small badge so nobody mistakes it for the real
    // economy (founder 2026-07-24 — demo posts teach how the platform works).
    demo: p.details?.demo === true,
    // A Library piece hosted outside Lichen (founder 2026-08-10).
    isResource: p.details?.isResource === true,
    isCollection: typeof (p.details as { collectionId?: unknown } | null)?.collectionId === 'string',
    // COURSE MATERIAL IS NOT A STORY (founder 2026-08-15). A lesson published
    // to Courses reaches the feed as the event that it arrived — "Galyn posted
    // … to the course library" — and opens the lesson. A post that CARRIES a
    // collection (the door-post a publish mints) is the announcement itself,
    // so it keeps its card.
    activity: (p.service_areas ?? []).includes('courses')
      && typeof (p.details as { collectionId?: unknown } | null)?.collectionId !== 'string'
      ? 'posted to the course library'
      : undefined,
    activityWho: name,
    authorIsSpace: !!p.author_space,
    areaDoors,
    // The My-celium eyebrow tells you WHY a post reached you — someone shared
    // it with their web rather than publicly. On your OWN post it answers a
    // question you never asked, and reads as if the post came FROM My-celium
    // instead of going to it (founder 2026-08-07: "I guess I'm in my own
    // Mycelium, but it feels wonky"). Offer lines still show — what you're
    // asking for something is worth seeing on your own listing.
    eyebrow: [offerLine, rootedText].filter(Boolean).join(' · ') || (!isMine && (p.to_mycelium || p.visibility === 'mycelium')
      ? 'Mycelium' : undefined),
    eyebrowBits,
    media,
    noDownload,
    previews,
  };
}
