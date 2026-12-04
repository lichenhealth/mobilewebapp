import { domainsForHandle } from '../lib/customDomain';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import ConnectMenu from '../components/ConnectMenu';
import { useTopIdentityFor, useTopPhotoEditFor } from '../lib/topIdentity';
import Avatar from '../components/Avatar';
import { useAuth } from '../auth/AuthProvider';
import ClinicalHomeLine from '../components/ClinicalHomeLine';
import { useActing, useSelfLinkHat } from '../acting/ActingProvider';
import { getIdentityTags } from '../lib/meansApi';
import { loadSteward, loadStewardOf, type StewardFace } from '../lib/stewardshipApi';
import { CLAUDE_PROFILE_ID, ensureDirectChat } from '../lib/chatApi';
import {
  loadMyWeb, setInWeb, setVouch, setRecommend, loadMyRecommendations, recommendKey,
} from '../lib/myceliumApi';
import {
  loadMappableMembers, loadMyHome, loadMyLocationShares, loadProfileBizLocations,
  areaLabel, type MappableMember,
} from '../lib/locationApi';
import ContributionsFeed from '../components/ContributionsFeed';
import { loadMemberProfile, loadMemberOfferings, type MemberProfile as MemberRow, type MemberOfferings } from '../lib/membersApi';
import { BookingType, listBookableTypes, publicBookingPage, groupTypesByTitle } from '../lib/bookingApi';
import '../routes/Bookings.css';
import './Profile.css';
import './MemberProfile.css';
import PublicPage, { type PageMeta, type FeedRenderCtx } from '../components/PublicPage';
import { type ContactInfo } from '../components/ContactFields';
import { readDraft, type PageDraft } from '../lib/pageDrafts';
import GrabPen from '../components/GrabPen';
import LineagePanel from '../components/LineagePanel';
import { AvatarEditBadge } from '../components/AvatarEditBadge';
import { uploadAvatar } from '../lib/avatarApi';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';

/** A member's public profile — the Provider face of a person: who they are,
 *  what they offer, and the two ways to connect (Trust into your mycelium,
 *  or start a conversation). Email, phone, and exact whereabouts stay
 *  private by design. */
