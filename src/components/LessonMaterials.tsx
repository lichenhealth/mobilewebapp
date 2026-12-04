import { useEffect, useRef, useState, type MouseEvent as RMouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, type IconName } from './Icon';
import {
  attachMaterial, detachMaterial, itemDownloadable, materialsFor, withItemDownload, type FolderFile, type OfferingMeta,
} from '../lib/collectionsApi';
import {
  createPersonalDoc, listMyPersonalDocs, DOC_KIND_ICON, DOC_KIND_LABEL, type ChatDocKind, type ChatDocRow,
} from '../lib/chatDocsApi';
import { listDriveFiles, signDriveFiles, uploadDriveFile, type DriveFileRow, type DriveFileKind } from '../lib/driveFilesApi';
import { isDocx, importDocxAsDoc } from '../lib/docxImport';
import { isPptx, importPptxAsSlides } from '../lib/pptxImport';
import { listDocsSharedWithMe } from '../lib/chatDocsApi';
import { requestItemUse, revokeItemUse, conditionWords, type UseRequest } from '../lib/itemUseApi';
import './LessonMaterials.css';

/** LESSON MATERIALS (founder 2026-12-04: "a course becomes a repository with
 *  lessons within it, and the lessons become repositories for documents,
 *  recordings, etc." + "upload content from outside of Lichen… but also
 *  create to those formats"). One shelf per lesson (or the course as a
 *  whole). A teacher creates a doc / presentation / spreadsheet right here,
 *  uploads from their computer (PowerPoint and Word become Lichen
 *  presentations and docs; PDFs, video, audio, photos stay files) or pulls
 *  from their own Drive — one item, living in Drive and in the course at
 *  once. Learners open what's here read-only. Attaching is your OWN items
 *  only (enforce_folder_file); asking to use someone else's is the next pass. */
