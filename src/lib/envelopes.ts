// ─── Envelopes (founder 2026-12-04) ─────────────────────────────────────────
// A monthly expense line is an ENVELOPE — Groceries $400 — and the network can
// fill it: a neighbour's gifted apples tick $3 off Groceries. This file is the
// one deterministic vocabulary that says what KIND of envelope a line is (its
// icon) and which posts could fill it. No AI call — the card must be instant
// and the budget is private. Word-bounded stems, the passiveIncome idiom.

import type { IconName } from '../components/Icon';

export interface EnvelopeKind {
  id: string;
  icon: IconName;
  /** Does a budget line's label read as this kind? */
  label: RegExp;
  /** Could a post (title + body) fill this kind of envelope? */
  post: RegExp;
  /** A post in one of these sections counts too (food posts fill Groceries). */
  areas?: string[];
}

const re = (s: string) => new RegExp(`\\b(${s})\\b`, 'i');

export const ENVELOPE_KINDS: EnvelopeKind[] = [
  {
    id: 'groceries', icon: 'fork-spoon',
    label: re('grocer\\w*|food|produce|meals?|eating|kitchen|pantry|farmers? market'),
    post: re('apples?|pears?|peach\\w*|plums?|berr(y|ies)|fruit\\w*|veg\\w*|produce|greens|lettuce|kale|tomato\\w*|squash|zucchini|potato\\w*|onions?|garlic|herbs?|eggs?|milk|cheese|butter|bread|loa(f|ves)|flour|honey|jam|preserves|beef|pork|chicken|lamb|meat|fish|grain|rice|beans|soup|meals?|groceries|food|baked|cookies|pie'),
    areas: ['food'],
  },
  {
    id: 'household', icon: 'home',
    label: re('household|home goods|cleaning|supplies|furniture|toiletries'),
    post: re('furniture|chairs?|tables?|couch|sofa|desk|dresser|shelf|shelves|lamps?|dishes|pots?|pans?|blankets?|linens|towels|cleaning|soap|candles?|rugs?|appliances?|tools?'),
  },
  {
    id: 'clothing', icon: 'tag',
    label: re('cloth\\w*|apparel|shoes|wardrobe'),
    post: re('cloth\\w*|shirts?|pants|jeans|dress(es)?|skirts?|coats?|jackets?|sweaters?|boots?|shoes|hats?|socks|kids clothes|apparel'),
  },
  {
    id: 'transport', icon: 'car',
    label: re('gas|fuel|car|auto|transport\\w*|commut\\w*|rides?|bus|transit|parking'),
    post: re('rides?|carpool|lift|drive|driving|bike|bicycle|tires?'),
    areas: ['travel'],
  },
  {
    id: 'health', icon: 'health',
    label: re('health|medical|care|therapy|acupuncture|massage|bodywork|chiro\\w*|supplements?|vitamins?|herbal|wellness|dental'),
    post: re('therapy|acupuncture|massage|bodywork|reiki|healing|session|supplements?|vitamins?|herbal|tinctures?|salves?|tea|wellness|yoga'),
  },
  {
    id: 'kids', icon: 'user-multiple',
    label: re('kids?|child\\w*|baby|school|daycare|childcare|babysit\\w*'),
    post: re('kids?|child\\w*|baby|toys?|stroller|car seat|crib|babysit\\w*|childcare|school supplies'),
  },
  {
    id: 'pets', icon: 'heart-line',
    label: re('pets?|dogs?|cats?|horses?|hay|feed|vet|animals?|chickens'),
    post: re('pets?|dogs?|cats?|horses?|hay|feed|kibble|litter|leash|saddle|tack|vet|animals?'),
  },
  {
    id: 'garden', icon: 'leaf',
    label: re('garden\\w*|yard|seeds?|plants?|landscap\\w*'),
    post: re('seeds?|seedlings?|starts|plants?|compost|soil|mulch|garden\\w*|yard work|firewood|wood'),
  },
  {
    id: 'learning', icon: 'book',
    label: re('books?|education|classes?|lessons?|tuition|courses?|learning'),
    post: re('books?|lessons?|class(es)?|tutor\\w*|course|workshop|teach\\w*'),
  },
  {
    id: 'fun', icon: 'sparkle',
    label: re('fun|entertainment|eating out|restaurants?|hobb(y|ies)|gifts?|tickets?|music'),
    post: re('tickets?|concert|show|games?|crafts?|art|music|instruments?|guitar'),
  },
  {
    id: 'utilities', icon: 'pulse',
    label: re('utilit(y|ies)|electric\\w*|water|internet|phone|power|propane|heat\\w*'),
    post: re('propane|firewood|wood|solar|heater|internet'),
  },
  {
    id: 'subscriptions', icon: 'repeat',
    label: re('subscriptions?|streaming|netflix|spotify|hulu|disney\\+?|apple (tv|music|one)|icloud|youtube premium|patreon|substack|memberships?'),
    post: re('subscriptions?|memberships?'),
  },
  {
    id: 'giving', icon: 'gift',
    label: re('giving|donations?|donat\\w*|charit\\w*|tith\\w*|offerings?|zakat|tzedakah'),
    post: re('donations?|fundrais\\w*'),
  },
  {
    id: 'housing', icon: 'building',
    label: re('rent|mortgage|housing|lodging|hoa'),
    post: re('room|housing|place to stay|sublet|house ?sit\\w*'),
  },
];

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'my', 'our', 'your', 'monthly', 'month', 'weekly', 'stuff', 'things', 'other', 'misc']);

