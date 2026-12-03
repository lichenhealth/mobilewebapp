import { Fragment, useEffect, useState } from 'react';
import { useNavigate, NavLink, useLocation } from 'react-router-dom';
import { Icon, IconName } from './Icon';
import { useActing } from '../acting/ActingProvider';
import { MyceliumMark } from './MyceliumMark';
import { listMyMemberSpaces, listMyAdminDeskCounts, type MappableSpace, type AdminDesk } from '../lib/spacesApi';
import { useAuth } from '../auth/AuthProvider';
import { mailEnabled } from '../lib/mailApi';
import { useNotifications } from '../notifications/NotificationsProvider';
import { sectionForRoute } from '../lib/sections';
import { navFamily } from '../lib/navFamily';
import { supabase } from '../lib/supabase';
import { getIdentityTags } from '../lib/meansApi';
import './SideMenu.css';
import { buildStamp } from '../lib/autoUpdate';
import { openInstallGuide } from './InstallPrompt';

interface SideMenuProps {
  open: boolean;
  onClose: () => void;
}

interface SubItem {
  label: string;
  href: string;
}

interface NavSection {
  key: string;
  title: string;
  href: string;
  /** The kind's mark — the same icon its directory, pins and tabs wear
   *  (founder 2026-08-21: "add in all the icons for consistency"). */
  icon: IconName;
  items: SubItem[];
  defaultExpanded: boolean;
}

/** THE TWO FEEDS, AT THE TOP (founder 2026-08-08: "rename home as Lichen,
 *  then put My-celium directly under it, so you can quickly go from everyone
 *  to just your web"). Same feed, two scopes — the whole platform, then the
 *  people you've woven in. Everything else is a tool or a place; these two are
 *  where you read. My-celium wears the mycelium mark rather than an Icon glyph,
 *  so the nav entry and the section's own identity are the same drawing. */
const LEAD: { to: string; label: string; icon: IconName }[] = [
  { to: '/home',      label: 'Lichen',    icon: 'home' },
  { to: '/mycelium',  label: 'My-celium', icon: 'sparkle' },   // icon overridden below
];

const PRIMARY: { to: string; label: string; icon: IconName }[] = [
  { to: '/concierge', label: 'Concierge', icon: 'concierge' },
  { to: '/chat',      label: 'Inbox',     icon: 'inbox' },
  { to: '/calendar',  label: 'Calendar',  icon: 'calendar' },
  { to: '/events',    label: 'Events',    icon: 'rsvp' },
  { to: '/drive',     label: 'Drive',     icon: 'drive' },
  { to: '/currentcy', label: 'Current-cy', icon: 'currentcy' },
  { to: '/maps',      label: 'Maps',      icon: 'maps' },
  { to: '/profile',   label: 'Profile',   icon: 'profile' },
  // CONTACTS (founder 2026-11-16: "a side nav, maybe under profile, but not
  // nested under it") — its own door right below Profile.
  { to: '/contacts',  label: 'Contacts',  icon: 'contacts' },
  { to: '/invite',    label: 'Invite to Lichen', icon: 'user-multiple' },
  { to: '/mail',      label: 'Mail',      icon: 'mail' },
  { to: '/trash',     label: 'Trash',     icon: 'trash' },
  { to: '/help',      label: 'Help',      icon: 'info' },
  { to: '/membership', label: 'Membership', icon: 'membership' },
];

/** The Lichen support account answers help chats — it doesn't open one with itself. */
const SUPPORT_EMAIL = 'connect@lichen.health';

/** Hidden from the MOBILE menu: bottom-nav duplicates, plus Events (lives under
 *  Calendar) and Public profile (reachable from the Profile page) — founder
 *  2026-07-24. The platform doors (Invite/Help/Membership) stay: they have no
 *  other mobile home. Desktop sidebar shows everything. */
// Profile LEFT the bottom nav for the wallet (founder 2026-09-13) — it
// lives here on mobile now; /currentcy hides because the bottom nav has it.
// Lichen (/home) STAYS on mobile (founder 2026-11-14): the open menu covers
// the bottom nav, so Lichen above My-celium is the way home — desktop parity.
const MOBILE_HIDDEN = new Set(['/concierge', '/chat', '/calendar', '/drive', '/currentcy', '/maps', '/events']);
const hideOnMobile = (to: string) => MOBILE_HIDDEN.has(to) || to.startsWith('/members/');

