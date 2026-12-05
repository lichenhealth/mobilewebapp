import { trashPost, trashFolder } from '../lib/trashApi';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHead } from '../components/PageHead';
import { Icon } from '../components/Icon';
import { openCourseRoom } from '../lib/courseGuestApi';
import CollapsibleSection from '../components/CollapsibleSection';
import AssistantDoor from '../components/AssistantDoor';
import SiteHeader from '../components/SiteHeader';
import FeedCard from '../components/FeedCard';
import OfferingChips from '../components/OfferingChips';
import type { MyceliumSignals } from '../components/EngagementFooter';
import { useAuth } from '../auth/AuthProvider';
import ComingSoon from '../components/ComingSoon';
import { ensureDirectChat, chatPathForPost } from '../lib/chatApi';
import { deletePost, loadAuthorFeed, loadPostsByIds, type FeedPost } from '../lib/postsApi';
import { postOpenPath, postToCard, weaveProps } from '../lib/feedMapping';
import {
  loadMyWeb, loadMyRecommendations, loadEndorsements, setRecommend, posterTrustKey, trustPostPoster,
} from '../lib/myceliumApi';
import { loadMySaved, setSaved } from '../lib/savedApi';
import { setHidden } from '../lib/hiddenApi';
import {
  myDutiesIn, holdsDuty, createSpaceWithLocation, loadSpaceChatId, loadSpaceMembers,
  listCohorts, createCohort, listMyMemberSpaces, type CohortRow, type MappableSpace,
} from '../lib/spacesApi';
import CategoryPicker, { type Category } from '../components/CategoryPicker';
import { createReminder } from '../lib/remindersApi';
import { supabase } from '../lib/supabase';
import {
  loadCollection, updateCollection, deleteCollection, removeFromCollection, reorderItems,
  addToCollection, loadProgress, enroll, setLessonDone,
  suggestToCollection, listPendingSuggestions, resolveSuggestion,
  type CollectionRow, type OfferingMeta, type CollectionSuggestionRow,
  listCourseNotes, addCourseNote, updateCourseNote, deleteCourseNote, courseFolder,
  type CourseNote, loadCollectionFiles, type FolderFile, createCollection, moveCollection,
  courseMinutes, minutesLabel,
} from '../lib/collectionsApi';
import { startFolderDrag, endFolderDrag, folderDropProps, onFolderDrag } from '../lib/folderDrag';
import { DOC_KIND_ICON, DOC_KIND_LABEL, type ChatDocKind } from '../lib/chatDocsApi';
import { signDriveFiles } from '../lib/driveFilesApi';
import { useCollect } from '../collections/CollectPrompt';
import LessonMaterials, { FileMedia, NO_TAKE_NOTE } from '../components/LessonMaterials';
import { COURSE_KEY, itemDownloadable, coursePriceCents, dollarsLabel, myCoursePayment, startCourseCheckout, payCourseWithCurrentcy,
  claimCoursePayment, listPendingCoursePayments, confirmCoursePayment, type CoursePayState, type PendingCoursePayment } from '../lib/collectionsApi';
import { PAY_METHOD_KINDS, payMethodDoor, realPayMethods, type PayMethod } from '../lib/bookingApi';
import { Bolt } from '../components/CurrentcyCard';
import { myBalance, numericAmount } from '../lib/ledgerApi';
import { listUseRequestsForCollection, type UseRequest } from '../lib/itemUseApi';
import CourseGuestsPanel from '../components/CourseGuestsPanel';
import './CollectionPage.css';

const LEVELS = ['Intro', 'Deepening', 'Advanced'];
const FORMATS = ['Live', 'Self-paced', 'Mixed'];

// "Path" retired member-facing (founder 2026-07-24 — the Library trio is
// Search / Contribute / Organize): kind 'path' reads as an ordered collection.
const kindWord = (k: CollectionRow['kind']) => (k === 'course' ? 'Course' : k === 'path' ? 'Ordered collection' : 'Collection');
/** What one entry is called: course lessons vs collection pieces. */
const itemWord = (k: CollectionRow['kind']) => (k === 'course' ? 'lesson' : 'piece');

/** A collection — a private folder, a published playlist, or (with kind
 *  course/path) a structured offering: ordered lessons, a legible header, and
 *  per-learner progress. The curator arranges; learners enroll and tick along. */
