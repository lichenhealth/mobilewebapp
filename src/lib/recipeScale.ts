/** RECIPE SCALING (builder shift 2026-12-04, Food next step — Paprika /
 *  NYT Cooking's servings stepper). Deterministic: only the LEADING quantity
 *  of an ingredient line is scaled ("1 1/2 cups flour", "½ tsp salt",
 *  "2-3 cloves garlic"); words, temperatures and anything mid-line stay as
 *  written. A line with no leading number is left alone. */

const UNI: Record<string, number> = { '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8, '⅙': 1 / 6, '⅚': 5 / 6 };
const UNI_CLASS = '½⅓⅔¼¾⅕⅛⅜⅝⅞⅙⅚';

// one number: "1 1/2" | "1½" | "1/2" | "½" | "1.5" | "2"
const NUM = `(?:\\d+\\s+\\d+\\/\\d+|\\d+[${UNI_CLASS}]|\\d+\\/\\d+|[${UNI_CLASS}]|\\d+(?:\\.\\d+)?)`;
const LEAD = new RegExp(`^(\\s*)(${NUM})(?:(\\s*(?:-|–|to)\\s*)(${NUM}))?`);

function parseNum(s: string): number | null {
  s = s.trim();
  let m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (m) return +m[1] + +m[2] / +m[3];
  m = s.match(new RegExp(`^(\\d+)([${UNI_CLASS}])$`));
  if (m) return +m[1] + UNI[m[2]];
  m = s.match(/^(\d+)\/(\d+)$/);
  if (m) return +m[2] ? +m[1] / +m[2] : null;
  if (UNI[s] != null) return UNI[s];
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const FRAC: [number, string][] = [[1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞']];

/** A kitchen-friendly number: whole + a common fraction when close, else one decimal. */
export function formatQty(n: number): string {
  if (n <= 0) return '0';
  const whole = Math.floor(n);
  const rest = n - whole;
  if (rest < 0.04) return String(whole);
  if (rest > 0.96) return String(whole + 1);
  for (const [v, g] of FRAC) if (Math.abs(rest - v) < 0.035) return whole ? `${whole}${g}` : g;
  const r = Math.round(n * 10) / 10;
  return String(r);
}

/** The first number in a "Serves" value ("4", "4–6", "about 8") — null when none. */
export function baseServings(serves?: string): number | null {
  if (!serves) return null;
  const m = serves.match(/\d+(?:\.\d+)?/);
  const n = m ? Number(m[0]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Scale one ingredient line by `factor`. */
export function scaleLine(line: string, factor: number): string {
  if (factor === 1) return line;
  const m = line.match(LEAD);
  if (!m) return line;
  const a = parseNum(m[2]);
  if (a == null) return line;
  let out = m[1] + formatQty(a * factor);
  if (m[4]) {
    const b = parseNum(m[4]);
    if (b != null) out += m[3] + formatQty(b * factor);
    else out += m[3] + m[4];
  }
  return out + line.slice(m[0].length);
}
