import { pagePlacement } from '../lib/photoFocus';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { appUrl } from '../lib/customDomain';
import { resolveSurface, readableAccent } from '../lib/pageColors';
import { Icon, type IconName } from './Icon';
import { LichenMark } from './LichenMark';
import Avatar from './Avatar';
import ContactFields, { ContactList, type ContactInfo } from './ContactFields';
import { tabById, tabHasContent, isSectionTab, type PageTab } from '../lib/pageTabs';
import { subjectPronoun } from '../lib/names';
import KnockForm from './KnockForm';
import './PublicPage.css';

// One structure for every Lichen site (founder 2026-07-28): hero, story,
// offerings, practical, presence, join. Visitors learn to read one page and
// can read them all — and members never face a blank canvas, because most of
// it fills itself from what they already keep on Lichen.

/** A short standalone line in written prose ("Therapy", "Advocacy &
 *  Education") is a SUB-HEADING the way a designer would set it — Lichen's
 *  gray all-caps label — not a stray paragraph (founder 2026-11-07).
 *  Deliberately narrow: one line, at most 40 characters, no sentence ending
 *  and no colon, so a list line like "Addiction: In the Realm…" stays a line. */
function isSubhead(para: string): boolean {
  const t = para.trim();
  return t.length > 0 && t.length <= 40 && !t.includes('\n') && !/[.!?,;]$/.test(t)
    && !t.includes(':') && /^[A-Z0-9"“‘(]/.test(t);
}

const posToObjectPos = (pos?: string | number): string => {
  if (pos === 'top') return '50% 0%';
  if (pos === 'bottom') return '50% 100%';
  if (typeof pos === 'number') return `50% ${pos}%`;
  // The drag editor stores real percents ("50% 37%") — pass them through.
  if (typeof pos === 'string' && pos.includes('%')) return pos;
  return '50% 50%'; // center or default
};

export type ContactActionKind = 'call' | 'book' | 'email' | 'visit';

/** Handed to a render-function `feed` on every tab (see the prop's doc).
 *  `guest` = render as the open web sees it (a real signed-out visitor, or
 *  the owner previewing) — no member doors, no member actions. */
export type FeedRenderCtx = {
  showing: boolean; open: () => void; guest: boolean;
  /** The template's word-tab row, handed INTO the stream so it can sit
   *  below the icon row — icons above, toggles below on every screen
   *  (founder 2026-08-14). Absent for guests (nav stays in the hero). */
  navSlot?: React.ReactNode;
  /** Switches to the page's Home tab — where an empty feed sends people.
   *  Offered ONLY when Home has something to show (founder 2026-08-17: the
   *  escape used to open a bare Home — a door into an empty room). */
  openHome?: () => void;
  /** Home exists but has nothing on it yet — the owner should build it. */
  homeBare?: boolean;
};

export interface PageMeta {
  /** 'site' = the full website look on public renderings (founder
   *  2026-11-06 — /welcome's grammar: photo band, overlaid nav, Powered-by
   *  footer). Members always wear it; a space opts in, so a page that is
   *  already somebody's live site never changes look without its owner. */
  look?: 'site';
  /** Website-look layout choices (founder 2026-11-08, from her markups —
   *  page DATA so the builder and the in-app Claude can both set them).
   *  logo: where a space's logo sits on the front band ('center' default =
   *  centred over the headline column). bandLead: a tab's summary line rides
   *  inside the photo band under the title ('auto' default = on for the
   *  split portrait bands, where the dark half otherwise stands empty). */
  layout?: { logo?: 'left' | 'center'; bandLead?: 'auto' | 'on' | 'off' };
  /** 'about' = Home and About are one page: no Home tab, About is the landing
   *  and wears the front-page hero (founder 2026-11-07). */
  homeAs?: 'about';
  tagline?: string;
  story?: string;
  /** A live page with the link, but search engines asked to leave it alone
   *  (founder 2026-08-20: "a functional web page to send to people" without
   *  "a presence on Google"). Rendered as meta robots noindex. */
  noindex?: boolean;
  /** What Home shows instead of the story's opening (founder 2026-08-11:
   *  "a smart summary… versus just the first part of the story"). Written
   *  by the owner or drafted by Claude; falls back to the first two
   *  paragraphs when empty, so Home is never blank. */
  homeSummary?: string;
  cover?: string;
  /** Vertical crop position for the cover, 0 (top) – 100 (bottom), default
   *  centered — "so I can move it up to see my dog's face" (founder
   *  2026-08-11). */
  coverPos?: number;
  coverStyle?: 'photo' | 'tint' | 'plain';
  /** The page's own accent, as a hex string. Falls back to Lichen's peach.
   *  FORCED READABLE against `surface` when the owner sets one — see
   *  readableAccent() (founder 2026-08-28). */
  accent?: string;
  /** The ground this page sits on: 'white', 'warm' (Lichen's paper, the
   *  default), or a hex a business's logo suggested — a tint that suits it
   *  can beat plain white (founder 2026-08-28). Never a free colour field:
   *  the two named looks are picked from a list and the third is proposed
   *  from the logo, then previewed before it is accepted. Whatever the
   *  ground, its text colours are DERIVED from it (resolveSurface), so a
   *  page can't inherit near-black type onto a colour it chose. */
  surface?: string;
  /** Legacy single CTA — kept for old rows; new saves write `actions`. */
  action?: { kind: 'call' | 'book' | 'email' | 'visit' | 'none'; label?: string; href?: string };
  /** "How do you want people to get in touch" (founder 2026-08-11) —
   *  multi-select, one CTA pill each, hrefs derived from Contact & hours.
   *  Replaces the old one-action doctrine. */
  actions?: ContactActionKind[];
  practical?: { bring?: string; parking?: string; access?: string };
  /** The grounds themselves — arena, tack room, stalls. Its own section
   *  (and its own hero-nav door) when present. */
  facilities?: string;
  /** Per-door flavor (founder 2026-07-29): an optional summary sentence and
   *  an image between it and the body — uniform on every public page.
   *  Contact stays utilitarian on purpose. */
  /** EVERY tab may carry its own lead + photo (founder 2026-08-22: "all
   *  tabs should") — keyed by tab id, built-in or custom. `imagePos` is the
   *  vertical crop for THIS image — words, a bare 0–100 number, or the drag
   *  editor's '50% N%' — because the page-wide coverPos is tuned for the
   *  cover (founder 2026-08-21: Katie's face, cut off on Services).
   *  imageSize 'full' opts that photo out of the standard frame entirely. */
  sections?: Partial<Record<string, { lead?: string; image?: string; imagePos?: string | number; imageSize?: string; tabOff?: boolean }>>;
  /** How loudly the page invites visitors into Lichen (founder 2026-07-29):
   *  'full' (default) = the peach doorway card; 'quiet' = one muted footer
   *  line — for pages whose owner prefers to invite people themselves once
   *  they've vetted them; 'none' = no corner Sign in and no invitation card
   *  (founder 2026-08-28: a page can be published as somebody's website
   *  before its owner has been walked through the platform). ⚠ 'none' is
   *  NOT "no mention of Lichen" — the credit-and-invite floor line renders
   *  at every level (founder, same day, choosing reach over silence). If
   *  that ever changes, the page-builder copy promising what each level
   *  does must change WITH it. Members reach the app at lichen.health, so
   *  nobody is locked out. */
  join?: 'full' | 'quiet' | 'none';
  /** Custom doors (founder 2026-07-29, the front door): fully data-driven
   *  pages replacing the built-in About/Services/Facilities/Contact set.
   *  A door with `href` is a link out (to /about, a collection, /donate);
   *  a door with `body` renders lead → image → paragraphs; `contact: true`
   *  renders the contact list. */
  doors?: {
    id: string; label: string; lead?: string; image?: string;
    body?: string; href?: string; contact?: boolean;
    /** Real renderings of the real app (founder 2026-07-29) — phone-framed
     *  screenshots with captions, in place of the old site's mockups. */
    shots?: { src: string; caption?: string }[];
  }[];
  /** Services with their terms, for entities without Lichen categories yet
   *  ("Private lessons · 45 min · $60"). Members' offerings come from their
   *  categories instead. */
  offerings?: string[];
  /** The people behind it — a barn, a practice, a farm is its people. */
  team?: { name: string; role?: string; note?: string; photo?: string }[];
  /** A few more images, shown as a quiet strip under the story. */
  photos?: string[];
  /** Images woven INTO the story (founder 2026-07-29): each renders after
   *  its 1-based paragraph number, so the picture sits beside the words
   *  that tell it. A template feature for every public page. `pos` = the
   *  vertical crop (0 top – 100 bottom) when the frame crops; `full` shows
   *  the whole photo at its natural shape, no crop (founder 2026-08-21:
   *  "expand this pic down so you can see Katie"). */
  storyImages?: { after: number; src: string; pos?: number; full?: boolean }[];
  showPosts?: boolean;
  /** The tabs this page's owner chose from the template library
   *  (founder 2026-08-05). When present, these drive the row. */
  tabs?: PageTab[];
}

export interface PublicPageProps {
  id: string;
  name: string;
  kindLabel?: string;          // "Place", "Organization", or a person's headline
  /** The public site's pretty address (custom domain or lichen.health/handle)
   *  — rendered as one outward link on the signed-in view only. */
  siteAddress?: string | null;
  /** Optional, stated by the member. Sits under the name — a fact about how
   *  to refer to someone, not a claim about them. */
  pronouns?: string | null;
  /** The page speaks as "we" (spaces) instead of she/he/they (members). */
  firstPerson?: boolean;
  /** The kind's mark, shown beside its word — spaces only (founder
   *  2026-08-05: the kind belongs under the name, not in the top bar). */
  kindIcon?: IconName;
  avatarUrl?: string | null;
  /** The owner's photo badge riding the masthead avatar (founder 2026-10-21:
   *  change the picture from any view, no walk to the settings page). The
   *  CALLER gates — only an admin/the member themselves ever passes one. */
  avatarEdit?: React.ReactNode;
  /** The photo rides the TOP BAR as the frozen header (founder 2026-12-01) —
   *  the hero skips its own copy so it never shows twice. */
  avatarInBar?: boolean;
  description?: string | null; // the Lichen bio/description, used when story is empty
  location?: string | null;
  offerings?: string[];        // category names
  contact: ContactInfo;
  page: PageMeta;
  /** Rendered under Presence — events, posts. Optional. */
  children?: React.ReactNode;
  /** Rendered ABOVE the masthead — the steward's own controls, which have to
   *  be reachable without scrolling past a full-bleed cover image (founder
   *  2026-08-07: "move admin/member view up to above the fold when you're
   *  acting as a page, so you can manage it easily if there is a hero image").
   *  Everything else a viewer sees belongs below, in beforeContent. */
  aboveHero?: React.ReactNode;
  /** Rendered INSIDE the hero, between the identity block (name, pronouns,
   *  headline, location) and the cover photo — where the member page's own
   *  view toggle lives (founder 2026-10-01, second pass: "close, but i'd
   *  like it here", her line landing under the location line). */
  belowIdentity?: React.ReactNode;
  /** THE WEBSITE MASTHEAD (founder 2026-11-06, previewing her own page:
   *  "public view preview shouldn't have the profile at the top… roll up
   *  the profile piece so that it just looks like the website"): in the
   *  public rendering, the big avatar/name/pronouns/headline/location block
   *  rolls up into one slim site header — small mark + name as the site
   *  title, the nav beside it. Opt-in (MemberProfile passes it); the
   *  in-app Lichen View and the builder keep the full profile masthead. */
  siteMasthead?: boolean;
  /** Your relationship with this entity — weave, recommend, join. Rendered
   *  INSIDE the hero, under the nav and above the cover image, so it can't be
   *  pushed below a tall photo (founder 2026-08-07: "icons with text, as they
   *  appear in the directory, somewhere near the top of the profile"). */
  heroSignals?: React.ReactNode;
  /** Rendered right under the hero, above every other section — for
   *  navigational doors that shouldn't get lost below a long page
   *  (founder 2026-08-03). Optional. */
  beforeContent?: React.ReactNode;
  /** The entity's stream — member-only unless page.showPosts opens it to
   *  the web. Pass the render-function form to move the Feed door INTO the
   *  stream's own icon row (founder 2026-08-11: "move the newsfeed icon to
   *  where it appears on all profiles"): it's called on EVERY tab so the
   *  row persists as the section switcher — `showing` says whether the feed
   *  list itself is the active tab, `open` switches back to it. A plain
   *  node keeps the legacy Feed-icon-in-the-nav behavior. */
  feed?: React.ReactNode | ((ctx: FeedRenderCtx) => React.ReactNode);
  /** Offerings WITH ids and domains, so Services and Goods can be separate
   *  tabs and each row can carry its own recommend (founder 2026-08-06:
   *  "you don't recommend a person, you recommend their work"). */
  offeringRows?: { id: string; name: string; domain: string }[];
  /** Renders the thumb for one offering; omitted for guests. */
  renderOfferingAction?: (o: { id: string; name: string }) => React.ReactNode;
  /** A member's Goods & Services addresses marked show-on-profile
   *  (founder 2026-08-11) — rendered as extra Practical rows, each
   *  opening in maps. */
  bizLocations?: { label: string; location: string }[];
  /** Owner previewing their own page. */
  preview?: boolean;
  /** True when the page being shown is an unpublished DRAFT (?draft=1 with a
   *  real draft behind it) — the preview banner says so honestly. */
  draftBanner?: boolean;
  /** A signed-in Lichen member viewing this in-app (founder 2026-08-03) —
   *  they keep their normal app chrome and skip the guest-facing invite
   *  doors/section; their real join/trust controls arrive via `children`. */
  signedIn?: boolean;
  /** A SPACE's page is a gateway into Lichen (founder 2026-08-17): a
   *  signed-out visitor can knock right here — "Request to join «name»" —
   *  and the knock carries the space, so its stewards can answer it. */
  knockSpace?: { id: string; name: string; kindLabel: string };
  /** Page-owner-independent actions (e.g. a space's "See it on Maps") that
   *  belong BESIDE the page's own CTAs — one place for every action. */
  extraCtas?: { label: React.ReactNode; onClick: () => void }[];
  /** IN-PLACE EDITING (founder 2026-08-31: "the actual content should be
   *  laid out exactly as the profile is... but the text boxes are edit-able
   *  and the images are adjustable and replaceable"). Set by the manual
   *  builder ONLY: text regions become click-to-edit where they sit and the
   *  hero photo gains replace/reposition controls, all writing through
   *  `update` into the builder's draft state. When unset, nothing in this
   *  template behaves differently — every affordance is additive and
   *  guarded, because this same component is every live site on Lichen. */
  editable?: PageEditor;
}

export interface PageEditor {
  update: (mut: (p: PageMeta) => PageMeta) => void;
  uploadImage: (file: File) => Promise<string | null>;
  /** Contact & hours edited IN PLACE on the Contact tab (founder 2026-09-07)
   *  — the same state the Page-settings drawer edits, deliberately: both
   *  doors write one draft, so they can never disagree. */
  contact?: { value: ContactInfo; onChange: (next: ContactInfo) => void };
}

/** Click-to-edit text that keeps the exact class (and so the exact look) of
 *  the node it replaces. Empty shows a faint placeholder — the field is
 *  visible where its words would sit, which IS the layout teaching you what
 *  goes where. Blur saves. */
function EText({ value, save, className, placeholder }: {
  value: string; save: (v: string) => void; className: string; placeholder: string;
}) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { if (!editing) setV(value); }, [value, editing]);
  const size = () => {
    const el = ref.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; }
  };
  useEffect(() => { if (editing) { size(); ref.current?.focus(); } }, [editing]);
  if (editing) {
    return (
      <textarea
        ref={ref} rows={1}
        className={className + ' ppage__etext is-editing'}
        value={v}
        onChange={(e) => { setV(e.target.value); size(); }}
        onBlur={() => { setEditing(false); save(v.trim()); }}
      />
    );
  }
  return (
    <p
      className={className + ' ppage__etext' + (value ? '' : ' is-empty')}
      onClick={() => setEditing(true)}
      title="Click to edit"
    >
      {value || placeholder}
    </p>
  );
}