/** The kind a budget line reads as, if any. */
export function envelopeKind(label: string | null | undefined): EnvelopeKind | null {
  const l = (label ?? '').trim();
  if (!l) return null;
  return ENVELOPE_KINDS.find((k) => k.label.test(l)) ?? null;
}

/** The line's own meaningful words — "Horse hay" also matches a post saying hay. */
function ownWords(label: string): string[] {
  return label.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
}

/** Could this post fill this envelope? Its kind's vocabulary or section, or
 *  the line's own words appearing in the post. */
export function postFitsEnvelope(label: string, post: { title?: string | null; body?: string | null; service_areas?: string[] | null }): boolean {
  const text = `${post.title ?? ''} ${post.body ?? ''}`;
  const kind = envelopeKind(label);
  if (kind) {
    if (kind.post.test(text)) return true;
    if (kind.areas && (post.service_areas ?? []).some((a) => kind.areas!.includes(a))) return true;
  }
  const t = text.toLowerCase();
  const words = ownWords(label);
  return words.length > 0 && words.some((w) => new RegExp(`\\b${w}`).test(t));
}

/** How strongly a post fits a line — distinct vocabulary hits, the line's own
 *  words weighted higher, so "dog food" fits Pets (dog, food) over Groceries
 *  (food). 0 = no fit. */
export function fitScore(label: string, post: { title?: string | null; body?: string | null; service_areas?: string[] | null }): number {
  const text = `${post.title ?? ''} ${post.body ?? ''}`;
  const t = text.toLowerCase();
  let score = 0;
  const kind = envelopeKind(label);
  if (kind) {
    const g = new RegExp(kind.post.source, 'gi');
    score += new Set((t.match(g) ?? []).map((m) => m.toLowerCase())).size;
    if (kind.areas && (post.service_areas ?? []).some((a) => kind.areas!.includes(a))) score += 0.5;
  }
  for (const w of ownWords(label)) if (new RegExp(`\\b${w}`).test(t)) score += 2;
  return score;
}

/** The line a post fits best, if any. */
export function bestEnvelope<T extends { label: string | null }>(lines: T[], post: { title?: string | null; body?: string | null; service_areas?: string[] | null }): T | null {
  let best: T | null = null, top = 0;
  for (const l of lines) { const s = fitScore(l.label ?? '', post); if (s > top) { top = s; best = l; } }
  return best;
}

/** THE KINDS PEOPLE LIVE BY (founder 2026-12-05, WANTS_AND_REWARDS piece 6:
 *  "monthly expenses, there's food, there's utilities…"): the order the
 *  budget's "Each month" envelopes group in. Kinds not listed (household,
 *  clothing, garden, learning) and unnamed lines follow under "Everything else". */
export const LIFE_ORDER: { id: string; name: string }[] = [
  { id: 'housing', name: 'Housing' },
  { id: 'utilities', name: 'Utilities' },
  { id: 'groceries', name: 'Food & groceries' },
  { id: 'transport', name: 'Transport' },
  { id: 'health', name: 'Health' },
  { id: 'kids', name: 'Kids & family' },
  { id: 'pets', name: 'Pets' },
  { id: 'subscriptions', name: 'Subscriptions' },
  { id: 'fun', name: 'Fun' },
  { id: 'giving', name: 'Giving' },
];
/** Starter lines for an empty month, one per kind. */
export const LIFE_STARTERS = ['Rent or mortgage', 'Utilities', 'Groceries', 'Gas & transport', 'Health & care', 'Kids & family', 'Pets', 'Subscriptions', 'Fun', 'Giving'];

/** A line's kind for grouping: a subscription line is a Subscription,
 *  whatever its name reads as. */
export function lineKindId(line: { label: string | null; is_subscription?: boolean | null }): string | null {
  if (line.is_subscription) return 'subscriptions';
  return envelopeKind(line.label)?.id ?? null;
}
