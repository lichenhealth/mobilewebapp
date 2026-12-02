// Supabase Edge Function: image-focus
//
// WHERE TO LOOK IN A PHOTO. First built 2026-08-28 after Rick Countryman's
// head was cropped off the barn's About page; rebuilt 2026-12-02 after a
// crop cut most of Ruby's head ("a crop a human would never have chosen").
// It now returns the BOX around what must stay visible plus whether any
// crop would ruin the photo — see _shared/imageFocus.ts — and every caller
// does the crop arithmetic for its own frame (src/lib/photoFocus.ts).
// `pct` is still returned for older clients (a wide frame's best guess).
//
// Auth: verify_jwt (members only). Accepts an image in OUR storage, or the
// photo's bytes (base64 JPEG/PNG/WebP, ≤ 4MB) for a picture not uploaded
// yet (avatars are cropped to the face BEFORE upload). It never fetches
// an arbitrary URL — an image URL is a fetch this server makes (SSRF).

import { readFocus, pctFor, lastFocusError } from '../_shared/imageFocus.ts';

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let body: { image?: string; data?: string; media?: string; aspect?: number };
  try { body = await req.json(); } catch { return json({ error: 'Invalid body' }, 400); }

  let source: string | { data: string; media: string };
  if (body.data) {
    const media = ['image/jpeg', 'image/png', 'image/webp'].includes(body.media ?? '') ? body.media! : 'image/jpeg';
    if (body.data.length > 5_600_000) return json({ error: 'Too large' }, 413);
    source = { data: body.data, media };
  } else {
    const image = (body.image ?? '').trim();
    if (!image.startsWith(`${SUPABASE_URL}/storage/v1/object/public/`)) {
      return json({ error: 'Image must be a Lichen upload.' }, 400);
    }
    source = image;
  }
  const f = await readFocus(source);
  if (!f) return json({ why: lastFocusError || undefined });
  const legacy = pctFor(f, typeof body.aspect === 'number' ? body.aspect : 1, 16 / 9);
  return json({ box: f.box, core: f.core, whole: f.whole, pct: legacy.axis === 'y' ? legacy.pct : Math.round(Math.max(0, f.box.y - 0.03) * 100) });
});