export default function CollectionPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { promptSaved, openPicker } = useCollect();
  const { user, isAdmin } = useAuth();
  const me = user?.id ?? '';

  const [meta, setMeta] = useState<CollectionRow | null>(null);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [ready, setReady] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [myWebSet, setMyWebSet] = useState<Set<string>>(new Set());
  const [myMyc, setMyMyc] = useState<Set<string>>(new Set());
  const [myRecs, setMyRecs] = useState<Set<string>>(new Set());
  const [mySaves, setMySaves] = useState<Set<string>>(new Set());
  const [overlays, setOverlays] = useState<Record<string, MyceliumSignals>>({});
  // learner progress
  const [enrolled, setEnrolled] = useState(false);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [lastDoneAt, setLastDoneAt] = useState<string | null>(null);
  const [wovenShared, setWovenShared] = useState('');
  // owner editing
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newModuleName, setNewModuleName] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [form, setForm] = useState<OfferingMeta>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // curator lesson picker (add your own posts as lessons) — doubles as the
  // SUGGEST picker for everyone else (their pick becomes a pending suggestion)
  const [pickOpen, setPickOpen] = useState(false);
  const [myPosts, setMyPosts] = useState<FeedPost[]>([]);
  const [picksLoaded, setPicksLoaded] = useState(false);
  const [pickQ, setPickQ] = useState('');
  // scoped stewardship: a space collection is editable by its duty-holders
  const [spaceDuty, setSpaceDuty] = useState(false);
  // member suggestions (pieces + organizational notes)
  const [suggestions, setSuggestions] = useState<CollectionSuggestionRow[]>([]);
  const [suggPosts, setSuggPosts] = useState<FeedPost[]>([]);
  const [suggNote, setSuggNote] = useState('');
  const [suggSent, setSuggSent] = useState(false);
  const [folderFiles, setFolderFiles] = useState<FolderFile[]>([]);
  // NESTED FOLDERS (founder 2026-11-19): the folders above this one (top
  // first) and the ones sitting inside it.
  const [trail, setTrail] = useState<{ id: string; name: string }[]>([]);
  const [subs, setSubs] = useState<{ id: string; name: string; item_count: number }[]>([]);
  // DRAG A FOLDER OUT OR IN (founder 2026-11-19 — "if you create a folder
  // within a folder, but drag it out to general, it becomes a general
  // folder… just like on apple desktop"). Mouse drags; the targets are the
  // path above (Drive = the top) and the other folders inside this one.
  const [dragSub, setDragSub] = useState<string | null>(null);
  const [subHot, setSubHot] = useState<string | null>(null);
  const [subNote, setSubNote] = useState('');
  useEffect(() => onFolderDrag(setDragSub), []);
  const [newSubOpen, setNewSubOpen] = useState(false);
  const [newSubName, setNewSubName] = useState('');

  const load = useCallback(async () => {
    setReady(false);
    const [col, prog, { web, vouched: myc }, recs, saves] = await Promise.all([
      loadCollection(id), loadProgress(id), loadMyWeb(), loadMyRecommendations(), loadMySaved(),
    ]);
    if (!col) { setMeta(null); setReady(true); return; }
    const ov = await loadEndorsements(col.posts, { web, vouched: myc });
    let duty = false;
    if (col.meta.space_id && me) {
      const mine = await myDutiesIn(col.meta.space_id);
      duty = holdsDuty(mine?.role, mine?.duties, col.meta.kind === 'course' ? 'courses' : 'library');
    }
    const suggs = me ? await listPendingSuggestions(id) : [];
    const suggIds = suggs.map((s) => s.post_id).filter((p): p is string => !!p);
    setSuggestions(suggs);
    setSuggPosts(suggIds.length ? await loadPostsByIds(suggIds) : []);
    setSpaceDuty(duty);
    setMeta(col.meta); setPosts(col.posts);
    setFolderFiles(await loadCollectionFiles(id));
    // The way up: walk parent_id (each read rides RLS — a parent you can't
    // see simply ends the trail). The way down: folders sitting inside.
    const up: { id: string; name: string }[] = [];
    let cur = col.meta.parent_id;
    for (let i = 0; cur && i < 12; i++) {
      const { data: pr } = await supabase.from('collections').select('id, name, parent_id').eq('id', cur).maybeSingle();
      if (!pr) break;
      const r = pr as { id: string; name: string; parent_id: string | null };
      up.unshift({ id: r.id, name: r.name });
      cur = r.parent_id;
    }
    setTrail(up);
    const { data: kids } = await supabase.from('collections')
      .select('id, name, collection_items(count)').eq('parent_id', id).order('name');
    setSubs(((kids as { id: string; name: string; collection_items: { count: number }[] }[] | null) ?? [])
      .map((k) => ({ id: k.id, name: k.name, item_count: k.collection_items?.[0]?.count ?? 0 })));
    setName(col.meta.name); setDescription(col.meta.description ?? ''); setForm(col.meta.details ?? {});
    setEnrolled(prog.enrolled); setDone(prog.done); setLastDoneAt(prog.lastDoneAt ?? null);
    setMyWebSet(web); setMyMyc(myc); setMyRecs(recs); setMySaves(saves); setOverlays(ov);
    setReady(true);
  }, [id, me]);
  useEffect(() => { void load(); }, [load]);

  /** The three content promises. Absent = open; the legacy bundled
   *  `protectedTeaching` flag closes all three, so old courses keep the
   *  promise they were published under. */
  function promises(d: OfferingMeta) {
    const legacy = !!d.protectedTeaching;
    return {
      shareable:    legacy ? false : d.shareable !== false,
      downloadable: legacy ? false : d.downloadable !== false,
      aiReadable:   legacy ? false : d.aiReadable !== false,
    };
  }
  const isOwner = !!me && meta?.owner_id === me;
  // The curators: the human who made it + any space admin stewarding this duty.
  const canEdit = isOwner || spaceDuty;
  /** ADMIN VIEW vs PUBLIC VIEW (founder 2026-08-15): a course page used to
   *  wear its whole toolbox — Edit / Add lessons / New cohort / Make private /
   *  Delete — in front of every learner. Same split as Profile and a space's
   *  backstage now: `?manage=1` is where everything is edited, in the same
   *  CollapsibleSection accordion, and the page itself reads as the course.
   *  One "Manage this course" pill is the door. */
  const [pageParams] = useSearchParams();
  const managing = canEdit && pageParams.get('manage') === '1';

  // PAID COURSES (founder 2026-12-04): a priced course enrolls by paying —
  // card through Lichen's Stripe, or the learner's own Current-cy.
  const priceCents = coursePriceCents(meta?.details);
  const mustPay = !!me && !!priceCents && !enrolled && !canEdit;
  const [payOpen, setPayOpen] = useState(false);
  // My asks to use other people's items in this course (shown to its makers).
  const [useReqs, setUseReqs] = useState<UseRequest[]>([]);
  const reloadUseReqs = useCallback(async () => { setUseReqs(canEdit ? await listUseRequestsForCollection(id) : []); }, [canEdit, id]);
  useEffect(() => { void reloadUseReqs(); }, [reloadUseReqs]);
  const afterServerChange = useCallback(async () => { await Promise.all([load(), reloadUseReqs(), reloadFiles()]); }, [load, reloadUseReqs]);  // eslint-disable-line react-hooks/exhaustive-deps
  const [chargeText, setChargeText] = useState('');
  useEffect(() => {
    const c = coursePriceCents(meta?.details);
    setChargeText(c ? String(c % 100 === 0 ? c / 100 : (c / 100).toFixed(2)) : '');
  }, [meta?.details]);
  const [payState, setPayState] = useState<CoursePayState>(null);
  const [directKind, setDirectKind] = useState<string | null>(null);
  const [directNote, setDirectNote] = useState('');
  // Makers: off-platform payments waiting to be confirmed.
  const [pendingPays, setPendingPays] = useState<PendingCoursePayment[]>([]);
  const reloadPendingPays = useCallback(async () => { setPendingPays(canEdit ? await listPendingCoursePayments(id) : []); }, [canEdit, id]);
  useEffect(() => { void reloadPendingPays(); }, [reloadPendingPays]);
  // A "they say they paid" bell lands on ?manage=1#payments — open Cost & access there.
  useEffect(() => {
    if (!managing || window.location.hash !== '#payments' || !pendingPays.length) return;
    setOpenSects((cur) => new Set(cur).add('cost'));
    window.setTimeout(() => document.getElementById('payments')?.scrollIntoView({ block: 'center' }), 300);
  }, [managing, pendingPays.length]);
  // People outside Lichen (guest learners): their ask count rides the section meta.
  const [guestCount, setGuestCount] = useState<{ waiting: number; total: number }>({ waiting: 0, total: 0 });
  const onGuestCount = useCallback((waiting: number, total: number) => setGuestCount({ waiting, total }), []);
  const [myName, setMyName] = useState('');
  useEffect(() => {
    if (!canEdit || !me) return;
    void supabase.from('profiles').select('full_name').eq('id', me).maybeSingle().then(({ data }) => setMyName((data as { full_name?: string } | null)?.full_name ?? ''));
  }, [canEdit, me]);
  useEffect(() => {
    if (!managing || window.location.hash !== '#guests') return;
    setOpenSects((cur) => new Set(cur).add('guests'));
    window.setTimeout(() => document.getElementById('colp-guests')?.scrollIntoView({ block: 'start' }), 300);
  }, [managing]);
  const [balance, setBalance] = useState<number | null>(null);
  const justPaid = pageParams.get('paid') === '1';
  useEffect(() => {
    if (!mustPay || !me) return;
    let live = true;
    void Promise.all([myCoursePayment(id), myBalance(me)]).then(([st, b]) => { if (live) { setPayState(st); setBalance(b); } });
    return () => { live = false; };
  }, [mustPay, me, id]);
  // Back from Stripe: the webhook lands a breath later — re-read until enrolled.
  useEffect(() => {
    if (!justPaid || enrolled) return;
    let n = 0;
    const t = window.setInterval(() => { n++; void load(); if (n >= 10) window.clearInterval(t); }, 2500);
    return () => window.clearInterval(t);
  }, [justPaid, enrolled, load]);
  // Accordion state — independent sections, same as Profile/SpaceProfile.
  const [openSects, setOpenSects] = useState<Set<string>>(new Set());
  const toggleSect = (k: string) => setOpenSects((cur) => {
    const next = new Set(cur);
    if (next.has(k)) next.delete(k); else next.add(k);
    return next;
  });

  // ── Canvas-style modules (founder + Melanie 2026-07-26): named groups of
  // lessons, stored in details.modules — display groups + owner assignment.
  const lessonGroups = useMemo(() => {
    const mods = meta?.details.modules ?? [];
    if (meta?.kind !== 'course' || mods.length === 0) {
      return [{ title: 'Lessons', posts }];
    }
    const byId = new Map(posts.map((p) => [p.id, p]));
    const used = new Set<string>();
    const gs = mods.map((m) => {
      const inMod = m.ids.map((pid) => byId.get(pid)).filter((p): p is FeedPost => !!p);
      inMod.forEach((p) => used.add(p.id));
      return { title: m.title, posts: inMod };
    });
    const rest = posts.filter((p) => !used.has(p.id));
    if (rest.length) gs.push({ title: 'More lessons', posts: rest });
    return gs.filter((g) => g.posts.length > 0 || true);
  }, [posts, meta]);
  const showModules = meta?.kind === 'course' && (meta?.details.modules?.length ?? 0) > 0;

  async function saveDetails(next: OfferingMeta) {
    await updateCollection(id, { details: next });
    setMeta((m) => (m ? { ...m, details: next } : m));
    setForm(next);
  }
  const moduleOf = (pid: string): string =>
    (meta?.details.modules ?? []).find((m) => m.ids.includes(pid))?.title ?? '';
  async function setLessonModule(pid: string, title: string) {
    if (!meta) return;
    const mods = (meta.details.modules ?? []).map((m) => ({
      title: m.title,
      ids: m.ids.filter((x) => x !== pid),
    }));
    if (title) mods.find((m) => m.title === title)?.ids.push(pid);
    await saveDetails({ ...meta.details, modules: mods });
  }
  async function addModule() {
    const nm = newModuleName.trim();
    if (!nm || !meta) return;
    if ((meta.details.modules ?? []).some((m) => m.title === nm)) { setNewModuleName(''); return; }
    await saveDetails({ ...meta.details, modules: [...(meta.details.modules ?? []), { title: nm, ids: [] }] });
    setNewModuleName('');
  }
  async function removeModule(title: string) {
    if (!meta) return;
    await saveDetails({
      ...meta.details,
      modules: (meta.details.modules ?? []).filter((m) => m.title !== title),
    });
  }
  // The course circle: a REAL Lichen group — chat, events, and find-a-time
  // come along for free; joining runs through the group's own consent flow.
  async function createCircle() {
    if (!meta || !me) return;
    const gid = await createSpaceWithLocation(me, `${meta.name} Circle`, 'group', '', null);
    await saveDetails({ ...meta.details, circleId: gid });
  }
  // Cohorts: many turns of one course, each a real group with its own chat,
  // calendar and consented membership (founder 2026-07-28).
  // YOUR NOTEBOOK ON THIS COURSE (founder 2026-08-15) — private, tied to the
  // course so it's waiting where you left it, and the course's own Drive
  // folder is named beside it so Drive organizes itself as you go.
  const [notes, setNotes] = useState<CourseNote[]>([]);
  // Which piece's notepad is open (null = none). Notes are per-lesson when
  // taken from a row, course-wide when taken from the summary at the top.
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [folder, setFolder] = useState<{ id: string; name: string } | null>(null);
  const notesOn = (postId: string | null) => notes.filter((n) => n.post_id === postId);
  useEffect(() => {
    if (!me || !id) return;
    let live = true;
    void listCourseNotes(id).then((n) => { if (live) setNotes(n); }).catch(console.error);
    void courseFolder(id).then((f) => { if (live) setFolder(f); }).catch(console.error);
    return () => { live = false; };
  }, [me, id, enrolled]);
  const [cohorts, setCohorts] = useState<CohortRow[]>([]);
  const [cohortOpen, setCohortOpen] = useState(false);
  const [cohortTerm, setCohortTerm] = useState('');
  useEffect(() => {
    if (!id) return;
    let live = true;
    void listCohorts(id).then((c) => { if (live) setCohorts(c); });
    return () => { live = false; };
  }, [id]);
  // The cohort this learner actually belongs to (or the only one going) —
  // its chat, calendar and people are the course's real facilities.
  const [myCohort, setMyCohort] = useState<{ id: string; name: string; chatId: string | null; member: boolean } | null>(null);
  useEffect(() => {
    const cid = cohorts[0]?.id ?? meta?.details.circleId;
    if (!cid) { setMyCohort(null); return; }
    let live = true;
    void (async () => {
      const [chatId, members] = await Promise.all([
        loadSpaceChatId(cid).catch(() => null),
        loadSpaceMembers(cid).catch(() => []),
      ]);
      if (live) setMyCohort({
        id: cid,
        name: cohorts[0]?.term || cohorts[0]?.name || 'Cohort',
        chatId,
        member: !!me && members.some((m) => m.profile_id === me),
      });
    })();
    return () => { live = false; };
  }, [cohorts, meta?.details.circleId, me]);

  // Signed-out readers get the website chrome (founder 2026-07-30): the
  // persistent site nav instead of the app's bars — nobody gets marooned.
  useEffect(() => {
    if (me) return;
    document.documentElement.classList.add('is-public-page');
    return () => document.documentElement.classList.remove('is-public-page');
  }, [me]);

  async function startCohort() {
    if (!meta || !me) return;
    const gid = await createCohort(me, id, meta.name, cohortTerm);
    setCohortOpen(false); setCohortTerm('');
    setCohorts(await listCohorts(id));
    navigate(`/spaces/${gid}`);
  }

  const structured = meta?.kind === 'course' || meta?.kind === 'path';
  const firstUnfinished = useMemo(() => posts.find((p) => !done.has(p.id)) ?? posts[0], [posts, done]);
  const pct = posts.length ? Math.round((done.size / posts.length) * 100) : 0;

  // ── THE PLAYER (founder 2026-10-05, the courses-UI rebuild — what
  // Teachable/Kajabi/Thinkific converge on): at desktop widths a structured
  // offering reads curriculum-left / lesson-right, the open lesson in an
  // embedded pane (?embed=1 — the proven page-beside-conversation idiom;
  // App.tsx stands the chrome down), with "Complete and continue" as the
  // one advance gesture. Phones keep the syllabus → full-page walk.
  // The media query is WATCHED, never sampled once (ChatThread's rule).
  const [wide, setWide] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1100px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1100px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const [sel, setSel] = useState<string | null>(null);
  // A lesson's material open in the pane (null = the lesson itself).
  const [selMat, setSelMat] = useState<FolderFile | null>(null);
  const [selMatUrl, setSelMatUrl] = useState<string | null>(null);
  useEffect(() => {
    setSelMatUrl(null);
    if (!selMat || selMat.type !== 'file' || !selMat.path) return;
    let live = true;
    void signDriveFiles([selMat.path]).then((m) => { if (live) setSelMatUrl(m[selMat.path!] ?? null); });
    return () => { live = false; };
  }, [selMat]);
  const reloadFiles = useCallback(async () => { setFolderFiles(await loadCollectionFiles(id)); }, [id]);
  useEffect(() => {
    if (!structured || sel || posts.length === 0) return;
    setSel((firstUnfinished ?? posts[0]).id);
  }, [structured, sel, posts, firstUnfinished]);
  const playerMode = structured && !managing && wide && posts.length > 0;
  const selPost = playerMode ? posts.find((p) => p.id === sel) ?? null : null;
  const embedPath = (p: FeedPost) => {
    const base = postOpenPath(p);
    return base + (base.includes('?') ? '&' : '?') + 'embed=1';
  };
  // Another unfinished lesson besides the one on screen — forward first,
  // then wrapping back to anything skipped.
  const nextUnfinished = selPost
    ? posts.slice(posts.indexOf(selPost) + 1).find((p) => !done.has(p.id))
      ?? posts.find((p) => !done.has(p.id) && p.id !== selPost.id)
    : undefined;
  function completeAndContinue() {
    if (!selPost) return;
    if (!done.has(selPost.id)) toggleLesson(selPost.id);
    if (nextUnfinished) { setSel(nextUnfinished.id); setSelMat(null); }
  }

  // ── SESSIONS + AUDIENCE (founder 2026-10-05: "integrate calendar into the
  // duration section… cal invites if it's not self paced. Then have an
  // audience section… Lichen, Mycelium, Communities, Groups, or identities…
  // a custom field… auto pull in identities as you type… recommend the
  // person suggest new identities"). The identity vocabulary feeds the
  // audience picker AND the typed-profile auto-pull; a member's spaces feed
  // the community/group picker.
  const [idCats, setIdCats] = useState<Category[]>([]);
  useEffect(() => {
    if (!managing || !structured) return;
    let live = true;
    void supabase.from('categories').select('*').eq('domain', 'identity').order('sort')
      .then(({ data }) => { if (live) setIdCats((data as Category[] | null) ?? []); });
    return () => { live = false; };
  }, [managing, structured]);
  const [mySpaces, setMySpaces] = useState<MappableSpace[]>([]);
  useEffect(() => {
    if (!managing || !structured || !me) return;
    void listMyMemberSpaces(me).then(setMySpaces).catch(() => {});
  }, [managing, structured, me]);
  const aud = form.audience;
  // The picker speaks category IDS; storage speaks NAMES (the identity_tags
  // doctrine) — map at the boundary, both ways.
  const audIdentityIds = useMemo(() => {
    const names = new Set((aud?.identities ?? []).map((n) => n.toLowerCase()));
    return idCats.filter((c) => names.has(c.name.toLowerCase())).map((c) => c.id);
  }, [aud, idCats]);
  const setAudienceIdentities = (ids: string[]) => {
    const names = ids.map((id) => idCats.find((c) => c.id === id)?.name)
      .filter((n): n is string => !!n);
    setForm((f) => ({ ...f, audience: { kind: 'identities', identities: names } }));
  };
  // AUTO-PULL: identities the typed profile names, not yet attached —
  // deterministic word-bounded matching (the smartSearch idiom, no AI call).
  const detectedIdents = useMemo(() => {
    const text = form.forWhom ?? '';
    if (!text.trim() || idCats.length === 0) return [];
    const have = new Set((form.audience?.identities ?? []).map((n) => n.toLowerCase()));
    return idCats.filter((c) => {
      if (have.has(c.name.toLowerCase())) return false;
      const esc = c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${esc}s?\\b`, 'i').test(text);
    }).slice(0, 4);
  }, [form.forWhom, form.audience, idCats]);
  const sessions = form.sessions ?? [];
  const setSessions = (next: NonNullable<OfferingMeta['sessions']>) =>
    setForm((f) => ({ ...f, sessions: next.length ? next : undefined }));
  const durLabel = (m: number) => (m < 60 ? `${m} min` : m === 60 ? '1 hour' : m % 60 === 0 ? `${m / 60} hours` : `${m / 60} hours`);
  // The viewer putting a session on THEIR calendar — the care-plan
  // Add-to-calendar shape: a private reminder, one deliberate tap each.
  const todayIso = new Date().toISOString().slice(0, 10);
  const [sessOnCal, setSessOnCal] = useState<Set<number>>(new Set());
  const sessLabel = (s: NonNullable<OfferingMeta['sessions']>[number]) => {
    const d = new Date(s.date + 'T12:00:00');
    const day = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    if (!s.time) return day;
    const [h, m] = s.time.split(':').map(Number);
    const t0 = new Date(d); t0.setHours(h, m, 0, 0);
    let lbl = `${day} · ${t0.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
    if (s.durationMin) {
      const t1 = new Date(t0.getTime() + s.durationMin * 60000);
      lbl += ` – ${t1.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
    }
    return lbl;
  };
  async function addSessionToCal(i: number) {
    const s = (meta?.details.sessions ?? [])[i];
    if (!me || !s || !meta) return;
    const [h, mm] = (s.time ?? '0:0').split(':').map(Number);
    try {
      await createReminder(me, {
        title: `${meta.name}${s.title ? ` — ${s.title}` : s.time ? '' : ' session'}`,
        date: s.date, atMin: s.time ? h * 60 + mm : null, leadMin: 0, recurrence: null,
      });
      setSessOnCal((cur) => new Set(cur).add(i));
    } catch (e) { console.error(e); }
  }
  async function addAllSessions() {
    const list = meta?.details.sessions ?? [];
    for (let i = 0; i < list.length; i++) {
      if (list[i].date >= todayIso && !sessOnCal.has(i)) await addSessionToCal(i);
    }
  }

  async function act(fn: () => Promise<void>) {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError((e as Error)?.message || 'Something went wrong.'); }
    setBusy(false);
  }

  // One rule for every feed's chat door (founder 2026-08-17): a post in a
  // space's voice opens the conversation WITH that space, answered by the
  // admin who wrote it; a personal post opens the DM. The post rides along.
  async function messageAbout(post: { id: string; author_id: string; author_space_id?: string | null }) {
    try { navigate(await chatPathForPost(post)); }
    catch (e) { console.error(e); alert('Could not open the chat: ' + (e instanceof Error ? e.message : String(e))); }
  }

  // Start / Continue: enroll (once), then open the first unfinished lesson.
  async function startOrContinue() {
    if (!firstUnfinished) return;
    if (mustPay) { setPayOpen(true); return; }
    if (!enrolled) { await enroll(id); setEnrolled(true); }
    // In the player the next lesson opens in the pane right here.
    if (playerMode) { setSel(firstUnfinished.id); return; }
    navigate(postOpenPath(firstUnfinished));
  }

  function toggleLesson(postId: string) {
    if (mustPay) { setPayOpen(true); return; }
    const next = !done.has(postId);
    setDone((cur) => { const s = new Set(cur); if (next) s.add(postId); else s.delete(postId); return s; });
    if (!enrolled && next) setEnrolled(true);
    if (next) setLastDoneAt(new Date().toISOString());
    void setLessonDone(id, postId, next).catch((e) => { console.error(e); void load(); });
  }

  // Owner reorder — swap a lesson with its neighbour and persist the new order.
  function move(index: number, dir: -1 | 1) {
    const j = index + dir;
    if (j < 0 || j >= posts.length) return;
    const next = posts.slice();
    [next[index], next[j]] = [next[j], next[index]];
    setPosts(next);
    void reorderItems(id, next.map((p) => p.id)).catch((e) => { console.error(e); void load(); });
  }

  // Curator: pull your own posts in as lessons. Non-curators use the same
  // picker to SUGGEST a piece instead.
  async function openLessonPicker() {
    const opening = !pickOpen;
    setPickOpen(opening);
    if (opening && !picksLoaded && me) {
      setMyPosts(await loadAuthorFeed({ profileId: me }));
      setPicksLoaded(true);
    }
  }
  const inCourse = useMemo(() => new Set(posts.map((p) => p.id)), [posts]);
  const suggested = useMemo(
    () => new Set(suggestions.filter((s) => s.post_id).map((s) => s.post_id as string)),
    [suggestions]);
  const pickable = useMemo(() => {
    const q = pickQ.trim().toLowerCase();
    return myPosts.filter((p) => !inCourse.has(p.id) && !suggested.has(p.id)
      && (!q || (p.title ?? '').toLowerCase().includes(q) || p.body.toLowerCase().includes(q)));
  }, [myPosts, inCourse, suggested, pickQ]);
  async function addLesson(p: FeedPost) {
    if (canEdit) {
      await addToCollection(id, p.id);
      setPosts((cur) => [...cur, p]);
    } else {
      await suggestToCollection(id, { postId: p.id });
      setSuggSent(true);
      void load();
    }
  }
  async function sendNote() {
    if (!suggNote.trim()) return;
    await suggestToCollection(id, { note: suggNote });
    setSuggNote(''); setSuggSent(true);
    void load();
  }
  async function decideSuggestion(sid: string, accept: boolean) {
    await resolveSuggestion(sid, accept);
    setSuggestions((cur) => cur.filter((s) => s.id !== sid));
    if (accept) void load();
  }
  const suggPostOf = (pid: string | null) => suggPosts.find((p) => p.id === pid);

  // THE WAY OUT (founder 2026-10-02: "no back button once you're in a folder
  // … so you get stuck"): /collections/:id is NOT a section route, so the
  // TopBar draws no arrow above it — the one-back rule says the page carries
  // its own chip, worded where it can be. Your own folder's home is Drive;
  // anything else (a space's shelf, someone's published collection) gets the
  // plain history back, PostPage's shape.
  const ownFolder = !!me && !!meta && meta.owner_id === me && !meta.space_id;
  async function moveSub(subId: string, to: string | null, where: string) {
    const f = subs.find((x) => x.id === subId);
    if (!f) return;
    setSubs((cur) => cur.filter((x) => x.id !== subId));
    try {
      await moveCollection(subId, to);
      setSubNote(`Moved “${f.name}” to ${where} ✓`);
    } catch (e) {
      setSubs((cur) => [...cur, f].sort((a, b) => a.name.localeCompare(b.name)));
      setSubNote(e instanceof Error ? e.message : 'Could not move it.');
    }
  }
  const back = () => {
    // Inside another folder, the way back is one level up.
    if (trail.length > 0) { navigate(`/collections/${trail[trail.length - 1].id}`); return; }
    if (ownFolder) { navigate('/drive'); return; }
    if (window.history.length > 1) navigate(-1);
    else navigate('/home');
  };
  const backChip = me && (
    <PageHead onBack={back} />
  );

  if (!ready) return <div className="colp"><p className="colp__muted">Loading…</p></div>;
  if (!meta) {
    return (
      <div className="colp">
        <PageHead />
        <p className="colp__muted">This page isn&rsquo;t available.</p>
      </div>
    );
  }
  // Courses are OFFLINE while they're made better (founder 2026-08-25) —
  // the /courses room shows Coming Soon, and a course reached by any other
  // door (a feed door-post, a cohort's Course door, Drive) says the same.
  // Plain collections and Drive folders are untouched. Delete with the
  // route gate in App.tsx when Courses reopen.
  if (meta.kind === 'course' && !isAdmin) {
    return <ComingSoon icon="graduation-cap" title="Courses." line="Trainings, workshops and apprenticeships are being tended before they open. Check back soon." />;
  }

  // What the header says about the three promises — named plainly, so a
  // student reads exactly which door is shut rather than one blanket word.
  const pr = promises(meta.details);
  // No downloads, piece by piece (the piece's own choice, else the course
  // default) — for everyone but the course's own makers.
  const noTakeFor = (f: FolderFile | null) => !!f && f.type === 'file' && !canEdit && !itemDownloadable(meta.details, `${f.type}:${f.id}`);
  const closed = [
    !pr.shareable && 'Sharing',
    !pr.downloadable && 'Downloads',
    !pr.aiReadable && 'AI',
  ].filter(Boolean) as string[];
  const closedCount = closed.length;
  const closedLabel = closed.length === 3 ? 'Sharing, downloads & AI'
    : closed.join(' & ');

  const editing = managing;
  // ONE SAVE for the whole backstage (founder 2026-08-15: streamline the
  // controls) — sections edit local state, the bar at the foot commits it.
  const dirty = !!meta && (
    name !== meta.name
    || description !== (meta.description ?? '')
    || JSON.stringify(form) !== JSON.stringify(meta.details ?? {})
  );
  function resetForm() {
    if (!meta) return;
    setName(meta.name);
    setDescription(meta.description ?? '');
    setForm(meta.details ?? {});
    const c = coursePriceCents(meta.details);
    setChargeText(c ? String(c % 100 === 0 ? c / 100 : (c / 100).toFixed(2)) : '');
  }
  async function saveMeta() {
    if (!meta) return;
    const patch = { name: name.trim(), description: description.trim() || null, details: form };
    await updateCollection(id, patch);
    setMeta((m) => (m ? { ...m, ...patch } : m));
  }

  return (
    <>
    {!me && <SiteHeader />}
    {/* colp--player widens the 720px column so the lesson pane gets real
        room (the .prof is-space precedent — a modifier, never the base). */}
    <div className={'colp' + (playerMode ? ' colp--player' : '')}>
      {backChip}
      {/* ONE TOP ROW (founder 2026-08-15): the view toggle sits where Profile
          and a space put theirs — top left, in BOTH views, so Admin is a
          place you switch to rather than a pill buried under the content —
          and the way into the course sits opposite it, top right. */}
      {(canEdit || (structured && me && posts.length > 0)) && (
        <div className="colp__topbar">
          {canEdit ? (
            <div className="colp__viewtoggle" role="tablist">
              <button className={'colp__viewtab' + (managing ? ' is-on' : '')} role="tab"
                aria-selected={managing}
                onClick={() => navigate(`/collections/${id}?manage=1`)}>Admin</button>
              <button className={'colp__viewtab' + (!managing ? ' is-on' : '')} role="tab"
                aria-selected={!managing}
                onClick={() => navigate(`/collections/${id}`)}>
                {kindWord(meta.kind)} view
              </button>
            </div>
          ) : <span />}
          {structured && !managing && me && posts.length > 0 && (
            <div className="colp__learn">
              {enrolled && (
                /* The Kajabi-style progress block, in miniature: a real bar,
                   not just the count (founder 2026-10-05, the courses-UI
                   rebuild). */
                <span className="colp__progress colp__progress--head" role="img"
                  aria-label={`${done.size} of ${posts.length} complete`}>
                  <span className="colp__progress-bar"><span style={{ width: `${pct}%` }} /></span>
                  <span className="colp__progress-label">{done.size}/{posts.length}</span>
                </span>
              )}
              <button className="btn btn-primary colp__start" onClick={() => void act(startOrContinue)} disabled={busy}>
                {!enrolled ? (mustPay ? `Enroll · ${dollarsLabel(priceCents!)}` : meta.kind === 'course' ? 'Start course' : 'Start') : pct === 100 ? 'Revisit' : 'Continue'}
              </button>
              {(enrolled || canEdit) && (
                <button type="button" className="colp__room" data-tip="Course room" aria-label="Open the course room"
                  onClick={() => void openCourseRoom(id).then((c) => navigate(`/chat/${c}`)).catch((e) => alert(e instanceof Error ? e.message : String(e)))}>
                  <Icon name="chat" size={16} />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <header className="colp__head">
        {meta.details.coverUrl && (
          <img className="colp__cover" src={meta.details.coverUrl} alt="" />
        )}
        <p className="colp__crumb">
          <Icon name={meta.kind === 'course' ? 'book' : 'bookmark'} size={11} />
          <span>{kindWord(meta.kind)}</span>
          <em className={'colp__badge' + (meta.is_public ? ' is-public' : '')}>
            {meta.is_public ? 'Published' : structured ? 'Draft' : 'Private'}
          </em>
        </p>
        {(trail.length > 0 || (ownFolder && subs.length > 0)) && (
          <nav className="colp__trail" aria-label="Folder path">
            {ownFolder && <><Link className={'link-cue colp__trailstop' + (subHot === 'top' ? ' is-droptarget' : '')} to="/drive"
              {...folderDropProps('top', subHot, setSubHot, (d) => subs.some((x) => x.id === d), (d) => void moveSub(d, null, 'the top of Drive'))}>Drive</Link><span aria-hidden="true"> / </span></>}
            {trail.map((t) => (
              <span key={t.id}><Link className={'link-cue colp__trailstop' + (subHot === t.id ? ' is-droptarget' : '')} to={`/collections/${t.id}`}
                {...folderDropProps(t.id, subHot, setSubHot, (d) => canEdit && subs.some((x) => x.id === d), (d) => void moveSub(d, t.id, `“${t.name}”`))}>{t.name}</Link><span aria-hidden="true"> / </span></span>
            ))}
          </nav>
        )}
        <h1 className="colp__title display-italic">{meta.name}</h1>
        <p className="colp__by">
          {meta.space_id && (
            <><Link to={`/spaces/${meta.space_id}`}>{meta.space?.name ?? 'a space'}</Link>{' · '}</>
          )}
          {meta.kind === 'course' ? 'led by' : meta.kind === 'path' ? 'organized by' : 'curated by'}{' '}
          <Link to={`/members/${meta.owner_id}`}>{meta.owner?.full_name ?? 'a member'}</Link>
          {' · '}{posts.length} {itemWord(meta.kind)}{posts.length === 1 ? '' : 's'}
        </p>
        {meta.description && <p className="colp__desc">{meta.description}</p>}
        {structured && <OfferingChips meta={meta.details} lessonCount={posts.length} itemWord={itemWord(meta.kind)} />}
        {meta.kind === 'course' && closedCount > 0 && (
          /* One line by default; the WHY opens underneath — in the teacher's
             own words when they wrote some (founder 2026-08-05). */
          <div className="colp__protect">
            <button className="colp__protect-head" onClick={() => setWhyOpen((o) => !o)}
              aria-expanded={whyOpen}>
              <span><strong>{closedLabel}</strong> &mdash; held closed</span>
              <Icon name={whyOpen ? 'chevron-left' : 'chevron-right'} size={13} />
            </button>
            {whyOpen && (
              <p className="colp__protect-why">
                {meta.details.protectedNote?.trim()
                  || "This course stays in the room: no downloads, every recording watermarked with the viewer's name, and never read by any assistant — a standing promise, made by the teacher, kept by the platform."}
              </p>
            )}
          </div>
        )}
        {/* WOVEN (builder shift 2026-12-04, Courses build e — Thinkific's
            certificate, minus the credential claim): finishing every lesson
            earns a quiet closing card — the course, its teacher, the day.
            No score. Shared only if the learner chooses to. */}
        {structured && !managing && enrolled && posts.length > 0 && pct === 100 && (
          <div className="colp__woven">
            <span className="colp__week-kicker">Woven</span>
            <span className="colp__woven-title">{meta.name}</span>
            <span className="colp__woven-sub">
              {meta.owner?.full_name ? <>with <span className="nobr">{meta.owner.full_name}</span> · </> : null}
              {new Date(lastDoneAt ?? Date.now()).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}
            </span>
            <button type="button" className="colp__sched-add colp__woven-share" onClick={async () => {
              const url = `${window.location.origin}/collections/${id}`;
              const text = `I finished “${meta.name}” on Lichen.`;
              try {
                if (navigator.share) { await navigator.share({ title: meta.name, text, url }); setWovenShared('Shared ✓'); }
                else { await navigator.clipboard.writeText(`${text} ${url}`); setWovenShared('Copied ✓'); }
              } catch { /* closed the share sheet */ }
            }}>{wovenShared || 'Share it ›'}</button>
          </div>
        )}
        {/* THIS WEEK (builder shift 2026-12-04, the Maven move from the
            Courses audit): for an enrolled learner, the one next lesson and
            any live session in the coming 7 days, in one small strip above
            the full schedule. Private to the learner — no counts, no streaks. */}
        {structured && !managing && enrolled && (() => {
          const weekEnd = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);
          const soon = (meta.details.sessions ?? [])
            .map((s, i) => ({ s, i }))
            .filter(({ s }) => s.date >= todayIso && s.date <= weekEnd)
            // When this week IS the whole upcoming schedule, the schedule
            // card right below already says it — don't say it twice.
            .filter((_, __, arr) => arr.length < (meta.details.sessions ?? []).filter((s) => s.date >= todayIso).length);
          const next = pct < 100 ? posts.find((p) => !done.has(p.id)) : undefined;
          if (!next && soon.length === 0) return null;
          const nextMin = next ? meta.details.lessonMin?.[next.id] ?? 0 : 0;
          return (
            <div className="colp__week">
              <span className="colp__sched-h">This week</span>
              {next && (
                <button type="button" className="colp__week-next"
                  onClick={() => (playerMode ? setSel(next.id) : navigate(postOpenPath(next)))}>
                  <span className="colp__week-kicker">Up next</span>
                  <span className="colp__week-title">{next.title || next.body.slice(0, 72)}</span>
                  {nextMin > 0 && <span className="colp__syl-time">{minutesLabel(nextMin)}</span>}
                  <Icon name="chevron-right" size={13} />
                </button>
              )}
              {soon.map(({ s, i }) => (
                <div key={i} className="colp__sched-row">
                  <span className="colp__week-kicker">Live</span>
                  <span className="colp__sched-when">{sessLabel(s)}</span>
                  {s.title && <span className="colp__sched-title">{s.title}</span>}
                  {me && (
                    <button type="button" className="colp__sched-add" disabled={sessOnCal.has(i)}
                      onClick={() => void addSessionToCal(i)}>
                      {sessOnCal.has(i) ? 'On your calendar ✓' : 'Add to calendar ›'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          );
        })()}
        {/* THE SCHEDULE (founder 2026-10-05): a Live/Mixed offering's real
            dates, each with its own Add-to-calendar — the care-plan shape:
            the viewer's private reminder, one deliberate tap, never pushed. */}
        {structured && !managing && (meta.details.sessions?.length ?? 0) > 0 && (
          <div className="colp__sched">
            <span className="colp__sched-h">
              {meta.details.format === 'Mixed' ? 'Live sessions' : 'Sessions'}
            </span>
            {(meta.details.sessions ?? []).map((s, i) => {
              const past = s.date < todayIso;
              return (
                <div key={i} className={'colp__sched-row' + (past ? ' is-past' : '')}>
                  <span className="colp__sched-when">{sessLabel(s)}</span>
                  {s.title && <span className="colp__sched-title">{s.title}</span>}
                  {me && !past && (
                    <button type="button" className="colp__sched-add" disabled={sessOnCal.has(i)}
                      onClick={() => void addSessionToCal(i)}>
                      {sessOnCal.has(i) ? 'On your calendar ✓' : 'Add to calendar ›'}
                    </button>
                  )}
                  {past && <span className="colp__sched-past">past</span>}
                </div>
              );
            })}
            {me && (meta.details.sessions ?? []).filter((s) => s.date >= todayIso).length > 1 && (
              <button type="button" className="colp__sched-all" onClick={() => void addAllSessions()}>
                Add all to your calendar
              </button>
            )}
          </div>
        )}
      </header>

      {error && <p className="colp__error">{error}</p>}
      {structured && !managing && justPaid && !enrolled && (
        <p className="colp__paynote">Payment received — opening the course for you…</p>
      )}
      {structured && !managing && mustPay && (payOpen || payState?.status === 'pending' || payState?.status === 'failed') && (() => {
        const direct = realPayMethods(meta.details.payMethods as PayMethod[] | undefined);
        const amount = dollarsLabel(priceCents!);
        const kindLabel = (k: string | null) => PAY_METHOD_KINDS.find((x) => x.kind === k)?.label ?? 'another way';
        return (
        <section className="colp__pay" aria-label="Enroll">
          <div className="colp__pay-head">
            <span className="colp__pay-price">{amount}</span>
            <span className="colp__pay-what">to enroll in {meta.name}</span>
            {payOpen && <button type="button" className="colp__pay-x" aria-label="Not now" onClick={() => setPayOpen(false)}>×</button>}
          </div>
          {payState?.status === 'pending' && payState.method === 'direct' ? (
            <p className="colp__pay-line">You said you paid by {payState.payKind === 'other' ? 'another way' : kindLabel(payState.payKind)}. {meta.space_id ? 'The group' : 'The teacher'} will confirm it, and you&rsquo;ll get a bell when you&rsquo;re in.</p>
          ) : payState?.status === 'pending' ? (
            <p className="colp__pay-line">Your bank transfer is on its way — it usually clears within a few business days, and you&rsquo;ll get a bell when you&rsquo;re in.</p>
          ) : (
            <>
              {payState?.status === 'failed' && <p className="colp__pay-line colp__pay-line--warn">{payState.method === 'direct' ? 'The teacher hasn’t seen your payment yet — check it went through, then tell them again below.' : 'Your last bank transfer didn’t go through — you can pay again below.'}</p>}
              <div className="colp__pay-btns">
                <button type="button" className="btn btn-primary" disabled={busy}
                  onClick={() => void act(async () => { window.location.href = await startCourseCheckout(id); })}>
                  Pay {amount} by card or bank
                </button>
                <button type="button" className="btn colp__pay-cc"
                  disabled={busy || (balance != null && balance < priceCents! / 100)}
                  onClick={() => void act(async () => {
                    await payCourseWithCurrentcy(id, priceCents!);
                    setPayOpen(false); await load();
                  })}>
                  Pay <Bolt small />{priceCents! / 100 % 1 === 0 ? priceCents! / 100 : (priceCents! / 100).toFixed(2)} from your Current-cy
                </button>
              </div>
              <p className="colp__pay-line">
                {balance != null && balance < priceCents! / 100
                  ? <>You hold <Bolt small />{Math.floor(balance * 100) / 100} Current-cy — <Link className="link-cue" to="/currentcy">load more</Link> or pay another way.</>
                  : <>These enroll you right away. Card or bank goes through Lichen&rsquo;s Stripe; Current-cy moves from your wallet to {meta.space_id ? 'the group' : 'the teacher'}.</>}
              </p>
              {direct.length > 0 && (
                <div className="colp__pay-direct">
                  <p className="colp__pay-sub">Or pay {meta.space_id ? 'the group' : 'the teacher'} directly</p>
                  <div className="colp__pay-kinds">
                    {direct.map((m) => (
                      <button key={m.kind + m.value} type="button" className={'colp__pay-kind' + (directKind === m.kind ? ' is-on' : '')}
                        onClick={() => setDirectKind(directKind === m.kind ? null : m.kind)}>
                        {m.kind === 'other' ? m.value : kindLabel(m.kind)}
                      </button>
                    ))}
                  </div>
                  {directKind && (() => {
                    const m = direct.find((x) => x.kind === directKind)!;
                    const door = payMethodDoor(m);
                    return (
                      <div className="colp__pay-claim">
                        <p className="colp__pay-line">
                          {door.href ? <>Send {amount} to <a className="link-cue" href={door.href} target="_blank" rel="noopener noreferrer">{door.label}</a>, then tell {meta.space_id ? 'them' : 'the teacher'} below.</>
                            : m.kind === 'other' ? <>{m.value} — once it&rsquo;s done, tell {meta.space_id ? 'them' : 'the teacher'} below.</>
                            : <>Send {amount} by {door.label}, then tell {meta.space_id ? 'them' : 'the teacher'} below.</>}
                        </p>
                        <input className="prof__input" placeholder="A note for them (optional) — e.g. sent at 3pm from @lee" maxLength={500}
                          value={directNote} onChange={(e) => setDirectNote(e.target.value)} />
                        <button type="button" className="btn colp__pay-cc" disabled={busy}
                          onClick={() => void act(async () => { await claimCoursePayment(id, directKind, directNote); setPayState(await myCoursePayment(id)); setDirectKind(null); setDirectNote(''); })}>
                          I&rsquo;ve sent {amount}
                        </button>
                        <p className="colp__pay-line">This happens outside Lichen, so {meta.space_id ? 'the group confirms' : 'the teacher confirms'} they got it — that&rsquo;s when you&rsquo;re in.</p>
                      </div>
                    );
                  })()}
                </div>
              )}
            </>
          )}
        </section>
        );
      })()}

      {/* The course circle: chat, cohort, and scheduling — the integrated
          platform showing up inside the course (founder + Melanie 2026-07-26). */}
      {/* The cohort's facilities, in the platform's own circle vocabulary
          (founder 2026-07-28) — the same doors a learner meets everywhere
          else. Calendar/Find-a-time only means something inside the cohort,
          so it appears for members; everyone can knock on the cohort itself. */}
      {/* DOORS LEFT, ROOMS RIGHT (founder 2026-08-15) — the platform's one
          toolbar grammar: constant tools (search, post, the assistant) as
          icon-only circles on the left, a hairline, then this course's own
          rooms. The brain here is the update on THIS course's content. */}
      <div className="colp__doors colp__bar" role="toolbar" aria-label="Course">
        <button className="colp__door" onClick={() => navigate(`/search?area=courses&collection=${id}`)}>
          <span className="colp__door-circle"><Icon name="search" size={14} /></span>
        </button>
        {canEdit && (
          <button className="colp__door" onClick={() => navigate(`/compose?area=courses&collection=${id}`)}
            title={`Add a ${itemWord(meta.kind)}`}>
            <span className="colp__door-circle"><Icon name="plus" size={14} /></span>
          </button>
        )}
        <span className="colp__door colp__door--ai">
          <AssistantDoor section="courses" size={36} scope={`collection=${id}`}
            label="Your update on this course" />
        </span>
        {meta.kind === 'course' && myCohort && <span className="colp__bar-divider" aria-hidden />}
        {meta.kind === 'course' && myCohort && (
          <>
          {myCohort.member && myCohort.chatId && (
            <button className="colp__door" onClick={() => navigate(`/chat/${myCohort.chatId}?from=/collections/${id}`)}>
              <span className="colp__door-circle"><Icon name="chat" size={14} /></span>
              <span className="colp__door-label">Chat</span>
            </button>
          )}
          {myCohort.member && (
            <button className="colp__door" onClick={() => navigate(`/calendar?space=${myCohort.id}`)}>
              <span className="colp__door-circle"><Icon name="calendar" size={14} /></span>
              <span className="colp__door-label">Calendar</span>
            </button>
          )}
          <button className="colp__door" onClick={() => navigate(`/spaces/${myCohort.id}?tab=events`)}>
            <span className="colp__door-circle"><Icon name="rsvp" size={14} /></span>
            <span className="colp__door-label">Events</span>
          </button>
          <button className="colp__door" onClick={() => navigate(`/spaces/${myCohort.id}`)}>
            <span className="colp__door-circle"><Icon name="member-heart" size={14} /></span>
            <span className="colp__door-label">{cohorts.length > 1 ? myCohort.name : 'Cohort'}</span>
          </button>
          {cohorts.length > 1 && cohorts.slice(1).map((co) => (
            <button className="colp__door" key={co.id} onClick={() => navigate(`/spaces/${co.id}`)}>
              <span className="colp__door-circle"><Icon name="groups" size={14} /></span>
              <span className="colp__door-label">{co.term || 'Cohort'}</span>
            </button>
          ))}
          </>
        )}
      </div>


      {/* Members who don't curate can SUGGEST — a piece from their posts, or a note. */}
      {me && !canEdit && (
        <div className="colp__controls">
          <button className="btn colp__btn" onClick={() => void openLessonPicker()}>
            {pickOpen ? 'Close' : 'Suggest a piece or a change'}
          </button>
          {suggSent && <span className="colp__muted">Sent — the organizers will review it.</span>}
        </div>
      )}


      {/* PUBLISH TO ANY ROOM (founder 2026-08-14: "allow people to publish to
          whatever they want... then they are put through a posting process
          commensurate to the room they've chosen"): pick a room, the
          collection goes public, and Compose mints the post that carries it —
          shaped by that room's own flow. */}

      {/* Inline delete confirm — no browser dialog (founder 2026-07-24). */}


      {me && !canEdit && pickOpen && (
        <div className="colp__picker">
          {!canEdit && (
            <textarea
              className="prof__textarea colp__sugg-note"
              placeholder="Suggest a change — ordering, gaps, anything the organizers should hear…"
              value={suggNote}
              onChange={(e) => setSuggNote(e.target.value)}
            />
          )}
          {!canEdit && suggNote.trim() && (
            <button className="btn btn-primary colp__btn" disabled={busy}
              onClick={() => void act(sendNote)}>Send suggestion</button>
          )}
          <input
            className="prof__input"
            placeholder={canEdit
              ? `Search your posts to add as ${itemWord(meta.kind)}s…`
              : 'Or search your posts to suggest a piece…'}
            value={pickQ}
            onChange={(e) => setPickQ(e.target.value)}
          />
          {pickable.length === 0 ? (
            <p className="colp__muted">
              {!picksLoaded
                ? 'Loading your posts…'
                : meta.kind === 'course'
                  ? <>No posts to add — create one via <Link to="/compose?area=courses">Teach</Link>.</>
                  : <>No posts to add — create one via <Link to="/compose?area=library">Contribute</Link>.</>}
            </p>
          ) : (
            <div className="colp__picker-list">
              {pickable.map((p) => (
                <button key={p.id} className="colp__picker-row" onClick={() => void act(() => addLesson(p))}>
                  <span className="colp__picker-title">{p.title || p.body.slice(0, 64)}</span>
                  <Icon name="plus" size={15} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Pending suggestions — the curators decide, quietly. */}

      {managing && (
        <div className="colp__backstage">
          <CollapsibleSection id="colp-build" title={`${kindWord(meta.kind)} Builder & Editor`}
            open={openSects.has('build')} onToggle={() => toggleSect('build')}>
            <input
              className="prof__input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`${kindWord(meta.kind)} name`}
            />
            <textarea
              className="prof__textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this for? What will people come away with? (shown when published)"
            />
            {structured && (
              <div className="colp__meta-edit">
                <span className="colp__meta-label">Level</span>
                <div className="colp__chips">
                  {LEVELS.map((l) => (
                    <button key={l} type="button"
                      className={'colp__chip' + (form.level === l ? ' is-on' : '')}
                      onClick={() => setForm((f) => ({ ...f, level: f.level === l ? undefined : l }))}>{l}</button>
                  ))}
                </div>
                <span className="colp__meta-label">Format</span>
                <div className="colp__chips">
                  {FORMATS.map((l) => (
                    <button key={l} type="button"
                      className={'colp__chip' + (form.format === l ? ' is-on' : '')}
                      onClick={() => setForm((f) => ({ ...f, format: f.format === l ? undefined : l }))}>{l}</button>
                  ))}
                </div>
                <input className="prof__input" value={form.length ?? ''} placeholder={`Length (e.g. 6 weeks, 4 ${itemWord(meta.kind)}s)`}
                  onChange={(e) => setForm((f) => ({ ...f, length: e.target.value || undefined }))} />
                {/* THE CALENDAR LIVES IN THE DURATION SECTION (founder
                    2026-10-05): a Live or Mixed offering carries real dates;
                    self-paced needs none, so the block only shows then. */}
                {form.format && form.format !== 'Self-paced' && (
                  <>
                    <span className="colp__meta-label">Sessions — on the calendar</span>
                    {sessions.map((s, i) => (
                      <div key={i} className="colp__sessrow">
                        <input type="date" className="prof__input" value={s.date} aria-label="Session date"
                          onChange={(e) => setSessions(sessions.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} />
                        <input type="time" className="prof__input" value={s.time ?? ''} aria-label="Session time"
                          onChange={(e) => setSessions(sessions.map((x, j) => (j === i ? { ...x, time: e.target.value || undefined } : x)))} />
                        <select className="prof__input colp__sessdur" value={String(s.durationMin ?? 60)} aria-label="Session length"
                          onChange={(e) => setSessions(sessions.map((x, j) => (j === i ? { ...x, durationMin: Number(e.target.value) } : x)))}>
                          {[30, 45, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{durLabel(m)}</option>)}
                        </select>
                        <button type="button" className="colp__sessx" aria-label="Remove session"
                          onClick={() => setSessions(sessions.filter((_, j) => j !== i))}>&times;</button>
                      </div>
                    ))}
                    <button className="btn colp__btn" type="button"
                      onClick={() => {
                        // A new session lands a week after the last — the
                        // weekly-course cadence, editable either way.
                        const last = sessions[sessions.length - 1];
                        const d = last ? new Date(last.date + 'T12:00:00') : new Date();
                        if (last) d.setDate(d.getDate() + 7);
                        setSessions([...sessions, {
                          date: d.toISOString().slice(0, 10),
                          time: last?.time, durationMin: last?.durationMin ?? 60,
                        }]);
                      }}>+ Add a session</button>
                    <p className="colp__addhint">
                      Live dates for this {kindWord(meta.kind).toLowerCase()}. They show on the page,
                      where anyone can put them on their own Lichen calendar with a tap —
                      invitations people accept, never pushed.
                    </p>
                  </>
                )}
                {/* THE AUDIENCE (founder 2026-10-05): Lichen · My-celium · a
                    community · a group · identities — a declaration of who
                    it's for, worn by the catalog card and the page.
                    Publishing stays what controls who can open it. */}
                <span className="colp__meta-label">Audience</span>
                <div className="colp__chips">
                  {([
                    { k: 'lichen' as const, label: 'All of Lichen' },
                    { k: 'mycelium' as const, label: 'My My-celium' },
                    { k: 'community' as const, label: 'A community' },
                    { k: 'group' as const, label: 'A group' },
                    { k: 'identities' as const, label: 'Identities' },
                  ]).map(({ k, label }) => {
                    const on = k === 'community' || k === 'group'
                      ? aud?.kind === 'space' && aud.spaceKind === k
                      : aud?.kind === k;
                    return (
                      <button key={k} type="button" className={'colp__chip' + (on ? ' is-on' : '')}
                        onClick={() => setForm((f) => {
                          if (on) return { ...f, audience: undefined };
                          if (k === 'lichen' || k === 'mycelium') return { ...f, audience: { kind: k } };
                          if (k === 'identities') return { ...f, audience: { kind: 'identities', identities: f.audience?.identities ?? [] } };
                          return { ...f, audience: { kind: 'space', spaceKind: k } };
                        })}>{label}</button>
                    );
                  })}
                </div>
                {aud?.kind === 'space' && (
                  <select className="prof__input" value={aud.spaceId ?? ''} aria-label="Which one"
                    onChange={(e) => {
                      const sp = mySpaces.find((s) => s.id === e.target.value);
                      setForm((f) => ({ ...f, audience: sp
                        ? { kind: 'space', spaceId: sp.id, spaceName: sp.name, spaceKind: sp.kind }
                        : { kind: 'space', spaceKind: f.audience?.spaceKind } }));
                    }}>
                    <option value="">— pick a {aud.spaceKind ?? 'community or group'} you&rsquo;re in —</option>
                    {mySpaces
                      .filter((s) => (aud.spaceKind ? s.kind === aud.spaceKind : s.kind === 'community' || s.kind === 'group'))
                      .map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                )}
                {aud?.kind === 'identities' && (
                  <>
                    <CategoryPicker domain="identity" categories={idCats}
                      selected={audIdentityIds} onChange={setAudienceIdentities}
                      userId={me || undefined} />
                    <p className="colp__addhint">
                      Don&rsquo;t see theirs? Type it in the picker — you can suggest a new
                      identity to Lichen right there, and the stewards decide.
                    </p>
                  </>
                )}
                <input className="prof__input" value={form.forWhom ?? ''}
                  placeholder="Describe who it's for in your own words (e.g. new practitioners)"
                  onChange={(e) => setForm((f) => ({ ...f, forWhom: e.target.value || undefined }))} />
                {/* AUTO-PULL (founder 2026-10-05): the typed profile names an
                    identity Lichen already carries → one tap attaches it. */}
                {detectedIdents.length > 0 && (!aud || aud.kind === 'identities') && (
                  <div className="colp__chips colp__identoffer">
                    {detectedIdents.map((c) => (
                      <button key={c.id} type="button" className="colp__chip"
                        onClick={() => setForm((f) => ({ ...f, audience: {
                          kind: 'identities',
                          identities: [...(f.audience?.identities ?? []), c.name],
                        } }))}>
                        + {c.name} — an identity on Lichen
                      </button>
                    ))}
                  </div>
                )}
                {!!form.forWhom?.trim() && detectedIdents.length === 0 && aud?.kind !== 'identities' && (
                  <p className="colp__addhint">
                    Naming a kind of person Lichen doesn&rsquo;t carry as an identity yet?
                    Pick <strong>Identities</strong> above and suggest it — new identities
                    go to the stewards for a yes.
                  </p>
                )}
                {meta.kind === 'course' && (
                  <>
                    <span className="colp__meta-label">Modules</span>
                    {(meta.details.modules ?? []).length > 0 && (
                      <div className="colp__chips">
                        {(meta.details.modules ?? []).map((m) => (
                          <span key={m.title} className="colp__chip is-on colp__modchip">
                            {m.title}
                            <button className="colp__modchip-x" aria-label={`Remove module ${m.title}`}
                              onClick={() => void act(() => removeModule(m.title))}>&times;</button>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="colp__modadd">
                      <input className="prof__input" value={newModuleName}
                        onChange={(e) => setNewModuleName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') void act(addModule); }}
                        placeholder="New module (e.g. Week 1 — Foundations)" />
                      <button className="btn colp__btn" disabled={busy || !newModuleName.trim()}
                        onClick={() => void act(addModule)}>Add module</button>
                    </div>
                    <p className="colp__addhint">Assign each lesson to a module with the selector beside it below.</p>
                  </>
                )}
              </div>
            )}
          </CollapsibleSection>

          {/* PRIVACY (founder 2026-08-15): the three content promises, each on
              its own switch — a teacher can close one door without closing
              all three, and students read exactly which one is shut. */}
          <CollapsibleSection id="colp-privacy" title="Privacy" active={closedCount > 0}
            open={openSects.has('privacy')} onToggle={() => toggleSect('privacy')}>
            {([
              { key: 'shareable',    label: 'Shareable',  hint: 'Others may weave these pieces into their own collections.' },
              { key: 'downloadable', label: 'Downloadable', hint: 'Recordings and files can be saved; when off, every recording is watermarked with the viewer\u2019s name. This is the default for every piece \u2014 under each lesson, a piece\u2019s own Downloadable box can say otherwise.' },
              { key: 'aiReadable',   label: 'AI enabled', hint: 'Assistants may read this material when helping a member.' },
            ] as const).map(({ key, label, hint }) => (
              <label className="colp__promise" key={key}>
                <input type="checkbox" checked={promises(form)[key]}
                  onChange={(e) => setForm((f) => ({
                    ...f, protectedTeaching: undefined,
                    shareable:    key === 'shareable'    ? e.target.checked : promises(f).shareable,
                    downloadable: key === 'downloadable' ? e.target.checked : promises(f).downloadable,
                    aiReadable:   key === 'aiReadable'   ? e.target.checked : promises(f).aiReadable,
                  }))} />
                <span><strong>{label}</strong> — {hint}</span>
              </label>
            ))}
            {(!promises(form).shareable || !promises(form).downloadable || !promises(form).aiReadable) && (
              <textarea className="prof__input colp__protect-note" rows={3}
                value={form.protectedNote ?? ''}
                placeholder="Why this teaching is held closed — in your words. Students see this when they open the line."
                onChange={(e) => setForm((f) => ({ ...f, protectedNote: e.target.value || undefined }))} />
            )}
          </CollapsibleSection>

          {/* What it costs — a course's answer to a space's Current-cy
              section (founder 2026-08-15). */}
          <CollapsibleSection id="colp-cost" title="Cost &amp; access" active={!!form.price || !!form.priceCents}
            meta={pendingPays.length ? `${pendingPays.length} payment${pendingPays.length === 1 ? '' : 's'} to confirm` : undefined}
            open={openSects.has('cost')} onToggle={() => toggleSect('cost')}>
            <input className="prof__input" value={form.price ?? ''}
              placeholder="Free, $120, Sliding $40–$120, By donation…"
              onChange={(e) => setForm((f) => ({ ...f, price: e.target.value || undefined }))} />
            <p className="colp__addhint">
              Shown as a chip on the {kindWord(meta.kind).toLowerCase()}. Leave it empty and nothing is claimed
              about price; write &ldquo;Free&rdquo; to say so out loud.
            </p>
            {structured && (
              <>
                <label className="colp__charge">
                  <span className="colp__charge-label">Charge to enroll</span>
                  <span className="colp__charge-row">$
                    <input className="prof__input colp__charge-input" inputMode="decimal" placeholder="0"
                      value={chargeText}
                      onChange={(e) => {
                        const t = numericAmount(e.target.value);
                        setChargeText(t);
                        const c = Math.round(Number(t || 0) * 100);
                        setForm((f) => ({ ...f, priceCents: c >= 100 ? c : undefined }));
                      }} />
                  </span>
                </label>
                <p className="colp__addhint">
                  Leave it empty to keep it free. With a price, learners pay by card (through Lichen&rsquo;s Stripe) or
                  from their Current-cy, and paying is what enrolls them. You receive it as Current-cy, 1 to 1
                  {meta.space_id ? ', in the group’s treasury' : ' — cash it out any time from Exchange'}. $1 to $5,000.
                  Lesson materials open only to people enrolled; lessons you&rsquo;ve posted publicly can still be read by anyone,
                  so keep paid content in the materials.
                </p>
                {!!form.priceCents && (
                  <div className="colp__ways">
                    <span className="colp__charge-label">Other ways you take payment</span>
                    <p className="colp__addhint">Card, bank and Current-cy always work. Add any of these and learners can pay you directly — you confirm each one, and that&rsquo;s what enrolls them.</p>
                    {PAY_METHOD_KINDS.map((k) => {
                      const cur = (form.payMethods ?? []).find((m) => m.kind === k.kind);
                      return (
                        <label key={k.kind} className="colp__way">
                          <input type="checkbox" checked={!!cur} onChange={(e) => setForm((f) => {
                            const rest = (f.payMethods ?? []).filter((m) => m.kind !== k.kind);
                            return { ...f, payMethods: e.target.checked ? [...rest, { kind: k.kind, value: '' }] : rest };
                          })} />
                          <span className="colp__way-name">{k.label}</span>
                          {cur && (
                            <input className="prof__input colp__way-val" placeholder={k.placeholder} value={cur.value} maxLength={120}
                              autoCapitalize="none" autoCorrect="off" spellCheck={false}
                              onChange={(e) => setForm((f) => ({ ...f, payMethods: (f.payMethods ?? []).map((m) => m.kind === k.kind ? { ...m, value: e.target.value } : m) }))} />
                          )}
                        </label>
                      );
                    })}
                  </div>
                )}
                {pendingPays.length > 0 && (
                  <div className="colp__waiting" id="payments">
                    <span className="colp__charge-label">Waiting for you to confirm</span>
                    {pendingPays.map((p) => (
                      <div key={p.id} className="colp__waitrow">
                        <span className="colp__waitwho">{p.name} · {dollarsLabel(p.amount_cents)} by {PAY_METHOD_KINDS.find((x) => x.kind === p.pay_kind)?.label ?? 'another way'}{p.note ? ` — “${p.note}”` : ''}</span>
                        <span className="colp__waitbtns">
                          <button type="button" className="btn btn-primary" disabled={busy}
                            onClick={() => void act(async () => { await confirmCoursePayment(p.id, true); await reloadPendingPays(); })}>Got it — let them in</button>
                          <button type="button" className="colp__pay-x colp__waitno" disabled={busy}
                            onClick={() => void act(async () => { await confirmCoursePayment(p.id, false); await reloadPendingPays(); })}>Didn&rsquo;t see it</button>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </CollapsibleSection>

          {structured && (
            <CollapsibleSection id="colp-guests" title="People outside Lichen" active={guestCount.total > 0}
              meta={guestCount.waiting ? `${guestCount.waiting} asking to join` : guestCount.total ? `${guestCount.total} guest${guestCount.total === 1 ? '' : 's'}` : undefined}
              open={openSects.has('guests')} onToggle={() => toggleSect('guests')}>
              <CourseGuestsPanel collectionId={id} courseName={meta.name} teacher={myName || 'Your teacher'}
                published={meta.is_public} lessonCount={posts.length} onCount={onGuestCount} />
            </CollapsibleSection>
          )}

          {structured && (
            <CollapsibleSection id="colp-pieces" title={`${itemWord(meta.kind).charAt(0).toUpperCase()}${itemWord(meta.kind).slice(1)}s`}
              active={posts.length > 0}
              open={openSects.has('pieces')} onToggle={() => { toggleSect('pieces'); if (!picksLoaded) void openLessonPicker(); }}>
                <div className="colp__picker">
                  {!canEdit && (
                    <textarea
                      className="prof__textarea colp__sugg-note"
                      placeholder="Suggest a change — ordering, gaps, anything the organizers should hear…"
                      value={suggNote}
                      onChange={(e) => setSuggNote(e.target.value)}
                    />
                  )}
                  {!canEdit && suggNote.trim() && (
                    <button className="btn btn-primary colp__btn" disabled={busy}
                      onClick={() => void act(sendNote)}>Send suggestion</button>
                  )}
                  <input
                    className="prof__input"
                    placeholder={canEdit
                      ? `Search your posts to add as ${itemWord(meta.kind)}s…`
                      : 'Or search your posts to suggest a piece…'}
                    value={pickQ}
                    onChange={(e) => setPickQ(e.target.value)}
                  />
                  {pickable.length === 0 ? (
                    <p className="colp__muted">
                      {!picksLoaded
                        ? 'Loading your posts…'
                        : meta.kind === 'course'
                          ? <>No posts to add — create one via <Link to="/compose?area=courses">Teach</Link>.</>
                          : <>No posts to add — create one via <Link to="/compose?area=library">Contribute</Link>.</>}
                    </p>
                  ) : (
                    <div className="colp__picker-list">
                      {pickable.map((p) => (
                        <button key={p.id} className="colp__picker-row" onClick={() => void act(() => addLesson(p))}>
                          <span className="colp__picker-title">{p.title || p.body.slice(0, 64)}</span>
                          <Icon name="plus" size={15} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              <p className="colp__addhint">
                Order and modules are set on each {itemWord(meta.kind)} in the list below.
              </p>
            </CollapsibleSection>
          )}

          {meta.kind === 'course' && (
            <CollapsibleSection id="colp-cohorts" title="Cohorts" active={cohorts.length > 0}
              open={openSects.has('cohorts')} onToggle={() => toggleSect('cohorts')}>
              {cohorts.length > 0 && (
                <div className="colp__chips">
                  {cohorts.map((co) => (
                    <button key={co.id} className="colp__chip" onClick={() => navigate(`/spaces/${co.id}`)}>
                      {co.term || co.name}
                    </button>
                  ))}
                </div>
              )}
              {!cohortOpen && (
                <button className="btn colp__btn" disabled={busy}
                  onClick={() => setCohortOpen(true)}>
                  {cohorts.length ? 'New cohort' : 'Start a cohort'}
                </button>
              )}
              {cohortOpen && (
                  <div className="colp__cohortnew">
                    <input
                      className="colp__input"
                      value={cohortTerm}
                      onChange={(e) => setCohortTerm(e.target.value)}
                      placeholder="Name this turn — e.g. Colorado Kapulli 2026, Fall 2026, New hires Q3"
                      autoFocus
                    />
                    <button className="btn btn-primary colp__btn" disabled={busy} onClick={() => void act(startCohort)}>
                      Start it
                    </button>
                    <p className="colp__hint">
                      A cohort is a real group: its own chat, calendar and find-a-time. Members join
                      through the group&rsquo;s own consent flow, and the course keeps running after
                      this cohort finishes.
                    </p>
                  </div>
              )}
            </CollapsibleSection>
          )}

          <CollapsibleSection id="colp-publishing" title="Publishing" active={meta.is_public}
            open={openSects.has('publishing')} onToggle={() => toggleSect('publishing')}>
            {meta.is_public ? (
              <>
                <p className="colp__addhint">
                  {structured
                    ? <>Published — enrolled learners can open its lessons and materials. Back to draft closes it again: learners keep their place, but can&rsquo;t open anything until you publish again.</>
                    : <>Published — anyone who can see it may open it. Making it private closes it again;
                  any post that carries it stays up, pointing at a door that no longer opens.</>}
                </p>
                <button className="btn colp__btn" disabled={busy}
                  onClick={() => void act(async () => {
                    await updateCollection(id, { is_public: false });
                    setMeta((m) => (m ? { ...m, is_public: false } : m));
                  })}>
                  {structured ? 'Back to draft' : 'Make private'}
                </button>
              </>
            ) : (
                <div className="colp__confirm colp__publish">
                  <span className="colp__confirm-text">
                    {structured ? 'A draft until you publish — only you (and its stewards) see it. ' : ''}Where should it live? It becomes public, and you&rsquo;ll shape how it appears.
                  </span>
                  {([
                    { room: 'feed', label: 'Feed' },
                    { room: 'library', label: 'Library' },
                    { room: 'courses', label: 'Courses' },
                    { room: 'marketplace', label: 'Marketplace' },
                  ] as const).map(({ room, label }) => (
                    <button
                      key={room}
                      className="btn colp__btn"
                      disabled={busy}
                      onClick={() => void act(async () => {
                        await updateCollection(id, { is_public: true });
                        navigate(`/compose?collection=${id}${room === 'feed' ? '' : `&area=${room}`}`);
                      })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
            )}
          </CollapsibleSection>

          {suggestions.length > 0 && (
            <CollapsibleSection id="colp-suggs" title="Suggested by members" active
              open={openSects.has('suggs')} onToggle={() => toggleSect('suggs')}>
              <div className="colp__suggs">
                <p className="colp__suggs-label">Suggested by members</p>
                {suggestions.map((s) => (
                  <div className="colp__sugg" key={s.id}>
                    <span className="colp__sugg-text">
                      <em>{s.suggester?.full_name ?? 'A member'}</em>
                      {s.post_id ? (
                        <button className="colp__sugg-title"
                          onClick={() => { const p = suggPostOf(s.post_id); if (p) navigate(postOpenPath(p)); }}>
                          {suggPostOf(s.post_id)?.title || suggPostOf(s.post_id)?.body.slice(0, 64) || 'a piece'}
                        </button>
                      ) : (
                        <span className="colp__sugg-noteview">&ldquo;{s.note}&rdquo;</span>
                      )}
                    </span>
                    <span className="colp__sugg-actions">
                      {s.post_id && (
                        <button className="btn btn-primary colp__btn" disabled={busy}
                          onClick={() => void act(() => decideSuggestion(s.id, true))}>Add</button>
                      )}
                      {!s.post_id && (
                        <button className="btn btn-primary colp__btn" disabled={busy}
                          title="Mark taken on board — the suggester hears a thank-you"
                          onClick={() => void act(() => decideSuggestion(s.id, true))}>Noted</button>
                      )}
                      <button className="btn colp__btn" disabled={busy}
                        onClick={() => void act(() => decideSuggestion(s.id, false))}>Decline</button>
                    </span>
                  </div>
                ))}
              </div>
            </CollapsibleSection>
          )}

          <CollapsibleSection id="colp-delete" title={`Delete this ${kindWord(meta.kind).toLowerCase()}`}
            open={openSects.has('delete')} onToggle={() => toggleSect('delete')}>
            {!confirmDelete ? (
              <button className="btn colp__btn colp__btn--danger" disabled={busy}
                onClick={() => setConfirmDelete(true)}>
                Delete {kindWord(meta.kind).toLowerCase()}
              </button>
            ) : (
                <div className="colp__confirm">
                  <span className="colp__confirm-text">
                    Delete <em>&ldquo;{meta.name}&rdquo;</em>? The pieces themselves are untouched.
                  </span>
                  <button
                    className="btn colp__btn colp__btn--danger"
                    disabled={busy}
                    onClick={() => void act(async () => { await trashFolder(id); navigate('/saved'); })}
                  >
                    Yes, delete
                  </button>
                  <button className="btn colp__btn" onClick={() => setConfirmDelete(false)}>Cancel</button>
                </div>
            )}
          </CollapsibleSection>

          {/* One save for the whole backstage — no per-section buttons. */}
          {dirty && (
            <div className="colp__savebar">
              <span className="colp__savebar-text">Unsaved changes</span>
              <button className="btn colp__btn" disabled={busy} onClick={resetForm}>Discard</button>
              <button className="btn btn-primary colp__btn" disabled={busy || !name.trim()}
                onClick={() => void act(saveMeta)}>Save</button>
            </div>
          )}
        </div>
      )}

      {/* THE NOTES SUMMARY (founder 2026-08-15): every note you've taken on
          this course in one place at the top, each saying which piece it
          belongs to and each opening the Drive folder the course made for
          you. Per-piece notes are taken on the rows themselves, below. */}
      {me && structured && !managing && (
        <section className="colp__notes">
          <button className="colp__notes-head" onClick={() => setNotesOpen((o) => !o)}
            aria-expanded={notesOpen}>
            <span className="colp__notes-title">
              <Icon name="bookmark" size={13} />
              My notes
              {notes.length > 0 && <span className="colp__notes-n">{notes.length}</span>}
            </span>
            <Icon name={notesOpen ? 'chevron-left' : 'chevron-right'} size={13} />
          </button>
          {notesOpen && (
            <div className="colp__notes-body">
              <p className="colp__notes-hint">
                Yours alone — nobody on this course can see them, not the teacher, not the platform.
                {folder
                  ? <> They live in <Link to={`/collections/${folder.id}`}>your {folder.name} folder</Link> in Drive.</>
                  : <> Start the {kindWord(meta.kind).toLowerCase()} and Drive makes you a folder for it.</>}
              </p>
              {notes.length === 0 && (
                <p className="colp__muted">
                  Nothing yet — take a note on any {itemWord(meta.kind)} with the
                  {' '}<Icon name="bookmark" size={11} /> beside it, or write one about the
                  {' '}{kindWord(meta.kind).toLowerCase()} as a whole.
                </p>
              )}
              {notes.map((n) => {
                const on = n.post_id ? posts.find((p) => p.id === n.post_id) : null;
                return (
                  <div className="colp__note" key={n.id}>
                    <div className="colp__note-on">
                      {on
                        ? <button className="colp__note-where" onClick={() => navigate(postOpenPath(on))}>
                            {on.title || on.body.slice(0, 48)}
                          </button>
                        : <span className="colp__note-where colp__note-where--all">
                            The whole {kindWord(meta.kind).toLowerCase()}
                          </span>}
                      {folder && (
                        <Link className="colp__note-drive" to={`/collections/${folder.id}`}>
                          <Icon name="drive" size={12} /> Drive
                        </Link>
                      )}
                    </div>
                    <textarea
                      className="prof__textarea colp__note-body"
                      defaultValue={n.body}
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        if (!v || v === n.body) return;
                        void updateCourseNote(n.id, v)
                          .then(() => setNotes((cur) => cur.map((x) => (x.id === n.id ? { ...x, body: v } : x))))
                          .catch(console.error);
                      }}
                    />
                    <div className="colp__note-foot">
                      <span className="colp__note-when">{n.created_at.slice(0, 10)}</span>
                      <button className="colp__note-x" aria-label="Delete note"
                        onClick={() => void deleteCourseNote(n.id)
                          .then(() => setNotes((cur) => cur.filter((x) => x.id !== n.id)))
                          .catch(console.error)}>&times;</button>
                    </div>
                  </div>
                );
              })}
              <NotePad
                notes={[]}
                busy={busy}
                onAdd={(body) => act(async () => {
                  const n = await addCourseNote(id, body, null);
                  setNotes((cur) => [n, ...cur]);
                })}
                onEdit={() => {}}
                onDelete={() => {}}
                placeholder={`A note about the whole ${kindWord(meta.kind).toLowerCase()}…`}
              />
            </div>
          )}
        </section>
      )}

      <section className={'colp__list' + (playerMode ? ' colp__list--player' : '')}>
        {/* FILES IN THE FOLDER (founder 2026-11-14) — docs, sheets,
            presentations and uploads from someone's own Drive, by reference.
            One only its owner can open says so instead of vanishing. */}
        {(subs.length > 0 || (canEdit && meta.kind === 'collection')) && (
          <div className="colp__files">
            {(subs.length > 0 || newSubOpen) && <h3 className="colp__files-h">Folders</h3>}
            {dragSub && ownFolder && subs.some((x) => x.id === dragSub) && (
              <div className={'colp__droptop' + (subHot === 'top2' ? ' is-droptarget' : '')}
                {...folderDropProps('top2', subHot, setSubHot, () => true, (d) => void moveSub(d, null, 'the top of Drive'))}>
                <Icon name="drive" size={15} /> Drop here to move it out to the top of Drive
              </div>
            )}
            {subNote && <p className="colp__subnote" role="status">{subNote}</p>}
            {subs.map((f) => (
              <div key={f.id} role="button" tabIndex={0}
                className={'colp__file' + (subHot === f.id ? ' is-droptarget' : '') + (dragSub === f.id ? ' is-dragging' : '')}
                draggable={canEdit}
                onDragStart={(e) => startFolderDrag(e, f.id, f.name)}
                onDragEnd={() => { endFolderDrag(); setSubHot(null); }}
                {...folderDropProps(f.id, subHot, setSubHot, (d) => canEdit && d !== f.id && subs.some((x) => x.id === d), (d) => void moveSub(d, f.id, `“${f.name}”`))}
                onClick={() => navigate(`/collections/${f.id}`)} onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/collections/${f.id}`); }}>
                <span className="colp__file-icon"><Icon name="drive" size={16} /></span>
                <span className="colp__file-main">
                  <span className="colp__file-title">{f.name}</span>
                  <span className="colp__file-meta">Folder · {f.item_count === 1 ? '1 item' : `${f.item_count} items`}</span>
                </span>
              </div>
            ))}
            {canEdit && meta.kind === 'collection' && (newSubOpen ? (
              <form className="colp__subnew" onSubmit={(e) => {
                e.preventDefault();
                const nm = newSubName.trim();
                if (!nm) return;
                void createCollection(nm, 'collection', meta.space_id ?? undefined, id)
                  .then((nid) => { setSubs((cur) => [...cur, { id: nid, name: nm, item_count: 0 }].sort((a, b) => a.name.localeCompare(b.name))); setNewSubOpen(false); setNewSubName(''); })
                  .catch((err) => alert(err instanceof Error ? err.message : 'Could not make the folder.'));
              }}>
                <input autoFocus value={newSubName} onChange={(e) => setNewSubName(e.target.value)} placeholder="Name the folder" aria-label="New folder name" />
                <button type="submit" className="colp__subnew-go" disabled={!newSubName.trim()}>Make it</button>
                <button type="button" className="colp__file-x" onClick={() => { setNewSubOpen(false); setNewSubName(''); }}>Cancel</button>
              </form>
            ) : (
              <button type="button" className="colp__subadd" onClick={() => setNewSubOpen(true)}>
                <Icon name="plus" size={14} /> New folder inside
              </button>
            ))}
          </div>
        )}
        {structured && (
          <LessonMaterials collectionId={id} details={meta.details} lessonKey={COURSE_KEY}
            lessonTitle={meta.name} files={folderFiles} canEdit={managing}
            heading="Course materials" onDetails={saveDetails} onFilesChanged={reloadFiles} maker={canEdit}
            requests={useReqs} onServerChange={afterServerChange} />
        )}
        {!structured && folderFiles.length > 0 && (
          <div className="colp__files">
            <h3 className="colp__files-h">Files &amp; docs</h3>
            {folderFiles.map((f) => {
              const mine = f.title != null;
              const icon = f.type === 'doc' ? DOC_KIND_ICON[(f.kind ?? 'doc') as ChatDocKind] : f.kind === 'video' ? 'video' : f.kind === 'audio' ? 'mic' : 'image';
              const open = async () => {
                if (!mine) return;
                if (f.type === 'doc') { navigate(`/docs/${f.id}`); return; }
                const u = f.path ? (await signDriveFiles([f.path]))[f.path] : null;
                if (u) window.open(u, '_blank', 'noopener');
              };
              return (
                <div key={f.type + f.id} className={'colp__file' + (mine ? '' : ' is-locked')} role={mine ? 'button' : undefined} tabIndex={mine ? 0 : undefined}
                  onClick={() => void open()} onKeyDown={(e) => { if (e.key === 'Enter') void open(); }}>
                  <span className="colp__file-icon"><Icon name={icon} size={16} /></span>
                  <span className="colp__file-main">
                    <span className="colp__file-title">{mine ? f.title : 'A private file'}</span>
                    <span className="colp__file-meta">{mine
                      ? `${f.type === 'doc' ? DOC_KIND_LABEL[(f.kind ?? 'doc') as ChatDocKind] : (f.kind ?? 'File')} · ${f.updated_at ? new Date(f.updated_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''}`
                      : 'Only its owner can open it'}</span>
                  </span>
                  {canEdit && (
                    <button className="colp__file-x" aria-label="Take it out of this folder" onClick={(e) => {
                      e.stopPropagation();
                      void removeFromCollection(id, f.id, f.type).then(() => setFolderFiles((cur) => cur.filter((x) => !(x.id === f.id && x.type === f.type)))).catch(console.error);
                    }}>Remove</button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {posts.length === 0 && folderFiles.length === 0 && subs.length === 0 && (
          <p className="colp__muted">
            {structured ? `No ${itemWord(meta.kind)}s yet` : 'Nothing here yet'}
            {canEdit ? ' — add pieces from your posts (⋯ → Add to collection…).' : '.'}
          </p>
        )}
        {/* display: contents outside the player, the left column inside it. */}
        <div className="colp__curriculum">
        {/* SYLLABUS (founder 2026-08-15): a course reads as a path you walk,
            not a stack of cards — modules in order, each lesson a row you
            check off, the next one marked so the platform is always pointing
            at what comes next. Curator affordances (reorder, module, remove)
            ride the same rows, but only in Admin view. */}
        {structured ? lessonGroups.map((g) => {
          const gdone = g.posts.filter((x) => done.has(x.id)).length;
          return (
            <div key={g.title} className="colp__modgroup">
              {showModules && (
                <div className="colp__module">
                  <span className="colp__module-title">{g.title}</span>
                  {minutesLabel(courseMinutes(meta.details, g.posts.map((x) => x.id))) && (
                    <span className="colp__module-time">{minutesLabel(courseMinutes(meta.details, g.posts.map((x) => x.id)))}</span>
                  )}
                  <span className="colp__module-count">
                    {gdone === g.posts.length && g.posts.length > 0
                      ? 'Complete'
                      : `${gdone}/${g.posts.length} done`}
                  </span>
                </div>
              )}
              <ol className="colp__syl">
                {g.posts.map((p) => {
                  const gi = posts.indexOf(p);
                  const isDone = done.has(p.id);
                  const isNext = !isDone && firstUnfinished?.id === p.id;
                  return (
                    <li key={p.id}
                      className={'colp__sylrow' + (isDone ? ' is-done' : '') + (isNext ? ' is-next' : '')
                        + (playerMode && sel === p.id ? ' is-sel' : '')}>
                      {me && !managing ? (
                        <button className="colp__tick" onClick={() => toggleLesson(p.id)}
                          aria-pressed={isDone} aria-label={isDone ? 'Mark not done' : 'Mark done'}>
                          {isDone ? <Icon name="check" size={14} /> : <span className="colp__tick-dot" />}
                        </button>
                      ) : (
                        <span className="colp__tick colp__tick--static" aria-hidden>
                          {isDone ? <Icon name="check" size={14} /> : <span className="colp__tick-dot" />}
                        </span>
                      )}
                      {/* The way IN sits left with the tick (founder
                          2026-08-15), which frees the right of the row for
                          your own notes on this piece. */}
                      {/* In the player a row opens its lesson in the pane
                          beside the curriculum; phones walk to the page. */}
                      <button className="colp__sylopen"
                        onClick={() => { if (playerMode) { setSel(p.id); setSelMat(null); } else navigate(postOpenPath(p)); }}>
                        <Icon name="chevron-right" size={13} />
                        <span className="colp__syl-n">{gi + 1}</span>
                        <span className="colp__syl-title">{p.title || p.body.slice(0, 72)}</span>
                        {!managing && (meta.details.lessonMin?.[p.id] ?? 0) > 0 && (
                          <span className="colp__syl-time">{minutesLabel(meta.details.lessonMin![p.id])}</span>
                        )}
                        {isDone && <span className="colp__syl-mark">Completed</span>}
                        {isNext && <span className="colp__syl-mark colp__syl-mark--next">Up next</span>}
                      </button>
                      {me && !managing && (
                        <button
                          className={'colp__sylnote' + (noteFor === p.id ? ' is-on' : '') + (notesOn(p.id).length ? ' has-notes' : '')}
                          onClick={() => setNoteFor(noteFor === p.id ? null : p.id)}
                          aria-expanded={noteFor === p.id}
                          title={notesOn(p.id).length
                            ? `${notesOn(p.id).length} note${notesOn(p.id).length === 1 ? '' : 's'} on this ${itemWord(meta.kind)}`
                            : `Take a note on this ${itemWord(meta.kind)}`}>
                          <Icon name="bookmark" size={13} />
                          {notesOn(p.id).length > 0 && <span>{notesOn(p.id).length}</span>}
                        </button>
                      )}
                      {managing && (
                        <span className="colp__sylrow-admin">
                          <input className="colp__minin" type="text" inputMode="numeric"
                            defaultValue={meta.details.lessonMin?.[p.id] ?? ''}
                            placeholder="min" aria-label="About how many minutes this lesson takes"
                            title="About how many minutes this lesson takes"
                            onBlur={(e) => {
                              const v = Math.round(Number(e.target.value.replace(/[^0-9]/g, '')));
                              const cur = meta.details.lessonMin?.[p.id] ?? 0;
                              if ((v || 0) === cur) return;
                              const nextMin = { ...(meta.details.lessonMin ?? {}) };
                              if (v > 0 && v <= 600) nextMin[p.id] = v; else delete nextMin[p.id];
                              void act(() => saveDetails({ ...meta.details, lessonMin: nextMin }));
                            }} />
                          {meta.kind === 'course' && (meta.details.modules?.length ?? 0) > 0 && (
                            <select className="colp__modsel" value={moduleOf(p.id)}
                              onChange={(e) => void act(() => setLessonModule(p.id, e.target.value))}
                              aria-label="Module">
                              <option value="">— module —</option>
                              {(meta.details.modules ?? []).map((m) => (
                                <option key={m.title} value={m.title}>{m.title}</option>
                              ))}
                            </select>
                          )}
                          <span className="colp__reorder">
                            <button onClick={() => move(gi, -1)} disabled={gi === 0} aria-label="Move up">
                              <Icon name="arrow-up" size={13} />
                            </button>
                            <button className="colp__reorder-down" onClick={() => move(gi, 1)}
                              disabled={gi === posts.length - 1} aria-label="Move down">
                              <Icon name="arrow-up" size={13} />
                            </button>
                          </span>
                          <button className="colp__sylremove" aria-label="Remove from this course"
                            onClick={() => {
                              void removeFromCollection(id, p.id)
                                .then(() => setPosts((cur) => cur.filter((x) => x.id !== p.id)))
                                .catch(console.error);
                            }}>&times;</button>
                        </span>
                      )}
                    </li>
                  );
                }).flatMap((row, ri) => {
                  const p = g.posts[ri];
                  return [row, (
                    <li key={p.id + ':m'} className="colp__sylmat">
                      <LessonMaterials collectionId={id} details={meta.details} lessonKey={p.id}
                        lessonTitle={p.title || p.body.slice(0, 60) || meta.name} files={folderFiles}
                        canEdit={managing} onDetails={saveDetails} onFilesChanged={reloadFiles} maker={canEdit}
                        requests={useReqs} onServerChange={afterServerChange}
                        onOpen={playerMode ? (f) => { setSel(p.id); setSelMat(f); } : undefined}
                        selectedKey={playerMode && sel === p.id && selMat ? `${selMat.type}:${selMat.id}` : null} />
                    </li>
                  )];
                })}
              </ol>
              {g.posts.some((p) => p.id === noteFor) && (
                <NotePad
                  notes={notesOn(noteFor!)}
                  busy={busy}
                  onAdd={(body) => act(async () => {
                    const n = await addCourseNote(id, body, noteFor!);
                    setNotes((cur) => [n, ...cur]);
                  })}
                  onEdit={(nid, body) => { void updateCourseNote(nid, body)
                    .then(() => setNotes((cur) => cur.map((x) => (x.id === nid ? { ...x, body } : x))))
                    .catch(console.error); }}
                  onDelete={(nid) => { void deleteCourseNote(nid)
                    .then(() => setNotes((cur) => cur.filter((x) => x.id !== nid)))
                    .catch(console.error); }}
                  placeholder="What landed here? What do you want to come back to?"
                />
              )}
            </div>
          );
        }) : posts.map((p) => (
            <FeedCard
              key={p.id}
              {...postToCard(p, me || undefined)}
              {...weaveProps(p, myWebSet, me || undefined)}
              trusted={myMyc.has(posterTrustKey(p))}
              recommended={myRecs.has('post:' + p.id)}
              saved={mySaves.has('post:' + p.id)}
              mycelium={overlays[p.id]}
              availability={{ trust: !!me && p.author_id !== me }}
              onTrust={(on) => { void trustPostPoster(p, on).catch(console.error); }}
              onRecommend={(on) => { void setRecommend('post', p.id, on).catch(console.error); }}
              onSave={me ? (on) => { void setSaved('post', p.id, on).then(() => { if (on) promptSaved(p.id); }).catch(console.error); } : undefined}
              keepMenu
              extraMenuItems={[
                ...(me ? [{ label: 'Add to collection…', onClick: () => openPicker(p.id) }] : []),
                ...(canEdit ? [{
                  label: 'Remove from this collection',
                  onClick: () => {
                    void removeFromCollection(id, p.id)
                      .then(() => setPosts((cur) => cur.filter((x) => x.id !== p.id)))
                      .catch(console.error);
                  },
                }] : []),
              ]}
              viewerIsAuthor={p.author_id === me}
              onManage={p.linked_event_id ? () => navigate(`/events/${p.id}`) : undefined}
              onEdit={!p.linked_event_id ? () => navigate(`/compose?post=${p.id}`) : undefined}
              onDelete={!p.linked_event_id ? () => { void trashPost(p.id).then(() => setPosts((cur) => cur.filter((x) => x.id !== p.id))).catch(console.error); } : undefined}
              onHide={me ? () => { void setHidden(p.id, true).then(() => setPosts((cur) => cur.filter((x) => x.id !== p.id))).catch(console.error); } : undefined}
              onMessage={me ? () => messageAbout(p) : undefined}
              onOpen={() => navigate(postOpenPath(p))}
              onAuthor={() => navigate(p.author_space_id ? `/spaces/${p.author_space_id}` : `/members/${p.author_id}`)}
            />
        ))}
        </div>
        {/* THE LESSON PANE — the open lesson beside the curriculum. The key
            remounts the frame per lesson; a src change alone would push the
            iframe's navigation into this page's history stack. */}
        {playerMode && selPost && (
          <aside className="colp__pane">
            <div className="colp__pane-head">
              {selMat && (
                <button className="colp__pane-back" onClick={() => setSelMat(null)}>← Lesson</button>
              )}
              <span className="colp__pane-title">{selMat ? selMat.title : (selPost.title || selPost.body.slice(0, 72))}</span>
              {!noTakeFor(selMat) && <button className="colp__pane-full" onClick={() => {
                if (selMat?.type === 'doc') navigate(`/docs/${selMat.id}`);
                else if (selMat && selMatUrl) window.open(selMatUrl, '_blank', 'noopener');
                else navigate(postOpenPath(selPost));
              }}>
                Full page ↗
              </button>}
            </div>
            {selMat ? (
              selMat.type === 'doc' ? (
                <iframe key={'d' + selMat.id} className="colp__pane-frame" title={selMat.title ?? 'Material'} src={`/docs/${selMat.id}?embed=1`} />
              ) : selMatUrl ? (
                <div className="colp__pane-media"><FileMedia file={selMat} url={selMatUrl} noTake={noTakeFor(selMat)} className="colp__pane-mediael" /></div>
              ) : <p className="colp__muted">Opening…</p>
            ) : (
              <iframe key={selPost.id} className="colp__pane-frame"
                title={selPost.title || 'Lesson'} src={embedPath(selPost)} />
            )}
            {noTakeFor(selMat) && <p className="colp__pane-note">{NO_TAKE_NOTE}</p>}
            {me && (
              /* The one advance gesture the course platforms converge on. */
              <button className="btn btn-primary colp__pane-next"
                onClick={completeAndContinue}
                disabled={done.has(selPost.id) && !nextUnfinished}>
                {!done.has(selPost.id)
                  ? (nextUnfinished ? 'Complete and continue' : 'Complete')
                  : (nextUnfinished ? 'Continue' : 'Completed ✓')}
              </button>
            )}
          </aside>
        )}
      </section>
    </div>
    </>
  );
}

/** One notepad, used twice: under a syllabus row for a note about that
 *  piece, and at the top for a note about the whole thing. Editing and
 *  deleting live with the note in the summary, so this stays a composer
 *  when `notes` is empty. */
function NotePad({ notes, busy, onAdd, onEdit, onDelete, placeholder }: {
  notes: CourseNote[];
  busy: boolean;
  onAdd: (body: string) => void | Promise<void>;
  onEdit: (id: string, body: string) => void;
  onDelete: (id: string) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState('');
  return (
    <div className="colp__notepad">
      {notes.map((n) => (
        <div className="colp__note" key={n.id}>
          <textarea
            className="prof__textarea colp__note-body"
            defaultValue={n.body}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== n.body) onEdit(n.id, v);
            }}
          />
          <div className="colp__note-foot">
            <span className="colp__note-when">{n.created_at.slice(0, 10)}</span>
            <button className="colp__note-x" aria-label="Delete note" onClick={() => onDelete(n.id)}>&times;</button>
          </div>
        </div>
      ))}
      <textarea
        className="prof__textarea"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={placeholder}
      />
      <button className="btn btn-primary colp__btn" disabled={busy || !draft.trim()}
        onClick={() => { void Promise.resolve(onAdd(draft.trim())).then(() => setDraft('')); }}>
        Save note
      </button>
    </div>
  );
}
