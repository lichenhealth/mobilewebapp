// EVERY CROP LOOKS AT THE PHOTO FIRST (founder 2026-12-02, after a crop cut
// most of Ruby's head: "be smart about cropping photos to the best part…
// expand a photo if that's the best thing… auto be smart about that for
// users when they import photos. I want to make sure that doesn't get lost").
//
// The `image-focus` edge fn reads a photo ONCE (Claude vision) and returns
// the box around what must stay visible + whether ANY crop would ruin it.
// The crop itself is arithmetic done HERE against the frame the photo is
// actually shown in — a 4:3 card, a square tile, a 16:9 hero — so one
// reading serves every shape. `pctFor` is the twin of
// supabase/functions/_shared/imageFocus.ts — keep the two in step.
//
// Where it's worn: post photos (details.media[i].focus, set by Compose on
// upload; FeedCard + ListingTile render through <FocusImg>), page photos
// (placement on upload → imagePos / imageSize 'full'), avatars (cropped
// to the face before upload). A new place that crops a photo uses this.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ImgHTMLAttributes } from 'react';
import { supabase } from './supabase';

export type FocusBox = { x: number; y: number; w: number; h: number };
/** box = the whole subject (keep if it fits); core = faces/heads that must NEVER be cut. */
export type Focus = { box: FocusBox; core?: FocusBox; whole: boolean };

const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));

export function readFocusValue(v: unknown): Focus | null {
  const f = v as Focus | null;
  const b = f?.box;
  if (!b || ![b.x, b.y, b.w, b.h].every((n) => typeof n === 'number' && isFinite(n))) return null;
  const c = f!.core;
  const core = c && [c.x, c.y, c.w, c.h].every((n) => typeof n === 'number' && isFinite(n)) ? c : undefined;
  return { box: b, core, whole: !!f!.whole };
}

/** Ask where to look. A Lichen storage URL, or a Blob (read before upload). Null = unknown. */
export async function fetchFocus(src: string | Blob): Promise<Focus | null> {
  try {
    let body: Record<string, unknown>;
    if (typeof src === 'string') body = { image: src };
    else {
      const buf = new Uint8Array(await src.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      body = { data: btoa(bin), media: src.type || 'image/jpeg' };
    }
    const { data, error } = await supabase.functions.invoke('image-focus', { body });
    if (error) return null;
    return readFocusValue(data);
  } catch { return null; }
}

/** Object-position on the cropped axis that keeps the box in the frame; `fits` false = no crop can. */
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

function naturalAspect(src: string): Promise<number | null> {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : null);
    im.onerror = () => res(null);
    im.src = src;
  });
}

/** A page photo's stored placement after upload: imagePos for the hero (tuned for the widest frame it
 *  meets, 16:9), or imageSize 'full' when no crop could keep the subject even at 4:3 — expand, don't cut. */
export async function pagePlacement(url: string): Promise<{ imagePos?: string; imageSize?: 'full'; pct?: number } | null> {
  const f = await fetchFocus(url);
  if (!f) return null;
  const ar = await naturalAspect(url);
  if (!ar) { const pct = Math.round(clamp(f.box.y - 0.03) * 100); return { imagePos: `50% ${pct}%`, pct }; }
  const phone = pctFor(f, ar, 4 / 3);
  if (!phone.fits && (f.whole || phone.axis === 'y')) return { imageSize: 'full' };
  const wide = pctFor(f, ar, 16 / 9);
  const pct = wide.axis === 'y' ? wide.pct : phone.axis === 'y' ? phone.pct : 50;
  return { imagePos: `50% ${pct}%`, pct };
}

/** Crop a picked photo to a square around its subject (for avatars) — before upload. The blob comes back
 *  unchanged when the photo is a logo/document (whole) or nothing could be read. */
export async function squareOnSubject(blob: Blob): Promise<Blob> {
  const f = await fetchFocus(blob);
  if (!f || f.whole) return blob;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url;
    });
    const W = img.naturalWidth, H = img.naturalHeight;
    const r = f.core ?? f.box;                 // the face(s), never cut
    const bx = r.x * W, by = r.y * H, bw = r.w * W, bh = r.h * H;
    // A portrait's framing: the face fills ~55% of the circle.
    let side = Math.min(Math.max(bw, bh) / 0.55, W, H);
    side = Math.max(side, Math.min(W, H) * 0.35);
    const cx = bx + bw / 2;
    const cy = by + bh / 2 - bh * 0.05;   // a touch of headroom
    const sx = clamp(cx - side / 2, 0, W - side);
    const sy = clamp(Math.min(cy - side / 2, by - side * 0.08), 0, H - side);
    const c = document.createElement('canvas');
    const out = Math.min(512, Math.round(side));
    c.width = out; c.height = out;
    c.getContext('2d')!.drawImage(img, sx, sy, side, side, 0, 0, out, out);
    return await new Promise<Blob>((res) => c.toBlob((b) => res(b ?? blob), 'image/jpeg', 0.88));
  } catch { return blob; } finally { URL.revokeObjectURL(url); }
}

/** An <img> that crops itself to its subject in whatever frame CSS gives it — and shows the WHOLE photo
 *  (contain) when no crop could keep the subject. No focus = exactly a plain img. */
export function FocusImg(props: ImgHTMLAttributes<HTMLImageElement> & { focus?: unknown; allowContain?: boolean }) {
  const { focus: raw, allowContain = true, style, onLoad, ...rest } = props;
  const focus = readFocusValue(raw);
  const ref = useRef<HTMLImageElement | null>(null);
  const [fit, setFit] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !focus) { setFit(null); return; }
    const place = () => {
      const r = el.getBoundingClientRect();
      if (!el.naturalWidth || !r.width || !r.height) return;
      const p = pctFor(focus, el.naturalWidth / el.naturalHeight, r.width / r.height);
      if (!p.fits && allowContain && p.axis === 'y') setFit({ objectFit: 'contain' });
      else if (p.axis) setFit({ objectPosition: p.axis === 'y' ? `50% ${p.pct}%` : `${p.pct}% 50%` });
      else setFit(null);
    };
    place();
    el.addEventListener('load', place);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
    ro?.observe(el);
    return () => { el.removeEventListener('load', place); ro?.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.src, JSON.stringify(raw ?? null), allowContain]);
  return <img ref={ref} {...rest} style={{ ...style, ...(fit ?? {}) }} onLoad={onLoad} />;
}