/** Multi-paragraph twin of EText: displays as the section's own paragraphs,
 *  clicking anywhere opens the WHOLE text in one seamless box (blank lines
 *  between paragraphs, exactly what's stored). */
function EArea({ value, save, paraClass, placeholder }: {
  value: string; save: (v: string) => void; paraClass?: string; placeholder: string;
}) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { if (!editing) setV(value); }, [value, editing]);
  const size = () => {
    const el = ref.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; }
  };
  useEffect(() => { if (editing) { size(); ref.current?.focus(); } }, [editing]);
  if (editing) {
    return (
      <textarea
        ref={ref} rows={2}
        className={'ppage__etext ppage__etext--area is-editing' + (paraClass ? ` ${paraClass}` : '')}
        value={v}
        onChange={(e) => { setV(e.target.value); size(); }}
        onBlur={() => { setEditing(false); save(v.trim()); }}
      />
    );
  }
  return (
    <div className={'ppage__etext' + (value ? '' : ' is-empty')} onClick={() => setEditing(true)} title="Click to edit">
      {value
        ? value.split(/\n{2,}/).filter(Boolean).map((para, i) => (
            <p className={paraClass} key={i}>{para}</p>
          ))
        : <p className={paraClass}>{placeholder}</p>}
    </div>
  );
}

/** Where a stored image position points, as a 0–100 percent from the top. */
function pctOf(pos: string | number | undefined): number {
  if (typeof pos === 'number') return Math.max(0, Math.min(100, pos));
  const m = /([\d.]+)%\s*$/.exec(String(pos ?? ''));
  if (m) return Math.max(0, Math.min(100, Number(m[1])));
  if (pos === 'top') return 0;
  if (pos === 'bottom') return 100;
  return 50;
}

/** The photo twin of EText (founder 2026-09-08 redesign): every editable
 *  photo wears an × in its top corner — which becomes a small blank white
 *  box when the slot is empty — and a bar of four: Change · Make full
 *  size · Crop · Reposition. Repositioning is a MODE now: the drag (and
 *  its hint) arm only when asked, so a stray drag never re-crops a photo.
 *  MUST stay module-level, like EText — defined inside the component it
 *  would remount every parent render. */
function EPhoto(props: {
  src?: string | null;
  className: string;               // the exact class of the img it replaces
  fullClass?: string;              // appended when full-size
  pct: number;
  full: boolean;
  /** Full-size is only real where the renderer honours imageSize. */
  canFull?: boolean;
  addTitle?: string;
  upload: (f: File) => Promise<string | null>;
  onImage: (url: string | null) => void;
  onPct: (pct: number) => void;
  onFull?: (full: boolean) => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [repo, setRepo] = useState(false);
  const [drag, setDrag] = useState<{ startY: number; startPct: number; pct: number } | null>(null);
  const picker = (
    <input
      ref={fileRef} type="file" accept="image/*,.heic,.heif" hidden
      onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        setBusy(true);
        let url: string | null = null;
        try {
          url = await props.upload(f);
          if (url) props.onImage(url);
        } finally { setBusy(false); }
        // LOOK AT IT, THEN FRAME IT (founder 2026-12-02): keep the subject
        // whole — and where no crop can, show the whole photo instead.
        if (url) {
          const pl = await pagePlacement(url);
          if (pl?.imageSize && props.canFull && props.onFull) props.onFull(true);
          else if (pl?.pct !== undefined) props.onPct(pl.pct);
        }
      }}
    />
  );
  if (!props.src) {
    return (
      <div className="ppage__ephoto-empty">
        {picker}
        <button
          type="button" className="ppage__addbox" disabled={busy}
          title={props.addTitle ?? 'Add a photo'} aria-label={props.addTitle ?? 'Add a photo'}
          onClick={() => fileRef.current?.click()}
        >
          {busy ? '…' : ''}
        </button>
      </div>
    );
  }
  const dragging = repo && !props.full;
  return (
    <div className="ppage__ephoto">
      {picker}
      <img
        className={props.className
          + (props.full && props.fullClass ? ` ${props.fullClass}` : '')
          + (dragging ? ' is-draggable' : '')}
        src={props.src} alt="" key={props.src} draggable={false}
        style={props.full ? undefined : { objectPosition: `50% ${drag ? drag.pct : props.pct}%` }}
        onPointerDown={dragging ? (e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          setDrag({ startY: e.clientY, startPct: props.pct, pct: props.pct });
        } : undefined}
        onPointerMove={dragging ? (e) => {
          if (!drag) return;
          const h = (e.target as HTMLElement).getBoundingClientRect().height || 1;
          const pct = Math.max(0, Math.min(100, drag.startPct - ((e.clientY - drag.startY) / h) * 100));
          setDrag({ ...drag, pct });
        } : undefined}
        onPointerUp={dragging ? () => {
          if (!drag) return;
          if (Math.round(drag.pct) !== Math.round(drag.startPct)) props.onPct(drag.pct);
          setDrag(null);
        } : undefined}
      />
      <button type="button" className="ppage__imgx" title="Remove this photo"
        onClick={() => { setRepo(false); props.onImage(null); }}>×</button>
      <div className="ppage__ecover-bar">
        <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}>
          {busy ? 'Uploading…' : 'Change'}
        </button>
        {props.canFull && props.onFull && (
          <>
            <button type="button" disabled={props.full}
              onClick={() => { setRepo(false); props.onFull!(true); }}>
              Make full size
            </button>
            <button type="button" disabled={!props.full} onClick={() => props.onFull!(false)}>
              Crop
            </button>
          </>
        )}
        <button type="button" className={repo ? 'is-on' : ''} disabled={props.full}
          title={props.full ? 'Crop first — a full-size photo shows all of itself' : undefined}
          onClick={() => setRepo((r) => !r)}>
          Reposition
        </button>
      </div>
      {dragging && (
        <p className="ppage__repo-hint">Click and drag the photo to reposition</p>
      )}
    </div>
  );
}

