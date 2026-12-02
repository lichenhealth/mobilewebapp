import { supabase } from './supabase';

/** Beyond-human members (founder 2026-08-05). A being — a therapy horse, a
 *  sacred cactus, a river — is a real profile row with no login, tended by a
 *  person or by a space. Because it IS a profile, it inherits the whole actor
 *  surface for free: it can hold Current-cy, be woven and trusted, own a
 *  calendar, be booked, be recommended.
 *
 *  ASPECT is individual-vs-collective, NOT plant-vs-animal (settled
 *  2026-07-18): Tango is an individual animal; Huachuma is a collective
 *  spirit. Both kinds can be either. */

export type EntityKind = 'plant' | 'animal' | 'place' | 'element' | 'collective';
export type EntityAspect = 'individual' | 'collective';

export const ENTITY_KINDS: { value: EntityKind; label: string }[] = [
  { value: 'animal', label: 'Animal' },
  { value: 'plant', label: 'Plant' },
  { value: 'place', label: 'Place' },
  { value: 'element', label: 'Element' },
  { value: 'collective', label: 'Collective' },
];

export interface Being {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  headline: string | null;
  kind: string;
  aspect: string | null;
  /** The named scope a DISTRIBUTED being is tended within — "the Skagit
   *  watershed" (founder 2026-08-14: plants and elements are in many places
   *  at once, so their stewardship must name one; an animal is already
   *  somewhere). Required for plant/element; optional otherwise. */
  jurisdiction: string | null;
  steward_profile_id: string | null;
  steward_space_id: string | null;
}

const BEING_COLS = 'id, full_name, avatar_url, headline, kind, aspect, jurisdiction, steward_profile_id, steward_space_id';

/** Beings I tend — directly, or through a space I administer. Returns [] on
 *  any error so screens keep working before the migration lands. */
export async function listMyBeings(me: string): Promise<Being[]> {
  if (!me) return [];
  const mine = await supabase.from('profiles').select(BEING_COLS)
    .eq('steward_profile_id', me).neq('kind', 'lineage');
  if (mine.error) return [];   // pre-migration: the columns aren't there yet

  const { data: admined } = await supabase.from('space_members')
    .select('space_id').eq('profile_id', me).in('role', ['admin', 'super_admin']);
  const spaceIds = ((admined as { space_id: string }[] | null) ?? []).map((r) => r.space_id);

  let viaSpaces: Being[] = [];
  if (spaceIds.length) {
    const { data } = await supabase.from('profiles').select(BEING_COLS)
      .in('steward_space_id', spaceIds).neq('kind', 'lineage');
    viaSpaces = (data as Being[] | null) ?? [];
  }
  const all = [...((mine.data as Being[] | null) ?? []), ...viaSpaces];
  // A being can only have one steward, so ids can't collide — but be safe.
  const seen = new Set<string>();
  return all.filter((b) => !seen.has(b.id) && seen.add(b.id));
}

/** Bring a being into the web. Steward is YOU unless a space is named, in
 *  which case you must administer it (the RPC re-checks server-side). */
export async function createBeing(
  name: string, kind: EntityKind, aspect: EntityAspect,
  opts: { stewardSpaceId?: string; jurisdiction?: string } = {},
): Promise<{ ok: boolean; id?: string; message: string }> {
  const { data, error } = await supabase.rpc('create_entity_profile', {
    p_name: name, p_kind: kind, p_aspect: aspect,
    p_steward_space: opts.stewardSpaceId ?? null,
    p_jurisdiction: opts.jurisdiction?.trim() || null,
  });
  if (error) return { ok: false, message: error.message };
  return { ok: true, id: data as string, message: `${name} is woven in.` };
}

/** The kinds that exist in many places at once — their stewardship names a
 *  specific jurisdiction now; overall/field-level stewards are a possible
 *  later chapter. */
export const DISTRIBUTED_KINDS: EntityKind[] = ['plant', 'element'];

/** Who tends this being — for the "Stewarded by" line on its profile. */
export async function loadSteward(
  b: { steward_profile_id?: string | null; steward_space_id?: string | null },
): Promise<{ name: string; to: string } | null> {
  if (b.steward_profile_id) {
    const { data } = await supabase.from('profiles')
      .select('full_name').eq('id', b.steward_profile_id).maybeSingle();
    const name = (data as { full_name: string | null } | null)?.full_name;
    return name ? { name, to: `/members/${b.steward_profile_id}` } : null;
  }
  if (b.steward_space_id) {
    const { data } = await supabase.from('spaces')
      .select('name').eq('id', b.steward_space_id).maybeSingle();
    const name = (data as { name: string } | null)?.name;
    return name ? { name, to: `/spaces/${b.steward_space_id}` } : null;
  }
  return null;
}

// WHO ANSWERS FOR THEM (founder 2026-12-02, Tango's Concierge: "this is true
// for all stewards, so adults stewarding kids and people stewarding places and
// plants and animals. Steward: Galyn Burke, and then have me be the profile
// picture"). One reader for every stewarded member: a being's steward (a
// person or a space), else a young person's guardian. ⚠ guardians rows are
// readable only by the two parties (RLS), so a minor's guardian shows to the
// minor and the guardian alone — never to the wider network.
export type StewardFace = { id: string; name: string; avatarUrl: string | null; to: string; kind?: 'steward' | 'guardian' };
export async function loadStewardOf(profileId: string): Promise<StewardFace | null> {
  const { data: p } = await supabase.from('profiles')
    .select('steward_profile_id, steward_space_id').eq('id', profileId).maybeSingle();
  const row = p as { steward_profile_id: string | null; steward_space_id: string | null } | null;
  let personId = row?.steward_profile_id ?? null;
  if (row?.steward_space_id) {
    const { data } = await supabase.from('spaces')
      .select('id, name, avatar_url').eq('id', row.steward_space_id).maybeSingle();
    const s = data as { id: string; name: string; avatar_url: string | null } | null;
    return s ? { id: s.id, name: s.name, avatarUrl: s.avatar_url, to: `/spaces/${s.id}` } : null;
  }
  let guardian = false;
  if (!personId) {
    guardian = true;
    const { data } = await supabase.from('guardians')
      .select('guardian_id').eq('minor_id', profileId).limit(1).maybeSingle();
    personId = (data as { guardian_id: string } | null)?.guardian_id ?? null;
  }
  if (!personId) return null;
  const { data } = await supabase.from('profiles')
    .select('id, full_name, avatar_url').eq('id', personId).maybeSingle();
  const g = data as { id: string; full_name: string | null; avatar_url: string | null } | null;
  return g?.full_name ? { id: g.id, name: g.full_name, avatarUrl: g.avatar_url, to: `/members/${g.id}`, kind: guardian ? 'guardian' : 'steward' } : null;
}
