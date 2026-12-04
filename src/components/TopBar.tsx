import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon, IconName } from './Icon';
import { askGuestGate } from './GuestGate';
import { LichenMark } from './LichenMark';
import { MyceliumMark } from './MyceliumMark';
import { useNotifications } from '../notifications/NotificationsProvider';
import { useActing } from '../acting/ActingProvider';
import { SPACE_KIND_ICON } from '../lib/spaceKindIcon';
import { loadStewardOf, type StewardFace } from '../lib/stewardshipApi';
import type { SpaceKind } from '../lib/spacesApi';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { colorFor, monogramFor } from '../lib/chatApi';
import { myPresence, setAlwaysPresent } from '../lib/presenceApi';
import { listMyAdminDeskCounts } from '../lib/spacesApi';
import PresencePrompt from './PresencePrompt';
import { clearPromptCache } from '../lib/promptsApi';
import { AvatarEditBadge } from './AvatarEditBadge';
import Avatar from './Avatar';
import { useTopIdentity, useTopPhotoEdit } from '../lib/topIdentity';
import { scopeForPath } from '../lib/sections';
import { useVanityScope } from '../lib/vanityScope';
import { markFamily } from '../lib/navFamily';
import { useTopBack, setTopBarMounted } from '../lib/topBack';
import NotificationPanel from '../notifications/NotificationPanel';
import './TopBar.css';

interface TopBarProps {
  onMenu?: () => void;
}

/** Section identity: when on these route prefixes, show a section-specific
 *  logo instead of the Lichen wordmark. Order matters — first match wins,
 *  so more specific prefixes go first. */
interface SectionLogo {
  prefix: string;
  label: string;
  /** Either an icon name (rendered inside the standard black-filled circle)
   *  or `custom` (rendered directly — for branded marks like Mycelium). */
  icon?: IconName;
  custom?: boolean;
}

const SECTION_LOGOS: SectionLogo[] = [
  // A brain conversation wears the brain alone, big (founder 2026-12-02).
  { prefix: '/assistant',   label: 'AI Partner',      icon: 'brain'         },
  { prefix: '/market',      label: 'Marketplace', icon: 'store'         },
  { prefix: '/mycelium',    label: 'My-celium',   custom: true          },
  { prefix: '/communities', label: 'Communities', icon: 'user-multiple' },
  { prefix: '/community',   label: 'Communities', icon: 'user-multiple' },
  { prefix: '/groups',      label: 'Groups',      icon: 'groups'        },
  { prefix: '/organizations', label: 'Organizations', icon: 'building'  },
  { prefix: '/concierge',   label: 'Concierge',   icon: 'concierge'     },
  { prefix: '/chat',        label: 'Inbox',       icon: 'inbox'         },
  { prefix: '/mail',        label: 'Mail',        icon: 'mail'          },
  { prefix: '/calendar',    label: 'Calendar',    icon: 'calendar'      },
  { prefix: '/courses',     label: 'Courses',     icon: 'graduation-cap' },
  { prefix: '/drive',       label: 'Drive',       icon: 'drive'         },
  { prefix: '/contacts',    label: 'Contacts',    icon: 'contacts'      },
  { prefix: '/saved',       label: 'Drive',       icon: 'drive'         },
  { prefix: '/maps',        label: 'Maps',        icon: 'globe'         },
  { prefix: '/events',      label: 'Events',      icon: 'rsvp'          },
  { prefix: '/profile',     label: 'Profile',     icon: 'profile'       },
  { prefix: '/currentcy',   label: 'Exchange',    icon: 'currentcy'     },
  { prefix: '/work',        label: 'Work',        icon: 'briefcase'     },
  { prefix: '/events',      label: 'Events',      icon: 'sparkle'       },
  { prefix: '/library',     label: 'Library',     icon: 'book'          },
  { prefix: '/art',         label: 'Art',         icon: 'palette'       },
  { prefix: '/food',        label: 'Food',        icon: 'fork-spoon'    },
  { prefix: '/places',      label: 'Places',      icon: 'location'      },
  { prefix: '/travel',      label: 'Travel',      icon: 'plane'         },
  { prefix: '/donate',      label: 'Give',        icon: 'heart-line'    },
];