export default function LessonMaterials({
  collectionId, details, lessonKey, lessonTitle, files, canEdit, heading, onDetails, onFilesChanged, onOpen, selectedKey, maker,
  requests = [], onServerChange,
}: {
  collectionId: string;
  details: OfferingMeta;
  lessonKey: string;
  lessonTitle: string;
  files: FolderFile[];
  canEdit: boolean;
  heading?: string;
  onDetails: (next: OfferingMeta) => Promise<void>;
  onFilesChanged: () => Promise<void>;
  /** In the player, a material opens in the pane beside the curriculum. */
  onOpen?: (f: FolderFile) => void;
  selectedKey?: string | null;
  /** The viewer makes this course — downloads are always theirs. For anyone
   *  else, a piece the teacher keeps from downloads opens IN the page. */
  maker?: boolean;
  /** My asks to use other people's items in this course (itemUseApi). */
  requests?: UseRequest[];
  /** The server changed the course (an ask was granted at once) — re-read it. */
  onServerChange?: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const mine = materialsFor(details, lessonKey, files);
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [viewing, setViewing] = useState<FolderFile | null>(null);
  // The box flips at once; the save lands a beat later.
  const [dlLocal, setDlLocal] = useState<Record<string, boolean>>({});
  const noTakeFor = (f: FolderFile) => !maker && !itemDownloadable(details, `${f.type}:${f.id}`);
  const fileRef = useRef<HTMLInputElement>(null);

  async function attach(f: { type: 'doc' | 'file'; id: string }) {
    const next = await attachMaterial(collectionId, details, lessonKey, f);
    await onDetails(next);
    await onFilesChanged();
  }

  async function create(kind: 'doc' | 'slides' | 'sheet') {
    setMenu(false); setBusy('Creating…'); setNote('');
    try {
      const label = kind === 'doc' ? 'notes' : kind === 'slides' ? 'slides' : 'sheet';
      const row = await createPersonalDoc(kind, `${lessonTitle.slice(0, 90)} — ${label}`);
      await attach({ type: 'doc', id: row.id });
      navigate(`/docs/${row.id}`);
    } catch (e) { setNote(e instanceof Error ? e.message : 'That didn’t work — try again.'); }
    setBusy('');
  }

  async function upload(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (!picked.length) return;
    setMenu(false); setNote('');
    const notes: string[] = [];
    for (const f of picked) {
      setBusy(`Bringing in ${f.name}…`);
      try {
        if (isPptx(f.name, f.type) || /\.ppt$/i.test(f.name)) {
          const r = await importPptxAsSlides(f, f.name);
          await attach({ type: 'doc', id: r.id });
          if (r.note) notes.push(`${f.name}: ${r.note}`);
        } else if (isDocx(f.name, f.type) || /\.doc$/i.test(f.name)) {
          const r = await importDocxAsDoc(f, f.name);
          await attach({ type: 'doc', id: r.id });
          if (r.note) notes.push(`${f.name}: ${r.note}`);
        } else {
          const kind: DriveFileKind = f.type.startsWith('image/') ? 'photo'
            : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'file';
          const row = await uploadDriveFile(f, kind);
          await attach({ type: 'file', id: row.id });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        notes.push(`${f.name}: ${/exceed|too large|413|payload/i.test(msg) ? 'too big to upload here (about 50 MB is the limit for now)' : msg}`);
      }
    }
    setBusy('');
    setNote(notes.join(' · '));
    if (fileRef.current) fileRef.current.value = '';
  }

  async function open(f: FolderFile) {
    if (f.title == null) return;
    if (onOpen) { onOpen(f); return; }
    if (f.type === 'doc') { navigate(`/docs/${f.id}`); return; }
    if (noTakeFor(f)) { setViewing(f); return; }
    const u = f.path ? (await signDriveFiles([f.path]))[f.path] : null;
    if (u) window.open(u, '_blank', 'noopener');
  }

  // Someone else's piece: who made it, and anything they asked of us.
  const credits = details.credits ?? {};
  const keysHere = (details.materials ?? {})[lessonKey] ?? [];
  const present = new Set(files.map((f) => `${f.type}:${f.id}`));
  const gone = keysHere.filter((k) => !present.has(k) && credits[k]?.gone);
  const waiting = requests.filter((q) => q.status === 'pending' && (q.lesson_key ?? '_course') === lessonKey && q.target_type !== 'post');
  const condsFor = (k: string) => requests.find((q) => q.status === 'approved' && `${q.target_type}:${q.target_id}` === k)?.conditions ?? [];

  async function ask(d: { id: string; title: string; owner: string }, message: string) {
    setPicking(false); setBusy('Asking…'); setNote('');
    try {
      const r = await requestItemUse(collectionId, lessonKey, 'doc', d.id, message);
      if (r.status === 'approved') {
        setNote(`${d.owner} lets anyone on Lichen use their content — «${d.title}» is in.`);
        await onServerChange?.();
      } else {
        setNote(`Asked ${d.owner} in a chat message. It's added the moment they say yes.`);
        await onServerChange?.();
      }
    } catch (e) { setNote(e instanceof Error ? e.message : String(e)); }
    setBusy('');
  }

  if (!canEdit && mine.length === 0 && gone.length === 0) return null;

  return (
    <div className={'lmat' + (heading ? ' lmat--shelf' : '')}>
      {heading && <h3 className="lmat__h">{heading}</h3>}
      {mine.map((f) => {
        const readable = f.title != null;
        const k = `${f.type}:${f.id}`;
        return (
          <div key={k} className={'lmat__row' + (readable ? '' : ' is-locked') + (selectedKey === k ? ' is-sel' : '')}
            role={readable ? 'button' : undefined} tabIndex={readable ? 0 : undefined}
            onClick={() => void open(f)} onKeyDown={(e) => { if (e.key === 'Enter') void open(f); }}>
            <span className="lmat__icon"><Icon name={iconFor(f)} size={14} /></span>
            <span className="lmat__title">{readable ? f.title : 'A private file'}
              {credits[k] && !credits[k].gone && (
                <span className="lmat__by"> · by {credits[k].cite && credits[k].profile
                  ? <a className="link-cue" href={`/members/${credits[k].profile}`} onClick={(e) => { e.stopPropagation(); e.preventDefault(); navigate(`/members/${credits[k].profile}`); }}>{credits[k].by}</a>
                  : credits[k].by}</span>
              )}
            </span>
            <span className="lmat__kind">{readable ? kindWord(f) : 'Only its owner can open it'}</span>
            {canEdit && readable && (
              <label className="lmat__dl" onClick={(e) => e.stopPropagation()}
                title="Can learners download, copy or print this piece? Your course’s Privacy switch is the default.">
                <input type="checkbox" checked={dlLocal[k] ?? itemDownloadable(details, k)}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setDlLocal((m) => ({ ...m, [k]: on }));
                    void onDetails(withItemDownload(details, k, on)).catch((err) => {
                      console.error(err); setDlLocal((m) => { const n = { ...m }; delete n[k]; return n; });
                    });
                  }} />
                Downloadable
              </label>
            )}
            {canEdit && (
              <button type="button" className="lmat__x" aria-label="Take it off this lesson"
                onClick={(e) => {
                  e.stopPropagation();
                  // Someone else's piece: withdrawing the ask is what takes it out
                  // (their list then stops saying it's in use).
                  const granted = requests.find((q) => q.status === 'approved' && q.target_type === f.type && q.target_id === f.id);
                  void (granted ? revokeItemUse(granted.id) : Promise.resolve(''))
                    .then(() => detachMaterial(collectionId, details, f)).then(onDetails)
                    .then(() => (granted ? onServerChange?.() : onFilesChanged())).catch(console.error);
                }}>Remove</button>
            )}
          </div>
        );
      })}
      {canEdit && mine.some((f) => condsFor(`${f.type}:${f.id}`).length > 0) && (
        <div className="lmat__conds">
          {mine.filter((f) => condsFor(`${f.type}:${f.id}`).length > 0).map((f) => {
            const k = `${f.type}:${f.id}`;
            return (
              <p key={k} className="lmat__note"><strong>You agreed with {credits[k]?.by ?? 'its owner'}</strong> for «{f.title}»: {condsFor(k).map((c) => conditionWords(c, credits[k]?.by ?? 'them')).join(' · ')}</p>
            );
          })}
        </div>
      )}
      {gone.map((k) => (
        <div key={k} className="lmat__row is-locked lmat__row--gone">
          <span className="lmat__icon"><Icon name="paperclip" size={14} /></span>
          <span className="lmat__title">No longer available</span>
          <span className="lmat__kind">{credits[k]?.by ?? 'Its owner'} took it back</span>
          {canEdit && (
            <button type="button" className="lmat__x" onClick={(e) => {
              e.stopPropagation();
              const map = { ...(details.materials ?? {}) };
              map[lessonKey] = (map[lessonKey] ?? []).filter((x) => x !== k);
              void onDetails({ ...details, materials: map }).catch(console.error);
            }}>Clear</button>
          )}
        </div>
      ))}
      {canEdit && waiting.map((q) => (
        <div key={q.id} className="lmat__row is-locked lmat__row--waiting">
          <span className="lmat__icon"><Icon name="chat" size={14} /></span>
          <span className="lmat__title">{q.item_title ?? 'Their piece'}</span>
          <span className="lmat__kind">Waiting on {q.owner?.full_name ?? 'its owner'}&rsquo;s yes</span>
          <button type="button" className="lmat__x" onClick={(e) => {
            e.stopPropagation();
            void revokeItemUse(q.id).then(() => onServerChange?.()).catch(console.error);
          }}>Withdraw</button>
        </div>
      ))}
      {canEdit && (
        <div className="lmat__add">
          <button type="button" className="lmat__addbtn" onClick={() => { setMenu((m) => !m); setPicking(false); }}
            aria-expanded={menu} disabled={!!busy}>
            <Icon name="plus" size={13} /> {busy || 'Add material'}
          </button>
          {menu && (
            <div className="lmat__menu" role="menu">
              <button type="button" role="menuitem" onClick={() => void create('slides')}><Icon name="slides" size={15} /> New presentation</button>
              <button type="button" role="menuitem" onClick={() => void create('doc')}><Icon name="book" size={15} /> New doc</button>
              <button type="button" role="menuitem" onClick={() => void create('sheet')}><Icon name="sheet" size={15} /> New spreadsheet</button>
              <button type="button" role="menuitem" onClick={() => fileRef.current?.click()}><Icon name="paperclip" size={15} /> Upload from your computer</button>
              <button type="button" role="menuitem" onClick={() => { setPicking(true); setMenu(false); }}><Icon name="drive" size={15} /> From your Drive</button>
              <p className="lmat__menu-hint">PowerPoint and Word files become Lichen presentations and docs you can keep editing. PDFs, recordings and photos come in as files.</p>
            </div>
          )}
          <input ref={fileRef} type="file" multiple hidden
            accept=".pptx,.ppt,.docx,.doc,.pdf,.key,.xlsx,.csv,.txt,.md,image/*,.heic,.heif,video/*,audio/*"
            onChange={(e) => void upload(e.target.files)} />
          {picking && (
            <DrivePicker
              exclude={new Set([...files.map((f) => `${f.type}:${f.id}`), ...requests.filter((q) => q.status === 'pending').map((q) => `${q.target_type}:${q.target_id}`)])}
              onAsk={(d, msg) => void ask(d, msg)}
              onPick={(f) => { setPicking(false); setBusy('Adding…'); void attach(f).catch((e) => setNote(e instanceof Error ? e.message : String(e))).finally(() => setBusy('')); }}
              onClose={() => setPicking(false)} />
          )}
          {note && <p className="lmat__note">{note}</p>}
        </div>
      )}
      {viewing && <FileViewer file={viewing} noTake onClose={() => setViewing(null)} />}
    </div>
  );
}