/** The four space sections' sub-items are the member's REAL memberships,
 *  fetched when the menu opens. My-celium left this list (founder 2026-08-08)
 *  — it's a FEED, so it belongs beside Lichen at the top, not among the
 *  places you belong to. */
const SPACE_SECTIONS: { key: string; title: string; href: string; kind: MappableSpace['kind']; icon: IconName }[] = [
  { key: 'communities', title: 'Communities', href: '/communities', kind: 'community', icon: 'user-multiple' },
  { key: 'groups', title: 'Groups', href: '/groups', kind: 'group', icon: 'groups' },
  { key: 'organizations', title: 'Organizations', href: '/organizations', kind: 'organization', icon: 'building' },
  { key: 'places', title: 'Places', href: '/places', kind: 'place', icon: 'location' },
];
const SECTIONS: NavSection[] = SPACE_SECTIONS.map((s) =>
  ({ key: s.key, title: s.title, href: s.href, icon: s.icon, items: [], defaultExpanded: false }));

export default function SideMenu({ open, onClose }: SideMenuProps) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { user, isAdmin: platformAdmin } = useAuth();
  const [mailOk, setMailOk] = useState(false);
  useEffect(() => { void mailEnabled(user?.id).then(setMailOk); }, [user?.id]);
  const primary = PRIMARY
    .filter((p) => p.to !== '/help' || user?.email?.toLowerCase() !== SUPPORT_EMAIL)
    // Mail is a personal test (founder 2026-11-11) — only its testers see the door.
    .filter((p) => p.to !== '/mail' || mailOk)
    // "Public profile" = see yourself as other members do (/members/<me>).
    // 'Public profile' retired from the nav (founder 2026-07-28): the three
    // views live as tabs INSIDE Profile — Admin · In Lichen · Web page.
    ;
  const { countsBySection, countsBySpace, totalUnread } = useNotifications();
  // ADMIN VIEW IS RETIRED (founder 2026-09-26: "get rid of admin view
  // altogether - it feels redundant"): ONE menu now. A space you steward
  // wears its desk count merged into its ordinary badge — pending work is
  // visible without flipping a mode — and platform admins always see the
  // Lichen desk group. Everything is peach.
  const [desk, setDesk] = useState<AdminDesk>({ ids: new Set(), counts: {} });
  // Pending category suggestions — the REAL count for "Review categories"
  // (it used to show the member's unread profile BELLS, so a care-request
  // bell read as a phantom suggestion — founder caught it 2026-09-26).
  const [pendingCats, setPendingCats] = useState(0);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(SECTIONS.map((s) => [s.key, s.defaultExpanded]))
  );
  // The platform desk folds like the kind sections (founder 2026-09-26:
  // "maybe for me, this is a drop down - just call it lichen admin").
  const [adminExpanded, setAdminExpanded] = useState(false);
  const [mySpaces, setMySpaces] = useState<MappableSpace[]>([]);
  // Identities you carry (founder 2026-08-20): a nav section of their own —
  // structurally different from communities (nobody runs an identity), but
  // reached the same way. Sub-items are YOUR identities; the header opens
  // the whole directory. Hidden in admin view — there is nothing to steward.
  const [idnExpanded, setIdnExpanded] = useState(false);
  const [myIdentities, setMyIdentities] = useState<{ id: string; name: string }[]>([]);
  // Under a hat nothing here is "yours" (founder 2026-11-08) — identities
  // belong to people; the list says whose hat is on instead.
  const { actor: idnActor } = useActing();
  // Platform-level knock queue (founder 2026-08-02): a "Request an
  // invitation" toast disappearing shouldn't feel like the knock vanished —
  // join_requests is the permanent record (Invite.tsx "At the door"); this
  // badge just makes it impossible to lose track of an unhandled one.
  const [knockCount, setKnockCount] = useState(0);

  // Fetch memberships whenever we have a user — on DESKTOP the menu is a
  // persistent sidebar that never "opens", so this must not gate on `open`
  // (that hid everyone's communities on wide screens). `open` stays in the
  // deps so the mobile overlay refreshes each time it slides out.
  useEffect(() => {
    if (!user) return;
    let live = true;
    (async () => {
      const [rows, d] = await Promise.all([
        listMyMemberSpaces(user.id), listMyAdminDeskCounts(user.id),
      ]);
      if (live) { setMySpaces(rows); setDesk(d); }
    })();
    return () => { live = false; };
  }, [open, user]);

  useEffect(() => {
    if (!user) return;
    let live = true;
    void (async () => {
      const [tags, { data: cats }] = await Promise.all([
        getIdentityTags(user.id),
        supabase.from('categories').select('id, name').eq('domain', 'identity'),
      ]);
      if (!live) return;
      const mine = new Set(tags.map((t) => t.trim().toLowerCase()));
      setMyIdentities(((cats as { id: string; name: string }[] | null) ?? [])
        .filter((c) => mine.has(c.name.trim().toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name)));
    })();
    return () => { live = false; };
  }, [open, user]);

  // Live knock count — realtime, not just on-open, so the badge can never
  // sit stale while someone waits at the door.
  useEffect(() => {
    if (!platformAdmin) return;
    let live = true;
    const refresh = () => {
      void supabase.from('join_requests').select('id', { count: 'exact', head: true })
        // A knock you've replied to is answered for now — it stays at the door but
        // stops asking (founder 2026-11-24).
        .eq('status', 'new').is('replied_at', null).then(({ count }) => { if (live) setKnockCount(count ?? 0); });
    };
    refresh();
    const channel = supabase.channel('join_requests:desk')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'join_requests' }, refresh)
      .subscribe();
    return () => { live = false; supabase.removeChannel(channel); };
  }, [platformAdmin]);

  useEffect(() => {
    if (!platformAdmin) return;
    let live = true;
    void supabase.from('category_suggestions').select('id', { count: 'exact', head: true })
      .eq('status', 'pending').then(({ count }) => { if (live) setPendingCats(count ?? 0); });
    return () => { live = false; };
  }, [platformAdmin, open]);

  const itemsFor = (key: string): { label: string; href: string; count: number; admin: boolean }[] => {
    const kind = SPACE_SECTIONS.find((s) => s.key === key)?.kind;
    if (!kind) return [];
    // One badge per space: engagement unreads + what waits at its desk (for
    // spaces you steward) — pending work shows without a mode flip.
    return mySpaces.filter((s) => s.kind === kind)
      .map((s) => ({
        label: s.name,
        href: `/spaces/${s.id}`,
        count: (countsBySpace[s.id] ?? 0) + (desk.counts[s.id] ?? 0),
        admin: desk.ids.has(s.id),
      }));
  };

  // Lock body scroll + close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const go = (href: string) => {
    navigate(href);
    onClose();
  };

  const lead = LEAD;

  /** One row of the nav — used by both the lead pair and the tools below. */
  const navItem = (p: { to: string; label: string; icon: IconName }) => {
    const count = p.to === '/home'
      ? totalUnread
      : (countsBySection[sectionForRoute(p.to) ?? ''] ?? 0);
    // Off-prefix screens light their family here too (founder 2026-10-21) —
    // the bottom nav's rule, same meaning on the docked rail. One map,
    // src/lib/navFamily.ts.
    const family = navFamily(pathname + search);
    return (
      <Fragment key={p.to}>
        {/* "you" above the line, platform doors below it */}
        {p.to === '/invite' && <div className="side-menu__divider" aria-hidden />}
        <NavLink
          to={p.to}
          onClick={onClose}
          className={({ isActive }) => {
            const lit = family ? p.to === family : isActive;
            return 'side-menu__primary-item' + (lit ? ' is-active' : '')
              + (hideOnMobile(p.to) ? ' side-menu__primary-item--dup' : '');
          }}
        >
          {p.to === '/mycelium'
            ? <MyceliumMark size={20} label="" />
            : <Icon name={p.icon} size={p.icon === 'profile' ? 18 : 20} style={p.icon === 'profile' ? { margin: '0 1px' } : undefined} />}
          <span>{p.label}</span>
          {count > 0 && <span className="nav-badge side-menu__badge">{count > 9 ? '9+' : count}</span>}
        </NavLink>
      </Fragment>
    );
  };

  const toggleAndGo = (section: NavSection) => {
    setExpanded((e) => ({ ...e, [section.key]: !e[section.key] }));
    go(section.href);
  };

  return (
    <div className={'side-menu' + (open ? ' is-open' : '')} aria-hidden={!open}>
      <div className="side-menu__scrim" onClick={onClose} />
      <aside className="side-menu__panel" role="dialog" aria-label="Navigation">
        <button
          className="side-menu__close"
          onClick={onClose}
          aria-label="Close menu"
        >
          <Icon name="close" size={18} />
        </button>

        <nav className="side-menu__nav">
          {/* About button removed (founder 2026-08-04): /about is the static
              merged story on the marketing site now — "you figure it out
              before you enter the platform." */}
          {/* THE TWO FEEDS lead the nav: everyone, then your web. */}
          <div className="side-menu__primary">
            {lead.map(navItem)}
          </div>

          {/* The platform desk — a fold like the kind sections, named
              plainly (founder 2026-09-26: "just call it lichen admin").
              Shut, it still carries the waiting-work sum — the shut-list
              rule. */}
          {platformAdmin && (
            <div className="side-menu__section">
              <button className="side-menu__header" onClick={() => setAdminExpanded((e) => !e)}
                aria-expanded={adminExpanded}>
                <span className="side-menu__header-label">Lichen admin</span>
                {!adminExpanded && (knockCount + pendingCats) > 0 && (
                  <span className="side-menu__deskbadge">
                    {(knockCount + pendingCats) > 9 ? '9+' : knockCount + pendingCats}
                  </span>
                )}
                <span className={'side-menu__chevron' + (adminExpanded ? ' is-open' : '')} aria-hidden="true" />
              </button>
              {adminExpanded && (
              <ul className="side-menu__sub-list">
                <li>
                  <button className="side-menu__sub-item" onClick={() => go('/workspace')}>Lichen workspace</button>
                </li>
                <li>
                  {/* Straight to the DOOR itself (founder 2026-10-21: the
                      #ledger landing "only scrolls down to the top of the 3
                      lists" — the item SAYS knocking, so it lands on the
                      "At the door" heading, the bells' #door grammar; the
                      heading renders even at zero knocks, so the anchor
                      always exists for an admin). */}
                  <button className="side-menu__sub-item" onClick={() => go('/invite#door')}>
                    Knocking at the door
                    {knockCount > 0 && (
                      <span className="side-menu__deskbadge">{knockCount > 9 ? '9+' : knockCount}</span>
                    )}
                  </button>
                </li>
                <li>
                  {/* Not bare "Invite to Lichen" — the member menu above
                      already has that item (→ /invite); this desk also
                      manages existing members' gifts. */}
                  <button className="side-menu__sub-item" onClick={() => go('/admin/supporters')}>
                    Invite &amp; manage members
                  </button>
                </li>
                <li>
                  <button className="side-menu__sub-item" onClick={() => go('/admin/categories')}>
                    Review categories
                    {pendingCats > 0 && (
                      <span className="side-menu__deskbadge">{pendingCats > 9 ? '9+' : pendingCats}</span>
                    )}
                  </button>
                </li>
              </ul>
              )}
            </div>
          )}

          {SECTIONS.map((s) => {
            const items = itemsFor(s.key);
            return (
              <div key={s.key} className="side-menu__section">
                <button
                  className="side-menu__header"
                  onClick={() => toggleAndGo(s)}
                  aria-expanded={expanded[s.key]}
                >
                  <Icon name={s.icon} size={s.icon === 'location' ? 16 : 20} style={s.icon === 'location' ? { margin: '0 2px' } : undefined} />
                  <span className="side-menu__header-label">{s.title}</span>
                  {/* A shut list must not hide what waits at its desks
                      (2026-08-20, when admin view stopped auto-opening):
                      the header carries the kind's summed count until the
                      list is open and the per-space badges take over. */}
                  {!expanded[s.key] && (() => {
                    const sum = items.reduce((n, it) => n + it.count, 0);
                    return sum > 0
                      ? <span className="side-menu__deskbadge">{sum > 9 ? '9+' : sum}</span>
                      : null;
                  })()}
                  {/* Every kind wears its own arrow, even empty (founder
                      2026-11-07: an arrowless Places read as the header of
                      the Identities list beneath it — "places shouldn't be
                      under identities… they need their own drop down"). */}
                  <span
                      className={
                        'side-menu__chevron' +
                        // The arrow tells the truth about the list below it.
                        // Admin view used to hold every list open; shut by
                        // default since 2026-08-20 (founder) — both views
                        // open on tap now.
                        (expanded[s.key] ? ' is-open' : '')
                      }
                      aria-hidden="true"
                    />
                </button>
                {expanded[s.key] && items.length === 0 && (
                  <ul className="side-menu__sub-list">
                    <li className="side-menu__sub-empty">None yet</li>
                  </ul>
                )}
                {expanded[s.key] && items.length > 0 && (
                  <ul className="side-menu__sub-list">
                    {items.map((item) => (
                      <li key={item.href}>
                        <button
                          className="side-menu__sub-item"
                          onClick={() => go(item.href)}
                        >
                          {item.label}
                          {item.count > 0 && (
                            <span className="side-menu__deskbadge">
                              {item.count > 9 ? '9+' : item.count}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}

          {/* Identities ride below the spaces you belong to — same reach,
              different nature (founder 2026-08-20: an identity holds any
              number of people and nobody runs it). Its OWN item, set apart
              by a hairline (founder 2026-11-08: "looks like identities are
              still under places, they need to be their own side/hamburger
              menu item") — sitting flush under Places it read as one of
              Places' rows. */}
          <div className="side-menu__divider side-menu__divider--idn" aria-hidden />
          <div className="side-menu__section">
              {/* Identities sit WITH the space kinds — they're all filters
                  on the network, unlike the utilities below (founder
                  2026-08-21); the hairline now sits UNDER this section as
                  the filters/utilities split. */}
              <button
                className="side-menu__header"
                onClick={() => { setIdnExpanded((e) => !e); go('/identities'); }}
                aria-expanded={idnExpanded}
              >
                <Icon name="fingerprint" size={20} />
                <span className="side-menu__header-label">Identities</span>
                <span className={'side-menu__chevron' + (idnExpanded ? ' is-open' : '')} aria-hidden="true" />
              </button>
              {idnExpanded && idnActor.type !== 'self' && (
                <ul className="side-menu__sub-list">
                  <li className="side-menu__sub-empty">Acting as {idnActor.name} — identities are personal</li>
                </ul>
              )}
              {idnExpanded && idnActor.type === 'self' && myIdentities.length === 0 && (
                <ul className="side-menu__sub-list">
                  <li className="side-menu__sub-empty">None yet</li>
                </ul>
              )}
              {idnExpanded && idnActor.type === 'self' && myIdentities.length > 0 && (
                <ul className="side-menu__sub-list">
                  {myIdentities.map((c) => (
                    <li key={c.id}>
                      <button className="side-menu__sub-item" onClick={() => go(`/identities/${c.id}`)}>
                        {c.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

          {/* Filters above, utilities below (founder 2026-08-21): the kinds
              and Identities are ways of seeing the network; everything under
              this line is a tool. */}
          <div className="side-menu__divider" aria-hidden />

          {/* The tools and platform doors come AFTER the places you belong to
              (founder 2026-08-08): what you read and where you belong lead;
              Concierge, Chat, Calendar and the rest follow. */}
          <div className="side-menu__primary side-menu__primary--tools">
            {primary.map(navItem)}
          </div>

          <div className="side-menu__section">
            <button
              className="side-menu__donate"
              onClick={() => go('/donate')}
            >
              Give
            </button>
          </div>

          {/* The build this page is running — so a screenshot always says
              which build it came from (founder 2026-09-13, after a stale
              months-old window kept resurrecting long-fixed bugs). */}
          {/* Install on this device — phone or computer (founder 2026-11-16). */}
          {!(window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone) && (
            <button className="side-menu__install" onClick={() => { onClose(); openInstallGuide(); }}>
              Install Lichen on this device
            </button>
          )}
          {buildStamp() && <p className="side-menu__build">version: {buildStamp()}</p>}
        </nav>
      </aside>
    </div>
  );
}