// (Concierge's settings gear removed 2026-07-17 — it only opened /profile,
// which the avatar chip already does everywhere.)

const SPACE_KINDS = ['organization', 'community', 'group', 'place'];

export default function TopBar({
  onMenu,
}: TopBarProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // A non-section page's registered back (PageHead's broadcast) — and the
  // standing flag that tells PageHead the arrow renders up here, not in-body.
  const pageBack = useTopBack();
  useEffect(() => { setTopBarMounted(true); return () => setTopBarMounted(false); }, []);
  // Off-prefix screens dress as their FAMILY (founder 2026-10-21: a room's
  // drive and /organize wear the DRIVE mark + back arrow — the prefix scan
  // would dress them as Chat / nothing). One map, src/lib/navFamily.ts.
  const fam = markFamily(pathname);
  const section = fam
    ? SECTION_LOGOS.find((s) => s.prefix === fam)
    : SECTION_LOGOS.find((s) => (pathname === s.prefix || pathname.startsWith(s.prefix + "/") || pathname.startsWith(s.prefix + "?")));

  // WHOSE SECTION IS THIS (founder 2026-08-11): a scoped section — Countryman
  // Stables' Marketplace, Melanie's Library — wears its owner's mark over the
  // section's own, so you can see whose shelf you're standing at rather than
  // having to read the title. Design solve, preferred over renaming the page.
  const [topParams] = useSearchParams();
  // A vanity handle (/market/galyn) scopes the section without a query —
  // the route publishes whose section it is (lib/vanityScope).
  const vScope = useVanityScope();
  const scopeSpace = topParams.get('space') ?? (vScope?.key === 'space' ? vScope.id : null);
  const scopeMember = topParams.get('member') ?? (vScope?.key === 'member' ? vScope.id : null);
  const [scopeMark, setScopeMark] = useState<{ id: string; name: string; url: string | null } | null>(null);
  useEffect(() => {
    const id = scopeSpace || scopeMember;
    if (!id || !section) { setScopeMark(null); return; }
    let live = true;
    void (async () => {
      const { data } = scopeSpace
        ? await supabase.from('spaces').select('id, name, avatar_url').eq('id', scopeSpace).maybeSingle()
        : await supabase.from('profiles').select('id, full_name, avatar_url').eq('id', scopeMember!).maybeSingle();
      if (!live) return;
      const r = data as { id: string; name?: string; full_name?: string; avatar_url: string | null } | null;
      setScopeMark(r ? { id: r.id, name: r.name ?? r.full_name ?? '', url: r.avatar_url } : null);
    })();
    return () => { live = false; };
  }, [scopeSpace, scopeMember, section]);

  // YOUR WEB IS A SCOPE TOO (founder 2026-08-15): `?web=1` filters a section
  // to your own mycelium, so it wears the mycelium mark exactly the way
  // Melanie's Marketplace wears her logo — same badge, same meaning.
  const scopeWeb = topParams.get('web') === '1' && !!section;

  const scopeBadge = scopeMark ? (
    <span className="top-bar__scope-badge" title={scopeMark.name}>
      <Avatar id={scopeMark.id} name={scopeMark.name} url={scopeMark.url ?? undefined} size={26} />
    </span>
  ) : scopeWeb ? (
    <span className="top-bar__scope-badge top-bar__scope-badge--web" title="Your My-celium">
      <MyceliumMark size={26} label="" />
    </span>
  ) : null;

  const { unreadForScope, totalUnread } = useNotifications();
  const { actor, setActor, options, beings, self, ready: actingReady } = useActing();
  const { user, reconnecting } = useAuth();
  const selfId = user?.id ?? 'me';
  const [isMinor, setIsMinor] = useState(false);
  useEffect(() => {
    if (!user) { setIsMinor(false); return; }
    let live = true;
    void supabase.from('guardians').select('minor_id').eq('minor_id', user.id).limit(1)
      .then(({ data }) => { if (live) setIsMinor(!!data && data.length > 0); });
    return () => { live = false; };
  }, [user]);
  // A young person's own screens name their guardian under their face
  // (founder 2026-12-02: "Ruby's screenshot will need Maria… linked below
  // Ruby's profile picture, just like it's below Tango's").
  const [myGuardian, setMyGuardian] = useState<StewardFace | null>(null);
  useEffect(() => {
    if (!user || !isMinor) { setMyGuardian(null); return; }
    let live = true;
    void loadStewardOf(user.id).then((g) => { if (live) setMyGuardian(g); }).catch(() => {});
    return () => { live = false; };
  }, [user, isMinor]);
  const PERSONAL = ['/assistant', '/concierge', '/chat', '/mail', '/calendar', '/drive', '/contacts', '/saved', '/currentcy'];
  const actorSpace = actor.type !== 'self' ? (actor as { id: string; name: string; avatarUrl?: string | null }) : null;
  // WHAT KIND THE FACE IS (founder 2026-12-02: "Crystal's profile… needs to
  // show individual in the lower right… the Huachuma Foundation needs
  // organization… Eagle Cohort needs group"): in a personal section the circle
  // is whoever you are, and under the titled header it wears that kind.
  const whoseKind: IconName | null = actor.type === 'space' ? SPACE_KIND_ICON[(actor as { kind: SpaceKind }).kind]
    : actor.type === 'being' ? 'steward' : isMinor ? 'guardian' : 'member-heart';
  const whose: { kind: 'person' | 'lichen' | 'web'; id: string; name: string; url: string | null } =
    scopeMark ? { kind: 'person', id: scopeMark.id, name: scopeMark.name, url: scopeMark.url }
    : scopeWeb ? { kind: 'web', id: 'web', name: 'Your My-celium', url: null }
    : section && PERSONAL.includes(section.prefix)
      ? (actorSpace
        ? { kind: 'person', id: actorSpace.id, name: actorSpace.name, url: actorSpace.avatarUrl ?? null }
        : { kind: 'person', id: selfId, name: self.name || 'You', url: self.avatarUrl })
    : { kind: 'lichen', id: 'lichen', name: 'Lichen', url: null };
  const scope = scopeForPath(pathname);
  const notificationCount = unreadForScope(scope);

  // The acting space's desk count for the hat-following bell (below) —
  // the same actionable-only counter its backstage badge uses.
  const [deskCount, setDeskCount] = useState(0);
  useEffect(() => {
    if (actor.type !== 'space' || !user) { setDeskCount(0); return; }
    let live = true;
    void listMyAdminDeskCounts(user.id)
      .then((d) => { if (live && actor.type === 'space') setDeskCount(d.counts[actor.id] ?? 0); })
      .catch(() => { /* lighter bell */ });
    return () => { live = false; };
  }, [actor, user]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  // The candle — a persistent "I'm present, open to connecting" toggle you can
  // light/snuff from anywhere. No fade: it stays until you unclick it.
  const [candleOn, setCandleOn] = useState<boolean | null>(null);
  // The bubble anchors to the real button, so it has to be an element in
  // state — a plain ref wouldn't re-render the prompt when it mounts.
  const [candleEl, setCandleEl] = useState<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!user) { setCandleOn(null); return; }
    let live = true;
    void myPresence(user.id).then((p) => { if (live) setCandleOn(p ? p.alwaysPresent : null); });
    return () => { live = false; };
  }, [user]);
  const toggleCandle = () => {
    if (!user || candleOn === null) return;
    const next = !candleOn;
    setCandleOn(next);
    void setAlwaysPresent(user.id, next).catch(() => setCandleOn(!next));
  };

  async function signOut() {
    setSwitchOpen(false);
    clearPromptCache();   // the next member reads their own history, not yours
    await supabase.auth.signOut({ scope: 'local' });
    navigate('/login', { replace: true });
  }

  /** Pick an identity: act as it and land on HOME (founder 2026-11-08,
   *  superseding 2026-08-10's stay-where-you-were: "it shouldn't assume to
   *  know where I want to go on the platform when i switch profiles").
   *  Home follows the hat, so the new identity starts from its own feed. */
  function pickIdentity(target: 'self' | (typeof options)[number] | (typeof beings)[number]) {
    if (target === 'self') {
      setActor({ type: 'self' });
    } else if ('kind' in target && !SPACE_KINDS.includes(target.kind)) {
      setActor({ type: 'being', id: target.id, name: target.name, kind: target.kind });
    } else {
      setActor({ type: 'space', ...(target as (typeof options)[number]) });
    }
    setSwitchOpen(false);
    navigate('/home');
  }

  const ident = useTopIdentity();
  const photoEdit = useTopPhotoEdit();
  const shownSteward: StewardFace | null = ident ? (ident.steward ?? null)
    : (whose.kind === 'person' && !scopeMark && actor.type === 'self' ? myGuardian : null);
  // THE KIND LINE (founder 2026-12-02, retiring the tiny kind badge on the
  // picture: "the Station 12 logo. And below it directly, it would say
  // community in all caps with the logo without a background. And then below
  // it… your AI partner"). Picture → KIND (glyph + small caps) → title.
  const KIND_WORD: Record<string, string> = {
    'user-multiple': 'Community', groups: 'Group', building: 'Organization', location: 'Place',
    'member-heart': 'Member', steward: 'Stewarded member', guardian: 'Stewarded member', concierge: 'Member',
  };
  const kindIcon: IconName | null = ident
    ? (ident.badge ? (ident.badge === 'concierge' ? 'member-heart' : ident.badge as IconName) : null)
    : (section && whose.kind === 'person' && !scopeMark ? whoseKind : null);
  const kindTag = kindIcon && KIND_WORD[kindIcon] ? { icon: kindIcon, word: KIND_WORD[kindIcon] } : null;
  // Identity pages (own/member/space profile) skip the logo slot entirely —
  // the page's own big avatar IS the identity, so a small duplicate circle
  // up here only wasted a gap between it and the real content (founder
  // 2026-08-03, extending the earlier /profile-only rule to every profile
  // kind). The bar itself shrinks to match, so the page content actually
  // moves up instead of leaving that space empty.
  // Every top bar is one height now (founder 2026-12-01: "the top bar should
  // always have the same length") — an entity's page freezes ITS photo here.
  // The edge appears only once something has slid under it (founder
  // 2026-12-01: "if the person hasn't yet scrolled up, it doesn't show").
  // ⚠ The app's scroller is #root, not window.
  // The calendar grid is the exception (founder 2026-12-04): scrolling there
  // moves the calendar itself, nothing slides under the bar, so no edge.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const root = document.getElementById('root');
    const onGrid = pathname === '/calendar' || pathname === '/calendar/';
    const read = () => setScrolled(!onGrid && ((root?.scrollTop ?? 0) || window.scrollY) > 2);
    read();
    root?.addEventListener('scroll', read, { passive: true });
    window.addEventListener('scroll', read, { passive: true });
    return () => { root?.removeEventListener('scroll', read); window.removeEventListener('scroll', read); };
  }, [pathname]);
  const compact = section?.prefix === '/profile' || (!!ident && !user);

  // THE SECTION NAMES ITSELF UNDER THE MARK (founder 2026-12-02, after the
  // Concierge trial: "push live everywhere that the section of the platform
  // you're on is below the profile picture and it stays there"). Phones only
  // (TopBar.css). A page heading that merely repeats the section's name
  // ("Your Drive", "Inbox") steps aside so the title never shows twice; a
  // more specific heading ("My Events", "Book time with Galyn") stays.
  // An ENTITY's page (a space, a person — ident set) names that entity under
  // its frozen photo the same way (founder 2026-12-02: "Pine Valley Grange …
  // is farther below it than Concierge is below my profile. So move it up").
  // Home names itself the same way: the bigger Lichen mark, "Lichen" written
  // under it like any section (founder 2026-12-02).
  const homeTitled = !!user && !ident && !section;
  const titled = homeTitled || (!!user && (!!ident || (!!section && section.prefix !== '/profile')));
  const titleText = homeTitled ? 'Lichen' : ident ? ident.name
    : section?.prefix === '/assistant' ? 'Your AI Partner' : section?.label ?? '';
  useEffect(() => {
    if (!titled) return;
    const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9-]+/g, ' ').trim()
      .replace(/^(your|lichen|the)\s+/, '');
    const want = new Set([norm(titleText), norm(section?.label ?? titleText)]);
      if (section?.prefix === '/assistant') { want.add('brain'); want.add('ai partner'); }
    const mark = () => {
      document.querySelectorAll<HTMLElement>('.scroll-view h1').forEach((h) => {
        if (h.closest('.top-bar')) return;
        h.classList.toggle('is-topbar-dup', want.has(norm(h.textContent || '')));
      });
    };
    mark();
    const main = document.querySelector('.scroll-view');
    const mo = main ? new MutationObserver(mark) : null;
    if (main && mo) mo.observe(main, { childList: true, subtree: true, characterData: true });
    return () => { mo?.disconnect(); document.querySelectorAll('.is-topbar-dup').forEach((h) => h.classList.remove('is-topbar-dup')); };
  }, [titled, titleText, pathname, section?.label]);
  const underWord: string | null = !user || compact ? null
    : ident ? (kindTag?.word ?? null)
    : section && section.prefix !== '/profile'
      ? (section.prefix === '/assistant' ? 'AI Partner' : section.label ?? null)
      : null;
  return (
    <header className={'top-bar' + (compact ? ' top-bar--compact' : '') + (scrolled ? ' is-scrolled' : '') + (titled ? ' top-bar--titled' : '') + (titled && shownSteward ? ' top-bar--steward' : '') + (titled && kindTag ? ' top-bar--kinded' : '') + (titled && ident ? ' top-bar--entity' : '') + (underWord ? ' top-bar--worded' : '')}>
      <div className="top-bar__left">
        {/* No badge on the hamburger (founder 2026-09-13: notifications live
            in the BELL alone on mobile; the desktop left nav carries its own).
            The 2026-08-24 ☰ badge also made this aria-label dynamic, which
            broke the desktop CSS that hides the hamburger by matching
            aria-label="Open menu" — the class below is the stable hook. */}
        <button
          className="top-bar__icon top-bar__hamburger"
          onClick={user ? onMenu : askGuestGate}
          aria-label="Open menu" data-tip="Menu"
        >
          <Icon name="menu" size={20} />
        </button>
        {/* Back beside the hamburger (founder 2026-07-25 for section screens;
            founder 2026-10-21 for EVERY screen that has a back: "didn't we
            decide to have it next to the hamburger menu overall as a rule for
            the entire platform?") — a page-registered back (PageHead's
            broadcast, named destinations kept) wins over the generic walk. */}
        {(pageBack || (section && section.prefix !== '/profile')) && (
          <button
            className="top-bar__icon"
            onClick={() => {
              if (pageBack) { pageBack(); return; }
              // A client's board backs out to the PROVIDER LIST, one tap
              // (founder 2026-09-27: "I can toggle between the tabs on her
              // profile, so I don't need the back button to remember
              // everything I've already done… and walk me back thru") —
              // never a history walk through every tab visited there.
              if (pathname.startsWith('/concierge/client/')) {
                navigate('/caregiver');
                return;
              }
              // A REAL back button (founder 2026-08-15: opening Maps from
              // Melanie's page and pressing back dumped you on Home). React
              // Router stamps an index on each in-app entry — anything above
              // zero means there's a Lichen page behind us to return to.
              const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
              if (idx > 0) navigate(-1); else navigate('/home');
            }}
            aria-label="Back" data-tip="Back"
          >
            <Icon name="arrow-left" size={18} />
          </button>
        )}
      </div>

      <div className="top-bar__logo">
        {ident ? (
          user ? (
            <div className="top-bar__section-mark top-bar__whose" role={photoEdit ? 'group' : 'img'} aria-label={ident.name} title={ident.name}>
              <Avatar id={ident.id} name={ident.name} url={ident.avatarUrl ?? undefined} size={66} />
              {photoEdit && (
                <span className="top-bar__photoedit">
                  <AvatarEditBadge {...photoEdit} />
                </span>
              )}
              {/* Whose page, and what kind (founder 2026-12-01): the frozen photo
                  wears its kind — a community's two people, a member's
                  person-with-heart — the way Concierge wears its heart. */}
              {ident.badge && (
                <span className="top-bar__section-badge top-bar__section-badge--kind" aria-hidden>
                  <Icon name={ident.badge as IconName} size={15} />
                </span>
              )}
            </div>
          ) : null
        ) : section ? (
          section.prefix === '/profile' ? (
            /* No section mark on Profile — the page's own photo IS the identity;
               a duplicate circle above it just pushed content down. */
            null
          ) : section.custom && section.prefix === '/mycelium' ? (
            <div
              className="top-bar__section-mark top-bar__section-mark--custom"
              role="img"
              aria-label={section.label}
              title={section.label}
            >
              <MyceliumMark size={68} />
            </div>
          ) : (
            /* WHOSE SPACE, THEN WHICH SECTION (founder 2026-12-01, circling
               Concierge's heart: "the profile picture of the individual with
               the little concierge icon on top of it… the Lichen logo for all
               of Lichen, or the Mycelium logo for all of Mycelium. And then the
               marketplace icon on the lower right"). The big circle is whose
               space you're in — your face (or the hat you wear) in a personal
               section, a scope's owner when filtered, My-celium for ?web=1,
               Lichen for the shared sections — and the section rides as the
               small badge. The page's big title still names the section. */
            <div
              className={'top-bar__section-mark top-bar__whose' + (whose.kind === 'lichen' ? ' top-bar__whose--lichen' : whose.kind === 'web' ? ' top-bar__whose--web' : '')}
              role="img"
              aria-label={`${whose.name} — ${section.label}`}
              title={`${whose.name} — ${section.label}`}
            >
              {whose.kind === 'lichen' ? <LichenMark size={46} />
                : whose.kind === 'web' ? <MyceliumMark size={66} label="" />
                : <Avatar id={whose.id} name={whose.name} url={whose.url ?? undefined} size={66} />}
              <span className={'top-bar__section-badge' + (section.icon === 'brain' ? ' top-bar__section-badge--brain' : '')} aria-hidden>
                <Icon name={section.icon!} size={15} />
              </span>
              {whose.kind === 'person' && !scopeMark && whoseKind && (
                <span className="top-bar__section-badge top-bar__section-badge--kind top-bar__kind-titled" aria-hidden>
                  <Icon name={whoseKind} size={15} />
                </span>
              )}
            </div>
          )
        ) : (
          <div className="top-bar__home-logo"><LichenMark size={56} /><span className="top-bar__wordmark">Lichen</span></div>
        )}
        {/* THE TITLE RIDES THE FROZEN HEADER — a TRIAL on Concierge only
            (founder 2026-12-02: "as you're scrolling, it says concierge below…
            let me see how I feel about it"). Phones only; the page's own
            heading steps aside while it's here (TopBar.css). */}
        {/* WORDS, NOT BADGES (founder 2026-12-03, matching the /about mocks:
            "underneath your profile picture … it says inbox, so you don't
            need to do the icon… It just says below their profile, member,
            group, organization"). Phones: the kind word, then the title.
            Desktop (no title there): one word under the picture — the
            section, or for an entity's page its kind. */}
        {titled && kindTag && <span className="top-bar__kindline"><Icon name={kindTag.icon as IconName} size={13} />{kindTag.word}</span>}
        {underWord && <span className="top-bar__underword">{ident && kindTag && <Icon name={kindTag.icon as IconName} size={12} />}{underWord}</span>}
        {titled && <span className="top-bar__title">{titleText}</span>}
        {titled && shownSteward && (
          <Link className="top-bar__steward" to={shownSteward.to} aria-label={`${shownSteward.kind === 'guardian' ? 'Guardian' : 'Stewarded by'} ${shownSteward.name}`}>
            <Avatar id={shownSteward.id} name={shownSteward.name} url={shownSteward.avatarUrl ?? undefined} size={22} />
            <span className="top-bar__steward-n">{shownSteward.name}</span>
          </Link>
        )}
      </div>

      <div className="top-bar__right">
        <div className="top-bar__switch-wrap">
        <button
          className={'top-bar__acting' + (actor.type !== 'self' ? ' is-entity' : '') + (!user ? ' top-bar__acting--out' : '')}
          onClick={() => (user ? setSwitchOpen((o) => !o)
            : reconnecting ? undefined
            : navigate(`/login?next=${encodeURIComponent(window.location.pathname)}`))}
          title={!user ? 'Sign in' : actor.type !== 'self' ? `Acting as ${actor.name} — tap to switch` : 'Acting as yourself — tap to switch'}
          aria-label={!user ? 'Sign in' : actor.type !== 'self' ? `Acting as ${actor.name}. Open profile switcher.` : 'Acting as yourself. Open profile switcher.'}
        >
          {!user && reconnecting ? (
            /* Your session is on disk but momentarily unreachable — you are
               NOT signed out, and saying so would send you to re-enter a
               password you never needed (2026-08-14 root-cause fix). */
            <span className="top-bar__signin top-bar__signin--wait">Reconnecting…</span>
          ) : !user ? (
            /* Signed out is a STATE, not a broken avatar (founder 2026-08-13:
               "side nav disappeared" was a lost session presenting as a "?"
               circle). Say the one thing that fixes everything. */
            <span className="top-bar__signin">Sign in</span>
          ) : !actingReady ? (
            /* A saved hat is still restoring — a blank circle beats flashing
               the wrong face for a beat (founder 2026-08-22). */
            <span className="top-bar__acting-avatar" aria-hidden="true" />
          ) : actor.type !== 'self' ? (
            /* The hat you're wearing shows its REAL face (founder 2026-08-22:
               a bare monogram made acting-as too easy to misread) — Avatar
               falls back to the monogram when the entity has no photo. */
            <Avatar id={actor.id} name={actor.name} url={actor.avatarUrl} size={36} />
          ) : (
            <Avatar id={selfId} name={self.name} url={self.avatarUrl} size={36} />
          )}
          {/* A YOUNG PERSON'S ACCOUNT says so (founder 2026-12-01: "some form of
              indication that it's a minor account") — a small held-by-a-
              guardian badge on their own chip. */}
          {isMinor && actor.type === 'self' && (
            <span className="top-bar__minor" title="A young person's account — a guardian holds it" aria-label="A young person's account, held by a guardian">
              <Icon name="member-heart" size={11} />
            </span>
          )}
        </button>
        {switchOpen && (
          <>
            <div className="top-bar__switch-scrim" onClick={() => setSwitchOpen(false)} />
            <div className="top-bar__switch" role="menu" aria-label="Switch profile">
              <button
                className={'top-bar__switch-row' + (actor.type === 'self' ? ' is-on' : '')}
                onClick={() => pickIdentity('self')}
                role="menuitem"
              >
                <Avatar id={selfId} name={self.name} url={self.avatarUrl} size={30} />
                <span className="top-bar__switch-name">{self.name || 'You'}</span>
                <span className="top-bar__switch-kind">You</span>
              </button>
              {options.map((o) => (
                <button
                  key={o.id}
                  className={'top-bar__switch-row' + (actor.type === 'space' && actor.id === o.id ? ' is-on' : '')}
                  onClick={() => pickIdentity(o)}
                  role="menuitem"
                >
                  <Avatar id={o.id} name={o.name} url={o.avatarUrl} size={30} />
                  <span className="top-bar__switch-name">{o.name}</span>
                  <span className="top-bar__switch-kind">{o.kind}</span>
                </button>
              ))}
              {beings.map((b) => (
                <button
                  key={b.id}
                  className={'top-bar__switch-row' + (actor.type === 'being' && actor.id === b.id ? ' is-on' : '')}
                  onClick={() => pickIdentity(b)}
                  role="menuitem"
                >
                  <Avatar id={b.id} name={b.name} url={b.avatarUrl} size={30} />
                  <span className="top-bar__switch-name">{b.name}</span>
                  <span className="top-bar__switch-kind">{b.kind}</span>
                </button>
              ))}
              <button className="top-bar__switch-row top-bar__switch-signout" onClick={signOut} role="menuitem">
                <span className="top-bar__switch-name">Sign out</span>
              </button>
            </div>
          </>
        )}
        </div>
        {candleOn !== null && (
          <button
            ref={setCandleEl}
            className={'top-bar__icon top-bar__candle tip-right tip-wrap' + (candleOn ? ' is-lit' : '')}
            onClick={toggleCandle}
            aria-pressed={candleOn}
            // The candle speaks the platform tip, not the browser's gray box
            // (founder 2026-11-02: "when you hover over the light, give the
            // presence blurb, just like you show the title of each icon
            // elsewhere"). tip-right hugs the viewport's right edge — the
            // blurb is long and the candle sits near the corner.
            data-tip={candleOn
              // Founder's verbatim copy (2026-11-02: "let's make this copy
              // longer") — the gift framing over the terse state line.
              ? 'Being present is a gift. If you’re open to connecting, keep your candle lit. If you’re busy, snuff it out.'
              : 'Being present is a gift. Light your candle to show you’re open to connecting.'}
            aria-label={candleOn ? 'Snuff your presence candle' : 'Light your presence candle'}
          >
            <span aria-hidden="true">🕯️</span>
          </button>
        )}
        {/* THE BELL FOLLOWS THE HAT (founder 2026-08-22, the FB-mode
            decision): acting as a space, the bell is ITS desk — knocks at
            the door, shelf shares, proposals — counted in stewardship blue
            and opening the backstage where those queues live. Your own bell
            waits behind a hat-switch. */}
        {actor.type === 'space' ? (
          <button
            className="top-bar__icon top-bar__bell"
            onClick={() => navigate(`/spaces/${actor.id}?manage=1`)}
            aria-label={`${actor.name}'s desk (${deskCount} waiting)`}
            data-tip={`${actor.name}’s desk`}
          >
            <Icon name="bell" size={18} />
            {deskCount > 0 && (
              <span className="top-bar__badge top-bar__badge--desk">
                {deskCount > 99 ? '99+' : deskCount}
              </span>
            )}
          </button>
        ) : (
          <button
            className="top-bar__icon top-bar__bell"
            onClick={() => (user ? setPanelOpen((o) => !o) : askGuestGate())}
            aria-label={`Notifications (${notificationCount})`} data-tip="Notifications"
          >
            <Icon name="bell" size={18} />
            {notificationCount > 0 && (
              <span className="top-bar__badge">
                {notificationCount > 99 ? '99+' : notificationCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* The bubble can change the light too — keep the button in step. */}
      <PresencePrompt anchor={candleEl} onChange={setCandleOn} />

      {panelOpen && <NotificationPanel scope={scope} onClose={() => setPanelOpen(false)} />}
    </header>
  );
}
