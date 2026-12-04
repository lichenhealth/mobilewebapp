// POWERPOINT → LICHEN PRESENTATION (founder 2026-12-04, Courses: "upload
// content from outside of Lichen in the most normally used platforms, like
// PowerPoint… but also create to those formats"). A .pptx is a zip of XML; it
// is read in the browser (jszip, lazy-loaded only when one arrives). Each
// slide keeps its title, its words (one line per paragraph), its speaker notes
// and its first picture, stored privately in the member's own Drive storage
// the way Lichen slides hold images. The original design (fonts, colours,
// placement) does not come over — the words, notes and pictures do, and the
// result is an ordinary Lichen presentation you can keep building on.
// Old binary .ppt files can't be read here.
import { uploadOfficeImage } from './officeMedia';
import { createPersonalDoc } from './chatDocsApi';

export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export function isPptx(name: string, mime = ''): boolean {
  return mime === PPTX_MIME || /\.pptx$/i.test(name);
}

type Slide = { title: string; body: string; layout: string; notes?: string; image?: string };

const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function parse(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'application/xml');
}
/** Paragraph text of one shape, one string per non-empty paragraph. */
function paras(el: Element): string[] {
  const out: string[] = [];
  for (const p of Array.from(el.getElementsByTagNameNS(NS_A, 'p'))) {
    const t = Array.from(p.getElementsByTagNameNS(NS_A, 't')).map((x) => x.textContent ?? '').join('');
    if (t.trim()) out.push(t.trim());
  }
  return out;
}
function placeholderType(sp: Element): string | null {
  const ph = sp.getElementsByTagNameNS(NS_P, 'ph')[0];
  return ph ? (ph.getAttribute('type') ?? 'body') : null;
}
/** Relationship id → target path, resolved against the part's folder. */
function rels(xml: string | null, baseDir: string): Map<string, { target: string; type: string }> {
  const m = new Map<string, { target: string; type: string }>();
  if (!xml) return m;
  for (const r of Array.from(parse(xml).getElementsByTagName('Relationship'))) {
    const id = r.getAttribute('Id'); const tgt = r.getAttribute('Target'); const type = r.getAttribute('Type') ?? '';
    if (!id || !tgt) continue;
    const parts = (tgt.startsWith('/') ? tgt.slice(1) : `${baseDir}/${tgt}`).split('/');
    const norm: string[] = [];
    for (const s of parts) { if (s === '..') norm.pop(); else if (s && s !== '.') norm.push(s); }
    m.set(id, { target: norm.join('/'), type });
  }
  return m;
}

/** Read a .pptx into Lichen slides (no saving). `missed` counts pictures that
 *  couldn't come over. */
