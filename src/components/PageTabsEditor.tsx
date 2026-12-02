import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import CoverPicker from './CoverPicker';
import ContactFields, { type ContactInfo } from './ContactFields';
import { uploadPageImage } from '../lib/avatarApi';
import { pagePlacement } from '../lib/photoFocus';
import {
  TAB_TEMPLATES, availableTemplates, tabById, SECTION_IDS, type PageTab,
} from '../lib/pageTabs';
import './PageTabsEditor.css';

/** Choose the tabs your page carries (founder 2026-08-05: "create a bunch of
 *  tab options for people that most websites would use, and people can select
 *  those templates").
 *
 *  Built-in tabs draw on what Lichen already holds — your story, your
 *  offerings, your contact details — so there's nothing to write twice. The
 *  rest are the pages a website usually has and Lichen has no opinion about;
 *  those you write here.
 *
 *  A tab stays off the live page until it has something to show, so adding one
 *  can never leave a visitor in an empty room. */
/** Built-in tabs whose lead line + photo the owner sets (page.sections).
 *  EVERY tab carries a photo now (founder 2026-08-22: "Contact doesn't have
 *  a style button, it should have one as well. All tabs should") — built-ins
 *  through Style, write-tabs through Write; the photo lives in sections[id]
 *  either way. */
//  ONE LIST, NOT TWO (founder 2026-08-28): this used to be its own copy of
//  the section ids, which is how Facilities came to be a section here and a
//  writable template tab in the library at the same time.
const SECTIONED: readonly string[] = SECTION_IDS;
type SectionMeta = Record<string, { lead?: string; image?: string; imagePos?: string | number; imageSize?: string; tabOff?: boolean } | undefined>;

/** imagePos → a 0–100 vertical percent. Three generations of stored shape
 *  render alike: legacy words, the local session's bare numbers, and the
 *  drag editor's '50% N%' strings (two builds converged on this the same
 *  day — honor them all). */
function posPct(pos?: string | number): number {
  if (typeof pos === 'number') return Math.max(0, Math.min(100, pos));
  if (!pos || pos === 'center') return 50;
  if (pos === 'top') return 0;
  if (pos === 'bottom') return 100;
  const m = /50%\s+([\d.]+)%/.exec(pos);
  return m ? Math.max(0, Math.min(100, Number(m[1]))) : 50;
}

/** One photo on one tab (founder 2026-08-22 redesign): drag INSIDE the
 *  photo to choose what the standard frame shows; "Expand to full size"
 *  opts this photo out of cropping on the live page; Delete and Change sit
 *  together as plain links, no bubbles. */
