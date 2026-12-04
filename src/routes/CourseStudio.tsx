import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useAuth } from '../auth/AuthProvider';
import { useTopBackFor } from '../lib/topBack';
import { ensureDirectChat } from '../lib/chatApi';
import {
  createCollection, listMyTaughtCourses, loadCourseLearners, courseMinutes, minutesLabel,
  type CollectionRow, type CourseLearner,
} from '../lib/collectionsApi';
import './Courses.css';

/** PROVIDER STUDIO — /courses/teach (builder shift 2026-12-04, Courses build f;
 *  the "Provider Studio" CLAUDE.md long named as not built). A teacher's own
 *  courses in one place: published or private, lessons and time, the next live
 *  session, and the people enrolled — NAMES with a Message door, never a count
 *  badge, never anyone's progress (that stays the learner's). Each row opens
 *  the course or its Admin backstage. */
export default function CourseStudio() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const me = user?.id ?? '';
  useTopBackFor(() => navigate('/courses'));
  const [courses, setCourses] = useState<CollectionRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [learners, setLearners] = useState<Record<string, CourseLearner[]>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!me) return;
    void listMyTaughtCourses().then(setCourses).catch(() => setCourses([]));
  }, [me]);

  async function toggle(id: string) {
    if (open === id) { setOpen(null); return; }
    setOpen(id);
    if (!learners[id]) {
      const l = await loadCourseLearners(id);
      setLearners((cur) => ({ ...cur, [id]: l }));
    }
  }
  async function newCourse() {
    setBusy(true);
    try { const cid = await createCollection('Untitled course', 'course'); navigate(`/collections/${cid}?manage=1`); }
    catch (e) { console.error(e); setBusy(false); }
  }
  async function message(pid: string) {
    try { navigate(`/chat/${await ensureDirectChat(pid)}`); } catch (e) { console.error(e); }
  }

  const today = new Date().toISOString().slice(0, 10);
  const nextSession = (c: CollectionRow) =>
    (c.details.sessions ?? []).filter((s) => s.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const dayLabel = (iso: string) =>
    new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  return (
    <div className="crs crs--studio">
      <header className="myc__head">
        <h1 className="myc__title">Your <em className="display-italic">teaching.</em></h1>
        <p className="myc__sub">Every course you've shaped, published or private — and who has joined each one.</p>
      </header>
      <div className="crs__bar" role="toolbar" aria-label="Your teaching">
        <button className="crs__door" aria-label="Create a course" disabled={busy} onClick={() => void newCourse()}>
          <span className="crs__door-circle"><Icon name="plus" size={14} /></span>
          <em>New course</em>
        </button>
      </div>
      {courses === null ? null : courses.length === 0 ? (
        <p className="crs__empty">You haven't shaped a course yet — tap New course to begin one.</p>
      ) : (
        <div className="crs__studio">
          {courses.map((c) => {
            const mins = minutesLabel(courseMinutes(c.details));
            const ns = nextSession(c);
            const ls = learners[c.id];
            return (
              <div key={c.id} className={'crs__srow' + (open === c.id ? ' is-open' : '')}>
                <button type="button" className="crs__srow-main" onClick={() => void toggle(c.id)} aria-expanded={open === c.id}>
                  <span className="crs__srow-title">{c.name}</span>
                  <span className="crs__srow-meta">
                    <em className={'crs__srow-badge' + (c.is_public ? ' is-public' : '')}>{c.is_public ? 'Published' : 'Private'}</em>
                    {' '}{c.item_count} {c.item_count === 1 ? 'lesson' : 'lessons'}
                    {mins && <> · {mins}</>}
                    {c.space?.name && <> · {c.space.name}</>}
                    {ns && <> · next live {dayLabel(ns.date)}</>}
                  </span>
                  <span className="crs__srow-caret"><Icon name="chevron-right" size={13} /></span>
                </button>
                {open === c.id && (
                  <div className="crs__srow-body">
                    <span className="crs__srow-h">Enrolled</span>
                    {!ls ? null : ls.length === 0 ? (
                      <p className="crs__srow-none">Nobody has joined yet.</p>
                    ) : (
                      <ul className="crs__learners">
                        {ls.map((l) => (
                          <li key={l.profile_id}>
                            <button type="button" className="link-cue crs__learner" onClick={() => navigate(`/members/${l.profile_id}`)}>
                              {l.full_name || 'A member'}
                            </button>
                            {l.profile_id !== me && (
                              <button type="button" className="crs__learner-msg" onClick={() => void message(l.profile_id)}>Message</button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="crs__srow-actions">
                      <button type="button" className="crs__srow-act" onClick={() => navigate(`/collections/${c.id}`)}>Open course</button>
                      <button type="button" className="crs__srow-act" onClick={() => navigate(`/collections/${c.id}?manage=1`)}>Manage</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
