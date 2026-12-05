// A photo found on Unsplash carries its credit wherever it goes:
// `{ name, url, source: 'unsplash' }` (founder 2026-12-05, Unsplash's rules).
export type PhotoCreditInfo = { name: string; url: string; source?: string };

export const UNSPLASH_HOME = 'https://unsplash.com/?utm_source=lichen&utm_medium=referral';

/** An image served straight from Unsplash's own image address. */
export function isUnsplashImage(v: unknown): v is string {
  return typeof v === 'string' && v.startsWith('https://images.unsplash.com/') && v.length < 800;
}

export function readCredit(v: unknown): PhotoCreditInfo | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  const name = typeof c.name === 'string' ? c.name.trim().slice(0, 80) : '';
  const url = typeof c.url === 'string' && /^https:\/\/unsplash\.com\//.test(c.url) ? c.url.slice(0, 300) : '';
  return name && url ? { name, url, source: 'unsplash' } : null;
}
