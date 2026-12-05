import GuestHome from './routes/Guest';
import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import Home from './routes/Home';
import SpacesDirectory from './routes/SpacesDirectory';
import Mycelium from './routes/Mycelium';
import MyceliumDirectory from './routes/MyceliumDirectory';
import Privacy from './routes/Privacy';
import Terms from './routes/Terms';
import Bookings from './routes/Bookings';
import BookSession from './routes/BookSession';
import Marketplace from './routes/Marketplace';
import Concierge, { FinancialProfilePage } from './routes/Concierge';
import WowIntake from './routes/WowIntake';
import Caregiver from './routes/Caregiver';
import CarePostComposer from './routes/CarePostComposer';
import Directory from './routes/Directory';
import IdentityPage, { IdentitiesDirectory } from './routes/Identities';
import Chat from './routes/Chat';
import ChatThread from './routes/ChatThread';
import GlobalWake from './components/GlobalWake';
import LocalSpeechChoice from './components/LocalSpeechChoice';
import Handoff from './routes/Handoff';
import SharedDoc from './routes/SharedDoc';
import ChatDocPage from './routes/ChatDocPage';
import ChatRoomDrive from './routes/ChatRoomDrive';
import Donate from './routes/Donate';
import DonateHow from './routes/DonateHow';
import Giving from './routes/Giving';
import Practice from './routes/Practice';
import Saved from './routes/Saved';
import Contacts from './routes/Contacts';
import Trash from './routes/Trash';
import DriveImport from './routes/DriveImport';
import Mail from './routes/Mail';
import Workspace from './routes/Workspace';
import BookPublic from './routes/BookPublic';
import GuestBooking from './routes/GuestBooking';
import Organize from './routes/Organize';
import PostPage from './routes/PostPage';
import CollectionPage from './routes/CollectionPage';

// mapbox-gl is heavy — the Maps screen loads as its own chunk on first visit.
const MapView = lazy(() => import('./routes/MapView'));
import TaskPage from './routes/TaskPage';
import Calendar from './routes/Calendar';
import EventComposer from './routes/EventComposer';
import CalendarSettings from './routes/CalendarSettings';
import Events from './routes/Events';
import VanityRoute, { CalendarVanity } from './routes/VanityRoute';
import GuestEvent from './routes/GuestEvent';
import GuestPost from './routes/GuestPost';
import GuestCourse, { GuestCourseJoin } from './routes/GuestCourse';
// AboutLichen retired as a live route (founder 2026-08-04): /about is now the
// static merged marketing page (public/about, weave design). Any in-app
// navigate('/about') lands on this redirector, which hard-loads so the
// server's filesystem-first static file wins over the SPA.
/** /members/:id/about → the profile's About tab. */
function MemberAboutRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={`/members/${id}`} replace />;
}

function StaticAboutRedirect() {
  useEffect(() => { window.location.replace('/about'); }, []);
  return null;
}
import Profile from './routes/Profile';
import Currentcy from './routes/Currentcy';
import CurrentcyHow from './routes/CurrentcyHow';
import BankReturn from './routes/BankReturn';
import SpaceProfile from './routes/SpaceProfile';
import MemberProfile from './routes/MemberProfile';
import SignUp from './routes/SignUp';
import Intro from './routes/Intro';
import InviteDecline from './routes/InviteDecline';
import Login from './routes/Login';
import ResetPassword from './routes/ResetPassword';
import Onboarding from './routes/Onboarding';
import AdminCategories from './routes/AdminCategories';
import AdminSupporters from './routes/AdminSupporters';
import Invite from './routes/Invite';
import Help from './routes/Help';
import VoiceCheck from './routes/VoiceCheck';
import Membership from './routes/Membership';
import Compose from './routes/Compose';
import SmartSearch from './routes/SmartSearch';
import Art from './routes/Art';
import Food from './routes/Food';
import Work from './routes/Work';
import AreaFeed from './routes/AreaFeed';
import TravelGifts from './components/TravelGifts';
import Courses from './routes/Courses';
import Library from './routes/Library';
import CourseStudio from './routes/CourseStudio';
import BottomNav from './components/BottomNav';
import GuideCompanion from './components/GuideCompanion';
import BrainCompanion from './components/BrainCompanion';
import AssistantGo from './components/AssistantGo';
import { inCompanion, tellParent } from './lib/companion';
import GuestGate from './components/GuestGate';
import AccountMismatch from './components/AccountMismatch';
import TopBar from './components/TopBar';
import SideMenu from './components/SideMenu';
import { InstallGuide } from './components/InstallPrompt';
import MicAllowStep from './components/MicAllowStep';
import { useAuth } from './auth/AuthProvider';
import { supabase } from './lib/supabase';
import { CollectPromptProvider } from './collections/CollectPrompt';
import { ConfirmProvider } from './components/ConfirmDialog';
import AssistantBrief from './routes/AssistantBrief';
import AssistantFeed from './routes/AssistantFeed';
import Snapshot from './routes/Snapshot';
import SpaceByHandle from './routes/SpaceByHandle';
import FrontDoor from './routes/FrontDoor';
import { hostSpaceHandle } from './lib/customDomain';
import ReminderAlerts from './components/ReminderAlerts';
import { PullToRefresh } from './components/PullToRefresh';
import ComingSoon, { AdminGateNote } from './components/ComingSoon';
import { nakedSiteView } from './lib/siteView';

