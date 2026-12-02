// WHERE TO LOOK IN A PHOTO — the one shared reader (founder 2026-12-02:
// "be smart about cropping photos to the best part… expand a photo if that's
// the best thing… auto be smart about that for users when they import
// photos"). Ruby's head was cut off by a crop "a human would never have
// chosen". The old reader asked a small model for ONE number; it guessed.
//
// Now Claude vision answers a FACTUAL question — the box around what must
// stay visible (every face with the whole head and hair, an animal's head,
// hands doing the thing, a document's words) and whether ANY crop would
// lose the photo's meaning (a page of text, a logo, a wide group shot) —
// and the crop is ARITHMETIC done by whoever shows the photo, against its
// own frame (src/lib/photoFocus.ts is the client twin of `pctFor` below).

const KEY = (Deno.env.get('ANTHROPIC_API_KEY') ?? '').replace(/[^\x21-\x7E]/g, '');
const MODEL = Deno.env.get('IMAGE_FOCUS_MODEL') ?? 'claude-sonnet-5-5';

/** Fractions of the image, 0..1, top-left origin. */
export type FocusBox = { x: number; y: number; w: number; h: number };
/** box = the whole subject (keep if it fits); core = faces/heads that must NEVER be cut. */
export type Focus = { box: FocusBox; core?: FocusBox; whole: boolean };

const PROMPT =
  'Look at this photo. It will be shown in frames of many shapes (wide banners, squares, circles), ' +
  'so some of it will be cropped away. Give two rectangles, as fractions of the image width and height ' +
  '(0 to 1, from the top-left):\n' +
  '- core: what must NEVER be cut — a TIGHT box around the heads only: from the top of the hair (or hat) ' +
  'to the chin of every face, or an animal\'s head from its ears to its muzzle. Heads only — no necks, ' +
  'shoulders, bodies or long hair below the chin. If there are no faces or heads, use the single most ' +
  'important detail (the words of a sign, the main object).\n' +
  '- box: the whole subject — the people or animal with what they are doing (hands, the object they hold). ' +
  'Kept if the frame allows.\n' +
  '- whole: true only when ANY crop would ruin the photo — a page of text, a flyer, a logo, a screenshot, ' +
  'a chart. Otherwise false.';

const R = { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } }, required: ['x', 'y', 'w', 'h'], additionalProperties: false };
const SCHEMA = {
  type: 'object',
  properties: { core: R, box: R, whole: { type: 'boolean' } },
  required: ['core', 'box', 'whole'],
  additionalProperties: false,
};

/** Why the last read failed — surfaced by image-focus for diagnosis. */
export let lastFocusError = '';

const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));

/** source: an https URL, or { data: base64, media: 'image/jpeg' }. Null on any failure — a photo never
 *  fails over this; the caller keeps its honest default. */
export async function readFocus(source: string | { data: string; media: string }): Promise<Focus | null> {
  if (!KEY) return null;
  try {
    const image = typeof source === 'string'
      ? { type: 'image', source: { type: 'url', url: source } }
      : { type: 'image', source: { type: 'base64', media_type: source.media, data: source.data } };
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL, max_tokens: 400,
        output_config: { format: { type: 'json_schema', schema: SCHEMA } },
        messages: [{ role: 'user', content: [image, { type: 'text', text: PROMPT }] }],
      }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d?.error?.message ?? `Anthropic ${r.status}`);
    const text = (d?.content ?? []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('');
    const i = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1) || '{}');
    const rect = (r: { x?: number; y?: number; w?: number; h?: number } | undefined): FocusBox | null => {
      if (!r || ![r.x, r.y, r.w, r.h].every((n) => typeof n === 'number' && isFinite(n))) return null;
      const x = clamp(r.x!), y = clamp(r.y!);
      return { x, y, w: clamp(r.w!, 0.02, 1 - x), h: clamp(r.h!, 0.02, 1 - y) };
    };
    const box = rect(i.box);
    if (!box) return null;
    const core = rect(i.core) ?? undefined;
    return { box, core, whole: !!i.whole };
  } catch (err) {
    console.error('image-focus error:', err);
    lastFocusError = String((err as Error)?.message ?? err).slice(0, 200);
    return null;
  }
}

