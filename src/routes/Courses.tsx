import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import AssistantDoor from '../components/AssistantDoor';
import { ScrollHintRow } from '../components/ScrollHintRow';
import './Marketplace.css';
import AreaFeed from './AreaFeed';
import OfferingChips from '../components/OfferingChips';
import { useAuth } from '../auth/AuthProvider';
import {
  createCollection, listMyEnrolledCourses, listPublicCollections, loadUpNext, minutesLabel,
  type CollectionRow, type EnrolledCourse, type UpNext,
} from '../lib/collectionsApi';
import './Courses.css';

/** THE COURSES CATALOG (founder 2026-10-05: "audit all the UIs for Courses
 *  platforms (Kajabi, Canvas, etc.) and build out the courses UI to combine
 *  all the best features… adapted to Lichen"). What the platforms converge
 *  on, spoken in Lichen's grammar:
 *   - Canvas's dashboard → a CONTINUE WEAVING rail: every course you're
 *     enrolled in, your progress, one tap back in. Progress is yours alone
 *     — no counts, no leaderboards (the standing doctrine).
 *   - Kajabi/Teachable's storefront → a card CATALOG of published courses:
 *     cover, leader, and the legible offering chips (level · format ·
 *     length · price) the course page already speaks.
 *   - Skool's courses-beside-community → nothing to build: a cohort IS a
 *     real Lichen group, and each card's course page carries its doors.
 *  The old posts stream stays one word-toggle away (Catalog | Feed — the
 *  SpacesDirectory Your/All grammar), and every SCOPED arrival
 *  (?space=/?member=/?identity=) keeps the AreaFeed machinery untouched —
 *  ScopeEmpty/ScopeMore/ScopeBack live there. */