// Reachable without a membership: auth flows, the paywall itself, and Help
// (a member with a payment problem must be able to reach support).
function BookGate() {
  const { param = '' } = useParams();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(param)
    ? <BookSession />
    : <BookPublic />;
}

const GATE_EXEMPT = ['/login', '/signup', '/intro', '/invite/decline', '/reset-password', '/onboarding', '/membership', '/help', '/voice-check', '/privacy', '/terms', '/donate', '/e', '/b', '/p', '/c', '/d', '/handoff', '/book', '/about', '/guest'];

/** PLACES OPENS MAPS (founder 2026-12-04, the Maps + Places merge): one
 *  screen, two ways to look — /places lands on Maps' list with the Places
 *  layer lit, ?mine=1 keeping "Your places". */
function PlacesToMaps() {
  const { search } = useLocation();
  const mine = new URLSearchParams(search).get('mine') === '1';
  return <Navigate to={`/maps?view=list&layer=places${mine ? '&mine=1' : ''}`} replace />;
}

/** Client-side "/" for signed-out visitors → the static marketing homepage. */
function GoWelcome() {
  useEffect(() => { window.location.replace('/welcome/'); }, []);
  return null;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    // #root is the app's scroller (the document itself is pinned — see
    // global.css); fall back to window for safety.
    (document.getElementById('root') ?? window).scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);
  return null;
}

// A new Compose address is a new post: the same route element would
// otherwise keep the last post's state — its guests, its guest-list chips
// (founder 2026-11-17: "family shouldn't be auto added to a new invite
// because they were on the last one").
function ComposeFresh() {
  const { search } = useLocation();
  return <Compose key={search} />;
}

