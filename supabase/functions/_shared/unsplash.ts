// FREE-TO-USE PHOTOS FROM UNSPLASH (founder 2026-12-05: "she plans to connect
// Unsplash"). A Lichen-level key (UNSPLASH_ACCESS_KEY in edge secrets) lets the
// AI Partner search Unsplash's free library. Their API rules, honored here:
// credit the photographer (and Unsplash) wherever a photo is used, and ping
// the photo's download_location the moment a member actually uses one.
// Without the key the search answers set_up:false and the Partner falls back
// to the open web.

export type UnsplashHit = {
  url: string; thumb: string; description: string;
  photographer: string; photographer_url: string; credit: string;
  download_location: string;
};

const UTM = 'utm_source=lichen&utm_medium=referral';

export function unsplashKey(): string {
  return (Deno.env.get('UNSPLASH_ACCESS_KEY') ?? '').replace(/[^\x21-\x7E]/g, '');
}

export async function searchUnsplash(query: string, count = 6, orientation?: string): Promise<
  { ok: true; results: UnsplashHit[] } | { ok: false; set_up?: false; error: string }
> {
  const key = unsplashKey();
  if (!key) return { ok: false, set_up: false, error: 'Unsplash isn\'t connected to Lichen yet (the founder adds its key). Find the picture on the open web instead: web_search, then read_website on a result page, then bring_in_image.' };
  const q = query.trim().slice(0, 100);
  if (!q) return { ok: false, error: 'What should the photo show?' };
  const p = new URLSearchParams({ query: q, per_page: String(Math.min(Math.max(count, 1), 10)), content_filter: 'high' });
  if (orientation && ['landscape', 'portrait', 'squarish'].includes(orientation)) p.set('orientation', orientation);
  try {
    const r = await fetch(`https://api.unsplash.com/search/photos?${p}`, {
      headers: { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' },
    });
    if (!r.ok) return { ok: false, error: `Unsplash answered ${r.status}${r.status === 403 ? ' — its hourly limit may be used up' : ''}.` };
    const d = await r.json() as { results?: Record<string, any>[] };
    const results = (d.results ?? []).map((x) => {
      const name = String(x.user?.name ?? 'an Unsplash photographer');
      const profile = `${x.user?.links?.html ?? 'https://unsplash.com'}?${UTM}`;
      return {
        url: String(x.urls?.regular ?? ''), thumb: String(x.urls?.thumb ?? ''),
        description: String(x.alt_description ?? x.description ?? '').slice(0, 140),
        photographer: name, photographer_url: profile,
        credit: `Photo by ${name} on Unsplash`,
        download_location: String(x.links?.download_location ?? ''),
      };
    }).filter((h) => h.url.startsWith('https://images.unsplash.com/'));
    return { ok: true, results };
  } catch {
    return { ok: false, error: 'Unsplash would not answer just now.' };
  }
}

/** Unsplash asks to be told when a photo is actually used. Fire and forget. */
export async function pingUnsplashDownload(downloadLocation: string): Promise<void> {
  const key = unsplashKey();
  if (!key || !downloadLocation.startsWith('https://api.unsplash.com/')) return;
  try { await fetch(downloadLocation, { headers: { Authorization: `Client-ID ${key}` } }); } catch { /* best effort */ }
}