export default function MemberProfile({ memberId, forcePublic }: { memberId?: string; forcePublic?: boolean } = {}) {
  const { id: paramId = '' } = useParams();
  const id = memberId || paramId;
  const navigate = useNavigate();
  const { user } = useAuth();
  const me = user?.id ?? '';

  const [member, setMember] = useState<MemberRow | null>(null);
  // Your own photo changes right where you see it (founder 2026-10-21:
  // "Same goes for my pic anywhere on the network").
  const [avatarBusy, setAvatarBusy] = useState(false);
  async function onAvatarFile(file: File) {
    if (!me) return;
    setAvatarBusy(true);
    try {
      const url = await uploadAvatar(me, file);
      setMember((m) => (m ? { ...m, avatar_url: url } : m));
    } catch (e) {
      alert((e as { message?: string } | null)?.message || 'Could not upload that photo.');
    }
    setAvatarBusy(false);
  }
  const [steward, setSteward] = useState<{ name: string; to: string } | null>(null);
  const { actor } = useActing();
  // Which of their offerings I recommend (keyed 'profile:id#category').
  const [myRecs, setMyRecs] = useState<Set<string>>(new Set());
  const [offerings, setOfferings] = useState<MemberOfferings>({ services: [], goods: [], rows: [] });
  const [inWeb, setInWebState] = useState(false);
  const [trusted, setTrusted] = useState(false);
  const [homeSpot, setHomeSpot] = useState<MappableMember | null>(null);
  const [bookables, setBookables] = useState<BookingType[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      const [m, off, mine, mappable] = await Promise.all([
        loadMemberProfile(id),
        loadMemberOfferings(id),
        me ? loadMyWeb() : Promise.resolve({ web: new Set<string>(), vouched: new Set<string>() }),
        me ? loadMappableMembers() : Promise.resolve([] as MappableMember[]),
      ]);
      if (!live) return;
      setMember(m);
      setOfferings(off);
      if (me && id !== me) setBookables(await listBookableTypes(id));
      setInWebState(mine.web.has(`profile:${id}`));
      setTrusted(mine.vouched.has(`profile:${id}`));
      if (me && id === me) {
        // SELF-VIEW: the resolver hands the owner their exact address ("your
        // own data"), but this page promises "how other members see you" —
        // so render what your EVERYONE rule grants (default hidden), never
        // the exact street address (founder, 2026-07-17).
        const [home, rules] = await Promise.all([loadMyHome(), loadMyLocationShares(me)]);
        if (!live) return;
        const everyone = rules.find((r) => r.audience_type === 'everyone')?.level ?? 'hidden';
        // Coarser levels never fall back toward the address — missing label = nothing.
        const placeFor: Record<string, string | null> = {
          area: home.area || null, county: home.county || null,
          state: home.state || null, exact: home.location || null,
        };
        setHomeSpot(
          everyone === 'hidden' ? null : {
            id: me,
            full_name: m?.full_name ?? null,
            avatar_url: null,
            lat: 0, lng: 0,
            level: everyone,
            place: placeFor[everyone] ?? null,
          },
        );
      } else {
        // What THIS viewer is allowed to see of their home (hidden → absent).
        setHomeSpot(mappable.find((x) => x.id === id) ?? null);
      }
      setLoading(false);
    })();
    return () => { live = false; };
  }, [id, me]);

  const isSelf = !!me && id === me;
  // Your own page puts your own hat back on (founder 2026-11-08).
  useSelfLinkHat(isSelf ? id : null);
  const [idTags, setIdTags] = useState<string[]>([]);
  // Identity names → vocabulary ids, so each nested chip is a door to its
  // gathering (/identities/<id>). A legacy free-text tag stays a plain chip.
  const [idVocab, setIdVocab] = useState<Map<string, string>>(new Map());
  const [idOpen, setIdOpen] = useState(false);
  // The open web (and the owner previewing) sees the shared page template.
  const [params, setParams] = useSearchParams();
  // forcePublic: on the member's OWN domain (galynburke.com, founder
  // 2026-11-06) everyone gets the website — the owner too; the app and its
  // view toggle live on lichen.health. Same posture as SpaceProfile's.
  const previewing = params.get('preview') === '1' || !!forcePublic;
  // Inside the assistant's side-by-side frame this is meant to read as the
  // PAGE, not as an app you can steer — a view toggle in there would just
  // navigate the frame out from under the conversation.
  const embedded = params.get('embed') === '1' || !!forcePublic;
  // PREVIEW THE DRAFT (founder 2026-08-31): ?draft=1 renders the member's
  // unpublished draft in place of the live page — the chat's Preview button
  // opens this. RLS keeps page_drafts to the owner; others see live.
  // And PUBLIC VIEW IS THE DRAFT (founder 2026-11-06: "make sure the
  // platform allows me to preview the changes on the platform, versus you
  // sending me a link"): the owner previewing their own page sees pending
  // work automatically — the banner says it's the unpublished draft; with no
  // draft row it's simply the live page. Never on their own domain (that IS
  // the live site).
  const draftPreview = params.get('draft') === '1' || (previewing && isSelf && !forcePublic);
  const [draftOverlay, setDraftOverlay] = useState<PageDraft | null>(null);
  useEffect(() => {
    if (!draftPreview || !me || me !== id) { setDraftOverlay(null); return; }
    let live = true;
    void readDraft('profile', id)
      .then((d) => { if (live) setDraftOverlay(d ? d.draft : null); })
      .catch(() => { if (live) setDraftOverlay(null); });
    return () => { live = false; };
  }, [draftPreview, me, id]);
  const [pub, setPub] = useState<{ contact: ContactInfo; page: PageMeta; on: boolean; handle?: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const { data } = await supabase.from('profiles')
        .select('contact, page, public_page, handle').eq('id', id).maybeSingle();
      const r = data as { contact?: ContactInfo | null; page?: PageMeta | null; public_page?: boolean; handle?: string | null } | null;
      if (!live || !r) return;
      // The Calendly replacement closes the loop (founder 2026-08-14): with a
      // handle + a public session type and no hand-set booking URL, the
      // page's "Book a time" door IS the Lichen booking page.
      const contact = { ...(r.contact ?? {}) };
      if (!contact.booking && r.handle) {
        // The anon-safe door — RLS hides booking_types from signed-out
        // viewers, and they're exactly who this CTA is for.
        const pb = await publicBookingPage(r.handle);
        if (pb && pb.types.length > 0) contact.booking = `/book/${r.handle}`;
      }
      if (live) setPub({ contact, page: r.page ?? {}, on: !!r.public_page, handle: r.handle ?? null });
    })();
    return () => { live = false; };
  }, [id]);
  useEffect(() => {
    let live = true;
    void getIdentityTags(id).then((t) => { if (live) setIdTags(t); });
    void supabase.from('categories').select('id, name').eq('domain', 'identity').then(({ data }) => {
      if (!live) return;
      setIdVocab(new Map(((data as { id: string; name: string }[] | null) ?? [])
        .map((c) => [c.name.trim().toLowerCase(), c.id])));
    });
    return () => { live = false; };
  }, [id]);
  // Goods & Services addresses the member shows on their page.
  const [bizLocs, setBizLocs] = useState<{ label: string; location: string }[]>([]);
  useEffect(() => {
    let live = true;
    void loadProfileBizLocations(id).then((rows) => { if (live) setBizLocs(rows); });
    return () => { live = false; };
  }, [id]);

  // De-branding (founder 2026-07-30): this member's face takes the top bar.
  const [stewardFace, setStewardFace] = useState<StewardFace | null>(null);
  useEffect(() => {
    setStewardFace(null);
    if (!member?.id || member.kind === 'lineage') return;
    let live = true;
    void loadStewardOf(member.id).then((s) => { if (live) setStewardFace(s); }).catch(() => {});
    return () => { live = false; };
  }, [member?.id, member?.kind]);
  useTopIdentityFor(member ? { id: member.id, name: member.full_name || 'A Lichen member', avatarUrl: member.avatar_url, kind: 'person', badge: stewardFace ? (stewardFace.kind === 'guardian' ? 'guardian' : 'steward') : 'member-heart', steward: stewardFace } : null);

  useEffect(() => {
    if (!me) return;
    let live = true;
    void loadMyRecommendations().then((r) => { if (live) setMyRecs(r); });
    return () => { live = false; };
  }, [me]);

  // Who tends this being (nothing to resolve for a person).
  useEffect(() => {
    if (!member || !member.kind || member.kind === 'person') { setSteward(null); return; }
    let live = true;
    void loadSteward(member).then((sv) => { if (live) setSteward(sv); });
    return () => { live = false; };
  }, [member]);

  const isBeing = !!member && !!member.kind && member.kind !== 'person';

  // The change-photo bubble rides the frozen picture in the top bar.
  useTopPhotoEditFor(member && isSelf && !previewing && !embedded
    ? { hasPhoto: !!member.avatar_url, busy: avatarBusy, subjectName: member.full_name || 'you', onFile: (f) => void onAvatarFile(f) }
    : null);
  if (loading) return <div className="prof"><p className="mprof__muted">Loading…</p></div>;
  if (!member) {
    return (
      <div className="prof">
        {!me ? (
          <div className="sprof__signin">
            <p className="mprof__muted">Sign in to see full profile details.</p>
            <button
              className="btn btn-primary"
              onClick={() => navigate(`/login?next=${encodeURIComponent(location.pathname)}`)}
            >
              Sign in
            </button>
            <button className="btn" onClick={() => navigate('/signup')}>
              Join Lichen — free in alpha
            </button>
          </div>
        ) : (
          <p className="mprof__muted">This page isn&rsquo;t available.</p>
        )}
      </div>
    );
  }

  const name = member.full_name || 'A Lichen member';

  async function toggleWeb() {
    if (!me) return;
    const next = !inWeb;
    setInWebState(next);                      // optimistic
    if (!next && trusted) setTrusted(false);  // leaving the web withdraws the vouch
    try { await setInWeb('profile', id, next); }
    catch (e) { console.error(e); setInWebState(!next); }
  }

  async function toggleTrust() {
    if (!me) return;
    const next = !trusted;
    setTrusted(next);                         // optimistic — a private vouch
    if (next && !inWeb) setInWebState(true);  // trusting auto-adds to the web
    try { await setVouch('profile', id, next); }
    catch (e) { console.error(e); setTrusted(!next); }
  }

  async function message() {
    if (!me || busy) return;
    if (id === CLAUDE_PROFILE_ID) { navigate('/assistant/feed'); return; }
    setBusy(true);
    try {
      navigate(`/chat/${await ensureDirectChat(id)}`);
    } catch (e) { console.error('message', e); setBusy(false); }
  }

  // ── The member-only pieces (founder 2026-08-05). These ride the template
  //    when you're signed in and simply aren't passed when you're not, which
  //    is the whole "omit the internal flags on the public web" idea. ──
  /* One three-way toggle everywhere (founder 2026-08-11): Admin manages,
     Lichen View is the internal experience, Public View is the website
     layer (?preview=1 renders the open-web template). ABOVE THE FOLD since
     2026-10-01, and IN THE MASTHEAD since the founder's second pass the
     same day ("close, but i'd like it here" — her line landing under the
     location line): it rides PublicPage's belowIdentity slot, centered
     between the identity block and the cover photo, instead of trailing
     the cover or sitting in the top band. */
  const viewToggleBar = isSelf && !embedded ? (
    <div className="view-toggle-row view-toggle-row--center">
      <span className="view-toggle" role="group" aria-label="Views of you">
        <button
          className="view-toggle__side view-toggle__side--admin"
          onClick={() => navigate('/profile')}
        >
          Admin
        </button>
        <button
          className={'view-toggle__side' + (!previewing ? ' is-on' : '')}
          onClick={() => setParams({})}
        >
          Lichen View
        </button>
        <button
          className={'view-toggle__side' + (previewing ? ' is-on' : '')}
          onClick={() => setParams({ preview: '1' })}
        >
          Public View
        </button>
      </span>
      <span className="mprof__selfhint">
        {previewing
          ? 'Your public website — what the open web sees.'
          : 'How other members see you.'}
      </span>
    </div>
  ) : null;

  const identityExtras = (
    <>
      {/* Identity chips are Lichen-View furniture (founder 2026-08-26): the
          vocabulary exists because the platform uses it, so the open web
          doesn't wear the bubbles — and preview must show what guests
          actually see. The public summary lives in the headline/story. */}
      {/* The loose chips moved INTO the icon row as the Identities circle
          (founder 2026-11-07: "an identities circle, should be in the row on
          my profile. We're using a fingerprint for that. Let's nest therapist
          and founder under it") — see memberFeed's trailing door. */}
      {/* A distributed being names its scope (founder 2026-08-14): the
          jurisdiction is part of who they are, not settings small-print. */}
      {member.kind === 'lineage' && (
        <LineagePanel lineageId={id} name={member.full_name ?? 'this lineage'} me={me} />
      )}
      {isBeing && member.jurisdiction && (
        <p className="mprof__jurisdiction">
          <Icon name="location" size={13} /> Tended within {member.jurisdiction}
        </p>
      )}
    </>
  );

  /* A member page wears the space page's shape (founder 2026-12-01, Rick's
     demo page: "his Lichen profile needs to look like Lichen profiles… the
     trust, etc. stuff is still wrong"): the relationship circles sit centred
     under the name, and Message + Book ride the icon row as doors — the
     session card wedged between cover and tools is retired. */
  const signalsBar = me && !isSelf && !previewing && !embedded ? (
    <div className="mprof__signals-hero">
      <div className="mprof__actions mprof__actions--signals">
          {/* HOW YOU'RE CONNECTED — one pill + a checklist (founder 2026-12-01:
              the separate signal buttons wrapped and read as mess). Trust is
              person-to-person: a being carries the public recommend only. */}
          <ConnectMenu items={[
            { key: 'web', label: 'Add to My-celium', onLabel: 'In your My-celium', icon: 'web', on: inWeb, onToggle: toggleWeb,
              note: 'Their doings flow into your feed. No trust implied.' },
            ...(isBeing ? [] : [{ key: 'trust', label: 'Trust', onLabel: 'You trust them', icon: 'shield-user' as const, on: trusted, onToggle: toggleTrust,
              note: 'A private vouch — never counted, seen only through your own web.' }]),
            { key: 'rec', label: 'Recommend', onLabel: 'You recommend them', icon: 'thumbs-up', on: myRecs.has('profile:' + id),
              onToggle: () => {
                const on = !myRecs.has('profile:' + id);
                setMyRecs((st) => { const n = new Set(st); if (on) n.add('profile:' + id); else n.delete('profile:' + id); return n; });
                void setRecommend('profile', id, on).catch(console.error);
              },
              note: 'For all they offer — people who trust you will see it.' },
          ]} />
          {/* Trust and my-celium are PERSONAL edges — mycelium.truster_id and
              recommendations.recommender_id both reference a profile, so a
              space cannot hold them. While you're acting as one, these still
              read and write YOUR relationship, and saying so beats letting the
              stable look like it vouched for someone (founder 2026-08-06). */}
          {actor.type !== 'self' && (
            <p className="mprof__whose">
              These are yours, not {actor.name}&rsquo;s — trust and my-celium are
              person-to-person.
            </p>
          )}
      </div>
    </div>
  ) : null;
  // The Book door: one session opens its slots, several open the menu.
  const bookGroups = groupTypesByTitle(bookables);
  const bookDoor = bookGroups.length === 0 ? null
    : bookGroups.length === 1 || !pub?.handle ? `/book/${bookGroups[0].variants[0].id}` : `/book/${pub.handle}`;

  // Render-function form (founder 2026-08-11): the Feed door rides the icon
  // row itself — lit when the feed is the active tab — and the row stays up
  // on About/Services as the way back.
  const memberFeed = (ctx: FeedRenderCtx) => (
    <ContributionsFeed
      handle={pub?.handle ?? null}
      profileId={member.id}
      me={me}
      entityName={name}
      // The open web gets the stream, not the workshop (founder
      // 2026-08-11): Search/Add/AI are member tools, so a guest — or the
      // owner previewing as one — sees only the Feed door and the areas.
      leading={ctx.guest ? [] : [
        { icon: 'search' as const, label: 'Search', onClick: () => navigate(`/search?member=${member.id}`) },
        ...(isSelf
          ? [{ icon: 'plus' as const, label: 'Add', onClick: () => navigate('/compose') }]
          : []),
        ...(!isSelf && me && !isBeing
          ? [{ icon: 'message' as const, label: busy ? 'Opening…' : 'Message', onClick: () => { if (!busy) void message(); } }]
          : []),
        ...(!isSelf && isBeing && steward
          ? [{ icon: 'message' as const, label: `Reach ${steward.name.split(' ')[0]}`, onClick: () => navigate(steward.to) }]
          : []),
        ...(!isSelf && bookDoor
          ? [{ icon: 'calendar' as const, label: 'Book', onClick: () => navigate(bookDoor) }]
          : []),
      ]}
      // Your own page keeps the profile thread; someone ELSE's page briefs
      // you about THEM (founder 2026-08-14: "like getting a briefing on
      // someone you're meeting with from your assistant").
      assistantSection={ctx.guest ? undefined : isSelf ? 'profile' : 'member'}
      assistantMember={ctx.guest || isSelf ? undefined : member.id}
      assistantOff={member.assistant_enabled === false}
      feedDoor={{ here: ctx.showing, onClick: ctx.open }}
      // The Identities circle (founder 2026-11-07): a fingerprint in the row,
      // the member's identities nested under it — Lichen View furniture, the
      // open web doesn't wear it (the 2026-08-26 chips rule carries over).
      trailing={!ctx.guest && idTags.length > 0
        ? [{ icon: 'fingerprint' as const, label: 'Identities', on: idOpen, onClick: () => setIdOpen((o) => !o) }]
        : []}
      navSlot={<>
        {!ctx.guest && idOpen && idTags.length > 0 && (
          <div className="mprof__idnest" role="group" aria-label={`${name}'s identities`}>
            {idTags.map((t) => {
              const cat = idVocab.get(t.trim().toLowerCase());
              return cat
                ? <button type="button" className="mprof__idtag mprof__idtag--door" key={t}
                    onClick={() => navigate(`/identities/${cat}`)}>
                    <Icon name="fingerprint" size={12} /> {t}
                  </button>
                : <span className="mprof__idtag" key={t}>{t}</span>;
            })}
          </div>
        )}
        {ctx.navSlot}
      </>}
      // The escape is honest about what's behind it (founder 2026-08-17): a
      // homepage with something on it, or — for the owner — the builder; a
      // visitor to a bare page gets ScopeEmpty's own door to Lichen's feed.
      emptyEscape={ctx.openHome
        ? { label: 'Visit the homepage to engage', onGo: ctx.openHome }
        : ctx.homeBare && isSelf
          ? { label: 'Build your homepage', onGo: () => navigate('/profile#public-page') }
          : undefined}
      listHidden={!ctx.showing}
      interactive={!ctx.guest}
    />
  );

  // ONE structure (founder 2026-08-05): the web page IS the profile. Signed in
  // you get the same tabs plus the member-only pieces; signed out, the same
  // page with those omitted. public_page no longer decides WHETHER the
  // template renders — only what a signed-out visitor is allowed to see.
  const canSeeIt = !!me || previewing || pub?.on;
  if (pub && canSeeIt) {
    return (
      <>
      {/* The grab + pen on your own preview (founder 2026-08-31): grab,
          circle what you mean, and it lands in your profile thread with
          Claude — the Shottr loop, on-platform. */}
      {previewing && isSelf && !embedded && (
        <GrabPen thread="profile" uploaderId={me!} />
      )}
      <PublicPage
        avatarInBar
        id={id}
        name={name}
        siteAddress={pub?.on && pub.handle ? (domainsForHandle(pub.handle)[0] ?? `lichen.health/${pub.handle}`) : null}
        kindLabel={member.headline ?? undefined}
        pronouns={member.pronouns}
        avatarUrl={member.avatar_url}
        avatarEdit={isSelf && !previewing && !embedded ? (
          <AvatarEditBadge
            hasPhoto={!!member.avatar_url}
            busy={avatarBusy}
            subjectName={name}
            onFile={(f) => void onAvatarFile(f)}
          />
        ) : undefined}
        description={member.bio}
        location={homeSpot?.place
          ? (homeSpot.level !== 'exact' ? areaLabel(homeSpot.place) : homeSpot.place)
          : undefined}
        // Services and goods stay SPLIT — flattening them lost what the old
        // About page showed.
        offerings={[...offerings.services, ...offerings.goods]}
        offeringRows={offerings.rows}
        renderOfferingAction={me && !isSelf ? (o) => {
          // Recommend carries the acting-as voice — an org endorsing a
          // farrier is a real, different statement (founder 2026-08-06).
          const asSpace = actor.type === 'space' ? actor.id : undefined;
          const asName = actor.type === 'space' ? actor.name : '';
          const key = recommendKey('profile', member.id, o.id, asSpace);
          const on = myRecs.has(key);
          return (
            <button
              className={'ppage__offer-rec' + (on ? ' is-on' : '')}
              aria-pressed={on}
              title={on
                ? `${asName || 'You'} recommend ${o.name}`
                : `Recommend their ${o.name}${asName ? ` as ${asName}` : ''}`}
              onClick={() => {
                setMyRecs((prev) => {
                  const next = new Set(prev);
                  if (on) next.delete(key); else next.add(key);
                  return next;
                });
                void setRecommend('profile', member.id, !on, o.id, asSpace).catch(console.error);
              }}
            >
              <Icon name="thumbs-up" size={13} />
              {on ? 'Recommended' : 'Recommend'}
              {asName && <em className="ppage__offer-as">as {asName}</em>}
            </button>
          );
        } : undefined}
        contact={draftOverlay?.contact ?? pub.contact}
        bizLocations={bizLocs}
        page={draftOverlay?.page ?? pub.page}
        draftBanner={!!draftOverlay}
        preview={previewing && !forcePublic && params.get('site') !== '1'}
        /* Preview = the naked site, members too (founder 2026-09-09 —
           src/lib/siteView.ts). */
        signedIn={!!me && !previewing && !embedded}
        feed={memberFeed}
        belowIdentity={viewToggleBar ?? signalsBar ?? undefined}
        siteMasthead
        beforeContent={me ? <>{!isSelf && <ClinicalHomeLine profileId={member.id} name={name} />}{identityExtras}</> : undefined}
      />
      </>
    );
  }

  // Fallback when the page blob hasn't loaded (or the row is unreadable):
  // identity, the member-only pieces, the feed. No About door — that content
  // is the About tab now.
  return (
    <div className="prof">
      {viewToggleBar}
      <div className="prof__head">
        <span className="ava-edit-wrap">
          <Avatar id={member.id} name={name} url={member.avatar_url} size={72} />
          {isSelf && !embedded && (
            <AvatarEditBadge
              hasPhoto={!!member.avatar_url}
              busy={avatarBusy}
              subjectName={name}
              onFile={(f) => void onAvatarFile(f)}
            />
          )}
        </span>
        <h1 className="prof__name">{name}</h1>
        {isBeing && (
          <p className="mprof__being">
            <span className="mprof__being-kind">{member.kind === 'lineage' ? 'wisdom lineage' : member.kind}</span>
            {steward && member.kind !== 'lineage' && (
              <>
                {' · Stewarded by '}
                <Link className="mprof__being-steward" to={steward.to}>{steward.name}</Link>
              </>
            )}
          </p>
        )}
        {member.pronouns && <p className="mprof__pronouns">{member.pronouns}</p>}
        {member.headline && <p className="mprof__headline">{member.headline}</p>}
        {member.bio && <p className="mprof__bio">{member.bio}</p>}
        {/* The website, one quiet line (founder 2026-09-07: the internal
            profile links OUT to the public site, like a website on a social
            profile) — the rich custom content lives there, in-app stays
            Lichen-consistent. */}
        {me && pub?.on && pub.handle && (
          <p className="mprof__site">
            <a className="mprof__site-link" href={domainsForHandle(pub.handle)[0] ? `https://${domainsForHandle(pub.handle)[0]}` : `https://lichen.health/${pub.handle}?preview=1&site=1`}
              target="_blank" rel="noopener">
              {domainsForHandle(pub.handle)[0] ?? `lichen.health/${pub.handle}`} ↗
            </a>
          </p>
        )}
      </div>
      {me && !isSelf && <ClinicalHomeLine profileId={member.id} name={name} />}
      {signalsBar}
      {identityExtras}
      {memberFeed({ showing: true, open: () => {}, guest: !me })}
    </div>
  );
}