export default function Courses() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const me = user?.id ?? '';
  const [params] = useSearchParams();

  // Scoped sections are the platform through a filter (standing rule) —
  // those arrivals keep the stream and its scope machinery whole. The plain
  // room shows the catalog unless the member chose the Feed toggle.
  const scoped = !!(params.get('space') || params.get('member') || params.get('identity'));
  const feedView = scoped || params.get('view') === 'feed';

  const [mine, setMine] = useState<EnrolledCourse[]>([]);
  const [catalog, setCatalog] = useState<CollectionRow[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [upNext, setUpNext] = useState<UpNext | null>(null);

  useEffect(() => {
    if (feedView) return;
    let live = true;
    void (async () => {
      const [enrolled, pub] = await Promise.all([
        me ? listMyEnrolledCourses() : Promise.resolve([]),
        listPublicCollections(24, 'course'),
      ]);
      if (!live) return;
      setMine(enrolled);
      setCatalog(pub);
      setReady(true);
      // Up next rides after the first paint — never holds the catalog up.
      if (enrolled.length) {
        const nx = await loadUpNext(enrolled).catch(() => null);
        if (live) setUpNext(nx);
      }
    })();
    return () => { live = false; };
  }, [me, feedView]);

  // The rail points at unfinished work first (finished courses sink to the
  // end — "Revisit" is real, but it isn't what the rail is for).
  const rail = useMemo(() => {
    const going = mine.filter((c) => c.total > 0);
    return going.sort((a, b) => Number(a.done >= a.total) - Number(b.done >= b.total));
  }, [mine]);
  const enrolledIds = useMemo(() => new Set(mine.map((c) => c.meta.id)), [mine]);
  const browse = useMemo(() => catalog.filter((c) => !enrolledIds.has(c.id)), [catalog, enrolledIds]);

  async function newCourse() {
    if (!me || busy) return;
    setBusy(true);
    try {
      const cid = await createCollection('Untitled course', 'course');
      navigate(`/collections/${cid}?manage=1`);
    } finally { setBusy(false); }
  }

  if (feedView) {
    return (
      <AreaFeed area="courses" icon="graduation-cap" crumb="Courses"
        title="Lichen" italic="Courses."
        sub="Trainings, workshops, apprenticeships — taught by people your web can vouch for."
        addLabel="Teach" emptyHint="Be the first — tap Teach and offer a course or training."
        mediaLenses structuredKind="course" browse />
    );
  }

  return (
    <div className="crs">
      {/* The section-landing header grammar (Drive's centered title +
          explanation — founder 2026-10-02: "that makes the platform design
          consistent"). */}
      <header className="myc__head">
        <h1 className="myc__title">Lichen <em className="display-italic">Courses.</em></h1>
        <p className="myc__sub">
          Trainings, workshops, apprenticeships — taught by people your web can vouch for.
        </p>
      </header>

      {/* THE DOORS — Marketplace's grammar (founder 2026-12-04): icon
          circles that speak on hover, a gray hairline under them, the AI
          always rightmost. */}
      <ScrollHintRow className="mkt__actions mkt__actions--doors h-scroll" role="toolbar" ariaLabel="Courses tools" gutter>
        <button className="mkt__action mkt__action--door" aria-label="Search courses" data-tip="Search"
          onClick={() => navigate('/search?area=courses')}>
          <span className="mkt__action-circle"><Icon name="search" size={16} /></span>
        </button>
        {me && (
          <button className="mkt__action mkt__action--door" aria-label="Teach a course" data-tip="Teach a course" disabled={busy}
            onClick={() => void newCourse()}>
            <span className="mkt__action-circle"><Icon name="plus" size={16} /></span>
          </button>
        )}
        {me && (
          <button className="mkt__action mkt__action--door" aria-label="Your teaching" data-tip="Your teaching"
            onClick={() => navigate('/courses/teach')}>
            <span className="mkt__action-circle"><Icon name="queue" size={16} /></span>
          </button>
        )}
        <div className="mkt__action mkt__action--door mkt__action--assistant">
          <AssistantDoor section="courses" />
        </div>
      </ScrollHintRow>

      {/* Catalog | Feed — the word-toggle grammar. Feed is the old stream of
          course-area posts; the catalog is the room's new front. */}
      <div className="crs__views" role="tablist" aria-label="Courses view">
        <span className="crs__viewtab is-on" role="tab" aria-selected="true">Catalog</span>
        <Link className="crs__viewtab" role="tab" aria-selected="false" to="/courses?view=feed">Feed</Link>
      </div>

      {!ready && <p className="crs__muted">Loading…</p>}

      {/* UP NEXT — the one next step across every course you're in
          (Duolingo's clarity, none of its streaks), plus a live session
          coming up this week. */}
      {ready && me && upNext && (upNext.lesson || upNext.session) && (
        <section className="crs__section crs__upnext" aria-label="Up next">
          <h2 className="crs__h2">Up next</h2>
          {upNext.lesson && (
            <button className="crs__nextcard" onClick={() => navigate(`/collections/${upNext.lesson!.courseId}`)}>
              <span className="crs__nexticon" aria-hidden><Icon name="graduation-cap" size={16} /></span>
              <span className="crs__nextbody">
                <span className="crs__nexttitle">{upNext.lesson.title}</span>
                <span className="crs__nextmeta">
                  {upNext.lesson.courseName}
                  {upNext.lesson.minutes > 0 ? ` · ${minutesLabel(upNext.lesson.minutes)}` : ''}
                </span>
              </span>
              <span className="crs__railgo">Start</span>
            </button>
          )}
          {upNext.session && (
            <button className="crs__nextcard crs__nextcard--live" onClick={() => navigate(`/collections/${upNext.session!.courseId}`)}>
              <span className="crs__nexticon" aria-hidden><Icon name="calendar" size={16} /></span>
              <span className="crs__nextbody">
                <span className="crs__nexttitle">{upNext.session.title || 'Live session'}</span>
                <span className="crs__nextmeta">
                  {upNext.session.courseName} · {sessionWhen(upNext.session.date, upNext.session.time)}
                </span>
              </span>
            </button>
          )}
        </section>
      )}

      {/* CONTINUE WEAVING — the Canvas-dashboard rail: your courses, your
          progress, one tap back into the next unfinished lesson (the course
          page's own Continue button carries it from there). */}
      {ready && me && rail.length > 0 && (
        <section className="crs__section">
          <h2 className="crs__h2">Continue weaving</h2>
          <div className="crs__rail">
            {rail.map(({ meta, total, done }) => {
              const pct = total ? Math.round((done / total) * 100) : 0;
              const finished = total > 0 && done >= total;
              return (
                <button key={meta.id} className="crs__railcard" onClick={() => navigate(`/collections/${meta.id}`)}>
                  {meta.details.coverUrl
                    ? <img className="crs__railcover" src={meta.details.coverUrl} alt="" loading="lazy" />
                    : <span className="crs__railcover crs__railcover--type" aria-hidden>{meta.name.slice(0, 1)}</span>}
                  <span className="crs__railbody">
                    <span className="crs__railname">{meta.name}</span>
                    <span className="crs__railby">{meta.owner?.full_name ?? 'a member'}</span>
                    <span className="crs__railprog" role="img"
                      aria-label={`${done} of ${total} lessons complete`}>
                      <span className="crs__railbar"><span style={{ width: `${pct}%` }} /></span>
                      <em>{done}/{total}</em>
                    </span>
                  </span>
                  <span className={'crs__railgo' + (finished ? ' is-done' : '')}>
                    {finished ? 'Revisit' : 'Continue'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* THE CATALOG — published courses as cards: cover, leader, and the
          same offering chips the course page speaks. */}
      {ready && (
        <section className="crs__section">
          <h2 className="crs__h2">{rail.length > 0 ? 'All courses' : 'Courses'}</h2>
          {browse.length === 0 && rail.length === 0 ? (
            <p className="crs__muted">
              No published courses yet — be the first: tap Teach and shape one.
            </p>
          ) : browse.length === 0 ? (
            <p className="crs__muted">You&rsquo;re woven into everything published so far.</p>
          ) : (
            <div className="crs__grid">
              {browse.map((c) => (
                <button key={c.id} className="crs__card" onClick={() => navigate(`/collections/${c.id}`)}>
                  {c.details.coverUrl
                    ? <img className="crs__cover" src={c.details.coverUrl} alt="" loading="lazy" />
                    : <span className="crs__cover crs__cover--type" aria-hidden>
                        <Icon name="graduation-cap" size={26} />
                      </span>}
                  <span className="crs__cardbody">
                    <span className="crs__cardname">{c.name}</span>
                    <span className="crs__cardby">
                      led by {c.owner?.full_name ?? 'a member'}
                      {c.space?.name ? ` · ${c.space.name}` : ''}
                    </span>
                    {c.description && <span className="crs__carddesc">{c.description}</span>}
                    <OfferingChips meta={c.details} lessonCount={c.item_count} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** "Today, 6pm" / "Thursday, 10:30am" / "Thursday" — local, plain words. */
function sessionWhen(date: string, time?: string): string {
  const d = new Date(`${date}T12:00:00`);
  const t = new Date(); t.setHours(12, 0, 0, 0);
  const diff = Math.round((d.getTime() - t.getTime()) / 864e5);
  const day = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow'
    : d.toLocaleDateString(undefined, { weekday: 'long' });
  if (!time) return day;
  const [h, m] = time.split(':').map(Number);
  const hh = ((h + 11) % 12) + 1;
  return `${day}, ${hh}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}
