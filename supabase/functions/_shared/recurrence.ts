// Deno mirror of src/lib/recurrence.ts occursOn() — the client engine is the
// source of truth; change it there, change it here (the calendar-feed RRULE
// mirror's posture). Dates are YYYY-MM-DD, math in UTC days.
export interface Recurrence {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval?: number;
  byday?: number[];               // weekly: 0=Mon … 6=Sun
  monthMode?: 'date' | 'weekday';
  end?: { type: 'never' } | { type: 'until'; date: string } | { type: 'count'; n: number };
}
const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const toISO = (t: number) => new Date(t).toISOString().slice(0, 10);
const dim = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const wd0 = (iso: string) => (new Date(day(iso)).getUTCDay() + 6) % 7;
const between = (a: string, b: string) => Math.round((day(b) - day(a)) / 86_400_000);
const months = (a: string, b: string) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
const nth = (iso: string) => Math.floor((+iso.slice(8, 10) - 1) / 7) + 1;
const isLast = (iso: string) => +iso.slice(8, 10) + 7 > dim(+iso.slice(0, 4), +iso.slice(5, 7) - 1);

function matches(rec: Recurrence, anchor: string, iso: string): boolean {
  if (iso < anchor) return false;
  const n = Math.max(1, rec.interval || 1);
  switch (rec.freq) {
    case 'daily': return between(anchor, iso) % n === 0;
    case 'weekly': {
      const by = rec.byday?.length ? rec.byday : [wd0(anchor)];
      if (!by.includes(wd0(iso))) return false;
      return Math.round((between(anchor, iso) - (wd0(iso) - wd0(anchor))) / 7) % n === 0;
    }
    case 'monthly':
      if (months(anchor, iso) % n !== 0) return false;
      if (rec.monthMode === 'weekday') return wd0(iso) === wd0(anchor) && (isLast(anchor) ? isLast(iso) : nth(iso) === nth(anchor));
      return iso.slice(8, 10) === anchor.slice(8, 10);
    case 'yearly':
      return (+iso.slice(0, 4) - +anchor.slice(0, 4)) % n === 0 && iso.slice(5) === anchor.slice(5);
  }
  return false;
}

export function occursOn(ev: { start_date: string | null; end_date?: string | null; recurrence?: Recurrence | null }, iso: string): boolean {
  const a = ev.start_date;
  if (!a) return false;
  const rec = ev.recurrence;
  if (!rec || !rec.freq) return a <= iso && iso <= (ev.end_date || a);
  if (!matches(rec, a, iso)) return false;
  const end = rec.end ?? { type: 'never' };
  if (end.type === 'until') return iso <= end.date;
  if (end.type === 'count') {
    let c = 0;
    for (let t = day(a), stop = Math.min(day(iso), day(a) + 366 * 20 * 86_400_000); t <= stop; t += 86_400_000) {
      const cur = toISO(t);
      if (matches(rec, a, cur)) c++;
      if (cur === iso) break;
    }
    return c <= Math.max(1, end.n);
  }
  return true;
}
