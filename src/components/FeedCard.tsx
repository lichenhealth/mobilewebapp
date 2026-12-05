import PhotoCredit from './PhotoCredit';
import { FocusImg } from '../lib/photoFocus';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { KeyboardEvent, MouseEvent } from 'react';
import { Icon, IconName } from './Icon';
import { useOwnPostCounts } from '../lib/ownPostCounts';
import { useActing } from '../acting/ActingProvider';
import EngagementFooter, { MyceliumSignals, ActionAvailability } from './EngagementFooter';
import { LinkifiedText, CarePreview } from './CarePostCard';
import { WeaveMark } from './WeaveMark';
import VideoPlayer from './VideoPlayer';
import './FeedCard.css';
import { useConfirm } from './ConfirmDialog';

export interface FeedCardProps {
  avatar?: string;       // image URL — falls back to monogram circle
  avatarMonogram?: string;
  title: string;
  handle: string;
  category?: 'social' | 'creative' | 'educational' | 'actionable' | 'qa' | 'commerce';
  categoryIcons?: IconName[];    // small icons in the upper-right of card (decorative)
  /** Live area doors, upper-right: tap the Library icon on Melanie's post to
   *  browse Melanie's Library (author-scoped search). Wins over categoryIcons. */
  areaDoors?: { icon: IconName; to: string; label: string }[];
  /** Example content (details.demo) — wears a small badge so nobody mistakes
   *  it for the real economy; it's there to teach how the platform works. */
  demo?: boolean;
  /** details.isResource — a Library piece whose primary content lives
   *  outside Lichen (founder 2026-08-10). Wears a small "external" badge
   *  beside the title; the actual preview card renders via `previews`. */
  isResource?: boolean;
  /** details.collectionId — this post is a collection's door; tapping it
   *  opens the whole collection (founder 2026-08-14). */
  isCollection?: boolean;
  /** THE FEED IS WHAT HAPPENED, NOT THE THING ITSELF (founder 2026-08-15:
   *  "Galyn posted Module 6 to the course library, and it takes you to
   *  module 6. Module 6's content is not a story"). When set, the card
   *  renders as a single activity line — who did what, where — instead of
   *  unrolling material that belongs on its own page. */
  activity?: string;
  /** Plain name for the activity line — "Galyn Burke posted…" reads as
   *  something that happened; "@galyn-burke posted…" reads as metadata. */
  activityWho?: string;
  body: string;
  // Image-badge column on the right
  image?: {
    src?: string;             // image URL (or pattern fallback)
    pattern?: 'beef' | 'support' | 'reiki' | 'sky';
    topLabel: string;
    bottomLabel: string;
    tone?: 'peach' | 'moss' | 'ink';
  };
  // Engagement
  mycelium?: MyceliumSignals;  // network signals (peach icons on left)
  trusted?: boolean;            // your own state
  /** The displayed author is a space — no private trust gesture, since you
   *  recommend an organisation rather than vouching for it (founder
   *  2026-08-07). */
  authorIsSpace?: boolean;
  recommended?: boolean;
  saved?: boolean;
  /** Budget action (expanded post page only — see EngagementFooter). */
  budgeted?: boolean;
  onBudget?: (active: boolean) => void;
  availability?: ActionAvailability;
  onTrust?: (active: boolean) => void;
  onRecommend?: (active: boolean) => void;
  onSave?: (active: boolean) => void;
  // Eyebrow tag (optional)
  eyebrow?: string;
  /** The offer line with each exchange manner's glyph beside its word
   *  (founder 2026-10-15: "the present next to the 'gift' text") — wins over
   *  the plain string when present. */
  eyebrowBits?: { icon?: IconName; text: string }[];
  /** The viewer's PATH to this author — "Trusted by Melanie Bright — someone
   *  you trust". Viewer-relative, never a score (founder 2026-07-28). */
  trustLine?: string;
  /** Where this went: the space(s) it was posted INTO, when that differs from
   *  who posted it. Silent when acting-as-the-space you posted to. */
  route?: { to: string; names: string[] };
  // Inline media (photos / videos / audio uploaded with a post)
  media?: { type: 'photo' | 'video' | 'audio'; url: string; jobId?: string; focus?: unknown; credit?: unknown }[];
  /** details.noDownload — the author switched saving off for this post's
   *  media (universal default is downloadable; founder 2026-08-05). */
  noDownload?: boolean;
  // Message the author (omit / undefined hides the button — e.g. your own post)
  onMessage?: () => void;
  /** Tap handler for the image badge's bottom button (e.g. Book / RSVP). */
  onBadgeAction?: () => void;
  /** Open the full page for this card (post/event page) — title/body become links. */
  onOpen?: () => void;
  /** The post page's full-bleed rendering: no body clamp, full-height media. */
  expanded?: boolean;
  /** THE TERMS LEAD (founder 2026-10-23: "the conditions should be in the
   *  post, not a separate one … Conditions of sale, gift, lend, etc should
   *  always sit before description, in case they change someone's
   *  interest"): short lines rendered between the mode eyebrow and the body
   *  — condition, availability, how it changes hands. Passed by the post's
   *  own page; stream cards stay calm. */
  conditions?: string[];
  /** TRIP FACTS AS ICONS (builder shift 2026-12-04, Travel build b — Hipcamp's
   *  facts row): a travel post's kind, route, vehicle, seats, sleeps and dates
   *  as small chips. Passed only by PostPage, like conditions. */
  tripFacts?: { icon: IconName; text: string }[];
  /** Open the author's profile (member or space) — avatar/handle become links. */
  onAuthor?: () => void;
  /** The author entity is in the viewer's web (mycelium membership). */
  inWeb?: boolean;
  /** 1-click weave/unweave the author — renders the mark beside the name.
   *  Omit for the viewer's own posts. */
  onWeave?: (next: boolean) => void;
  /** Rich link previews (YouTube embed / OG card) resolved at compose time. */
  previews?: { url: string; kind: 'youtube' | 'link'; videoId?: string; title?: string; description?: string; image?: string; siteName?: string }[];
  // ⋯ menu: author controls vs viewer controls. STREAM CARDS DON'T WEAR IT
  // (founder 2026-10-12 markup: the menu's rows duplicated the bottom bar's
  // Share and Save) — it renders only on the post's own page (`expanded`)
  // and on curation shelves that pass `keepMenu` (Drive cards, a collection).
  /** Screen-specific rows rendered at the top of the ⋯ menu (e.g. the Saved
   *  shelf's "Add to collection…"). */
  extraMenuItems?: { label: string; hint?: string; onClick: () => void }[];
  viewerIsAuthor?: boolean;
  onEdit?: () => void;      // author, non-event posts
  onDelete?: () => void;    // author, non-event posts (confirmed inside)
  onManage?: () => void;    // author, event posts → the event page's tested flow
  onHide?: () => void;      // everyone else — hides it for THEM only
  /** Curation shelves (Drive's cards view, a collection page) keep the ⋯
   *  even unexpanded — their menus hold real curation, not dupes. */
  keepMenu?: boolean;
  /** The post's own path — makes the bottom bar's Share button REAL
   *  (postToCard supplies it; the button was wired to nothing before
   *  2026-10-12). */
  sharePath?: string;
  /** The post's id — lets your OWN post's footer show its endorsement counts. */
  postId?: string;
  /** The space this post speaks for (null = personal). */
  authorSpaceId?: string | null;
  /** The writer's profile id and the poster's display name (for Recommend… for what?). */
  authorId?: string;
  authorName?: string;
  /** Share-to-Claude lives inside the Share popover now, not a ⋯ row. */
  onShareToClaude?: () => void;
}