export default function PublicPage(props: PublicPageProps) {
  const navigate = useNavigate();
  // The manual builder's in-place editor, when present (founder 2026-08-31).
  const ed = props.editable;
  // TRYING COLOURS ON THE REAL PAGE (founder 2026-08-28: "the preview is too
  // small — open a new tab where they can see the entire thing"). ?brand= and
  // ?ground= override the saved colours for THIS VIEW ONLY. Nothing is
  // written, nobody else is affected, and the banner says so — it is the
  // whole page as it would look, which a thumbnail can never be.
  const tryParams = new URLSearchParams(useLocation().search);
  const tryBrand = tryParams.get('brand');
  const tryGround = tryParams.get('ground');
  const trying = !!(tryBrand || tryGround);
  // INSIDE THE PLATFORM, LICHEN'S COLOURS (founder 2026-08-28: "within the
  // platform, I think we should keep it lichen color, right?"). A member's
  // chosen scheme is for their WEBSITE — the face they show the open web. In
  // app, every space rendering in someone's own colours would make Lichen
  // look like a different product on every screen, and a member moving
  // between spaces would lose the thread of where they are.
  const inApp = !!props.signedIn;
  // A ground may be a named look or a hex a logo suggested, so it is resolved
  // rather than looked up — and it brings its own text colours with it.
  const surfaceValue = inApp ? 'warm' : (tryGround ?? props.page.surface ?? 'warm');
  const surface = resolveSurface(surfaceValue);
  // ?brand=lichen is the sentinel for "no accent of your own" — it lets the
  // builder offer Lichen's own look as one previewable option alongside the
  // rest, which a missing parameter can't do (it would fall back to whatever
  // accent is already saved).
  const wantAccent = inApp ? null : (tryBrand === 'lichen' ? null : (tryBrand ?? props.page.accent));
  const accent = wantAccent
    ? (readableAccent(wantAccent, surfaceValue) ?? 'var(--peach)')
    : 'var(--peach)';
  // Lichen doors cross back to Lichen's own origin when this page is served
  // from a member's custom domain.
  // Ask crawlers to leave a noindex page alone. Client-side meta is honored
  // by the major engines' renderers; api/page.ts adds it server-side too for
  // the share routes it covers.
  useEffect(() => {
    if (!props.page.noindex) return;
    const m = document.createElement('meta');
    m.name = 'robots'; m.content = 'noindex';
    document.head.appendChild(m);
    return () => { m.remove(); };
  }, [props.page.noindex]);

  // The GROUND is on <body>, not on this component — a page shorter than the
  // viewport would otherwise sit as a white card on Lichen's bone, which
  // reads as a bug. Restored on unmount so leaving a dark page doesn't leave
  // the app dark (founder 2026-08-28).
  useEffect(() => {
    // The BUILDER keeps the app around the page (founder 2026-09-06:
    // "shouldn't the entire page around the builder be beige… we're in dev
    // mode") — the page paints its own ground inside the stage frame
    // (SpaceProfile.css), and the shell stands down only for real
    // signed-out renderings.
    if (props.signedIn || props.editable) return;
    const prev = document.body.style.background;
    document.body.style.background = surface.ground;
    // A WEBSITE IS NOT AN APP SCREEN (founder 2026-08-28: "can we get rid of
    // the beige sides? I want the entire preview to feel like a different
    // website... it looks messy"). `.app-shell` is a centred column with a
    // max-width, a bone ground and a framing shadow — right for the app,
    // wrong for somebody's site, which was sitting in a beige surround that
    // no choice of background could remove. The class lets the shell stand
    // down for the whole of a public rendering; the page's own inner columns
    // still hold the text to a readable measure.
    document.body.classList.add('is-website');
    return () => {
      document.body.style.background = prev;
      document.body.classList.remove('is-website');
    };
  }, [props.signedIn, !props.editable, surface.ground]);

  const go = (path: string) => {
    const u = appUrl(path);
    if (u.startsWith('http')) window.location.href = u; else navigate(u);
  };
  const { name, kindLabel, avatarUrl, description, location, contact, page } = props;
  // The owner's written list wins on the open-web view (see writtenWins).
  const offerings = (!props.signedIn || props.preview) && (page.offerings?.length ?? 0) > 0
    ? page.offerings!
    : props.offerings?.length ? props.offerings : (page.offerings ?? []);
  // The owner's colours, kept honest. An accent only gets the readability
  // pass when they actually chose one — Lichen's default peach is left
  // exactly as it is rather than silently restyling every existing page
  // (founder 2026-08-28).
  const story = (page.story || description || '').trim();
  // Is there anything on Home worth sending someone to? A tagline, a story
  // or an offering counts; the name and kind alone are the empty room.
  const homeHasContent = !!(page.tagline?.trim() || story || offerings.length);

  // "How do you want people to get in touch" (founder 2026-08-11) —
  // multi-select now; the old one-action doctrine is retired. New saves
  // write `page.actions`; old rows still carry the singular `page.action`,
  // read here as a one-item list so nothing re-saves before it renders.
  // Each pick resolves against Contact & hours; unresolvable ones (empty
  // contact field) simply don't render — the editor's hints say why.
  const actionKinds: ContactActionKind[] = page.actions
    ?? (page.action && page.action.kind !== 'none' ? [page.action.kind] : []);
  const ACTION_LABEL: Record<ContactActionKind, string> = {
    call: 'Call us', book: 'Book a time', email: 'Get in touch', visit: 'Visit us',
  };
  const actionHref = (kind: ContactActionKind): string | undefined =>
    kind === 'call' ? (contact.phone ? `tel:${contact.phone.replace(/[^\d+]/g, '')}` : undefined)
      : kind === 'email' ? (contact.email ? `mailto:${contact.email}` : undefined)
      : kind === 'book' ? (contact.booking || undefined)
      : (contact.address ? `https://maps.google.com/?q=${encodeURIComponent(contact.address)}` : undefined);
  const ctas = actionKinds
    .map((kind) => ({
      kind,
      // A legacy action's hand-set href/label still win for its own kind.
      href: (page.action?.kind === kind && page.action.href) || actionHref(kind),
      label: (page.action?.kind === kind && page.action.label) || ACTION_LABEL[kind],
    }))
    .filter((c): c is { kind: ContactActionKind; href: string; label: string } => !!c.href);

  // Hero nav (founder 2026-07-29): section doors as clickable text on the
  // left, the one primary action far right — the same learn-once-read-all
  // structure on every Lichen site. Doors are PAGES, not scroll anchors:
  // only the active section renders below the hero. Only doors whose
  // section exists render; with no doors, everything shows inline.
  const bizLocations = props.bizLocations ?? [];
  // In the builder the Contact tab is always offered — an empty section IS
  // the form waiting to be filled (the empty-story EArea rule).
  const hasContact = Object.keys(contact).length > 0 || !!page.practical || bizLocations.length > 0
    || !!props.editable?.contact;
  // ONE tab row (founder 2026-08-05, merging the in-app profile with the web
  // page): Feed first, then whichever templated sections actually have
  // content. A person with nothing but posts sees no tabs at all — the right
  // amount of chrome for them.
  //
  // Feed is member-only unless the page opts in via page.showPosts, which was
  // declared in PageMeta from the start and never read until now.
  // "Public is what people outside of Lichen see" (founder 2026-08-11):
  // preview renders exactly what a signed-out visitor gets — the feed only
  // when the owner opted in via page.showPosts, and never as the landing
  // tab: tab content (About) greets the open web first.
  const asGuest = !props.signedIn || !!props.preview;
  const showFeed = !!props.feed && (!asGuest || page.showPosts === true);
  // The owner's own subject pronoun for tease-link copy — she/he/ze when the
  // member set pronouns, they otherwise (and always they for a space, which
  // passes no pronouns). Never inferred from a name.
  const subj = props.firstPerson ? { word: 'we', plural: true } : subjectPronoun(props.pronouns);
  // The render-function form carries its own Feed door inside the stream's
  // icon row (founder 2026-08-11: the newsfeed circle belongs with the other
  // circles, not beside the About/Services text tabs) — so the nav skips it.
  const feedInRow = typeof props.feed === 'function';
  // Custom doors (Countryman Stables) keep their own set; Feed joins in front.
  const doors = page.doors?.length ? page.doors : null;

  // TABS THE OWNER CHOSE, from the template library (founder 2026-08-05:
  // "create a bunch of tab options... and people can select those
  // templates"). Built-in ids draw on data Lichen already holds; the rest
  // carry their own lead and body. A chosen tab still only appears once it
  // has something to show — adding one is an invitation to write, not an
  // empty room for a visitor to walk into.
  const chosen: PageTab[] = page.tabs?.length ? page.tabs : [];
  // FACILITIES USED TO BE WRITABLE (founder 2026-08-28). While it sat in the
  // library as a template tab, a builder could type the grounds into the
  // TAB's body instead of into page.facilities. It's a built-in section now,
  // so that older text would have gone dark — read it as the facilities copy
  // when the page itself holds none. Nothing is lost, and nothing renders
  // twice: this is the same string either way.
  const oldFacTab = chosen.find((t) => t.id === 'facilities');
  const facilities = page.facilities?.trim() || oldFacTab?.body?.trim() || '';
  // THE PUBLIC SITE SAYS IT IN THE OWNER'S WORDS (founder 2026-11-07: "this
  // is a marketing website and not Lichen's list"): when the page carries a
  // hand-written offerings list, the open-web view shows THAT instead of the
  // Lichen category rows. Lichen View keeps the category rows — they carry
  // the per-service recommend.
  const writtenWins = asGuest && (page.offerings?.length ?? 0) > 0;
  const svcRows = writtenWins ? [] : (props.offeringRows ?? []).filter((o) => o.domain === 'service');
  const goodRows = writtenWins ? [] : (props.offeringRows ?? []).filter((o) => o.domain === 'good');
  const builtInHasContent = (id: string) =>
    id === 'about' ? !!story
      : id === 'goods' ? goodRows.length > 0
      : id === 'services' ? (svcRows.length > 0 || offerings.length > 0)
      : id === 'facilities' ? !!facilities
      : id === 'contact' ? hasContact
      : false;
  const liveChosen = chosen.filter((t) => {
    const tpl = tabById(t.id);
    return tpl?.builtIn ? builtInHasContent(t.id) : tabHasContent(t, tpl);
  });
  // CONTENT CREATES THE TAB (founder 2026-08-26: "a smart reading of the
  // situation"): a page holding facilities text grows a Facilities tab even
  // when the builder never picked one — X-able in the builder, which stores
  // the decline at sections.facilities.tabOff. Slotted before Contact, where
  // websites keep it.
  if (liveChosen.length > 0 && !!facilities
      && !liveChosen.some((t) => t.id === 'facilities')
      && !page.sections?.facilities?.tabOff) {
    const at = liveChosen.findIndex((t) => t.id === 'contact');
    liveChosen.splice(at >= 0 ? at : liveChosen.length, 0, { id: 'facilities' });
  }
  // Content creates the People tab the same way (founder 2026-09-08): a page
  // holding team members grows one, slotted before Contact, declinable via
  // sections.team.tabOff.
  if (liveChosen.length > 0 && (page.team?.length ?? 0) > 0
      && !liveChosen.some((t) => t.id === 'team')
      && !page.sections?.team?.tabOff) {
    const at = liveChosen.findIndex((t) => t.id === 'contact');
    liveChosen.splice(at >= 0 ? at : liveChosen.length, 0, { id: 'team' });
  }

  const sectionItems = liveChosen.length
    ? liveChosen.map((t) => ({ id: t.id, label: t.label ?? tabById(t.id)?.label ?? t.id }))
    : doors
      ? doors.map((d) => ({ id: d.id, label: d.label }))
      : [
        story ? { id: 'about', label: 'About' } : null,
        offerings.length > 0 ? { id: 'services', label: 'Services' } : null,
        facilities ? { id: 'facilities', label: 'Facilities' } : null,
        hasContact ? { id: 'contact', label: 'Contact' } : null,
      ].filter((n): n is { id: string; label: string } => !!n);
  // EVERY public page has a Home to land on (founder 2026-08-11: "you
  // always have to have a homepage to land on"). Home is the front page —
  // the story, the offerings, the practical details, in the template's
  // own order — so a visitor never meets a blank tab; About/Services and
  // the rest are optional doors INTO those sections. Members skip it:
  // their landing is the feed in the icon row.
  // (A page driven by fully custom doors brings its own front door — Home
  // would render nothing there.)
  // Members get Home too now (founder 2026-08-14) — it was guest/preview
  // only, which meant Lichen View had no front page at all.
  // HOME CAN BE ABOUT (founder 2026-11-07: "combine home and about me, so
  // like the current website, about me is highlighted") — the page still has
  // a front door to land on; it's simply the About tab.
  const homeIsAbout = page.homeAs === 'about' && sectionItems.some((n) => n.id === 'about');
  const homeItem = !doors && !homeIsAbout ? [{ id: 'home', label: 'Home' }] : [];
  const navItems = showFeed && !feedInRow
    ? [{ id: 'feed', label: 'Feed' }, ...homeItem, ...sectionItems]
    : [...homeItem, ...sectionItems];
  // Landing: guests always meet Home; members always land on Feed (founder
  // 2026-08-14, choosing one rule over the earlier feed-when-nonempty: "I
  // prefer consistency") — an EMPTY feed says so and kicks you up to the
  // Home tab instead of quietly landing you elsewhere.
  const firstContentDoor = asGuest
    ? (homeIsAbout ? 'about' : 'home')
    : (showFeed ? 'feed' : doors?.find((d) => !d.href)?.id ?? (homeItem.length ? 'home' : homeIsAbout ? 'about' : undefined));
  // SMART PREVIEW LANDING (founder 2026-08-31): ?ptab=<id> opens the page on
  // one tab — the chat's Preview button passes the tab its edit touched, so
  // "push the About photo down" previews on About, not Home. Read from the
  // URL directly (this component also renders in iframes and on custom
  // domains); an id that doesn't exist here is simply ignored.
  const wantTab = (() => {
    try { return new URLSearchParams(window.location.search).get('ptab') ?? ''; } catch { return ''; }
  })();
  const wantTabValid = !!wantTab && navItems.some((n) => n.id === wantTab);
  const [tab, setTab] = useState(wantTabValid ? wantTab : (firstContentDoor ?? navItems[0]?.id ?? 'about'));
  // Re-land when the VIEW ITSELF changes (Lichen View ⇄ Public View swaps
  // ?preview= in place): the old tab may not exist on the other side, which
  // used to leave a blank page until a hand refresh re-initialized state.
  const relandKey = asGuest ? 'guest' : 'member';
  const relandInit = useRef(relandKey);
  // A tab the VIEWER chose sticks; only automatic landings may be replaced.
  // A ?ptab= landing counts as chosen — the person asked for that tab.
  const touched = useRef(wantTabValid);
  // A website lands at the TOP of the page a visitor opens (founder
  // 2026-11-07, countrymanstables.com: Home → Facilities "lands you further
  // down") — a door or nav click is a page change on the open web, so the
  // reader starts at its first line. In-app (Lichen View) keeps its place:
  // there the tabs sit under the feed's icon row, mid-screen by design.
  const chooseTab = (id: string) => {
    touched.current = true; setTab(id);
    if (asGuest && !ed) requestAnimationFrame(() => {
      window.scrollTo({ top: 0 });
      document.getElementById('root')?.scrollTo({ top: 0 });
    });
  };
  useEffect(() => {
    if (relandInit.current === relandKey) return;
    relandInit.current = relandKey;
    touched.current = false;
    setTab(firstContentDoor ?? navItems[0]?.id ?? 'about');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relandKey]);
  const tabbed = navItems.length > 0;
  const showingFeed = showFeed && tab === 'feed';
  // Home shows the lot — it IS the front page; a named tab narrows to its
  // own section.
  // About-as-front-page also carries the offerings list under the whole
  // story — the front page names what the person does.
  const show = (id: string) => !doors && !showingFeed && (tab === 'home' || !tabbed || tab === id
    || (homeIsAbout && tab === 'about' && id === 'services'));
  // ROOT AND BRANCHES (founder 2026-08-11): Home teases and routes. A section
  // that has a tab of its own gives a taste on Home with a way through; a
  // section with nowhere to route shows in full, so nothing is ever truncated
  // into a dead end.
  const teasing = (id: string) => tab === 'home' && navItems.some((n) => n.id === id);
  const More = ({ to, children }: { to: string; children: React.ReactNode }) => (
    <button className="ppage__more" type="button" onClick={() => chooseTab(to)}>
      {children} <span aria-hidden>&rarr;</span>
    </button>
  );
  // ICONS ABOVE, TOGGLES BELOW (founder 2026-08-14: "I would prefer
  // consistency"): for a signed-in member whose feed rides the icon row, the
  // word-tab nav moves OUT of the hero and into the stream's navSlot — right
  // under the icon row, like Home's filters. Guests and previews keep the
  // hero nav: the public website's masthead is its own design.
  const navInHero = !(feedInRow && !asGuest);
  // The website masthead: public renderings only, never the builder.
  const siteHead = !!props.siteMasthead && asGuest && !ed;
  // The corner doors (Request an invitation · Sign in) are the only thing the
  // hero's tall top padding makes room for — without them it's dead air
  // (founder 2026-11-06, circling the blank band above the view toggle).
  const cornerDoors = !props.preview && !props.signedIn && page.join !== 'none';
  // The website look keeps its bar to links alone (founder 2026-11-07,
  // a draft whose bar wrapped four pills onto two rows): the owner's CTAs
  // move into the hero as one clear button set, Lichen's join door lives
  // in the footer + join card.
  const renderNav = (withCtas: boolean) => navItems.length > 0 ? (
    <nav className={'ppage__nav' + (navInHero ? '' : ' ppage__nav--below')}>
      {navItems.map((n) => {
        const d = doors?.find((x) => x.id === n.id);
        // Legacy plain-node feed keeps its nav-icon door (founder 2026-08-09);
        // render-function feeds never put 'feed' in navItems at all.
        if (n.id === 'feed') {
          return (
            <button
              className={'ppage__nav-icon' + (tab === n.id ? ' ppage__nav-icon--on' : '')}
              onClick={() => chooseTab(n.id)} key={n.id} type="button" aria-label={n.label} title={n.label}
            >
              <Icon name="newsfeed" size={18} />
            </button>
          );
        }
        return (
          <button
            className={'ppage__nav-link' + (tab === n.id ? ' ppage__nav-link--on' : '')}
            onClick={() => (d?.href ? go(d.href) : chooseTab(n.id))} key={n.id} type="button"
          >
            {n.label}
          </button>
        );
      })}
      {withCtas && ctas.map((c) => (
        <a className="ppage__cta ppage__cta--nav" key={c.kind} href={c.href}
          target={c.href.startsWith('http') ? '_blank' : undefined} rel="noopener">
          {c.label}
        </a>
      ))}
      {/* Actions live in ONE place (founder 2026-08-14) — page-owner
          CTAs and app doors like "See it on Maps" sit side by side. */}
      {withCtas && props.extraCtas?.map((c, i) => (
        <button className="ppage__cta ppage__cta--nav" key={'x' + i} type="button" onClick={c.onClick}>{c.label}</button>
      ))}
    </nav>
  ) : null;
  const navNode = renderNav(true);
  const activeDoor = doors?.find((d) => d.id === tab) ?? null;
  // ONE RENDERER PER SECTION (founder 2026-08-28: "it says facilities
  // twice", four times over). The five ids in SECTION_IDS are drawn by the
  // hand-written blocks below, from data Lichen already holds. This line is
  // what stops a chosen tab from ALSO drawing one of them with its own title
  // and body — the actual cause of the duplicate, which earlier fixes only
  // hid by suppressing one of the two headings. isSectionTab, not the
  // builtIn flag, so a library edit can never reopen it.
  const activeChosen = liveChosen.find(
    (t) => t.id === tab && !tabById(t.id)?.builtIn && !isSectionTab(t.id),
  ) ?? null;

  // Tap any image for a closer, uncropped look (founder 2026-07-29).
  const [lightbox, setLightbox] = useState<string | null>(null);
  // Sections a Home reader opened in place (summarized sections with no tab
  // of their own — the door expands instead of routing).
  const [openSecs, setOpenSecs] = useState<Set<string>>(new Set());

  // A visitor from the open web isn't an app user — no Lichen top bar, no
  // bottom tabs (founder 2026-07-29). Signed-in members keep their normal
  // app chrome instead (founder 2026-08-03) — this page renders for them
  // too now, alongside their real join/trust/feed controls in `children`.
  useEffect(() => {
    if (props.signedIn) return;
    document.documentElement.classList.add('is-public-page');
    return () => document.documentElement.classList.remove('is-public-page');
  }, [props.signedIn]);

  // Uniform door anatomy (founder 2026-07-29): each door owns the cover
  // slot — About wears the page cover, every other door wears its own
  // section image up top; the lead reads as the section's title below it.
  const saveSectionLead = (id: string) => (v: string) =>
    ed?.update((p) => ({
      ...p,
      sections: { ...p.sections, [id]: { ...p.sections?.[id], lead: v || undefined } },
    }));
  const flavor = (id: 'about' | 'services' | 'goods' | 'facilities') => {
    const lead = page.sections?.[id]?.lead;
    if (ed) {
      return (
        <EText
          className="ppage__lead" value={lead ?? ''}
          placeholder="Add a summary line for this section…"
          save={saveSectionLead(id)}
        />
      );
    }
    if (leadInBand && tab === id) return null;   // it rides in the photo band
    return lead ? <p className="ppage__lead">{lead}</p> : null;
  };
  // SMART SUMMARIES (founder 2026-08-26): Home used to tease a tab by
  // excerpting it (2 story paragraphs, 5 offering rows), which read as the
  // tab minus its ending. When the tab has a written summary — its Style
  // panel lead, or homeSummary for the story — Home now shows the summary
  // and the door instead of the dump. No summary written = the old excerpt,
  // so nothing goes blank.
  const hasTab = (id: string) => navItems.some((n) => n.id === id);
  const secLead = (id: 'about' | 'services' | 'goods' | 'facilities') =>
    page.sections?.[id]?.lead?.trim();
  const summarized = (id: 'about' | 'services' | 'goods' | 'facilities') =>
    tab === 'home' && !!secLead(id) && !openSecs.has(id);
  // The summary's door: routes to the tab when one exists; a section with
  // nowhere to route expands in place instead (the no-dead-end rule, kept).
  const SecDoor = ({ id, children }: { id: string; children: React.ReactNode }) => hasTab(id)
    ? <More to={id}>{children}</More>
    : (
      <button
        className="ppage__more" type="button"
        onClick={() => setOpenSecs((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id); else next.add(id);
          return next;
        })}
      >
        {openSecs.has(id) ? 'Show less' : children} <span aria-hidden>&rarr;</span>
      </button>
    );
  // ALTERNATING SPLIT CARDS (founder 2026-08-26, from her sketch): a
  // summarized section whose tab carries a photo renders copy beside the
  // photo, sides alternating down the page — copy left first, then right,
  // then left. Only at >=1024px (the app-shell column stays phone-width
  // until then — a media query can't see the column, so below that the
  // card stacks copy-then-photo).
  const splitOrder = (['about', 'services', 'goods', 'facilities'] as const)
    .filter((id) => summarized(id) && !!page.sections?.[id]?.image);
  const splitting = (id: 'about' | 'services' | 'goods' | 'facilities') =>
    splitOrder.includes(id) && !(id === 'about' && page.homeSummary?.trim());
  const SumSplit = ({ id, label, door }: { id: 'about' | 'services' | 'goods' | 'facilities'; label?: string; door: React.ReactNode }) => {
    const sec = page.sections![id]!;
    const pos = typeof sec.imagePos === 'number' ? `50% ${sec.imagePos}%` : (sec.imagePos ?? '50% 50%');
    return (
      <section className={'ppage__sec ppage__sec--split' + (splitOrder.indexOf(id) % 2 === 1 ? ' is-flip' : '')} data-edit-region={id}>
        <div className="ppage__split-copy">
          {label && <h2 className="ppage__h2">{label}</h2>}
          {ed
            ? <EText className="ppage__lead" value={secLead(id) ?? ''} placeholder="Add a summary line…" save={saveSectionLead(id)} />
            : <p className="ppage__lead">{secLead(id)}</p>}
          <SecDoor id={id}>{door}</SecDoor>
        </div>
        {ed ? (
          /* Editable RIGHT HERE on Home too (founder 2026-09-08: "let people
             reposition, remove and change them from the Home page as well —
             editable in multiple locations"). Same slot the tab's hero
             edits: sections[id].image/imagePos. Full-size stays a tab-hero
             affair (a split card is two columns by design), so canFull off. */
          <EPhoto
            src={sec.image}
            className="ppage__split-img"
            pct={pctOf(sec.imagePos)}
            full={false}
            upload={ed.uploadImage}
            onImage={(url) => ed.update((p) => ({
              ...p,
              sections: {
                ...p.sections,
                [id]: { ...p.sections?.[id], image: url ?? undefined, ...(url ? {} : { imagePos: undefined, imageSize: undefined }) },
              },
            }))}
            onPct={(pct) => ed.update((p) => ({
              ...p,
              sections: { ...p.sections, [id]: { ...p.sections?.[id], imagePos: `50% ${Math.round(pct)}%` } },
            }))}
          />
        ) : (
          <img
            className="ppage__split-img" src={sec.image} alt="" loading="lazy"
            style={{ objectPosition: pos }}
            onClick={() => setLightbox(sec.image!)}
          />
        )}
      </section>
    );
  };
  // Which image the hero wears on this tab (two builds converged here the
  // same day — merged): HOME and Feed wear the page cover (founder
  // 2026-08-21: "Home have the picture of Mary jumping as the cover" — it
  // used to have none, a relic of About-as-landing); every OTHER tab wears
  // its own section image, About falling back to the cover so older pages
  // keep their look. Each image crops for ITSELF: the section's own
  // imagePos wins over the page-wide coverPos (founder 2026-08-21: Katie's
  // face); imageSize 'full' opts the photo out of the frame entirely
  // (founder 2026-08-22).
  const activeSec = !doors && tabbed ? page.sections?.[tab] : undefined;
  const coverSrc = doors
    ? activeDoor?.image
    : (!tabbed || tab === 'home' || tab === 'feed')
      ? page.cover
      : activeSec?.image ?? (tab === 'about' ? page.cover : undefined);
  const usingSectionImage = !doors && !!activeSec?.image && coverSrc === activeSec.image;
  const coverPos = (usingSectionImage ? activeSec?.imagePos : undefined) ?? page.coverPos;
  const coverFull = usingSectionImage && activeSec?.imageSize === 'full';
  const [bandAr, setBandAr] = useState<number | null>(null);
  // The front page's big hero: Home, or About when it IS the front page.
  const frontBand = tab === 'home' || !tabbed || (homeIsAbout && tab === 'about');
  const portraitBand = !!(coverSrc && bandAr && bandAr < 1.15);
  const bandLeadMode = page.layout?.bandLead ?? 'auto';
  const bandLeadText = !siteHead || frontBand ? undefined : (
    (['about', 'services', 'goods', 'facilities'] as const).includes(tab as 'about')
      ? secLead(tab as 'about')
      : activeChosen?.lead?.trim()
  ) || undefined;
  const leadInBand = !!bandLeadText && (bandLeadMode === 'on' || (bandLeadMode === 'auto' && portraitBand));

  // ── The hero photo's in-place controls (builder only) ─────────────────
  // Which slot this tab's photo lives in decides where a change lands:
  // Home/Feed (and About's fallback) wear page.cover; every other tab its
  // own sections[tab].image. Dragging writes the position back to the slot
  // the photo actually came from.
  // (The hero's own file-input/drag/busy states moved into EPhoto — the
  // shared photo-control component — 2026-09-08.)
  // In-place controls for the OTHER pictures (founder 2026-09-07: "the text
  // is editable, but you can't edit the pictures, except the cover") — the
  // photo strip and each person's photo get their own pickers.
  const stripFileRef = useRef<HTMLInputElement | null>(null);
  const [stripBusy, setStripBusy] = useState(false);
  const teamFileRef = useRef<HTMLInputElement | null>(null);
  const teamPickFor = useRef<number>(-1);
  const [teamBusy, setTeamBusy] = useState(false);
  const coverSlotIsPage = !tabbed || tab === 'home' || tab === 'feed'
    || (!usingSectionImage && !!coverSrc && coverSrc === page.cover);
  const currentCoverPct = (() => {
    if (usingSectionImage) {
      const m = /([\d.]+)%\s*$/.exec(String(activeSec?.imagePos ?? ''));
      if (m) return Math.max(0, Math.min(100, Number(m[1])));
      if (activeSec?.imagePos === 'top') return 0;
      if (activeSec?.imagePos === 'bottom') return 100;
      return 50;
    }
    return typeof page.coverPos === 'number' ? page.coverPos : 50;
  })();
  const setCoverImage = (url: string | null) => ed?.update((p) => {
    if (coverSlotIsPage || !coverSrc) {
      // No photo yet, or the page-cover slot: adding always fills the slot
      // this tab actually shows — Home fills the cover, a bare tab fills
      // its own section image.
      if (!tabbed || tab === 'home' || tab === 'feed' || (coverSlotIsPage && coverSrc)) {
        if (url) return { ...p, cover: url, coverStyle: 'photo' as const, coverPos: 50 };
        const { cover: _c, ...rest } = p;
        return { ...rest, coverStyle: 'plain' as const };
      }
    }
    const sections = {
      ...p.sections,
      [tab]: { ...p.sections?.[tab], image: url ?? undefined, imagePos: undefined, imageSize: undefined },
    };
    return { ...p, sections };
  });
  const commitCoverPct = (pct: number) => ed?.update((p) => {
    if (usingSectionImage) {
      return {
        ...p,
        sections: { ...p.sections, [tab]: { ...p.sections?.[tab], imagePos: `50% ${Math.round(pct)}%` } },
      };
    }
    return { ...p, coverPos: Math.round(pct) };
  });

  // BUILDER: a Home click opens the section where its words actually live
  // (founder 2026-09-03: "make it edit-able when you click on a section").
  // Home shows summaries/excerpts, so their full text can't edit in place
  // here — clicking the section routes to its tab, where EArea takes over.
  // Already-interactive things (an editable line, a door, a photo) keep
  // their own click.
  const routeHomeClick = (e: React.MouseEvent) => {
    if (!ed || tab !== 'home') return;
    const t = e.target as HTMLElement;
    if (t.closest('button, a, textarea, input, .ppage__etext, img')) return;
    const region = t.closest('[data-edit-region]')?.getAttribute('data-edit-region');
    if (!region) return;
    const dest = region === 'offerings' ? 'services' : region;
    if (hasTab(dest)) chooseTab(dest);
  };

  return (
    <div
      className={'ppage ppage--' + (page.coverStyle ?? 'plain') + (props.signedIn ? ' ppage--in-app' : '') + (siteHead ? ' ppage--site' : '')
        + (ed && tab === 'home' ? ' ppage--edit-home' : '')}
      onClick={routeHomeClick}
      style={{
        ['--ppage-accent' as string]: accent,
        ['--ppage-ground' as string]: surface.ground,
        ['--ppage-ink' as string]: surface.ink,
        ['--ppage-ink-soft' as string]: surface.soft,
        ['--ppage-ink-muted' as string]: surface.muted,
        ['--ppage-edge' as string]: surface.edge,
      }}
    >
      {/* ONE BEIGE STRIP (founder 2026-11-08, marking up Countryman's
          preview: "make the peach and white all beige, and move the admin
          panel up a bit so its not right on top of the website preview"):
          while previewing, the view toggle rides the banner's own row
          instead of a white band sitting on the site's top edge. */}
      {props.preview && (props.aboveHero || props.heroSignals) && !ed && (
        <div className="ppage__topstrip">
          {props.aboveHero}
          {props.heroSignals}
          <p className="ppage__topstrip-note">
            {props.draftBanner
              ? 'Previewing the unpublished draft — the live page still shows what was last published.'
              : 'Preview — this is what the open web sees.'}
          </p>
        </div>
      )}
      {props.preview && !((props.aboveHero || props.heroSignals) && !ed) && (
        <p className="ppage__preview">
          {ed
            // The builder is a WORKBENCH, not a preview (founder 2026-09-03:
            // "it isn't a preview, it is a dev space where you edit the
            // website") — the banner says how to edit, not what this looks
            // like.
            ? 'Your page, editable — click any text or photo to change it. A section summarized here on Home opens on its own tab to edit.'
            : props.draftBanner
              ? 'Previewing the unpublished draft — the live page still shows what was last published.'
              : 'Preview — this is what the open web sees.'}
        </p>
      )}
      {trying && !props.preview && (
        <p className="ppage__preview">
          Preview — nothing is saved, and nobody else sees this.
          Close this tab to go back.
        </p>
      )}

      {/* Platform doors, upper right — elegant and quiet (founder
          2026-07-29): Sign in for members everywhere; the invitation only
          where the page owner wants it (join !== quiet). Skipped for a
          signed-in viewer — they're already in. */}
      {cornerDoors && !siteHead && (
        <div className="ppage__corner">
          {page.join === 'full' || page.join === undefined ? (
            <button className="ppage__corner-cta" type="button" onClick={() => go('/signup')}>
              Request an invitation
            </button>
          ) : null}
          <button className="ppage__corner-signin" type="button" onClick={() => go('/login')}>
            Sign in
          </button>
        </div>
      )}

      {/* THE TOP BAND IS YOURS, THE MASTHEAD IS THEIRS (founder 2026-08-07:
          "let's not have it between the nav and the hero image. Move it up the
          page"). Your view toggle and your relationship with this entity sit
          together above the page's own composition — logo, name, tagline,
          address, nav, cover — which now runs uninterrupted. */}
      {(props.aboveHero || props.heroSignals) && !(props.preview && !ed) && (
        <div className="ppage__utility">
          {props.aboveHero}
          {props.heroSignals}
        </div>
      )}

      {/* 1 · Hero — a proper masthead (founder 2026-07-29): identity first
          (logo, name, tagline, address), then the nav doors, then the cover
          image. The image stays put while doors switch the content below. */}
      <header className={'ppage__hero' + (siteHead ? ' ppage__hero--site' + (cornerDoors ? '' : ' ppage__hero--nocorner') : '')}>
        {siteHead && (
          <>
            {/* THE WEBSITE LOOK (founder 2026-11-06: "I'd like our publicly
                facing versions of lichen websites to look this professional
                [as lichen.health/welcome]... like a website not a mobile web
                app"): a full-bleed photo band with the nav laid over it and
                the page's own line set large — /welcome's grammar, filled
                with the owner's words and pictures. Off a cover photo it
                falls back to the same bar and headline on the page's paper. */}
            {props.belowIdentity && <div className="ppage__siteowner">{props.belowIdentity}</div>}
            {/* THE BAND FITS ITS PHOTO (founder 2026-11-07: "hero images for
                about me and the other tabs are cutoff, can you smart expand
                the images"): a full-bleed band 46vh tall cropped a 2:1 photo
                to a 4:1 sliver. The photo's own shape is measured on load
                and the band grows toward it (CSS caps it below the fold). */}
            <div className={'ppage__siteband' + (coverSrc ? ' has-cover' : '') + (frontBand ? ' is-home' : '') + (leadInBand ? ' has-lead' : '')
              + (coverSrc && bandAr && bandAr < 1.15 ? ' is-portrait' : '')}
              style={bandAr ? ({ '--band-ar': String(bandAr) } as React.CSSProperties) : undefined}>
              {coverSrc && (
                <img className="ppage__siteband-img" src={coverSrc} alt="" key={coverSrc}
                  onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth && i.naturalHeight) setBandAr(i.naturalWidth / i.naturalHeight); }}
                  style={{ objectPosition: posToObjectPos(coverPos) }} />
              )}
              <div className="ppage__sitebar">
                <button type="button" className="ppage__wordmark"
                  onClick={() => chooseTab(homeItem.length ? 'home' : homeIsAbout ? 'about' : navItems[0]?.id ?? 'about')}>
                  {name}
                </button>
                <div className="ppage__sitehead">{renderNav(false)}</div>
                {cornerDoors && (
                  <div className="ppage__sitedoors">
                    <button className="ppage__sitesignin" type="button" onClick={() => go('/login')}>Sign in</button>
                  </div>
                )}
              </div>
              <div className="ppage__sitehero">
                {frontBand ? (
                  <>
                    {/* A SPACE'S LOGO LEADS ITS FRONT PAGE (founder
                        2026-11-08: "put the countryman stables logo where I
                        have the red circle") — between the bar and the
                        headline. Spaces only: a member's avatar is a face,
                        not a mark. */}
                    {props.firstPerson && avatarUrl && (
                      <div className={'ppage__sitelogo-row' + ((page.layout?.logo ?? 'center') === 'center' ? ' is-center' : '')}>
                        <img className="ppage__sitelogo" src={avatarUrl} alt={name + ' logo'} />
                      </div>
                    )}
                    {/* Short lines set in caps, /welcome's way; a SENTENCE
                        stays a sentence — a credentials line in giant caps
                        reads as shouting (founder 2026-11-07). The person's
                        app headline doesn't ride under it: the site's own
                        words carry the hero. */}
                    <h1 className={'ppage__sitehero-title' + ((page.tagline || name).length > 24 ? ' ppage__sitehero-title--long' : '')}>{page.tagline || name}</h1>
                    {(ctas.length > 0 || (props.extraCtas?.length ?? 0) > 0) && (
                      <div className="ppage__siteactions">
                        {ctas.map((c, i) => (
                          <a className={'ppage__siteaction' + (i > 0 ? ' ppage__siteaction--quiet' : '')} key={c.kind} href={c.href}
                            target={c.href.startsWith('http') ? '_blank' : undefined} rel="noopener">{c.label}</a>
                        ))}
                        {props.extraCtas?.map((c, i) => (
                          <button className="ppage__siteaction ppage__siteaction--quiet" key={'x' + i} type="button" onClick={c.onClick}>{c.label}</button>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <h1 className="ppage__sitehero-title ppage__sitehero-title--tab">
                      {navItems.find((n) => n.id === tab)?.label ?? name}
                    </h1>
                    {/* THE TAB'S SUMMARY RIDES THE BAND (founder 2026-11-08,
                        markups on About/Services: "move the text up and the
                        title goes under it, so there's not so much blank
                        black space") — the lead sits under the title on the
                        dark half instead of below the band. */}
                    {leadInBand && <p className="ppage__sitehero-sub ppage__sitehero-lead">{bandLeadText}</p>}
                  </>
                )}
              </div>
            </div>
          </>
        )}
        {!siteHead && <div className="ppage__hero-body ppage__hero-body--top" data-edit-region="identity">
          {props.avatarInBar && props.signedIn ? (
            props.avatarEdit ? <span className="ava-edit-wrap ppage__ava-solo">{props.avatarEdit}</span> : null
          ) : (
            <span className="ava-edit-wrap">
              <Avatar id={props.id} name={name} url={avatarUrl ?? undefined}
                size={props.signedIn ? 96 : 128} />
              {props.avatarEdit}
            </span>
          )}
          <h1 className="ppage__name">{name}</h1>
          {props.pronouns && <p className="ppage__pronouns">{props.pronouns}</p>}
          {/* A space always names its kind — "Organization ·globe·" — the way
              the template-less space view does. The tagline used to occupy
              this slot exclusively, so any org WITH a tagline lost its kind
              line entirely (founder 2026-08-22: groups said "Group", orgs
              said nothing). kindIcon is only passed for spaces; a member's
              kindLabel is their headline and keeps riding the tagline slot. */}
          {/* The kind WORD retired (founder 2026-12-02: "I just want the little
              community logo to show up"): the kind rides the badge on the
              space's photo in the top bar, so the name block stays short. */}
          
          {ed ? (
            <EText
              className="ppage__tagline" value={page.tagline ?? ''}
              placeholder="Add a tagline — the one line under the name…"
              save={(v) => ed.update((p) => ({ ...p, tagline: v || undefined }))}
            />
          ) : (page.tagline || (!props.kindIcon && kindLabel)) && !(asGuest && tab === 'home' && page.tagline && coverSrc) && (
            <p className="ppage__tagline">
              {page.tagline || kindLabel}
            </p>
          )}
          {location && <p className="ppage__where"><Icon name="location" size={13} /> {location}</p>}
          {/* The website, one quiet line on the IN-APP view only (founder
              2026-09-07: the internal profile links out to the public site
              "as one would list their website on a social media profile" —
              custom tabs and branding live there, in-app stays consistent).
              Guests are already ON the site; the builder edits it. */}
          {props.signedIn && !ed && props.siteAddress && (
            <p className="ppage__site">
              {/* A lichen.health address opened by a signed-in member renders
                  THIS in-app view — a loop (founder 2026-12-01: "the link here
                  would run to my public website"). Force the website rendering;
                  a custom domain is already the website. */}
              <a className="ppage__site-link" href={`https://${props.siteAddress}${props.siteAddress.startsWith('lichen.health/') ? '?preview=1&site=1' : ''}`}
                target="_blank" rel="noopener">
                {props.siteAddress} ↗
              </a>
            </p>
          )}
          {navItems.length === 0 && ctas.map((c) => (
            <a className="ppage__cta" key={c.kind} href={c.href} target={c.href.startsWith('http') ? '_blank' : undefined} rel="noopener">
              {c.label}
            </a>
          ))}
          {navItems.length === 0 && props.extraCtas?.map((c, i) => (
            <button className="ppage__cta" key={'x' + i} type="button" onClick={c.onClick}>{c.label}</button>
          ))}
        </div>}
        {!siteHead && props.belowIdentity}
        {!siteHead && navInHero && navNode}
        {ed ? (
          <div className={'ppage__ecover' + (coverSrc ? '' : ' is-empty')}>
            {/* One photo-control grammar everywhere (founder 2026-09-08):
                corner × (a blank white box when empty), then Change · Make
                full size · Crop · Reposition — dragging arms only when
                asked. EPhoto owns it; this call just wires the hero's slot
                (page cover vs the tab's section image). */}
            <EPhoto
              src={coverSrc}
              className="ppage__cover"
              fullClass="ppage__cover--full"
              pct={currentCoverPct}
              full={coverFull}
              canFull={usingSectionImage}
              addTitle={tab === 'home' || tab === 'feed' || !tabbed ? 'Add a cover photo' : 'Add a photo for this tab'}
              upload={ed.uploadImage}
              onImage={(url) => setCoverImage(url)}
              onPct={(pct) => commitCoverPct(pct)}
              onFull={(f) => ed.update((p) => ({
                ...p,
                sections: { ...p.sections, [tab]: { ...p.sections?.[tab], imageSize: f ? 'full' : undefined } },
              }))}
            />
          </div>
        ) : coverSrc && !siteHead && (
          <img
            className={'ppage__cover' + (coverFull ? ' ppage__cover--full' : '')}
            data-edit-region="cover"
            src={coverSrc} alt=""
            style={coverFull ? undefined : { objectPosition: posToObjectPos(coverPos) }}
            onClick={() => setLightbox(coverSrc)} key={coverSrc}
          />
        )}
        {asGuest && !siteHead && tab === 'home' && page.tagline && coverSrc && (
          <p className="ppage__tagline-under">{page.tagline}</p>
        )}
      </header>

      {/* A signed-in member's own navigational doors (search/add/chat/
          events/members) — kept right under the hero, above the page's
          own content, so they're never lost to scrolling (founder
          2026-08-03). Guests never pass this. */}
      {props.beforeContent}

      {/* The Feed tab — the entity's actual stream, the thing the in-app
          profile used to be entirely (founder 2026-08-05). The function form
          renders on EVERY tab: its icon row (with the lit Feed door) is the
          profile's section switcher and must survive a hop to About/Services,
          or there'd be no way back to the feed. */}
      {showFeed && (feedInRow
        ? (props.feed as (ctx: FeedRenderCtx) => React.ReactNode)({
            showing: showingFeed, open: () => chooseTab('feed'), guest: asGuest,
            navSlot: navInHero ? undefined : navNode,
            openHome: homeItem.length && homeHasContent ? () => chooseTab('home') : undefined,
            homeBare: !!homeItem.length && !homeHasContent,
          })
        : (showingFeed && (props.feed as React.ReactNode)))}

      {/* A chosen template tab — its lead, then its paragraphs. */}
      {activeChosen && (
        <section className="ppage__sec">
          {/* On the website look the photo band already titles the tab —
              one heading per section (the 08-28 rule), never two. */}
          {!siteHead && <h2 className="ppage__sec-title">{activeChosen.label ?? tabById(activeChosen.id)?.label}</h2>}
          {ed ? (
            <>
              <EText
                className="ppage__lead" value={activeChosen.lead ?? ''}
                placeholder="Add a first line for this tab…"
                save={(v) => ed.update((p) => ({
                  ...p,
                  tabs: p.tabs?.map((t) => (t.id === activeChosen.id ? { ...t, lead: v || undefined } : t)),
                }))}
              />
              <EArea
                value={activeChosen.body ?? ''} paraClass="ppage__para"
                placeholder="Write this tab — blank lines split paragraphs."
                save={(v) => ed.update((p) => ({
                  ...p,
                  tabs: p.tabs?.map((t) => (t.id === activeChosen.id ? { ...t, body: v || undefined } : t)),
                }))}
              />
            </>
          ) : (
            <>
              {activeChosen.lead && !leadInBand && <p className="ppage__lead">{activeChosen.lead}</p>}
              {(activeChosen.body ?? '').split(/\n{2,}/).filter(Boolean).map((para, i) => (
                isSubhead(para)
                  ? <h3 className="ppage__subhead" key={i}>{para.trim()}</h3>
                  : <p className="ppage__para" key={i}>{para}</p>
              ))}
            </>
          )}
        </section>
      )}

      {/* Custom door content — lead, then paragraphs, then (optionally)
          the contact list. */}
      {activeDoor && !activeDoor.href && (
        <section className="ppage__sec">
          {activeDoor.lead && <p className="ppage__lead">{activeDoor.lead}</p>}
          {activeDoor.body && (
            <div className="ppage__story">
              {activeDoor.body.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}
            </div>
          )}
          {(activeDoor.shots?.length ?? 0) > 0 && (
            <div className="ppage__shots">
              {activeDoor.shots!.map((s) => (
                <figure className="ppage__shot" key={s.src}>
                  <img src={s.src} alt="" loading="lazy" onClick={() => setLightbox(s.src)} />
                  {s.caption && <figcaption>{s.caption}</figcaption>}
                </figure>
              ))}
            </div>
          )}
          {activeDoor.contact && <ContactList contact={contact} />}
        </section>
      )}

      {/* 2 · Story */}
      {story && show('about') && splitting('about') && (
        <SumSplit id="about" door="Read the whole story" />
      )}
      {ed && !story && show('about') && tab !== 'home' && (
        // An empty story still needs somewhere to be written (founder
        // 2026-08-31: the layout IS the form) — the About door offers the
        // blank where the words will live.
        <section className="ppage__sec">
          {flavor('about')}
          <div className="ppage__story">
            <EArea
              value="" placeholder="Write the story — who you are, how this began, what it's for. Blank lines split paragraphs."
              save={(v) => ed.update((p) => ({ ...p, story: v || undefined }))}
            />
          </div>
        </section>
      )}
      {story && show('about') && !splitting('about') && (
        <section className="ppage__sec" data-edit-region="about">
          {flavor('about')}
          {ed && tab !== 'home' ? (
            // Editable in place: the whole story opens as one seamless box.
            // Story images re-appear on save — they're managed in Page
            // settings, and interleaving them into a textarea would lie
            // about what's stored.
            <div className="ppage__story">
              <EArea
                value={story} placeholder="Write the story…"
                save={(v) => ed.update((p) => ({ ...p, story: v || undefined }))}
              />
              {/* The story's woven photos — hidden entirely while the story
                  edits as one box (the textarea never lies about what's
                  stored), so they show HERE with their own controls
                  (founder 2026-09-07). Placement between paragraphs stays
                  in Page settings. */}
              {(page.storyImages?.length ?? 0) > 0 && (
                <>
                  <div className="ppage__strip ppage__estrip">
                    {page.storyImages!.map((si) => (
                      <span className="ppage__imgwrap" key={si.src}>
                        <img className="ppage__strip-img" src={si.src} alt="" loading="lazy"
                          onClick={() => setLightbox(si.src)} />
                        <button type="button" className="ppage__imgx" title="Remove from the story"
                          onClick={() => ed.update((p) => ({
                            ...p, storyImages: (p.storyImages ?? []).filter((x) => x.src !== si.src),
                          }))}>×</button>
                      </span>
                    ))}
                  </div>
                  <p className="ppage__estrip-note">
                    Woven into the story between paragraphs — add or re-place them in Page settings.
                  </p>
                </>
              )}
            </div>
          ) : (
          <div className="ppage__story">
            {(tab !== 'home' || openSecs.has('about')
              ? story.split(/\n{2,}/)
              : page.homeSummary?.trim()
                ? page.homeSummary.split(/\n{2,}/)
                : summarized('about')
                  ? []
                  : teasing('about')
                    ? story.split(/\n{2,}/).slice(0, 2)
                    : story.split(/\n{2,}/)).map((para, i) => (
              <div key={i}>
                <p>{para}</p>
                {(page.storyImages ?? []).filter((si) => si.after === i + 1).map((si) => (
                  <img
                    className={'ppage__story-img' + (si.full ? ' ppage__story-img--full' : '')}
                    src={si.src} alt="" loading="lazy"
                    style={si.full ? undefined : { objectPosition: `50% ${si.pos ?? 0}%` }}
                    key={si.src} onClick={() => setLightbox(si.src)} />
                ))}
              </div>
            ))}
            {tab === 'home' && (page.homeSummary?.trim() || secLead('about') || (hasTab('about') && story.split(/\n{2,}/).length > 2)) && (
              <SecDoor id="about">Read the whole story</SecDoor>
            )}
          </div>
          )}
        </section>
      )}

      {/* 2b · A few more images, if there are any */}
      {((page.photos?.length ?? 0) > 0 || !!ed) && show('about') && (
        <div className="ppage__strip">
          {(ed ? (page.photos ?? []) : page.photos!.slice(0, 6)).map((src) => (
            ed ? (
              <span className="ppage__imgwrap" key={src}>
                <img className="ppage__strip-img" src={src} alt="" loading="lazy"
                  onClick={() => setLightbox(src)} />
                <button type="button" className="ppage__imgx" title="Remove this photo"
                  onClick={() => ed.update((p) => ({
                    ...p, photos: (p.photos ?? []).filter((x) => x !== src),
                  }))}>×</button>
              </span>
            ) : (
              <img className="ppage__strip-img" src={src} alt="" loading="lazy" key={src}
                onClick={() => setLightbox(src)} />
            )
          ))}
          {ed && (
            <>
              <input ref={stripFileRef} type="file" accept="image/*,.heic,.heif" hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  setStripBusy(true);
                  try {
                    const url = await ed.uploadImage(f);
                    if (url) ed.update((p) => ({ ...p, photos: [...(p.photos ?? []), url] }));
                  } finally { setStripBusy(false); }
                }} />
              <button type="button" className="ppage__strip-addtile" disabled={stripBusy}
                onClick={() => stripFileRef.current?.click()}>
                {stripBusy ? 'Uploading…' : '+ Add a photo'}
              </button>
            </>
          )}
        </div>
      )}

      {/* 3 · Offerings — straight from Lichen, so they never go stale.
             Services and Goods are separate tabs (founder 2026-08-06), and
             each row carries its OWN recommend: you recommend the work, not
             the person. */}
      {svcRows.length > 0 && show('services') && splitting('services') && (
        <SumSplit id="services" label="Services" door={<>See everything {subj.word} {subj.plural ? 'offer' : 'offers'}</>} />
      )}
      {svcRows.length > 0 && show('services') && !splitting('services') && (
        <section className="ppage__sec" data-edit-region="services">
          <h2 className="ppage__h2">Services</h2>
          {flavor('services')}
          {!summarized('services') && (
            <ul className="ppage__offers">
              {(teasing('services') ? svcRows.slice(0, 5) : svcRows).map((o) => (
                <li className="ppage__offer" key={o.id}>
                  <span className="ppage__offer-name">{o.name}</span>
                  {props.renderOfferingAction?.(o)}
                </li>
              ))}
            </ul>
          )}
          {tab === 'home' && (secLead('services') || (hasTab('services') && svcRows.length > 5)) && (
            <SecDoor id="services">See everything {subj.word} {subj.plural ? 'offer' : 'offers'}</SecDoor>
          )}
        </section>
      )}

      {goodRows.length > 0 && show('goods') && splitting('goods') && (
        <SumSplit id="goods" label="Goods" door="See all the goods" />
      )}
      {goodRows.length > 0 && show('goods') && !splitting('goods') && (
        <section className="ppage__sec" data-edit-region="goods">
          <h2 className="ppage__h2">Goods</h2>
          {flavor('goods')}
          {!summarized('goods') && (
            <ul className="ppage__offers">
              {(teasing('goods') ? goodRows.slice(0, 5) : goodRows).map((o) => (
                <li className="ppage__offer" key={o.id}>
                  <span className="ppage__offer-name">{o.name}</span>
                  {props.renderOfferingAction?.(o)}
                </li>
              ))}
            </ul>
          )}
          {tab === 'home' && secLead('goods') && <SecDoor id="goods">See all the goods</SecDoor>}
        </section>
      )}

      {/* A page that gave us plain strings (a space's hand-written offerings)
          keeps the old single list. */}
      {svcRows.length === 0 && goodRows.length === 0 && offerings.length > 0 && show('services') && splitting('services') && (
        <SumSplit id="services" label={props.firstPerson ? 'What we offer' : 'Services'} door={<>See everything {subj.word} {subj.plural ? 'offer' : 'offers'}</>} />
      )}
      {svcRows.length === 0 && goodRows.length === 0 && offerings.length > 0 && show('services') && !splitting('services') && (
        <section className="ppage__sec" data-edit-region="offerings">
          <h2 className="ppage__h2">{props.firstPerson ? 'What we offer' : 'Services'}</h2>
          {flavor('services')}
          {!summarized('services') && (
          <ul className="ppage__offers">
            {(teasing('services') ? offerings.slice(0, 5) : offerings).map((o) => {
              const [head, ...rest] = o.split(' · ');
              return (
                <li className="ppage__offer" key={o}>
                  <span className="ppage__offer-name">{head}</span>
                  {rest.length > 0 && <span className="ppage__offer-terms">{rest.join(' · ')}</span>}
                </li>
              );
            })}
          </ul>
          )}
          {tab === 'home' && (secLead('services') || (hasTab('services') && offerings.length > 5)) && (
            <SecDoor id="services">See everything {subj.word} {subj.plural ? 'offer' : 'offers'}</SecDoor>
          )}
        </section>
      )}

      {/* 3b · Facilities — the grounds themselves */}
      {facilities && show('facilities') && splitting('facilities') && (
        <SumSplit id="facilities" label="The facilities" door="See the grounds" />
      )}
      {facilities && show('facilities') && !splitting('facilities') && (
        <section className="ppage__sec" data-edit-region="facilities">
          <h2 className="ppage__h2">The facilities</h2>
          {flavor('facilities')}
          {ed && tab !== 'home' ? (
            <div className="ppage__story">
              <EArea
                value={page.facilities?.trim() || facilities}
                placeholder="Describe the grounds…"
                save={(v) => ed.update((p) => ({ ...p, facilities: v || undefined }))}
              />
            </div>
          ) : (
          <div className="ppage__story">
            {(summarized('facilities')
              ? []
              : teasing('facilities')
                ? facilities.split(/\n{2,}/).slice(0, 1)
                : facilities.split(/\n{2,}/)).map((para, i) => <p key={i}>{para}</p>)}
            {tab === 'home' && (secLead('facilities') || (hasTab('facilities') && facilities.split(/\n{2,}/).length > 1)) && (
              <SecDoor id="facilities">See the grounds</SecDoor>
            )}
          </div>
          )}
        </section>
      )}

      {/* 4 · Practical */}
      {hasContact && show('contact') && (
        <section className="ppage__sec" data-edit-region="contact">
          <h2 className="ppage__h2">Contact &amp; hours</h2>
          {/* Builder: the REAL fields, in place (founder 2026-09-07: "Contact
              and Hours should be editable text, too" — and editable in
              MULTIPLE places: this and the Page-settings drawer write the
              same draft, so they can never disagree). */}
          {ed?.contact ? (
            <ContactFields
              value={ed.contact.value}
              onChange={ed.contact.onChange}
              lead="These publish with the page — fill in what the open web should see."
            />
          ) : (
            <ContactList contact={contact} />
          )}
          {bizLocations.length > 0 && (
            <div className="contactl">
              {bizLocations.map((b, i) => (
                <p className="contactl__row" key={`${b.location}-${i}`}>
                  <span className="contactl__label">{b.label || 'Find us'}</span>
                  <a href={`https://maps.google.com/?q=${encodeURIComponent(b.location)}`}
                    target="_blank" rel="noopener">{b.location}</a>
                </p>
              ))}
            </div>
          )}
          {ed ? (
            ([['bring', 'What to bring'], ['parking', 'Parking'], ['access', 'Accessibility']] as const).map(([k, label]) => (
              <div className="ppage__note" key={k}>
                <strong>{label}</strong>
                <EText className="ppage__note-etext" value={page.practical?.[k] ?? ''}
                  placeholder={`Add a ${label.toLowerCase()} note…`}
                  save={(v) => ed.update((p) => ({
                    ...p, practical: { ...p.practical, [k]: v || undefined },
                  }))} />
              </div>
            ))
          ) : (
            <>
              {page.practical?.bring && <p className="ppage__note"><strong>What to bring</strong> {page.practical.bring}</p>}
              {page.practical?.parking && <p className="ppage__note"><strong>Parking</strong> {page.practical.parking}</p>}
              {page.practical?.access && <p className="ppage__note"><strong>Accessibility</strong> {page.practical.access}</p>}
            </>
          )}
        </section>
      )}

      {/* 4b · The people — a SECTION with its own tab now (founder
          2026-09-08: "it feels like a common tab for most websites to
          showcase their team"). Words written into the OLD template People
          tab (lead/body, before it was built-in) still render above the
          grid — the facilities migration rule. */}
      {(page.team?.length ?? 0) > 0 && show('team') && (
        <section className="ppage__sec" data-edit-region="team">
          <h2 className="ppage__h2">The people</h2>
          {(() => {
            const legacy = (page.tabs ?? []).find((t) => t.id === 'team');
            return (
              <>
                {legacy?.lead && <p className="ppage__lead">{legacy.lead}</p>}
                {legacy?.body && legacy.body.split(/\n{2,}/).filter(Boolean).map((para, i) => (
                  <p className="ppage__para" key={i}>{para}</p>
                ))}
              </>
            );
          })()}
          {ed && (
            <input ref={teamFileRef} type="file" accept="image/*,.heic,.heif" hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                const i = teamPickFor.current;
                e.target.value = '';
                if (!f || i < 0) return;
                setTeamBusy(true);
                try {
                  const url = await ed.uploadImage(f);
                  if (url) ed.update((p) => {
                    const team = [...(p.team ?? [])];
                    if (team[i]) team[i] = { ...team[i], photo: url };
                    return { ...p, team };
                  });
                } finally { setTeamBusy(false); teamPickFor.current = -1; }
              }} />
          )}
          <div className="ppage__team">
            {page.team!.map((t, i) => {
              // One patch door for a person's fields — both the drawer's
              // People editor and these write the same draft.
              const patch = (chg: Partial<NonNullable<PageMeta['team']>[number]>) =>
                ed?.update((p) => {
                  const team = [...(p.team ?? [])];
                  if (team[i]) team[i] = { ...team[i], ...chg };
                  return { ...p, team };
                });
              return (
                <div className="ppage__person" key={ed ? i : t.name}>
                  {t.photo ? (
                    ed ? (
                      <span className="ppage__imgwrap ppage__imgwrap--block">
                        <img className="ppage__person-photo" src={t.photo} alt="" loading="lazy"
                          title="Change this photo"
                          onClick={() => { teamPickFor.current = i; teamFileRef.current?.click(); }} />
                        <button type="button" className="ppage__imgx" title="Remove the photo"
                          onClick={() => patch({ photo: undefined })}>×</button>
                      </span>
                    ) : (
                      <img className="ppage__person-photo" src={t.photo} alt="" loading="lazy"
                        onClick={() => setLightbox(t.photo!)} />
                    )
                  ) : ed ? (
                    <button type="button" className="ppage__person-addphoto" disabled={teamBusy}
                      onClick={() => { teamPickFor.current = i; teamFileRef.current?.click(); }}>
                      {teamBusy && teamPickFor.current === i ? 'Uploading…' : '+ Add their photo'}
                    </button>
                  ) : null}
                  {ed ? (
                    <>
                      <EText className="ppage__person-name" value={t.name} placeholder="Their name"
                        save={(v) => patch({ name: v })} />
                      <EText className="ppage__person-role" value={t.role ?? ''} placeholder="Their role"
                        save={(v) => patch({ role: v || undefined })} />
                      <EText className="ppage__person-note" value={t.note ?? ''} placeholder="A line about them…"
                        save={(v) => patch({ note: v || undefined })} />
                    </>
                  ) : (
                    <>
                      <p className="ppage__person-name">{t.name}</p>
                      {t.role && <p className="ppage__person-role">{t.role}</p>}
                      {t.note && <p className="ppage__person-note">{t.note}</p>}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5 · Presence — events, posts (passed in by the host page) */}
      {props.children}

      {/* Closer look — tap anywhere (or Esc) to close */}
      {lightbox && (
        <button
          className="ppage__lightbox" type="button" autoFocus
          onClick={() => setLightbox(null)}
          onKeyDown={(e) => { if (e.key === 'Escape') setLightbox(null); }}
          aria-label="Close image"
        >
          <img className="ppage__lightbox-img" src={lightbox} alt="" />
        </button>
      )}

      {/* 6 · Join — every visit is a soft invitation. Some owners prefer to
          extend it themselves; their pages carry one quiet line instead.
          Skipped entirely for a signed-in viewer — their real join/trust
          controls already rendered above, in `children`. */}
      {props.signedIn ? null : (page.join === 'quiet' || page.join === 'none') && siteHead ? null
        /* ONE INVITATION PER SITE (founder 2026-11-08, circling the join card
           above the green footer: "we need to consolidate these messages and
           have the click thru go to the intro"): on the website look the
           footer IS the invitation — a person's site drops the separate
           "This page lives on Lichen" card. A space keeps its knock form,
           which does a different job (it reaches the stewards). */
        : siteHead && !props.knockSpace ? null : page.join === 'quiet' || page.join === 'none' ? (
        /* THE FLOOR (founder 2026-08-28): every public page carries the
           credit and the invitation, at whatever volume the owner chose.
           Turning the doors off turns them down to this line — it does not
           turn them off. The louder levels below already say both things in
           their own card, so this renders only when that card doesn't, and
           never to a signed-in member (they're already in). */
        <p className="ppage__join-quiet" data-edit-region="join">
          Powered by <button className="ppage__join-quiet-link" onClick={() => go('/about')}>Lichen</button>
          {' '}· Want to join our community?{' '}
          {/* THE KNOCK CARRIES THE PAGE IT CAME FROM (founder 2026-08-29).
              The loud join card knocks at the SPACE's door — its stewards
              see it, and the note says where it came from. Turning the page
              down to 'quiet' or 'none' used to drop that: the floor line
              went to the generic /signup, so an introduction from Countryman
              Stables arrived looking like a walk-in off the street. Volume
              was never supposed to change who is knocking. */}
          <button
            className="ppage__join-quiet-link"
            onClick={() => go(props.knockSpace ? `/signup?from=${props.knockSpace.id}` : '/signup')}
          >
            Request an invite
          </button>
        </p>
      ) : props.knockSpace ? (
        /* A space's page is a GATEWAY (founder 2026-08-17): the ask is to
           join THIS group, and joining the group means joining Lichen — the
           person will be a member of the whole platform, not a user of one
           group's software, so they get told what they'd be joining. The
           knock carries the space; its stewards can send the invitation. */
        <section className="ppage__join" data-edit-region="join">
          <p className="ppage__join-lead">Request to join <strong>{name}</strong></p>
          <p className="ppage__join-sub">
            {name} lives on <strong>Lichen</strong> — a member owned and operated network for health care, community and commerce, coordinated via a reciprocal economy, where trust is a path through real relationships,
            not a star rating. Joining this {props.knockSpace.kindLabel.toLowerCase()} means becoming
            a Lichen member (free while Lichen is in alpha), so it&rsquo;s worth a look at
            what you&rsquo;d be part of. Introduce yourself below and {name}&rsquo;s stewards
            write back.
          </p>
          <KnockForm spaceId={props.knockSpace.id} spaceName={name} />
          <div className="ppage__join-acts">
            <button className="btn" onClick={() => go('/about')}>What is Lichen?</button>
          </div>
          <p className="ppage__join-member">
            Already a member?{' '}
            <button className="ppage__join-quiet-link" onClick={() => go('/login')}>Sign in</button>
          </p>
        </section>
      ) : (
        <section className="ppage__join" data-edit-region="join">
          <p className="ppage__join-lead">This page lives on <strong>Lichen</strong>.</p>
          <p className="ppage__join-sub">
            A member owned and operated network for health care, community and commerce, coordinated via a reciprocal economy — where trust is
            a path through real relationships, not a star rating. You don&rsquo;t need an account
            to book time with {name} or to come to an event you&rsquo;ve been invited to.
            Recommending, messaging and joining the wider network are for members &mdash; Lichen
            grows by invitation; introduce yourself and a real person writes back.
          </p>
          <div className="ppage__join-acts">
            <button className="btn btn-primary" onClick={() => go('/signup')}>Request an invitation</button>
            <button className="btn" onClick={() => go('/about')}>What is Lichen?</button>
          </div>
          <p className="ppage__join-member">
            Already a member?{' '}
            <button className="ppage__join-quiet-link" onClick={() => go('/login')}>Sign in</button>
          </p>
        </section>
      )}

      {/* POWERED BY LICHEN (founder 2026-11-06: "at the bottom we can have
          a powered by lichen, like a powered by squarespace or wix CTA").
          The website's foot: the owner's name and doors, then Lichen's
          credit with a way to make one's own — the floor line's job, at a
          website's volume. Never in the builder. */}
      {siteHead && (
        <footer className="ppage__sitefoot">
          <div className="ppage__sitefoot-in">
            <div className="ppage__sitefoot-who">
              <p className="ppage__sitefoot-name">{name}</p>
              {navItems.length > 0 && (
                <nav className="ppage__sitefoot-nav">
                  {navItems.filter((n) => n.id !== 'feed').map((n) => (
                    <button type="button" key={n.id} onClick={() => { chooseTab(n.id); window.scrollTo({ top: 0 }); document.getElementById('root')?.scrollTo({ top: 0 }); }}>
                      {n.label}
                    </button>
                  ))}
                </nav>
              )}
            </div>
            <div className="ppage__poweredby">
              <a className="ppage__poweredby-mark" href={appUrl('/welcome')} target="_blank" rel="noopener">
                <LichenMark size={22} /> <span>Powered by <strong>Lichen</strong></span>
              </a>
              <p className="ppage__poweredby-line">A member owned and operated network for health care, community and commerce, coordinated via a reciprocal economy.</p>
              {/* The click-through is the INTRO (founder 2026-11-08: "you
                  read thru it and then ask to join") — the welcome flight,
                  whose last cards end at the request form, carrying the
                  space the visitor came from. */}
              <button type="button" className="ppage__poweredby-cta"
                onClick={() => go(props.knockSpace ? `/intro?from=${props.knockSpace.id}` : '/intro')}>
                Make your own site on Lichen &rsaquo;
              </button>
              <p className="ppage__poweredby-member">
                Already a member?{' '}
                <button type="button" onClick={() => go('/login')}>Sign in</button>
              </p>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