export default function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  // The full-screen chat thread hides the TopBar but keeps a ☰ of its own
  // (founder 2026-10-21) — it asks the shell to open the menu by event.
  useEffect(() => {
    const open = () => setMenuOpen(true);
    window.addEventListener('lichen:open-menu', open);
    return () => window.removeEventListener('lichen:open-menu', open);
  }, []);
  const { pathname, search } = useLocation();
  // The room DRIVE is a drive screen, not a chat screen (founder 2026-10-21:
  // "it should look like the regular drive … and the nav should exist at the
  // bottom with drive highlighted") — it keeps the TopBar + bottom nav.
  const isChatThread = /^\/chat\/[^/]+/.test(pathname) && !/^\/chat\/[^/]+\/drive/.test(pathname);
  const isAuth = pathname === '/login' || pathname === '/signup' || pathname === '/intro' || pathname === '/onboarding' || pathname === '/invite/decline';
  const isGuest = pathname.startsWith('/e/') || pathname.startsWith('/b/') || pathname.startsWith('/p/') || pathname.startsWith('/c/') || pathname.startsWith('/d/') || pathname === '/guest';   // external guest landing — no app chrome
  // A NAKED-SITE rendering — embed pane, ?preview=1, or a colour trial (one
  // shared decision, src/lib/siteView.ts — founder 2026-09-09 after the
  // builder's Preview showed the side nav and bone ground). The chrome
  // around the page stands down for all of them.
  // Inside the BRAIN COMPANION's frame (2026-11-27) the app shows only the
  // conversation — no chrome of its own.
  const companionFrame = inCompanion();
  const isEmbed = nakedSiteView(search) || companionFrame;
  const customHandle = hostSpaceHandle();        // this hostname IS a space's website
  const isAbout = pathname === '/about';         // About page has its own header
  const isMaps = pathname === '/maps';   // full-bleed map, no scroll padding
  const navigate = useNavigate();
  const { user, loading, onboarded, isAdmin, isGuest: guestAcct, reconnecting } = useAuth();
  // THE COMPANION'S FRAME stays on the brain: any door the brain hands out
  // (a draft, a doc, an event) opens in the MAIN window, where the member
  // is, and the frame steps back to the conversation it was showing. It also
  // tells the panel where it is, so the conversation reopens after a reload.
  const lastBrainUrl = useRef('');
  const { hash } = useLocation();
  useEffect(() => {
    if (!companionFrame) return;
    const here = pathname + search + hash;
    if (pathname.startsWith('/assistant')) {
      lastBrainUrl.current = here;
      tellParent({ type: 'lichen:companion-at', url: here });
      return;
    }
    tellParent({ type: 'lichen:navigate', path: here });
    navigate(lastBrainUrl.current || '/assistant/feed?thread=general&convo=new', { replace: true });
  }, [companionFrame, pathname, search, hash, navigate]);
  // A GUEST account (founder 2026-12-05) stays on its own trials: the guest
  // pages, its course pages and rooms, and the basics. Everything else lands
  // on /guest — never onboarding (joining is what makes a member).
  useEffect(() => {
    if (!user || !guestAcct) return;
    const ok = pathname === '/guest' || pathname === '/login' || pathname === '/signup' || pathname === '/intro'
      || /^\/(e|b|p|c|d|collections|chat|docs|privacy|terms|help|about|voice-check)(\/|$)/.test(pathname);
    if (!ok) navigate('/guest', { replace: true });
  }, [user, guestAcct, pathname, navigate]);
  useEffect(() => {
    if (loading || onboarded === null || guestAcct) return;
    if (user && onboarded === false && !isAuth) {
      navigate('/onboarding', { replace: true });
    }
  }, [user, loading, onboarded, isAuth, pathname, navigate, guestAcct]);

  // Signed-out visitors are readers, not app users (founder 2026-07-30):
  // the desktop sidebar hides on EVERY page for them (CSS scopes to >=1024;
  // the mobile drawer still works via the hamburger).
  useEffect(() => {
    // RECONNECTING IS NOT SIGNED OUT (2026-08-14): stripping the app's chrome
    // from a member whose session is merely unreachable is what made them
    // think they'd been logged out.
    // A GUEST account wears the visitor's chrome too (no member side menu).
    document.documentElement.classList.toggle('is-signed-out', (!loading && !user && !reconnecting) || guestAcct);
    return () => document.documentElement.classList.remove('is-signed-out');
  }, [user, loading, reconnecting, guestAcct]);

  // MEMBERSHIP GATE (2026-07-15, founder): Lichen is a membership — every
  // non-admin needs an active subscription (Stripe, or gifted — either from
  // /admin/supporters or riding an admin's invitation). Checked per
  // navigation with a session cache; the cache stays empty until a
  // subscription exists, so the check re-runs and picks up a fresh
  // Stripe-webhook write the moment they leave /membership. past_due keeps
  // access (Stripe's retry window). Before turning anyone away, we redeem
  // any membership gift waiting on their email — an invited person walks
  // straight in without ever seeing the paywall.
  const memberOk = useRef(false);
  const endingNoticed = useRef(false);

  // Invite claim (founder 2026-07-28): the signup page parked the token;
  // claiming weaves inviter and invitee into each other's web. This used to
  // live inside the membership gate below, which never runs for admins, for
  // anyone mid-onboarding, or on gate-exempt paths — real joiners stayed
  // "open" on /invite forever (2026-08-11 audit). Now it runs the moment a
  // session exists, and the token only leaves localStorage once the RPC
  // SUCCEEDS, so one network blip doesn't lose the claim for good.
  // (Email-matching invites are claimed server-side at signup regardless —
  // this token path is for people who signed up under a different address.)
  useEffect(() => {
    if (!user) return;
    const invTok = localStorage.getItem('lichen-invite-token');
    if (!invTok) return;
    void supabase.rpc('claim_invite', { p_token: invTok }).then(
      ({ error }) => {
        localStorage.removeItem('lichen-invite-token');
        // A guest who claims an invitation is a member now — reload so the
        // whole app (and onboarding) follows the new standing.
        if (!error && guestAcct) window.location.assign('/onboarding');
      },
      () => {},
    );
  }, [user, guestAcct]);

  useEffect(() => {
    if (memberOk.current || loading || !user || onboarded !== true || isAdmin) return;
    if (GATE_EXEMPT.some((p) => pathname === p || pathname.startsWith(p + '/'))) return;
    let live = true;
    (async () => {
      const { data } = await supabase.from('subscriptions')
        .select('status, source, current_period_end').eq('profile_id', user.id).maybeSingle();
      const sub = data as { status: string; source: string; current_period_end: string | null } | null;
      // Gifts can be time-boxed ("a year of Lichen") — an ended gift no
      // longer passes. Stripe rows keep their own lifecycle via status.
      const giftAlive = !sub || sub.source !== 'gift'
        || !sub.current_period_end || new Date(sub.current_period_end) > new Date();
      let ok = !!sub && ['active', 'past_due'].includes(sub.status) && giftAlive;
      if (!ok) {
        const { data: claimed } = await supabase.rpc('claim_membership_gift');
        ok = ((claimed as number | null) ?? 0) > 0;
      }
      if (!ok) {
        // Growth phase (founder 2026-07-23): auto-gift 3 months of Concierge (the
        // full tier) the first time a member would hit the paywall. Grants once
        // (never re-grants after it lapses — the sub row stays), so month 3 lands
        // on /membership to pick a plan.
        const { data: granted } = await supabase.rpc('grant_growth_gift');
        ok = granted === true;
      }
      if (!ok) {
        // FREE THROUGHOUT ALPHA (founder 2026-11-01: "we nix the 3 months,
        // as we don't know how long we'll be in alpha, and i want it to be
        // free throughout"): while platform_settings.alpha_free_access is
        // true, a lapsed or absent subscription never paywalls anyone —
        // this is what keeps the marketing site's and invite emails'
        // free-for-the-whole-alpha promise true. Flip the setting off when
        // alpha ends and the ordinary gate resumes. A failed read falls
        // through to the normal paywall decision.
        const { data: alpha } = await supabase.from('platform_settings')
          .select('value').eq('key', 'alpha_free_access').maybeSingle();
        ok = (alpha as { value: unknown } | null)?.value === true;
      }
      if (ok) {
        memberOk.current = true;
        // Time-boxed gift? Let the DB decide whether an ending-soon warning
        // is due (it self-dedupes to one per gift window).
        if (sub?.source === 'gift' && sub.current_period_end && !endingNoticed.current) {
          endingNoticed.current = true;
          void supabase.rpc('notice_gift_ending').then(() => {}, () => {});
        }
      } else if (live) navigate('/membership', { replace: true });
    })();
    return () => { live = false; };
  }, [user, loading, onboarded, isAdmin, pathname, navigate]);

  // Each section's landing element, shared by its own route AND its
  // vanity handle route (/market/<handle> renders it in place, scoped, so
  // the friendly address stays in the bar — founder 2026-11-06).
  const SECTION_EL: Record<string, JSX.Element> = {
    work: (
      <Work />
    ),
    art: (
      !isAdmin
            ? <ComingSoon icon="palette" title="Art." line="Images, sound, words, and crafts from members' own hands — the gallery is being tended before it opens. Check back soon." />
            : <>
              <AdminGateNote />
              <Art />
            </>
    ),
    food: (
      <Food />
    ),
    travel: (
      !isAdmin
            ? <ComingSoon icon="plane" title="Travel." line="Rides, hauls, flights and stays — exchanged between people your web knows. The road is being paved before it opens. Check back soon." />
            : <>
              <AdminGateNote />
              <AreaFeed area="travel" icon="plane" crumb="Travel"
                title="Lichen" italic="Travel."
                sub="Rides, hauls, flights and stays — exchanged between people your web knows."
                addLabel="Offer or seek" emptyHint="Be the first — offer a stay, a ride, or say where you're headed." browse travelLenses
                topSlot={<TravelGifts />} />
            </>
    ),
    courses: (
      !isAdmin
            ? <ComingSoon icon="graduation-cap" title="Courses." line="Trainings, workshops and apprenticeships are being tended before they open — taught by people your web can vouch for. Check back soon." />
            : <>
              <AdminGateNote />
              <Courses />
            </>
    ),
    library: (
      !isAdmin
            ? <ComingSoon icon="book" title="Library." line="Essays, field guides, and zines on land, food, and care — being gathered and tended before the doors open. Check back soon." />
            : <>
              <AdminGateNote />
              <Library />
            </>
    ),
    market: (
      <Marketplace />
    ),
    events: (
      <Events />
    ),
  };

  return (
    <ConfirmProvider>
    <CollectPromptProvider>
    <div className="app-shell">
      <ScrollToTop />
      <ReminderAlerts />
      {!isChatThread && !isAuth && !isGuest && !isAbout && !isEmbed && <TopBar onMenu={() => setMenuOpen(true)} />}
      <main className="scroll-view" style={isChatThread || isAuth || isMaps || isGuest || isAbout || isEmbed ? { padding: 0, minHeight: 0 } : undefined}>
        {/* Full-bleed pages manage their own fixed layout (chat's pinned
            input, the map canvas) — a pull gesture growing the page above
            them would fight that, so this only mounts on normal pages. */}
        {!isChatThread && !isAuth && !isMaps && !isGuest && !isAbout && <PullToRefresh />}
        {customHandle ? (
          /* CUSTOM DOMAIN (founder 2026-07-29): this hostname belongs to a
             space — every path serves its website; the app lives on Lichen's
             own domain (PublicPage links cross back via appUrl). */
          <Routes>
            <Route path="*" element={<SpaceByHandle handle={customHandle} forcePublic />} />
          </Routes>
        ) : (
        <Routes>
          {/* THE FRONT DOOR (founder 2026-07-29): a signed-out visitor at the
              root gets Lichen's own public page — the same template every
              member's site uses; members go straight to Home. */}
          {/* Prod "/": the server 307s to /welcome (the static marketing
              homepage) before the SPA ever loads; this route only fires on
              CLIENT-side navigations to "/" — hand those to the server too.
              Dev keeps FrontDoor (no vercel redirects locally). */}
          <Route path="/" element={
            loading ? <div /> : user ? <Navigate to="/home" replace />
              : import.meta.env.PROD ? <GoWelcome /> : <FrontDoor />
          } />
          <Route path="/home"      element={<Home />} />
          <Route path="/concierge"      element={<Concierge />} />
          <Route path="/concierge/financial" element={<FinancialProfilePage />} />
          <Route path="/concierge/client/:patientId"           element={<Concierge />} />
          {/* No :patientId = your own board — the WOW self-entry door, and
              the care-plan one (its absence sent the own-board + through
              the catch-all to Home, founder 2026-09-23). */}
          <Route path="/concierge/wow/edit" element={<CarePostComposer kind="wow" />} />
          <Route path="/concierge/koc/edit" element={<CarePostComposer kind="koc" />} />
          {/* The guided walk through all six dimensions (founder 2026-09-11
              — the onboarding front door for the first Concierge cohort). */}
          <Route path="/concierge/intake" element={<WowIntake />} />
          <Route path="/concierge/client/:patientId/wow/edit"  element={<CarePostComposer kind="wow" />} />
          <Route path="/concierge/client/:patientId/koc/edit"  element={<CarePostComposer kind="koc" />} />
          <Route path="/concierge/client/:patientId/:tab"      element={<Concierge />} />
          <Route path="/concierge/:tab" element={<Concierge />} />
          <Route path="/caregiver"      element={<Caregiver />} />
          <Route path="/directory"      element={<Directory />} />
          <Route path="/identities"     element={<IdentitiesDirectory />} />
          <Route path="/identities/:id" element={<IdentityPage />} />
          <Route path="/chat"      element={<Chat />} />
          <Route path="/chat/:id"  element={<ChatThread />} />
          {/* Docs/polls/spreadsheets born in a room's composer + the room's
              drive (founder 2026-10-21) — non-section routes, each carries
              its own worded back chip. */}
          <Route path="/chat/:id/drive" element={<ChatRoomDrive mode="room" />} />
          <Route path="/spaces/:id/drive" element={<ChatRoomDrive mode="space" />} />
          <Route path="/docs/:docId" element={<ChatDocPage />} />
          <Route path="/calendar"  element={<Calendar />} />
          <Route path="/tasks/:id" element={<TaskPage />} />
          <Route path="/calendar/new" element={<EventComposer />} />
          <Route path="/calendar/edit/:eventId" element={<EventComposer />} />
          <Route path="/calendar/settings" element={<CalendarSettings />} />
          {/* "sharing your calendar" (founder 2026-11-04) — /calendar/<handle>
              is the public booking page, the calendar's open face. */}
          <Route path="/calendar/:handle" element={<CalendarVanity />} />
          <Route path="/posts/:postId" element={<PostPage />} />
          {/* Drive (founder 2026-08-14) — /saved stays as an alias for old
              links and muscle memory. */}
          <Route path="/drive"     element={<Saved />} />
          <Route path="/contacts"  element={<Contacts />} />
          <Route path="/drive/import" element={<DriveImport />} />
          <Route path="/saved"     element={<Saved />} />
          <Route path="/trash"     element={<Trash />} />
          <Route path="/mail"      element={<Mail />} />
          <Route path="/workspace" element={<Workspace />} />
          <Route path="/assistant" element={<AssistantBrief />} />
          <Route path="/assistant/feed" element={<AssistantFeed />} />
          <Route path="/snapshot" element={<Snapshot />} />
          {/* Clean addresses: /countrymanstables → that space's page. Static
              routes outrank this by React Router's own ranking, so it only
              catches names nothing else claims. */}
          {/* Legacy marketing-site addresses (retired 2026-07-29) — the
              essays and resources live on as public Library content, so old
              inbound links and search results keep landing somewhere real. */}
          <Route path="/mission" element={<Navigate to="/about" replace />} />
          <Route path="/vision" element={<Navigate to="/about" replace />} />
          {/* /ourstory ships as a REAL static page now (founder 2026-08-03 —
              the marketing homepage's Our Story button needed a real
              destination); filesystem-first beats this route in prod, kept
              only as a dev-server fallback. */}
          <Route path="/ourstory" element={<Navigate to="/about" replace />} />
          <Route path="/social-networks" element={<Navigate to="/about" replace />} />
          <Route path="/care-model" element={<Navigate to="/about" replace />} />
          <Route path="/safety" element={<Navigate to="/about" replace />} />
          <Route path="/platform" element={<Navigate to="/about" replace />} />
          <Route path="/conscious-economy" element={<Navigate to="/about" replace />} />
          <Route path="/business" element={<Navigate to="/about" replace />} />
          <Route path="/opportunity" element={<Navigate to="/about" replace />} />
          <Route path="/pilot" element={<Navigate to="/about" replace />} />
          {/* Essays + bookshelf hidden until the Library is ready (founder
              2026-07-31) — old content links rest on /about meanwhile. */}
          <Route path="/blog" element={<Navigate to="/about" replace />} />
          <Route path="/resources" element={<Navigate to="/about" replace />} />
          {/* /founders-circle + /get-involved are REAL static marketing pages
              now (Shape A) — served filesystem-first by Vercel, so no client
              redirects; the SPA never sees those URLs in production. */}
          <Route path="/:handle" element={<SpaceByHandle />} />
          <Route path="/organize"  element={<Organize />} />
          <Route path="/collections/:id" element={<CollectionPage />} />
          <Route path="/maps"      element={
            <Suspense fallback={<div className="scroll-view"><p style={{ padding: 'var(--s-6)', color: 'var(--ink-muted)' }}>Loading map…</p></div>}>
              <MapView />
            </Suspense>
          } />
          <Route path="/profile"   element={<Profile />} />
          <Route path="/currentcy" element={<Currentcy />} />
          <Route path="/currentcy/how" element={<CurrentcyHow />} />
          <Route path="/currentcy/bank-return" element={<BankReturn />} />
          <Route path="/spaces/:id" element={<SpaceProfile />} />
          <Route path="/members/:id" element={<MemberProfile />} />
          {/* The separate About page is retired (founder 2026-08-05) — its bio
              and offerings are the profile's own About and Services tabs now.
              The route survives so shared links don't 404. */}
          <Route path="/members/:id/about" element={<MemberAboutRedirect />} />
          <Route path="/invite"    element={<Invite />} />
          <Route path="/help"      element={<Help />} />
          <Route path="/voice-check" element={<VoiceCheck />} />
          <Route path="/membership" element={<Membership />} />
          <Route path="/compose"   element={<ComposeFresh />} />
          <Route path="/search"    element={<SmartSearch />} />
          <Route path="/login"     element={<Login />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/signup"    element={<SignUp />} />
          {/* The welcome flight — the card deck in front of signup
              (founder 2026-10-18); Skip and every CTA land on /signup. */}
          <Route path="/intro"     element={<Intro />} />
          <Route path="/invite/decline" element={<InviteDecline />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/admin/categories" element={<AdminCategories />} />
          <Route path="/admin/supporters" element={<AdminSupporters />} />

          {/* Mycelium — your full network */}
          <Route path="/privacy"         element={<Privacy />} />
          <Route path="/terms"           element={<Terms />} />
          <Route path="/mycelium"        element={<Mycelium />} />
          <Route path="/mycelium/directory" element={<MyceliumDirectory />} />
          <Route path="/bookings"        element={<Bookings />} />
                    {/* /book/<uuid> = a member's slot picker; /book/<handle> = the
              PUBLIC booking page (founder 2026-08-14, the Calendly
              replacement). One path, disambiguated by shape.
              /book/<handle>/<link-name> = a VANITY link straight to one
              session type (founder 2026-10-03) — BookPublic reads the slug. */}
          <Route path="/book/:param" element={<BookGate />} />
          <Route path="/book/:param/:slug" element={<BookPublic />} />
          <Route path="/b/:token" element={<GuestBooking />} />
          <Route path="/mycelium/:type"  element={<Mycelium />} />

          {/* Communities — feed per community */}
          <Route path="/communities"      element={<SpacesDirectory kind="community" />} />
          {/* Legacy /community path — redirect */}
          <Route path="/community"        element={<Navigate to="/communities" replace />} />

          {/* Groups — feed per group */}
          <Route path="/groups"      element={<SpacesDirectory kind="group" />} />

          {/* Marketplace */}
          <Route path="/market"        element={SECTION_EL.market} />
          {/* Vanity addresses (2026-11-04) — a handle scopes the market, a
              handle/link-name opens one listing; old kind-tab URLs miss and
              land on the honest note with a door to the whole market. */}
          <Route path="/market/:kind"  element={<VanityRoute area="marketplace" scoped={SECTION_EL.market} />} />
          <Route path="/market/:param/:slug" element={<VanityRoute area="marketplace" />} />

          {/* Donate */}
          <Route path="/donate" element={<Donate />} />
          <Route path="/donate/how" element={<DonateHow />} />
          <Route path="/giving" element={<Giving />} />
          <Route path="/practice" element={<Practice />} />

          {/* Side-menu passages — placeholders */}
          <Route path="/organizations" element={<SpacesDirectory kind="organization" />} />
          <Route path="/places"   element={<PlacesToMaps />} />
          <Route path="/work"     element={SECTION_EL.work} />
          {/* ART + TRAVEL join the alpha curtain (founder 2026-10-26: "Let's
              have Travel, Art and Library have a coming soon sign for alpha
              users, just like Courses does" — Library already wore it, from
              the 2026-08-25 call). Same shape: admins see the real room, the
              gate is this route alone, delete it to reopen. */}
          <Route path="/art"      element={SECTION_EL.art} />
          <Route path="/food"     element={SECTION_EL.food} />
          <Route path="/travel"   element={SECTION_EL.travel} />
          {/* Vanity addresses for the remaining sections (one dispatcher;
              a curtained section's scoped view lands on its curtain, but a
              slug always lands on the PIECE — the rooms are curtained, not
              the content vaulted). */}
          <Route path="/work/:param" element={<VanityRoute area="work" scoped={SECTION_EL.work} />} />
          <Route path="/work/:param/:slug" element={<VanityRoute area="work" />} />
          <Route path="/art/:param" element={<VanityRoute area="art" scoped={SECTION_EL.art} />} />
          <Route path="/art/:param/:slug" element={<VanityRoute area="art" />} />
          <Route path="/food/:param" element={<VanityRoute area="food" scoped={SECTION_EL.food} />} />
          <Route path="/food/:param/:slug" element={<VanityRoute area="food" />} />
          <Route path="/travel/:param" element={<VanityRoute area="travel" scoped={SECTION_EL.travel} />} />
          <Route path="/travel/:param/:slug" element={<VanityRoute area="travel" />} />
          <Route path="/courses/teach" element={!isAdmin
            ? <ComingSoon icon="graduation-cap" title="Courses." line="Trainings, workshops and apprenticeships are being tended before they open — taught by people your web can vouch for. Check back soon." />
            : <><AdminGateNote /><CourseStudio /></>} />
          <Route path="/courses/:param" element={<VanityRoute area="courses" scoped={SECTION_EL.courses} />} />
          <Route path="/courses/:param/:slug" element={<VanityRoute area="courses" />} />
          <Route path="/library/:param" element={<VanityRoute area="library" scoped={SECTION_EL.library} />} />
          <Route path="/library/:param/:slug" element={<VanityRoute area="library" />} />
          <Route path="/events"   element={SECTION_EL.events} />
          {/* /events/mine must precede /events/:postId or "mine" is read as a post id */}
          <Route path="/events/mine" element={<Events />} />
          {/* VANITY LINKS (founder 2026-11-04): /<section>/<handle> is that
              host's section, /<section>/<handle>/<link-name> is one post —
              the /book grammar on every section. A uuid keeps its old
              meaning (events → the event page). */}
          <Route path="/events/:postId" element={<VanityRoute area="events" scoped={SECTION_EL.events} />} />
          <Route path="/events/:param/:slug" element={<VanityRoute area="events" />} />
          <Route path="/e/:token" element={<GuestEvent />} />
          <Route path="/d/:token" element={<SharedDoc />} />
          <Route path="/handoff" element={<Handoff />} />
          <Route path="/p/:token" element={<GuestPost />} />
          <Route path="/c/join/:link" element={<GuestCourseJoin />} />
          <Route path="/guest" element={<GuestHome />} />
          <Route path="/c/:token" element={<GuestCourse />} />
          <Route path="/about" element={<StaticAboutRedirect />} />
          {/* OFFLINE WHILE THEY'RE MADE BETTER (founder 2026-08-25: "don't
              want to hold the platform up from going live"): Courses and
              Library show Coming Soon to everyone but platform admins —
              scoped arrivals (?space=/?identity=) ride these same routes, so
              every door into either room lands on the same honest page.
              To reopen a room: delete its gate here, nothing else. */}
          <Route path="/courses"  element={SECTION_EL.courses} />
          <Route path="/library"  element={SECTION_EL.library} />

          <Route path="*" element={<Navigate to="/home" replace />} />
        </Routes>
        )}
      </main>
      {/* The bottom nav rides UNDER the chat thread's composer too (founder
          2026-10-21: "shouldn't the bottom nav be below the compose and have
          chat highlighted?") — the thread's own height stops at the nav's
          top edge (ChatThread.css), so the composer sits right above it. */}
      {/* …for visitors too, but GATED (founder 2026-11-01, second pass the
          same day — the ☰ and bell still stood, so hiding the nav alone was
          inconsistent: "add back the lower nav and keep those pieces and
          when someone tries to use the nav, there's a pop up that says sign
          in to use platform features, or ask to join"). Signed out, every
          member door opens the GuestGate instead of acting. */}
      {!isAuth && !isGuest && !isAbout && !isEmbed && <BottomNav />}
      {/* Claude's walkthrough companion (founder 2026-10-19) — floats over
          the real screens while a new member's tour is active. */}
      {!isAuth && !isGuest && !isEmbed && <GuideCompanion />}
      {!isAuth && !isGuest && !isEmbed && !isAbout && user && onboarded !== false && <BrainCompanion />}
      {/* The guest gate (founder 2026-11-01): signed-out taps on member
          doors land here — Sign in, or Request to join. */}
      {!isAuth && !isGuest && !isEmbed && <GuestGate />}
      {!isEmbed && <InstallGuide />}
      {!isEmbed && !isAuth && <MicAllowStep />}
      {!isEmbed && !isGuest && <GlobalWake />}
      {/* The AI Partner can OPEN a part of Lichen for you (founder 2026-12-05). */}
      {!isAuth && !isGuest && user && (!isEmbed || companionFrame) && <AssistantGo />}
      {/* The panel's frame needs the voice choice too — without it, voice there waited forever. */}
      {(!isEmbed || companionFrame) && <LocalSpeechChoice />}
      {!isGuest && !isEmbed && <AccountMismatch />}
      {/* The docked desktop rail is app chrome too — it stands down with the
          rest on a naked-site rendering (founder 2026-09-09: the builder's
          Preview showed the side nav). */}
      {!isEmbed && <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} />}
      {/* The install nudge lives IN Home's page now, not floating over every
          screen (founder 2026-08-17: it covered two listing tiles). See
          Home.tsx — an invitation belongs where you land, once, in the flow. */}
    </div>
    </CollectPromptProvider>
    </ConfirmProvider>
  );
}