/** The teacher's no-downloads request, said as what it is. */
export const NO_TAKE_NOTE = 'The teacher asks that course files not be downloaded or shared — a courtesy, not a lock.';

/** Opens a course file inside the page: a photo, a recording, a PDF. With
 *  noTake, the media wear the browser's no-download hints and the right-click
 *  menu is held back. Someone can always screenshot — the copy says so. */
export function FileViewer({ file, noTake, onClose }: { file: FolderFile; noTake?: boolean; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    if (!file.path) { setFailed(true); return; }
    void signDriveFiles([file.path]).then((m) => { if (!live) return; const u = m[file.path!]; if (u) setUrl(u); else setFailed(true); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [file]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const guard = noTake ? { onContextMenu: (e: RMouseEvent) => e.preventDefault() } : {};
  return (
    <div className="lmat__viewer" role="dialog" aria-modal="true" aria-label={file.title ?? 'Course file'} onClick={onClose}>
      <div className="lmat__viewer-card" onClick={(e) => e.stopPropagation()} {...guard}>
        <div className="lmat__viewer-head">
          <span className="lmat__title">{file.title ?? 'Course file'}</span>
          <button type="button" className="lmat__viewer-x" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="lmat__viewer-body">
          {failed ? <p className="lmat__note">This file couldn’t be opened.</p>
            : !url ? <p className="lmat__note">Opening…</p>
            : <FileMedia file={file} url={url} noTake={noTake} />}
        </div>
        {noTake && <p className="lmat__viewer-note">{NO_TAKE_NOTE}</p>}
      </div>
    </div>
  );
}

/** One file's media, in place. Shared with the course player's pane. */
export function FileMedia({ file, url, noTake, className = 'lmat__media' }: { file: FolderFile; url: string; noTake?: boolean; className?: string }) {
  const guard = noTake ? { onContextMenu: (e: RMouseEvent) => e.preventDefault() } : {};
  if (file.kind === 'photo') return <img className={className + ' lmat__media--img'} src={url} alt={file.title ?? ''} draggable={!noTake} {...guard} />;
  if (file.kind === 'video') return <video key={url} className={className} src={url} controls playsInline
    {...(noTake ? { controlsList: 'nodownload noremoteplayback', disablePictureInPicture: true } : {})} {...guard} />;
  if (file.kind === 'audio') return <audio key={url} className={className + ' lmat__media--audio'} src={url} controls
    {...(noTake ? { controlsList: 'nodownload' } : {})} {...guard} />;
  return <iframe key={url} className={className + ' lmat__media--frame'} title={file.title ?? 'Course file'} src={noTake ? `${url}#toolbar=0` : url} />;
}

export function iconFor(f: FolderFile): IconName {
  if (f.type === 'doc') return DOC_KIND_ICON[(f.kind ?? 'doc') as ChatDocKind] ?? 'book';
  return f.kind === 'video' ? 'video' : f.kind === 'audio' ? 'mic' : f.kind === 'photo' ? 'image' : 'paperclip';
}
function kindWord(f: FolderFile): string {
  if (f.type === 'doc') return DOC_KIND_LABEL[(f.kind ?? 'doc') as ChatDocKind] ?? 'Doc';
  return f.kind === 'video' ? 'Recording' : f.kind === 'audio' ? 'Audio' : f.kind === 'photo' ? 'Photo' : 'File';
}

/** Your own Drive docs and files, searchable, one tap to attach. */
function DrivePicker({ exclude, onPick, onAsk, onClose }: {
  exclude: Set<string>;
  onPick: (f: { type: 'doc' | 'file'; id: string }) => void;
  onAsk: (d: { id: string; title: string; owner: string }, message: string) => void;
  onClose: () => void;
}) {
  const [docs, setDocs] = useState<ChatDocRow[] | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFileRow[]>([]);
  const [shared, setShared] = useState<{ id: string; title: string; kind: string; owner: string }[]>([]);
  const [asking, setAsking] = useState<{ id: string; title: string; owner: string } | null>(null);
  const [askMsg, setAskMsg] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    let live = true;
    void Promise.all([listMyPersonalDocs(), listDriveFiles(), listDocsSharedWithMe().catch(() => [])]).then(([d, f, sh]) => {
      if (!live) return;
      setDocs(d.filter((x) => x.kind !== 'poll')); setDriveFiles(f);
      setShared(sh.filter((x) => x.kind !== 'poll').map((x) => ({ id: x.id, title: x.title, kind: x.kind, owner: x.owner_name && x.owner_name !== 'A member' ? x.owner_name : 'its owner' })));
    });
    return () => { live = false; };
  }, []);
  const needle = q.trim().toLowerCase();
  const rows = [
    ...(docs ?? []).map((d) => ({ type: 'doc' as const, id: d.id, title: d.title, kind: d.kind as string, at: d.updated_at })),
    ...driveFiles.map((f) => ({ type: 'file' as const, id: f.id, title: f.title ?? 'A file', kind: f.kind as string, at: f.created_at })),
  ].filter((r) => !exclude.has(`${r.type}:${r.id}`) && (!needle || r.title.toLowerCase().includes(needle)))
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
  const sharedRows = shared.filter((d) => !exclude.has(`doc:${d.id}`) && (!needle || d.title.toLowerCase().includes(needle))).slice(0, 20);
  return (
    <div className="lmat__picker">
      <div className="lmat__picker-head">
        <input className="lmat__search" placeholder="Search your Drive" value={q} autoFocus
          onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="lmat__x" onClick={onClose}>Close</button>
      </div>
      {docs == null ? <p className="lmat__note">Loading your Drive…</p>
        : rows.length === 0 && sharedRows.length === 0 ? <p className="lmat__note">{needle ? 'Nothing in your Drive matches.' : 'Nothing in your Drive yet — create or upload instead.'}</p>
        : rows.map((r) => (
          <button key={r.type + r.id} type="button" className="lmat__pickrow" onClick={() => onPick({ type: r.type, id: r.id })}>
            <span className="lmat__icon"><Icon name={iconFor({ type: r.type, id: r.id, title: r.title, kind: r.kind, updated_at: null })} size={14} /></span>
            <span className="lmat__title">{r.title}</span>
            <span className="lmat__kind">{new Date(r.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
          </button>
        ))}
      {docs != null && sharedRows.length > 0 && (
        <>
          <p className="lmat__pick-h">Shared with you — ask to use it</p>
          {sharedRows.map((d) => asking?.id === d.id ? (
            <div key={d.id} className="lmat__ask">
              <p className="lmat__note">Ask {d.owner === 'its owner' ? 'the owner' : d.owner} to use «{d.title}» in this course? They get a chat message; it&rsquo;s added only once they say yes, and they can take it back any time.</p>
              <input className="lmat__search" placeholder="Add a note (optional)" value={askMsg} maxLength={1000} onChange={(e) => setAskMsg(e.target.value)} />
              <div className="lmat__ask-btns">
                <button type="button" className="lmat__addbtn" onClick={() => onAsk(d, askMsg)}>{d.owner === 'its owner' ? 'Ask the owner' : `Ask ${d.owner.split(' ')[0]}`}</button>
                <button type="button" className="lmat__x" onClick={() => setAsking(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            <button key={d.id} type="button" className="lmat__pickrow" onClick={() => { setAsking(d); setAskMsg(''); }}>
              <span className="lmat__icon"><Icon name={iconFor({ type: 'doc', id: d.id, title: d.title, kind: d.kind, updated_at: null })} size={14} /></span>
              <span className="lmat__title">{d.title}</span>
              <span className="lmat__kind">{d.owner === 'its owner' ? 'Shared with you' : `${d.owner}’s`} · Ask</span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