function SectionPhoto({ sec, patch, uploaderId, upBusy, setUpBusy }: {
  sec: { image?: string; imagePos?: string | number; imageSize?: string } | undefined;
  patch: (p: { image?: string; imagePos?: string | number; imageSize?: string }) => void;
  uploaderId?: string;
  upBusy: boolean;
  setUpBusy: (b: boolean) => void;
}) {
  const drag = useRef<{ startY: number; startPct: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const full = sec?.imageSize === 'full';
  const pct = posPct(sec?.imagePos);

  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || !boxRef.current) return;
    const h = boxRef.current.getBoundingClientRect().height || 1;
    // Pulling the photo down reveals what's above it — position % falls.
    const delta = ((e.clientY - drag.current.startY) / h) * 100;
    const next = Math.max(0, Math.min(100, drag.current.startPct - delta));
    patch({ imagePos: `50% ${Math.round(next)}%` });
  };

  return (
    <div className="ptabs__photo-section">
      <p className="ptabs__section-label">Photo</p>
      {sec?.image && (
        <>
          <div
            ref={boxRef}
            className={'ptabs__photo-drag' + (full ? ' is-full' : '')}
            onPointerDown={(e) => {
              if (full) return;
              e.preventDefault();
              try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* noop */ }
              drag.current = { startY: e.clientY, startPct: posPct(sec?.imagePos) };
            }}
            onPointerMove={onMove}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
          >
            <img
              src={sec.image} alt="" draggable={false}
              style={full ? undefined : { objectPosition: `50% ${pct}%` }}
            />
          </div>
          <p className="ptabs__note">
            {full
              ? 'Showing the whole photo, uncropped.'
              : 'Drag the photo up or down to choose what the frame shows.'}
          </p>
          <div className="ptabs__photo-links">
            <button
              type="button" className="ptabs__linkbtn"
              onClick={() => patch({ imageSize: full ? undefined : 'full' })}
            >
              {full ? '⤡ Back to standard size' : '⤢ Expand to full size'}
            </button>
            {uploaderId && (
              <label className="ptabs__linkbtn">
                {upBusy ? 'Adding…' : '↻ Change photo'}
                <input type="file" accept="image/*,.heic,.heif" hidden disabled={upBusy}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setUpBusy(true);
                    try {
                      const url = await uploadPageImage(uploaderId, file);
                      // Show the photo immediately, centred, exactly as before.
                      patch({ image: url, imagePos: undefined });
                      setUpBusy(false);
                      // Then ask where to look and nudge the frame if we learn
                      // something (founder 2026-08-28). Deliberately AFTER the
                      // photo is on screen and after the busy flag clears: a
                      // slow or failed model call must never hold up an upload,
                      // and a centred photo is the honest fallback.
                      // Expands to full size when no crop could keep the
                      // subject (founder 2026-12-02: "expand a photo if that's
                      // the best thing").
                      const pl = await pagePlacement(url);
                      if (pl?.imageSize) patch({ image: url, imagePos: undefined, imageSize: 'full' });
                      else if (pl?.imagePos) patch({ image: url, imagePos: pl.imagePos });
                      return;
                    }
                    catch (err) { console.error(err); }
                    setUpBusy(false);
                  }} />
              </label>
            )}
            <button
              type="button" className="ptabs__linkbtn ptabs__linkbtn--rm"
              onClick={() => patch({ image: undefined, imagePos: undefined, imageSize: undefined })}
            >
              × Delete
            </button>
          </div>
        </>
      )}
      {!sec?.image && uploaderId && (
        <label className="ptabs__linkbtn">
          {upBusy ? 'Adding…' : '+ Add a photo'}
          <input type="file" accept="image/*,.heic,.heif" hidden disabled={upBusy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setUpBusy(true);
              try { patch({ image: await uploadPageImage(uploaderId, file) }); }
              catch (err) { console.error(err); }
              setUpBusy(false);
            }} />
        </label>
      )}
    </div>
  );
}

