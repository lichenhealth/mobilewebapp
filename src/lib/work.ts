import type { FeedPost } from './postsApi';

/** THE WORK'S VOCABULARY (builder shift 2026-12-04, Work build a — LinkedIn's
 *  workplace/job-type chips, Upwork's hourly vs project). One list: Compose
 *  writes it, ListingRow + PostPage read it, and the AI Partner's find_work
 *  and draft_post speak the same values. */
export const WORK_KINDS = [
  { v: 'hourly', label: 'Hourly' }, { v: 'project', label: 'Project' }, { v: 'ongoing', label: 'Ongoing' },
  { v: 'apprenticeship', label: 'Apprenticeship' }, { v: 'volunteer', label: 'Volunteer' },
];
export const WORK_WHERE = [
  { v: 'remote', label: 'Remote' }, { v: 'in_person', label: 'In person' }, { v: 'either', label: 'Remote or in person' },
];

export interface WorkFacts { kind?: string; where?: string; when?: string; skills: string[] }

export function readWork(details: Record<string, unknown> | null | undefined): WorkFacts | null {
  const d = details ?? {};
  const kind = WORK_KINDS.find((k) => k.v === d.workKind)?.label;
  const where = WORK_WHERE.find((k) => k.v === d.workWhere)?.label;
  const when = typeof d.workWhen === 'string' && d.workWhen.trim() ? d.workWhen.trim() : undefined;
  const skills = Array.isArray(d.workSkills) ? (d.workSkills as unknown[]).filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];
  if (!kind && !where && !when && !skills.length) return null;
  return { kind, where, when, skills };
}

/** Help wanted = the In-search-of manner on a Work post. */
export function isHelpWanted(p: Pick<FeedPost, 'details'>): boolean {
  const d = (p.details ?? {}) as { modes?: unknown; mode?: unknown };
  const modes = Array.isArray(d.modes) ? d.modes as string[] : [];
  return modes.includes('iso') || d.mode === 'iso';
}