/** The object-position percent (on the cropped axis) that keeps the box in a frame, and whether it fits.
 *  imgAR / frameAR are width ÷ height. Twin of src/lib/photoFocus.ts — keep the two in step. */
export function pctFor(f: Focus, imgAR: number, frameAR: number): { axis: 'x' | 'y' | null; pct: number; fits: boolean } {
  if (!(imgAR > 0) || !(frameAR > 0)) return { axis: null, pct: 50, fits: true };
  const vertical = imgAR < frameAR;               // image taller than the frame → top/bottom are cut
  const v = vertical ? imgAR / frameAR : frameAR / imgAR;   // visible fraction of the cropped axis
  if (v >= 0.999) return { axis: null, pct: 50, fits: true };
  const span = (r: FocusBox) => (vertical ? [r.y, r.y + r.h] : [r.x, r.x + r.w]);
  const [s0, s1] = span(f.box);
  const [c0, c1] = span(f.core ?? f.box);
  const pad = vertical ? 0.03 : 0.01;             // breathing room above a head
  const mid = (s0 + s1) / 2;
  let t: number; let fits = true;
  if (s1 - s0 + pad <= v) {
    t = Math.min(s0 - pad, Math.max(s1 - v, mid - v / 2));          // the whole subject fits
  } else if (c1 - c0 + pad <= v) {
    t = clamp(mid - v / 2, c1 - v, c0 - pad);                        // keep every face, as much else as fits
  } else {
    t = c0 - pad; fits = false;                                      // nothing keeps the faces — show it whole
  }
  t = clamp(t, 0, 1 - v);
  return { axis: vertical ? 'y' : 'x', pct: Math.round((t / (1 - v)) * 100), fits: fits && !f.whole };
}

/** Width ÷ height straight from a JPEG/PNG/WebP/GIF header — no decoder in the edge runtime. */
export function imageAspect(b: Uint8Array): number | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  if (b[0] === 0x89 && b[1] === 0x50) return u32(16) / u32(20);                       // PNG
  if (b[0] === 0x47 && b[1] === 0x49) return (b[6] | (b[7] << 8)) / (b[8] | (b[9] << 8)); // GIF
  if (b[0] === 0x52 && b[8] === 0x57) {                                               // WebP
    const k = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (k === 'VP8X') return (1 + (b[24] | (b[25] << 8) | (b[26] << 16))) / (1 + (b[27] | (b[28] << 8) | (b[29] << 16)));
    if (k === 'VP8 ') return ((b[26] | (b[27] << 8)) & 0x3fff) / (((b[28] | (b[29] << 8)) & 0x3fff) || 1);
    if (k === 'VP8L') { const n = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return ((n & 0x3fff) + 1) / (((n >> 14) & 0x3fff) + 1); }
  }
  if (b[0] === 0xff && b[1] === 0xd8) {                                               // JPEG
    let i = 2;
    while (i < b.length - 9) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return u16(i + 7) / u16(i + 5);
      i += 2 + u16(i + 2);
    }
  }
  return null;
}

/** The page photo's stored placement — `imagePos` for the hero, tuned for the widest frame it meets
 *  (16:9 on a computer), and `imageSize:'full'` when no crop could keep the subject even at 4:3. */
export async function pagePlacement(url: string, bytes?: Uint8Array): Promise<{ imagePos?: string; imageSize?: 'full' } | null> {
  const f = await readFocus(url);
  if (!f) return null;
  let ar: number | null = null;
  try {
    const b = bytes ?? new Uint8Array(await (await fetch(url, { headers: { Range: 'bytes=0-65535' } })).arrayBuffer());
    ar = imageAspect(b);
  } catch { /* unknown aspect */ }
  if (!ar) return { imagePos: `50% ${Math.round(clamp(f.box.y - 0.03) * 100)}%` };
  const wide = pctFor(f, ar, 16 / 9);
  const phone = pctFor(f, ar, 4 / 3);
  if (!phone.fits && (f.whole || phone.axis === 'y')) return { imageSize: 'full' };
  const p = wide.axis ? wide : phone;
  return { imagePos: p.axis === 'x' ? `${p.pct}% 50%` : `50% ${p.pct}%` };
}