export default function PageTabsEditor({
  tabs, onChange, photos = [], onPhotos, uploaderId, sections, onSections,
  homeSummary, onHomeSummary, homeAsAbout, onHomeAsAbout, coverStyle, onCoverStyle, cover, onCover, coverPos, onCoverPos,
  entityName, authorId, spaceId, homeExtra, contact, onContact, hasFacilities, team, onTeam,
  facilities, onFacilities, story, onStory, openSignal,
}: {
  tabs: PageTab[];
  onChange: (next: PageTab[]) => void;
  /** page.photos — what the Gallery tab shows. */
  photos?: string[];
  onPhotos?: (next: string[]) => void;
  /** Whose storage folder the uploads land in (the signed-in member). */
  uploaderId?: string;
  /** page.sections — each built-in tab's own lead line and photo
   *  (founder 2026-08-11: reaching the Services photo). */
  sections?: SectionMeta;
  onSections?: (next: SectionMeta) => void;
  /** Home tab styling. */
  homeSummary?: string;
  onHomeSummary?: (text: string) => void;
  /** page.homeAs === 'about' — Home and About are one page (founder
   *  2026-11-07, "combine home and about me, so like the current website,
   *  about me is highlighted"): no separate Home tab, visitors land on
   *  About, which wears the big front-page hero. */
  homeAsAbout?: boolean;
  onHomeAsAbout?: (on: boolean) => void;
  coverStyle?: 'photo' | 'plain' | 'tint';
  onCoverStyle?: (style: 'photo' | 'plain' | 'tint') => void;
  cover?: string;
  onCover?: (url: string | undefined) => void;
  coverPos?: number;
  onCoverPos?: (pos: number) => void;
  entityName?: string;
  /** Whose post photos the cover picker may harvest — a member's… */
  authorId?: string;
  /** …or a space's wall. */
  spaceId?: string;
  /** The page holds facilities text, so a Facilities tab appears by
   *  itself (founder 2026-08-26: content creates the tab; the builder can
   *  X it away). */
  hasFacilities?: boolean;
  /** page.facilities — the grounds themselves. Written HERE, in the
   *  Facilities tab's own panel (founder 2026-08-28: "everything on the
   *  public page should show up in the manual editor and be edit-able").
   *  It had no field at all: the text could only arrive from Claude or an
   *  import, which is part of why the tab looked like something you write
   *  into and grew a second copy of itself. */
  facilities?: string;
  onFacilities?: (text: string) => void;
  /** page.story — the long About text. Claude's set_space_story writes it,
   *  and it had no field here (founder 2026-08-29: "the copy claude pushed
   *  is in the proper fields in manual… right?"). Worse than absent: once
   *  page.story existed, the builder's Description box — the obvious place
   *  to edit the About text — silently stopped affecting the public page,
   *  because story wins over description there. */
  story?: string;
  onStory?: (text: string) => void;
  /** Open a tab's panel from OUTSIDE — the builder's stage routes a click on
   *  the live page here (founder 2026-08-29: click the page, land in its
   *  editor). n changes on every click so the same tab can be re-opened. */
  openSignal?: { id: string; n: number } | null;
  /** page.team — the people on the page, shown in the About section.
   *  Passing onTeam turns on the People editor (founder 2026-08-26:
   *  restoring the barn's faces surfaced that team had no UI at all). */
  team?: { name: string; role?: string; note?: string; photo?: string }[];
  onTeam?: (next: { name: string; role?: string; note?: string; photo?: string }[]) => void;
  /** Extra controls under the welcome textarea (e.g. a space's
   *  "Write it for me" helper) — the caller's, rendered in place. */
  homeExtra?: React.ReactNode;
  /** The public contact block — edited INSIDE the Contact tab's Style
   *  panel (founder 2026-08-22), not as a loose builder field. */
  contact?: ContactInfo;
  onContact?: (next: ContactInfo) => void;
}) {
  const patchSection = (id: string, patch: { lead?: string; image?: string; imagePos?: string | number; tabOff?: boolean }) => {
    if (!onSections) return;
    const cur = sections ?? {};
    onSections({ ...cur, [id]: { ...cur[id], ...patch } });
  };
  const [upBusy, setUpBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (openSignal) setOpenId(openSignal.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal?.n]);
  const addCtaRef = useRef<HTMLButtonElement>(null);
  const scrollToCta = useRef(false);
  const closePicker = () => {
    scrollToCta.current = true;
    setAdding(false);
  };
  // The chooser is tall — folding it from anywhere should land you back at
  // the CTA, not wherever the collapse left the viewport. The scroll waits
  // for the commit that puts the CTA back in the DOM (a rAF fires too soon).
  useEffect(() => {
    if (adding || !scrollToCta.current) return;
    scrollToCta.current = false;
    // Instant, not smooth: collapsing the tall chooser clamps the scroller's
    // max-scroll at the same moment, and Chrome cancels a smooth scroll that
    // starts during the clamp — verified live, the smooth version never landed.
    addCtaRef.current?.scrollIntoView({ block: 'center' });
  }, [adding]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [homeOpen, setHomeOpen] = useState(false);
  const spare = availableTemplates(tabs);

  // Grab-and-pull reordering (founder 2026-08-11, replacing the ↑/↓
  // arrows). Pointer events, not HTML5 drag-and-drop — this is a PWA and
  // native DnD never fires on touch. Pointer capture on the handle keeps
  // the stream alive while React re-keys the rows; rows live-shuffle as
  // the pointer crosses their midpoints, so the drop needs no ghost.
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const startDrag = (i: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    // Capture can throw (pointer already lifted, or a synthetic event) —
    // the drag still works without it, capture just keeps the stream on
    // the handle once the pointer leaves it mid-pull.
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* noop */ }
    setDragIdx(i);
  };
  const onDrag = (e: React.PointerEvent) => {
    if (dragIdx === null) return;
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('.ptabs__row') ?? [])];
    let target = dragIdx;
    rows.forEach((el, j) => {
      const r = el.getBoundingClientRect();
      if (j < dragIdx && e.clientY < r.top + r.height / 2) target = Math.min(target, j);
      if (j > dragIdx && e.clientY > r.top + r.height / 2) target = Math.max(target, j);
    });
    if (target !== dragIdx) {
      const next = [...tabs];
      const [held] = next.splice(dragIdx, 1);
      next.splice(target, 0, held);
      onChange(next);
      setDragIdx(target);
    }
  };
  const endDrag = () => setDragIdx(null);

  const patch = (id: string, p: Partial<PageTab>) =>
    onChange(tabs.map((t) => (t.id === id ? { ...t, ...p } : t)));

  return (
    <div className="ptabs">
      <p className="ptabs__lead">
        Every page opens on Home — visitors land there. Each tab below is
        optional, and stays hidden until you give it something to show.
      </p>

      {/* Photo Gallery Browser — all uploaded photos in one place */}
      {photos.length > 0 && (
        <div className="ptabs__gallery-browser">
          <p className="ptabs__gallery-title">Your photos</p>
          <div className="ptabs__gallery-grid">
            {photos.map((src) => (
              <div key={src} className="ptabs__gallery-item">
                <img src={src} alt="" />
                <div className="ptabs__gallery-actions">
                  {SECTIONED.map((sectionId) => (
                    <button
                      key={sectionId}
                      className="ptabs__gallery-use"
                      onClick={() => patchSection(sectionId, { image: src })}
                      title={`Use in ${tabById(sectionId)?.label || sectionId}`}
                    >
                      Use in {tabById(sectionId)?.label || sectionId}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* HOME IS THE ALWAYS-ON DEFAULT (founder 2026-08-21): it was already
          structural — every public page leads with it — but the builder
          never said so, which made About read as the page's anchor. About
          is an optional tab like the others. */}
      <div className={'ptabs__row ptabs__row--home' + (homeOpen ? ' is-open' : '')}>
        <div className="ptabs__head">
          <span className="ptabs__icon"><Icon name="home" size={15} /></span>
          <span className="ptabs__name">Home<em className="ptabs__auto">always on — where visitors land</em></span>
          {onHomeSummary && (
            <span className="ptabs__moves">
              <button className="ptabs__mv" onClick={() => setHomeOpen(!homeOpen)}
                aria-label="Style the Home tab">
                {homeOpen ? 'Done' : 'Style'}
              </button>
            </span>
          )}
        </div>

        {onHomeAsAbout && (
          <label className="ptabs__homeabout">
            <input type="checkbox" checked={!!homeAsAbout} onChange={(e) => onHomeAsAbout(e.target.checked)} />
            <span>Make About the front page — no separate Home tab; visitors land on About.</span>
          </label>
        )}
        {homeOpen && onHomeSummary && (
          <div className="ptabs__edit">
            <label className="prof__label">Welcome message — what greets a visitor</label>
            <textarea
              className="prof__textarea"
              value={homeSummary ?? ''}
              onChange={(e) => onHomeSummary(e.target.value)}
              placeholder="A short welcome for the front page — your whole story still lives on About."
            />
            {homeExtra}
            <p className="ptabs__note">
              Leave it empty and Home opens with the first two paragraphs of your story.
            </p>

            <label className="prof__label" style={{ marginTop: '1.5rem' }}>Look</label>
            <div className="cmp__chips">
              {([['plain', 'Plain'], ['photo', 'Photo cover']] as const).map(([v, label]) => (
                <button key={v}
                  className={'cmp__chip' + ((coverStyle ?? 'plain') === v ? ' is-on' : '')}
                  onClick={() => onCoverStyle?.(v)}>{label}</button>
              ))}
            </div>
            {/* The one real cover editor — the slider and the pick-from-
                Lichen grid, not a hand-rolled twin (it briefly had one). */}
            {coverStyle === 'photo' && uploaderId && onCover && (
              <CoverPicker
                value={cover}
                onChange={onCover}
                pos={coverPos}
                onPos={onCoverPos}
                uploaderId={uploaderId}
                authorId={authorId}
                spaceId={spaceId}
                extraPhotos={photos}
              />
            )}
          </div>
        )}
      </div>

      {tabs.length === 0 && (
        <p className="ptabs__empty">No other tabs yet — your page is Home, plus your feed.</p>
      )}

      <div className="ptabs__list" ref={listRef}>
      {tabs.map((t, i) => {
        const tpl = tabById(t.id);
        const open = openId === t.id;
        return (
          <div className={'ptabs__row' + (open ? ' is-open' : '') + (dragIdx === i ? ' is-held' : '')} key={t.id}>
            <div className="ptabs__head">
              {/* The handle only exists when there's somewhere to pull the
                  row (founder 2026-08-11: with one tab the old arrows
                  "don't seem to do anything"). */}
              {tabs.length > 1 && (
                <button
                  className="ptabs__grip"
                  onPointerDown={startDrag(i)}
                  onPointerMove={onDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  aria-label="Drag to reorder"
                >
                  <Icon name="grip" size={14} />
                </button>
              )}
              <span className="ptabs__icon"><Icon name={tpl?.icon ?? 'info'} size={15} /></span>
              <span className="ptabs__name">
                {t.label ?? tpl?.label ?? t.id}
                {tpl?.builtIn && <em className="ptabs__auto">fills itself</em>}
              </span>
              <span className="ptabs__moves">
                {/* Built-in tabs fill their own BODY, but their lead line
                    and photo are the owner's (founder 2026-08-11: "I need
                    to adjust the photo on Services… how do I access that
                    tab?"). Gallery keeps its own Write door below. */}
                {(!tpl?.builtIn || (onSections && SECTIONED.includes(t.id))) && (
                  <button className="ptabs__mv" onClick={() => setOpenId(open ? null : t.id)}
                    aria-label="Edit this tab">
                    {open ? 'Done' : tpl?.builtIn && t.id !== 'facilities' ? 'Style' : 'Write'}
                  </button>
                )}
                <button className="ptabs__mv ptabs__mv--rm"
                  onClick={() => onChange(tabs.filter((x) => x.id !== t.id))}
                  aria-label="Remove this tab">×</button>
              </span>
            </div>

            {tpl?.builtIn && (
              <p className="ptabs__note">{tpl.blurb}</p>
            )}

            {/* A built-in tab's own lead + photo — its body still fills
                itself from your profile. The lead is a textarea so a real
                sentence never gets clipped mid-thought (founder 2026-08-22:
                "don't cut off the text here"). */}
            {open && tpl?.builtIn && onSections && SECTIONED.includes(t.id) && (
              <div className="ptabs__edit">
                <textarea
                  className="prof__input ptabs__lead-input"
                  rows={2}
                  value={sections?.[t.id]?.lead ?? ''}
                  placeholder="A first line — the point of this page"
                  onChange={(e) => patchSection(t.id, { lead: e.target.value || undefined })}
                />
                {/* Contact's own fields live IN its tab (founder 2026-08-22:
                    "contact and hours is supposed to be a tab that you
                    select, not a default part of the page builder"). */}
                {t.id === 'contact' && contact && onContact && (
                  <ContactFields
                    value={contact}
                    onChange={onContact}
                    lead="These appear on the public page — how someone reaches you without joining Lichen."
                  />
                )}
                {/* About's long text. Empty here = the public page falls
                    back to the Description, which is how most pages start. */}
                {t.id === 'about' && onStory && (
                  <>
                    <textarea
                      className="prof__input ptabs__body"
                      rows={6}
                      value={story ?? ''}
                      placeholder="The long story. Leave a blank line between paragraphs."
                      onChange={(e) => onStory(e.target.value)}
                    />
                    <p className="ptabs__note">
                      Leave this empty and About shows your Description instead. Write anything here
                      and it takes over — the Description goes back to being the short line inside Lichen.
                    </p>
                  </>
                )}
                {/* Facilities is the one built-in whose body has nowhere
                    else to come from — there's no profile field behind it —
                    so it's written right here. */}
                {t.id === 'facilities' && onFacilities && (
                  <textarea
                    className="prof__input ptabs__body"
                    rows={5}
                    value={facilities ?? ''}
                    placeholder="The rooms, the land, the equipment. Leave a blank line between paragraphs."
                    onChange={(e) => onFacilities(e.target.value)}
                  />
                )}
                <SectionPhoto
                  sec={sections?.[t.id]}
                  patch={(p) => patchSection(t.id, p)}
                  uploaderId={uploaderId}
                  upBusy={upBusy}
                  setUpBusy={setUpBusy}
                />
                <p className="ptabs__note">
                  {t.id === 'facilities'
                    ? 'This is the whole Facilities page — the line, the photo and the words above are yours.'
                    : t.id === 'about'
                      ? 'The people on this page are edited below; the line, photo and story above are yours.'
                      : 'This tab writes itself from your profile — the line and photo above are yours to set.'}
                </p>
              </div>
            )}

            {/* The Gallery tab is pictures, not prose. */}
            {open && t.id === 'gallery' && onPhotos && uploaderId && (
              <div className="ptabs__edit">
                <div className="ptabs__shots">
                  {photos.map((src) => (
                    <span className="ptabs__shot" key={src}>
                      <img src={src} alt="" />
                      <button onClick={() => onPhotos(photos.filter((x) => x !== src))}
                        aria-label="Remove this photo">×</button>
                    </span>
                  ))}
                </div>
                <label className="btn ptabs__upload">
                  {upBusy ? 'Adding…' : 'Add photos'}
                  <input type="file" accept="image/*,.heic,.heif" multiple hidden disabled={upBusy}
                    onChange={async (e) => {
                      const files = [...(e.target.files ?? [])];
                      e.target.value = '';
                      if (!files.length) return;
                      setUpBusy(true);
                      try {
                        const urls = await Promise.all(files.map((f) => uploadPageImage(uploaderId, f)));
                        onPhotos([...photos, ...urls]);
                      } catch (err) { console.error(err); }
                      setUpBusy(false);
                    }} />
                </label>
                <p className="ptabs__note">
                  Tap any photo on the live page to see it uncropped.
                </p>
              </div>
            )}

            {open && !tpl?.builtIn && t.id !== 'gallery' && (
              <div className="ptabs__edit">
                <input className="prof__input" value={t.label ?? tpl?.label ?? ''}
                  placeholder="Tab name"
                  onChange={(e) => patch(t.id, { label: e.target.value || undefined })} />
                <textarea className="prof__input ptabs__lead-input" rows={2} value={t.lead ?? ''}
                  placeholder="A first line — the point of this page"
                  onChange={(e) => patch(t.id, { lead: e.target.value || undefined })} />
                <textarea className="prof__input ptabs__body" rows={5} value={t.body ?? ''}
                  placeholder="The rest. Leave a blank line between paragraphs."
                  onChange={(e) => patch(t.id, { body: e.target.value || undefined })} />
                {/* Every tab carries a photo (founder 2026-08-22: "all tabs
                    should") — written tabs included. */}
                {onSections && (
                  <SectionPhoto
                    sec={sections?.[t.id]}
                    patch={(p) => patchSection(t.id, p)}
                    uploaderId={uploaderId}
                    upBusy={upBusy}
                    setUpBusy={setUpBusy}
                  />
                )}
              </div>
            )}
          </div>
        );
      })}
      {/* CONTENT CREATES THE TAB (founder 2026-08-26): a page holding
          facilities text grows a Facilities tab on its own — this row names
          that, and the × declines it (sections.facilities.tabOff). */}
      {hasFacilities && !tabs.some((t) => t.id === 'facilities') && !sections?.facilities?.tabOff && (
        <div className="ptabs__tab">
          <div className="ptabs__row">
            <span className="ptabs__name">
              <Icon name="location" size={15} /> Facilities
              <em className="ptabs__auto">added by itself — your page has facilities content</em>
            </span>
            <span className="ptabs__moves">
              {/* A tab that arrived by itself still has to be WRITABLE
                  (founder 2026-08-28: "everything on the public page should
                  show up in the manual editor and be edit-able"). Countryman
                  Stables' Facilities tab is this row — auto-added, never
                  saved into page.tabs — so without this door its words had
                  no field anywhere in the builder. */}
              {onFacilities && (
                <button className="ptabs__mv"
                  onClick={() => setOpenId(openId === 'facilities' ? null : 'facilities')}
                  aria-label="Edit the Facilities tab">
                  {openId === 'facilities' ? 'Done' : 'Write'}
                </button>
              )}
              <button className="ptabs__mv ptabs__mv--rm"
                onClick={() => patchSection('facilities', { tabOff: true })}
                aria-label="Hide the Facilities tab">×</button>
            </span>
          </div>
          {openId === 'facilities' && onFacilities && (
            <div className="ptabs__edit">
              <textarea
                className="prof__input ptabs__lead-input"
                rows={2}
                value={sections?.facilities?.lead ?? ''}
                placeholder="A first line — the point of this page"
                onChange={(e) => patchSection('facilities', { lead: e.target.value || undefined })}
              />
              <textarea
                className="prof__input ptabs__body"
                rows={5}
                value={facilities ?? ''}
                placeholder="The rooms, the land, the equipment. Leave a blank line between paragraphs."
                onChange={(e) => onFacilities(e.target.value)}
              />
              {onSections && (
                <SectionPhoto
                  sec={sections?.facilities}
                  patch={(p) => patchSection('facilities', p)}
                  uploaderId={uploaderId}
                  upBusy={upBusy}
                  setUpBusy={setUpBusy}
                />
              )}
              <p className="ptabs__note">
                Emptying this removes the Facilities tab — the page grows it from these words.
              </p>
            </div>
          )}
        </div>
      )}
      {/* Content creates the People tab too (founder 2026-09-08): team
          members on the page grow one — this row names it; the × declines
          (sections.team.tabOff). Its content is the People editor below. */}
      {(team?.length ?? 0) > 0 && !tabs.some((t) => t.id === 'team') && !sections?.team?.tabOff && (
        <div className="ptabs__tab">
          <div className="ptabs__row">
            <span className="ptabs__name">
              <Icon name="user-multiple" size={15} /> People
              <em className="ptabs__auto">added by itself — your page has people on it</em>
            </span>
            <span className="ptabs__moves">
              <button className="ptabs__mv ptabs__mv--rm"
                onClick={() => patchSection('team', { tabOff: true })}
                aria-label="Hide the People tab">×</button>
            </span>
          </div>
        </div>
      )}
      {(team?.length ?? 0) > 0 && !tabs.some((t) => t.id === 'team') && sections?.team?.tabOff && (
        <p className="ptabs__note">
          The People tab is hidden — the people show on Home only.{' '}
          <button type="button" className="ptabs__restore" onClick={() => patchSection('team', { tabOff: false })}>
            Bring the tab back
          </button>
        </p>
      )}
      {hasFacilities && !tabs.some((t) => t.id === 'facilities') && sections?.facilities?.tabOff && (
        <p className="ptabs__note">
          The Facilities tab is hidden — its content shows on Home only.{' '}
          <button type="button" className="ptabs__restore" onClick={() => patchSection('facilities', { tabOff: false })}>
            Bring the tab back
          </button>
        </p>
      )}
      </div>

      {!adding && (
        <button type="button" className="btn ptabs__add" ref={addCtaRef} onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} /> Add a tab
        </button>
      )}

      {adding && (
        <div className="ptabs__picker">
          {/* The way back is UP, at the top (founder 2026-08-21: "Never
              mind" at the foot of a long list closed things confusingly) —
              the chevron folds the chooser and lands you back on the CTA. */}
          <div className="ptabs__picker-head">
            <span className="ptabs__picker-title">Add a tab</span>
            <button type="button" className="ptabs__up" onClick={closePicker} aria-label="Close the tab chooser">
              <Icon name="arrow-up" size={14} />
            </button>
          </div>
          {/* A tab of your own (founder 2026-08-20): name it, write it — the
              same Write editor every template tab gets, and the public page
              renders it like any other. Claude can make these too. */}
          <button className="ptabs__pick" key="blank"
            onClick={() => {
              const id = 'custom-' + Math.random().toString(36).slice(2, 8);
              onChange([...tabs, { id, label: '' }]);
              setAdding(false);
              setOpenId(id);
            }}>
            <span className="ptabs__icon"><Icon name="plus" size={15} /></span>
            <span className="ptabs__pick-body">
              <strong>Blank tab</strong>
              <em>Name it and write it yourself — anything your page needs.</em>
            </span>
          </button>
          {spare.map((tpl) => (
            <button className="ptabs__pick" key={tpl.id}
              onClick={() => {
                onChange([...tabs, { id: tpl.id, lead: tpl.starter || undefined }]);
                setAdding(false);
                // Facilities is builtIn but still has words to write
                // (there's no profile field behind it), so it opens too.
                if (!tpl.builtIn || tpl.id === 'facilities') setOpenId(tpl.id);
              }}>
              <span className="ptabs__icon"><Icon name={tpl.icon} size={15} /></span>
              <span className="ptabs__pick-body">
                <strong>{tpl.label}</strong>
                <em>{tpl.blurb}</em>
              </span>
            </button>
          ))}
        </div>
      )}

      {/* ── The people on the page (page.team) — rendered in the About
             section with an optional photo above each name. First UI for
             this data (founder 2026-08-26); previously only Snapshot and
             hand edits ever wrote it. ── */}
      {onTeam && (
        <div className="ptabs__people">
          <p className="ptabs__people-title">People on the page</p>
          {(team ?? []).map((person, i) => (
            <div className="ptabs__person" key={i}>
              <label className="ptabs__person-photo">
                {person.photo
                  ? <img src={person.photo} alt="" />
                  : <span className="ptabs__person-photo-empty"><Icon name="image" size={16} /></span>}
                <input
                  type="file" accept="image/*,.heic,.heif" hidden
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file || !uploaderId) return;
                    setUpBusy(true);
                    try {
                      const url = await uploadPageImage(uploaderId, file);
                      onTeam((team ?? []).map((t, j) => j === i ? { ...t, photo: url } : t));
                    } catch (err) { console.error('team photo', err); }
                    finally { setUpBusy(false); }
                  }}
                />
              </label>
              <div className="ptabs__person-fields">
                <input
                  type="text" placeholder="Name" value={person.name}
                  onChange={(e) => onTeam((team ?? []).map((t, j) => j === i ? { ...t, name: e.target.value } : t))}
                />
                <input
                  type="text" placeholder="Role — e.g. Founder & instructor" value={person.role ?? ''}
                  onChange={(e) => onTeam((team ?? []).map((t, j) => j === i ? { ...t, role: e.target.value || undefined } : t))}
                />
                <textarea
                  rows={2} placeholder="A line about them" value={person.note ?? ''}
                  onChange={(e) => onTeam((team ?? []).map((t, j) => j === i ? { ...t, note: e.target.value || undefined } : t))}
                />
                <span className="ptabs__person-acts">
                  {person.photo && (
                    <button type="button" onClick={() => onTeam((team ?? []).map((t, j) => j === i ? { ...t, photo: undefined } : t))}>
                      Remove photo
                    </button>
                  )}
                  {i > 0 && (
                    <button type="button" aria-label="Move up"
                      onClick={() => { const next = [...(team ?? [])]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; onTeam(next); }}>
                      ↑
                    </button>
                  )}
                  <button type="button" className="ptabs__person-rm"
                    onClick={() => onTeam((team ?? []).filter((_, j) => j !== i))}>
                    Remove
                  </button>
                </span>
              </div>
            </div>
          ))}
          {upBusy && <p className="ptabs__note">Uploading…</p>}
          <button type="button" className="btn ptabs__add"
            onClick={() => onTeam([...(team ?? []), { name: '' }])}>
            <Icon name="plus" size={14} /> Add a person
          </button>
        </div>
      )}

    </div>
  );
}
