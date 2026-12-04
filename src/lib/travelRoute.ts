/** ROUTE-AWARE TRAVEL SEARCH (builder shift 2026-12-04, Travel build a —
 *  BlaBlaCar's From · To, read from one sentence). Deterministic, no AI call
 *  (the smartSearch idiom): "ride to Santa Fe", "from Denver to Taos",
 *  "stay in Taos", "Denver → Santa Fe", "flights to Portland".
 *  ⚠ The edge twin is supabase/functions/_shared/travelRoute.ts — keep the
 *  two in step. */
export type TravelKind = 'ride' | 'flight' | 'stay';
export type TravelQuery = { kind: TravelKind | null; from: string | null; to: string | null; words: string[] };

const KIND_WORDS: [RegExp, TravelKind][] = [
  [/\b(rides?|carpools?|lifts?|hauls?|hauling|drives?|driving|trucks?|road ?trips?)\b/i, 'ride'],
  [/\b(flights?|fly|flying|planes?|helicopters?)\b/i, 'flight'],
  [/\b(stays?|staying|places? to stay|rooms?|lodging|house ?sits?|home ?swaps?|beds?|sleep)\b/i, 'stay'],
];
const FILLER = /\b(a|an|the|any|i|me|my|need|want|looking|for|find|is|there|anyone|going|heading|headed|someone|offering|offer|please|near)\b/gi;

function clean(s: string) {
  return s.replace(FILLER, ' ').replace(/[?.!,]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function parseTravelQuery(raw: string): TravelQuery {
  let q = ` ${raw.trim()} `;
  let kind: TravelKind | null = null;
  for (const [re, k] of KIND_WORDS) {
    if (re.test(q)) { kind = k; q = q.replace(re, ' '); break; }
  }
  let from: string | null = null;
  let to: string | null = null;
  const arrow = q.match(/^(.*?)\s*(?:→|->|—>|=>)\s*(.*)$/);
  if (arrow) {
    from = clean(arrow[1]) || null; to = clean(arrow[2]) || null; q = '';
  } else {
    const fm = q.match(/\bfrom\s+(.+?)(?=\s+(?:to|into|in|at)\s+|$)/i);
    if (fm) { from = clean(fm[1]) || null; q = q.replace(fm[0], ' '); }
    const tm = q.match(/\b(?:to|into|in|at)\s+(.+)$/i);
    if (tm) { to = clean(tm[1]) || null; q = q.replace(tm[0], ' '); }
  }
  const words = clean(q).toLowerCase().split(' ').filter((w) => w.length >= 2);
  return { kind, from, to, words };
}

/** True when the sentence asked something route-shaped — otherwise the
 *  caller keeps its plain text filter. */
export function isRouteQuery(t: TravelQuery) { return !!(t.kind || t.from || t.to); }

type PostLike = { title?: string | null; body?: string | null; location?: string | null; details?: unknown };

function placeHit(place: string, ...fields: (string | null | undefined)[]) {
  const toks = place.toLowerCase().split(/[\s,]+/).filter((w) => w.length >= 2);
  if (!toks.length) return true;
  const hay = fields.filter(Boolean).join(' ').toLowerCase();
  return toks.every((w) => hay.includes(w));
}

export function postTravelKind(p: PostLike): TravelKind | null {
  const d = (p.details ?? {}) as { travelKind?: unknown; vehicle?: unknown };
  let k = d.travelKind;
  if (k === 'ride' && (d.vehicle === 'Plane' || d.vehicle === 'Helicopter')) k = 'flight';
  return k === 'ride' || k === 'flight' || k === 'stay' ? k : null;
}

/** Does this travel post answer the route? A destination matches the post's
 *  route-to, or for a stay its place; a post with no structured route falls
 *  back to its own words. */
export function matchesTravel(p: PostLike, t: TravelQuery): boolean {
  const d = (p.details ?? {}) as { routeFrom?: unknown; routeTo?: unknown; location?: unknown };
  const loc = typeof d.location === 'string' && !/^https?:/i.test(d.location) ? d.location : (p.location ?? null);
  const rf = typeof d.routeFrom === 'string' ? d.routeFrom : '';
  const rt = typeof d.routeTo === 'string' ? d.routeTo : '';
  const structured = !!(rf || rt || loc);
  const words = `${p.title ?? ''} ${p.body ?? ''}`;
  const k = postTravelKind(p);
  if (t.kind && k && k !== t.kind) return false;
  if (t.kind && !k && !new RegExp(`\\b${t.kind}`, 'i').test(words)) return false;
  if (t.to && !(structured ? placeHit(t.to, rt, k === 'stay' || !rt ? loc : null) : placeHit(t.to, words))) return false;
  if (t.from && !(structured ? placeHit(t.from, rf) : placeHit(t.from, words))) return false;
  if (t.words.length && !placeHit(t.words.join(' '), words, rf, rt, loc)) return false;
  return true;
}

export function describeTravelQuery(t: TravelQuery): string {
  const k = t.kind === 'ride' ? 'Rides' : t.kind === 'flight' ? 'Flights' : t.kind === 'stay' ? 'Stays' : 'Trips';
  return [k, t.from ? `from ${t.from}` : '', t.to ? (t.kind === 'stay' ? `in ${t.to}` : `to ${t.to}`) : ''].filter(Boolean).join(' ');
}