export default function FeedCard({
  avatar,
  avatarMonogram,
  title,
  handle,
  categoryIcons = [],
  areaDoors = [],
  demo,
  isResource,
  isCollection,
  activity,
  activityWho,
  body,
  image,
  mycelium,
  trusted,
  authorIsSpace,
  recommended,
  saved,
  availability,
  onTrust,
  onRecommend,
  onSave,
  budgeted,
  onBudget,
  eyebrow, eyebrowBits, trustLine, route,
  media,
  noDownload,
  onMessage,
  onBadgeAction,
  onOpen,
  expanded,
  conditions,
  tripFacts,
  onAuthor,
  inWeb,
  onWeave,
  previews,
  extraMenuItems,
  viewerIsAuthor,
  onEdit,
  onDelete,
  onManage,
  onHide,
  keepMenu,
  sharePath,
  postId,
  authorSpaceId,
  authorId,
  authorName,
  onShareToClaude,
}: FeedCardProps) {
  const navigate = useNavigate();
  const confirmDialog = useConfirm();
  const [menuOpen, setMenuOpen] = useState(false);
  // THE STREAM CARD HAS NO ⋯ (founder 2026-10-12, marking up the walnut
  // card: "Share and Save to drive are on the bottom, so we don't need them
  // in the drop down"): management (Edit/Delete/Hide) lives on the post's
  // own page — one tap away through the card — and curation shelves opt
  // back in with keepMenu.
  const hasMenu = (!!expanded || !!keepMenu) && (
    !!(extraMenuItems && extraMenuItems.length)
    || (viewerIsAuthor ? !!(onEdit || onDelete || onManage) : !!onHide));
  // THE BOTTOM BAR IS REAL NOW (same markup — the Share and Chat buttons
  // rendered enabled but were wired to NOTHING): Share opens a small
  // popover (send the link, or Share to Claude where a surface offers it),
  // Chat carries the same chat-about action the header circle used to.
  const [shareOpen, setShareOpen] = useState(false);
  const [shareNote, setShareNote] = useState('');

  // MEDIA CAROUSEL + GRID (founder 2026-10-15: "all 4 photos are posted in
  // the post, so its long. Should we have a cutoff of 2? then it becomes a
  // carousel, where you can scroll thru the pics in post, or click thru to
  // have it expanded with 4 in a row"): 1–2 visual pieces stack as always;
  // 3+ ride ONE FRAME at a time on the card (swipe or the side arrows, a
  // quiet counter + dots), and the post page (expanded) lays the whole set
  // out as a GRID — four across at ≥1024px, two in the phone column — whose
  // tiles open a lightbox so the square crop never hides a photo. Audio is
  // not visual; it stacks below either shape, as always.
  const visualMedia = (media ?? []).filter((m) => m.type !== 'audio');
  const audioMedia = (media ?? []).filter((m) => m.type === 'audio');
  const mediaCarousel = !expanded && visualMedia.length >= 3;
  const mediaGrid = expanded && visualMedia.length >= 3;
  const [medIdx, setMedIdx] = useState(0);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const carRef = useRef<HTMLDivElement>(null);
  function carouselTo(i: number) {
    const el = carRef.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  }
  // YOUR POST, IN THE VOICE YOU'RE WEARING (founder 2026-12-04): as yourself,
  // your personal posts are yours; acting as Countryman Stables, its posts are
  // yours — counts at the foot, never names. A space's post seen as yourself
  // reads like anyone else's (who in your network trusts and recommends it).
  const { actor } = useActing();
  const ownVoice = authorSpaceId === undefined
    ? !!viewerIsAuthor
    : actor.type === 'space' ? authorSpaceId === actor.id : (!!viewerIsAuthor && !authorSpaceId);
  const ownCounts = useOwnPostCounts(postId, ownVoice);
  const shareLink = sharePath ? `${window.location.origin}${sharePath}` : null;
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  async function copyShareLink() {
    if (!shareLink) return;
    try {
      await navigator.clipboard.writeText(shareLink);
      setShareNote('Link copied ✓');
    } catch {
      setShareNote(shareLink);
    }
    window.setTimeout(() => { setShareOpen(false); setShareNote(''); }, 1200);
  }
  async function nativeShare() {
    if (!shareLink) return;
    try { await navigator.share({ title, url: shareLink }); } catch { /* dismissed */ }
    setShareOpen(false);
  }
  // Whole-card click-through: anywhere that isn't itself interactive opens
  // the post/event page. Inner buttons, links, and media keep their own
  // behavior via the closest() guard.
  const onCardClick = onOpen
    ? (e: MouseEvent) => {
        if ((e.target as HTMLElement).closest('a, button, input, textarea, video, audio')) return;
        onOpen();
      }
    : undefined;

  const avatarEl = (
    <div className="feed-card__avatar" aria-hidden="true">
      {avatar ? (
        <img src={avatar} alt="" />
      ) : (
        <span className="feed-card__monogram">
          {avatarMonogram ?? title.charAt(0)}
        </span>
      )}
    </div>
  );

  // An activity line, not a story: the material stays on its own page and
  // the feed just says it arrived. Everything else a card carries — trust,
  // recommend, save, the menu — belongs with the piece, so it lives there.
  // ...but never on the piece's OWN page. `expanded` means this card IS the
  // thing rather than a mention of it, so an activity line there rendered a
  // one-liner that linked to itself — a lesson opened to a stub saying
  // someone had posted it (founder 2026-08-16: "Why Lichen Exists doesn't
  // click through to anything").
  if (activity && !expanded) {
    return (
      <div className={'feed-card-shell feed-card-shell--activity' + (demo ? ' feed-card-shell--demo' : '')}>
        <article className="feed-activity">
          {onAuthor ? (
            <button className="feed-activity__who link-cue" onClick={onAuthor} aria-label={`Open ${handle}'s profile`}>
              {avatarEl}
            </button>
          ) : avatarEl}
          <button className="feed-activity__line" onClick={onOpen} disabled={!onOpen}>
            <span className="feed-activity__said">
              <strong>{activityWho ?? handle}</strong> {activity}
            </span>
            <span className="feed-activity__what">{title}</span>
          </button>
          <Icon name="chevron-right" size={13} />
        </article>
      </div>
    );
  }

  return (
    // The shell exists for the example bubble: the card itself clips overflow
    // (overflow-x: clip + border-radius), and iOS Safari clips BOTH axes on
    // such a box — a half-out child gets its top sliced off. The bubble
    // therefore lives on an unclipped wrapper, not inside the card.
    <div className={'feed-card-shell' + (demo ? ' feed-card-shell--demo' : '')}>
      {/* EXAMPLE bubble — straddles the card's top-right edge (half in, half
          out — founder 2026-07-25) so demo content reads as a label ON the
          post, not part of it. The × hides the example for this viewer via
          the same hidden_posts mechanism as "Hide this post". */}
      {demo && (
        <div className="feed-card__demo" onClick={(e: MouseEvent) => e.stopPropagation()}>
          <span title="Example content — here to show how Lichen works">example</span>
          {onHide && !viewerIsAuthor && (
            <button
              className="feed-card__demo-x"
              onClick={onHide}
              aria-label="Remove this example post"
              title="Remove this example post"
            >
              ×
            </button>
          )}
        </div>
      )}
    <article className={'feed-card' + (onOpen ? ' feed-card--clickable' : '') + (expanded ? ' feed-card--expanded' : '')} onClick={onCardClick}>
      {/* HEADER — identity (avatar + handle) opens the author's profile; the
          TITLE opens the post itself. It used to sit inside the author button,
          so tapping a post's title landed on the profile instead of the post. */}
      <header className="feed-card__head">
        {onAuthor ? (
          <button className="feed-card__avatar-btn" onClick={onAuthor} aria-label={`Open ${handle}'s profile`}>
            {avatarEl}
          </button>
        ) : avatarEl}
        <div className="feed-card__head-text">
          {/* No link-cue on a TITLE (founder 2026-10-05: "on most platforms
              we assume that titles are clickable") — the cue stays for
              inline text-that-navigates (handles, author names). */}
          {onOpen && !expanded ? (
            <button className="feed-card__title feed-card__title--btn" onClick={onOpen}>{title}</button>
          ) : (
            <h3 className="feed-card__title">{title}</h3>
          )}
          {isResource && (
            <span className="feed-card__resource-badge" title="Hosted outside Lichen">
              <Icon name="globe" size={11} /> External resource
            </span>
          )}
          {isCollection && (
            <span className="feed-card__resource-badge" title="Opens the whole collection">
              <Icon name="book" size={11} /> Collection
            </span>
          )}
          <div className="feed-card__handle-row">
            {onAuthor ? (
              <button className="feed-card__handle feed-card__handle--btn link-cue" onClick={onAuthor}>
                {handle}
              </button>
            ) : (
              <span className="feed-card__handle">{handle}</span>
            )}
            {route && route.names.length > 0 && (
              <span className="feed-card__route">
                <span className="feed-card__route-arrow" aria-hidden>→</span>
                <button
                  className="feed-card__route-link"
                  onClick={(e) => { e.stopPropagation(); if (route.to) navigate(`/spaces/${route.to}`); }}
                >
                  {route.names.join(', ')}
                </button>
              </span>
            )}
            {eyebrow && (
              <span className="feed-card__eyebrow">
                {' · '}
                {eyebrow === 'Mycelium' ? (
                  // the lens the post reached you through — YOUR my-celium's
                  // door ('Mycelium' stays the internal sentinel value)
                  <button className="feed-card__eyebrow-link link-cue" onClick={() => navigate('/mycelium')}>
                    My-celium
                  </button>
                ) : eyebrowBits && eyebrowBits.length > 0 ? (
                  // Each manner wears its mark beside its word (founder
                  // 2026-10-15: the present beside "Gift").
                  eyebrowBits.map((b, i) => (
                    <span key={i} className="feed-card__eyebit">
                      {i > 0 && ' · '}
                      {b.icon && <Icon name={b.icon} size={11} />}
                      {b.text}
                    </span>
                  ))
                ) : eyebrow}
              </span>
            )}
            {/* The signal chips moved to the FOOTER's bottom-left on EVERY
                card (founder 2026-10-26, pointing at Figma 286-19122 — the
                mock's footer leads with the two bare signal icons + a
                divider; the 10-23 beside-the-name placement is retired). */}
          </div>
          {trustLine && !authorIsSpace && (
            <span className="feed-card__trustline">
              <Icon name="shield-user" size={11} /> {trustLine}
            </span>
          )}
        </div>
        {/* TOP-RIGHT = IDENTITY + WHERE IT'S POSTED (founder 2026-10-12,
            from her Figma mocks: "where something is posted is in the top,
            right"): weave · trust · the area door(s), nothing else — the
            chat-about circle moved to the bottom bar's Chat (it was a
            duplicate), the ⋯ renders only on the post's own page. Fewer
            icons means the cluster fits BESIDE the title instead of
            dropping to a right-shoved second row. */}
        {(onWeave || categoryIcons.length > 0 || areaDoors.length > 0 || hasMenu) && (
          <div className="feed-card__head-actions">
            {onWeave && (
              <WeaveMark on={inWeb ?? false} onToggle={onWeave} entityName={title} size={20} />
            )}
            {/* THE HEADER TRUST SHIELD IS RETIRED (founder 2026-10-12 markup,
                superseding 2026-08-07's shield-by-the-name): the trust and
                recommend ARCHITECTURE lives in the lower-left signals now —
                they light when someone in your network trusts/recommends, and
                hovering lists who. Trusting a PERSON stays where the person
                is: their profile's Trust door. */}
            {areaDoors.length > 0 ? (
              <div className="feed-card__cat-icons">
                {areaDoors.map((d) => (
                  <button
                    key={d.to}
                    className="feed-card__cat-icon feed-card__cat-icon--door"
                    title={d.label}
                    aria-label={d.label}
                    onClick={() => navigate(d.to)}
                  >
                    <Icon name={d.icon} size={14} />
                  </button>
                ))}
              </div>
            ) : categoryIcons.length > 0 && (
              <div className="feed-card__cat-icons">
                {categoryIcons.map((n) => (
                  <span key={n} className="feed-card__cat-icon">
                    <Icon name={n} size={14} />
                  </span>
                ))}
              </div>
            )}
            {hasMenu && (
              <div className="feed-card__more-wrap">
                <button
                  className="feed-card__message"
                  onClick={(e) => { e.stopPropagation(); setMenuOpen((o) => !o); }}
                  aria-label="Post options"
                  aria-expanded={menuOpen}
                >
                  <Icon name="more-horizontal" size={16} />
                </button>
                {menuOpen && (
                  <>
                    <div className="feed-card__more-scrim" onClick={(e) => { e.stopPropagation(); setMenuOpen(false); }} />
                    <div className="feed-card__more" role="menu">
                      {(extraMenuItems ?? []).map((item) => (
                        <button key={item.label} role="menuitem"
                          onClick={(e) => { e.stopPropagation(); setMenuOpen(false); item.onClick(); }}>
                          {item.label}
                          {item.hint && <em>{item.hint}</em>}
                        </button>
                      ))}
                      {viewerIsAuthor && onManage && (
                        <button role="menuitem" onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onManage(); }}>
                          Manage on event page
                        </button>
                      )}
                      {viewerIsAuthor && onEdit && (
                        <button role="menuitem" onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onEdit(); }}>
                          Edit post
                        </button>
                      )}
                      {viewerIsAuthor && onDelete && (
                        <button
                          role="menuitem"
                          className="feed-card__more-danger"
                          onClick={(e) => {
                            e.stopPropagation(); setMenuOpen(false);
                            void confirmDialog({ message: 'Delete this post? This can\u2019t be undone.', confirmLabel: 'Delete', danger: true }).then((ok) => { if (ok) onDelete(); });
                          }}
                        >
                          Delete post
                        </button>
                      )}
                      {!viewerIsAuthor && onHide && (
                        <button role="menuitem" onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onHide(); }}>
                          Hide this post
                          <em>Only hides it for you</em>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </header>

      {/* THE TERMS LEAD (founder 2026-10-23): how it changes hands, right
          under the mode line, before the words — no gray eyebrow label, the
          values say it themselves. */}
      {tripFacts && tripFacts.length > 0 && (
        <ul className="feed-card__trip" aria-label="Trip facts">
          {tripFacts.map((f) => (
            <li className="feed-card__tripchip" key={f.text}><Icon name={f.icon} size={13} /> {f.text}</li>
          ))}
        </ul>
      )}
      {conditions && conditions.length > 0 && (
        <div className="feed-card__conds">
          {conditions.map((c) => <p className="feed-card__cond" key={c}>{c}</p>)}
        </div>
      )}

      {/* BODY */}
      <div className="feed-card__body">
        {onOpen
          ? (
            // Mouse clicks are handled by the card itself; this keeps the
            // page reachable by keyboard (Tab + Enter).
            <p
              className="feed-card__text feed-card__text--link"
              role="link"
              tabIndex={0}
              onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter') onOpen(); }}
            >
              <LinkifiedText text={body} />
            </p>
          )
          : <p className="feed-card__text"><LinkifiedText text={body} /></p>}
        {image && (
          <ImageBadge
            pattern={image.pattern}
            src={image.src}
            topLabel={image.topLabel}
            bottomLabel={image.bottomLabel}
            tone={image.tone ?? 'peach'}
            onAction={onBadgeAction}
          />
        )}
      </div>

      {/* LINK PREVIEWS (YouTube inline, OG cards) */}
      {previews && previews.length > 0 && (
        <div className="cpost__previews" onClick={(e) => e.stopPropagation()}>
          {previews.map((pv, i) => <CarePreview key={i} p={pv} />)}
        </div>
      )}

      {/* INLINE MEDIA — see the carousel/grid note by the state above. */}
      {media && media.length > 0 && (mediaCarousel ? (
        <div className="feed-card__media feed-card__media--carousel">
          <div className="feed-card__carwrap">
            <div
              className="feed-card__carousel"
              ref={carRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                const i = Math.min(visualMedia.length - 1, Math.max(0, Math.round(el.scrollLeft / Math.max(1, el.clientWidth))));
                if (i !== medIdx) setMedIdx(i);
              }}
            >
              {visualMedia.map((m, i) => (
                <div key={i} className="feed-card__medframe">
                  {m.type === 'photo' ? (
                    <FocusImg src={m.url} alt="" focus={m.focus}
                      onContextMenu={noDownload ? (e) => e.preventDefault() : undefined} />
                  ) : (
                    <VideoPlayer url={m.url} jobId={m.jobId} noDownload={noDownload} />
                  )}
                </div>
              ))}
            </div>
            <span className="feed-card__medcount" aria-hidden>{medIdx + 1}/{visualMedia.length}</span>
            {medIdx > 0 && (
              <button className="feed-card__mednav feed-card__mednav--l" aria-label="Previous photo"
                onClick={(e) => { e.stopPropagation(); carouselTo(medIdx - 1); }}>‹</button>
            )}
            {medIdx < visualMedia.length - 1 && (
              <button className="feed-card__mednav feed-card__mednav--r" aria-label="Next photo"
                onClick={(e) => { e.stopPropagation(); carouselTo(medIdx + 1); }}>›</button>
            )}
          </div>
          <div className="feed-card__meddots" aria-hidden>
            {visualMedia.map((_, i) => (
              <span key={i} className={'feed-card__meddot' + (i === medIdx ? ' is-on' : '')} />
            ))}
          </div>
          {audioMedia.map((m, i) => <audio key={'a' + i} src={m.url} controls />)}
        </div>
      ) : mediaGrid ? (
        <div className="feed-card__media">
          <div className="feed-card__medgrid" onClick={(e) => e.stopPropagation()}>
            {visualMedia.map((m, i) =>
              m.type === 'photo' ? (
                <button key={i} type="button" className="feed-card__medcell"
                  aria-label={`Photo ${i + 1} of ${visualMedia.length} — view full size`}
                  onClick={() => setLightbox(m.url)}>
                  <FocusImg src={m.url} alt="" focus={m.focus} allowContain={false}
                    onContextMenu={noDownload ? (e) => e.preventDefault() : undefined} />
                </button>
              ) : (
                <div key={i} className="feed-card__medcell feed-card__medcell--video">
                  <VideoPlayer url={m.url} jobId={m.jobId} noDownload={noDownload} />
                </div>
              )
            )}
          </div>
          {audioMedia.map((m, i) => <audio key={'a' + i} src={m.url} controls />)}
        </div>
      ) : (
        <div className="feed-card__media">
          {media.map((m, i) =>
            m.type === 'photo' ? (
              <FocusImg key={i} src={m.url} alt="" focus={m.focus}
                onContextMenu={noDownload ? (e) => e.preventDefault() : undefined} />
            ) : m.type === 'video' ? (
              // Lichen-hosted: adaptive HLS once the worker transcodes it
              <VideoPlayer key={i} url={m.url} jobId={m.jobId} noDownload={noDownload} />
            ) : (
              <audio key={i} src={m.url} controls />
            )
          )}
        </div>
      ))}
      {media && media.some((m) => m.credit) && (
        <PhotoCredit className="feed-card__credit" credits={media.filter((m) => m.type === 'photo').map((m) => m.credit)} />
      )}
      {lightbox && (
        <div className="feed-card__lightbox" role="dialog" aria-label="Photo"
          onClick={(e) => { e.stopPropagation(); setLightbox(null); }}>
          <img src={lightbox} alt=""
            onContextMenu={noDownload ? (e) => e.preventDefault() : undefined} />
        </div>
      )}

      {/* ENGAGEMENT — the bottom bar carries the ACTIONS (founder
          2026-10-12 IA): Recommend · Share · Save · Chat, all real. */}
      <div className="feed-card__engwrap">
        <EngagementFooter
          signals={mycelium ?? {}}
          subjectName={handle}
          ownPost={ownVoice}
          ownCounts={ownCounts}
          postId={postId}
          poster={authorSpaceId ? { type: 'space', id: authorSpaceId } : authorId ? { type: 'profile', id: authorId } : undefined}
          posterName={authorName}
          trusted={trusted}
          recommended={recommended}
          saved={saved}
          availability={{
            ...availability,
            // Protected content can't be shelved or passed along — the same
            // switch that turns downloads off closes those doors too
            // (founder 2026-08-05). Buttons gray rather than vanish, so the
            // boundary is legible instead of mysterious.
            share: !noDownload && availability?.share !== false && !!(shareLink || onShareToClaude),
            save: !noDownload && availability?.save !== false,
            chat: !!onMessage && availability?.chat !== false,
          }}
          onTrust={onTrust}
          onRecommend={onRecommend}
          onSave={onSave}
          budgeted={budgeted}
          onBudget={onBudget}
          onShare={() => { setShareNote(''); setShareOpen((o) => !o); }}
          onChat={onMessage}
        />
        {shareOpen && (
          <>
            <div className="feed-card__more-scrim" onClick={(e) => { e.stopPropagation(); setShareOpen(false); }} />
            <div className="feed-card__more feed-card__share-pop" role="menu">
              {shareNote
                ? <p className="feed-card__share-note">{shareNote}</p>
                : (
                  <>
                    {onShareToClaude && (
                      <button role="menuitem" onClick={(e) => { e.stopPropagation(); setShareOpen(false); onShareToClaude(); }}>
                        Share to Claude
                        <em>Starts a conversation about this post</em>
                      </button>
                    )}
                    {canNativeShare && shareLink && (
                      <button role="menuitem" onClick={(e) => { e.stopPropagation(); void nativeShare(); }}>
                        Send it…
                      </button>
                    )}
                    {shareLink && (
                      <button role="menuitem" onClick={(e) => { e.stopPropagation(); void copyShareLink(); }}>
                        Copy link
                      </button>
                    )}
                  </>
                )}
            </div>
          </>
        )}
      </div>
    </article>
    </div>
  );
}

// ─── Image badge ────────────────────────────────────────────────────
interface ImageBadgeProps {
  src?: string;
  pattern?: 'beef' | 'support' | 'reiki' | 'sky';
  topLabel: string;
  bottomLabel: string;
  tone: 'peach' | 'moss' | 'ink';
  onAction?: () => void;
}

function ImageBadge({ src, pattern, topLabel, bottomLabel, tone, onAction }: ImageBadgeProps) {
  return (
    <div className={`badge badge--${tone}`}>
      <div className="badge__top">{topLabel}</div>
      {(src || pattern) && (
        <div className="badge__image">
          {src ? <img src={src} alt="" /> : <PatternArt name={pattern!} />}
        </div>
      )}
      <button className="badge__bottom" onClick={onAction}>{bottomLabel}</button>
    </div>
  );
}

/* Tiny placeholder SVG art — fits the lichen aesthetic, no external images */
function PatternArt({ name }: { name: 'beef' | 'support' | 'reiki' | 'sky' }) {
  if (name === 'beef') {
    return (
      <svg viewBox="0 0 100 80" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="1.4">
        {/* Stylized cow silhouette with butcher-chart lines */}
        <path d="M18 50c-3-2-5-6-2-9 1-1 3-1 4 0M20 45c-1-4 1-7 4-8s4 0 5 3M30 28c-1-4 2-8 6-8 3 0 5 2 6 5M82 32c-1-6-7-8-12-8h-32c-8 0-14 5-16 12-1 5 0 11 4 16 3 4 7 5 12 5h32c8 0 14-4 16-11l2-6c1-3-1-7-6-8Z" fill="currentColor" fillOpacity="0.85" stroke="none" />
        <path d="M22 64v6M32 65v8M52 65v8M68 64v6M75 64v5" />
        {/* Subtle chart lines */}
        <g stroke="white" strokeOpacity="0.5">
          <path d="M30 32v22M45 28v28M60 28v28M75 30v22M22 42h62" />
        </g>
      </svg>
    );
  }
  if (name === 'support') {
    return (
      <svg viewBox="0 0 100 80" width="100%" height="100%" fill="none">
        <rect width="100" height="80" fill="#3A4742" />
        {/* Two embracing figures, abstract */}
        <g fill="#E8D9A6">
          <circle cx="38" cy="32" r="9" />
          <circle cx="60" cy="34" r="8" />
          <path d="M22 78c0-14 8-22 18-22s10 5 18 5 8-5 18-5c10 0 18 8 18 22Z" />
        </g>
        <circle cx="78" cy="18" r="2" fill="#F5A36D" />
        <circle cx="24" cy="20" r="1.5" fill="#F5A36D" />
      </svg>
    );
  }
  if (name === 'reiki') {
    return (
      <svg viewBox="0 0 100 80" width="100%" height="100%" fill="none">
        <rect width="100" height="80" fill="#7C8A6D" />
        {/* Horse silhouette */}
        <path
          fill="#2D3328"
          d="M20 60c2-8 6-16 12-22 4-4 9-8 16-9 5-1 10 1 14 4l4 5c2 2 5 3 8 3l4 1c1 1 1 3 0 4l-3 2c-2 1-3 3-3 5l-1 6c-1 4-3 7-6 8l-4 1c-3 1-6 0-9-1l-2-1-2 8H35l-1-6c-1-3-3-5-6-6l-5-1c-2 0-3-2-3-4Z"
        />
        <path fill="#2D3328" d="M62 33l4-8 2 1-3 8Z" />
      </svg>
    );
  }
  // sky default
  return (
    <svg viewBox="0 0 100 80" width="100%" height="100%" fill="none">
      <defs>
        <linearGradient id="sky-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FBD9C0" />
          <stop offset="100%" stopColor="#F5A36D" />
        </linearGradient>
      </defs>
      <rect width="100" height="80" fill="url(#sky-grad)" />
      <circle cx="50" cy="45" r="14" fill="#FBF8F2" opacity="0.95" />
    </svg>
  );
}

// ─── (Engagement footer moved to shared EngagementFooter component) ──