export async function pptxToSlides(bytes: ArrayBuffer): Promise<{ slides: Slide[]; missed: number }> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const read = (p: string) => zip.file(p)?.async('string') ?? Promise.resolve(null);

  // Slide order lives in presentation.xml's sldIdLst; fall back to file numbers.
  let order: string[] = [];
  const presXml = await read('ppt/presentation.xml');
  if (presXml) {
    const presRels = rels(await read('ppt/_rels/presentation.xml.rels'), 'ppt');
    for (const s of Array.from(parse(presXml).getElementsByTagNameNS(NS_P, 'sldId'))) {
      const rid = s.getAttributeNS(NS_R, 'id') ?? s.getAttribute('r:id');
      const t = rid ? presRels.get(rid)?.target : undefined;
      if (t) order.push(t);
    }
  }
  if (!order.length) {
    order = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
      .sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]));
  }
  if (!order.length) throw new Error('No slides found in that file — is it a PowerPoint (.pptx)?');

  let missed = 0;
  const slides: Slide[] = [];
  for (const [i, path] of order.entries()) {
    const xml = await read(path);
    if (!xml) continue;
    const doc = parse(xml);
    const name = path.split('/').pop()!;
    const r = rels(await read(`ppt/slides/_rels/${name}.rels`), 'ppt/slides');

    let title = '';
    const body: string[] = [];
    for (const sp of Array.from(doc.getElementsByTagNameNS(NS_P, 'sp'))) {
      const ph = placeholderType(sp);
      const lines = paras(sp);
      if (!lines.length) continue;
      if (ph === 'sldNum' || ph === 'dt' || ph === 'ftr') continue;
      if ((ph === 'title' || ph === 'ctrTitle') && !title) title = lines.join(' ');
      else body.push(...lines);
    }
    if (!title && body.length) title = body.shift()!;

    // Tables' words come along as lines too.
    for (const tbl of Array.from(doc.getElementsByTagNameNS(NS_A, 'tbl'))) {
      for (const tr of Array.from(tbl.getElementsByTagNameNS(NS_A, 'tr'))) {
        const cells = Array.from(tr.getElementsByTagNameNS(NS_A, 'tc')).map((tc) => paras(tc).join(' ')).filter(Boolean);
        if (cells.length) body.push(cells.join(' · '));
      }
    }

    let image: string | undefined;
    const blip = doc.getElementsByTagNameNS(NS_A, 'blip')[0];
    const embed = blip?.getAttributeNS(NS_R, 'embed') ?? blip?.getAttribute('r:embed');
    const mediaPath = embed ? r.get(embed)?.target : undefined;
    if (mediaPath) {
      try {
        const f = zip.file(mediaPath);
        if (!f) throw new Error('missing');
        const ext = mediaPath.split('.').pop()!.toLowerCase();
        if (!['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext)) throw new Error('format');
        const blob = await f.async('blob');
        const file = new File([blob], `slide-${i + 1}.${ext}`, { type: ext === 'jpg' ? 'image/jpeg' : `image/${ext}` });
        image = await uploadOfficeImage(file, null);
      } catch { missed++; }
    }

    let notes: string | undefined;
    const notesRel = [...r.values()].find((x) => x.type.endsWith('/notesSlide'));
    if (notesRel) {
      const nx = await read(notesRel.target);
      if (nx) {
        const lines: string[] = [];
        for (const sp of Array.from(parse(nx).getElementsByTagNameNS(NS_P, 'sp'))) {
          const ph = placeholderType(sp);
          if (ph === 'sldImg' || ph === 'sldNum' || ph === 'hdr' || ph === 'ftr' || ph === 'dt') continue;
          lines.push(...paras(sp));
        }
        if (lines.length) notes = lines.join('\n');
      }
    }

    const text = body.join('\n');
    const layout = image ? (text ? 'imagetext' : 'image') : i === 0 && !text ? 'title' : 'bullets';
    slides.push({ title: title.slice(0, 300), body: text.slice(0, 5000), layout, ...(notes ? { notes: notes.slice(0, 5000) } : {}), ...(image ? { image } : {}) });
  }
  return { slides, missed };
}

/** A whole PowerPoint file → a new personal Lichen presentation. */
export async function importPptxAsSlides(file: Blob, name: string): Promise<{ id: string; path: string; note?: string }> {
  if (/\.ppt$/i.test(name)) throw new Error('Old PowerPoint (.ppt) files can’t be read here — save it as .pptx first.');
  const { slides, missed } = await pptxToSlides(await file.arrayBuffer());
  const title = name.replace(/\.pptx$/i, '').slice(0, 200) || 'Untitled presentation';
  const body = slides.map((s) => [s.title, s.body, s.notes].filter(Boolean).join('\n')).join('\n\n').slice(0, 50000);
  const row = await createPersonalDoc('slides', title, { data: { theme: 'paper', slides } as never, body });
  const notes = [
    'The words, speaker notes and pictures came over; the original fonts and placement didn’t',
    missed ? `${missed} picture${missed === 1 ? '' : 's'} couldn’t come over — keep the original until you’ve checked` : '',
  ].filter(Boolean).join(' · ');
  return { id: row.id, path: `/docs/${row.id}`, note: notes };
}
