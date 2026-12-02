import type { IconName } from '../components/Icon';
import type { SpaceKind } from './spacesApi';

// What KIND of entity a picture is (founder 2026-12-02: "there's nowhere where
// we identify if it's a person, a community, a group, an organization… have
// the community logo in the lower right as small… those are just always
// there"). One map: a space page, a brain under a hat, any picture of a space.
// An organization is not the globe (founder 2026-08-28) — that belongs to Maps.
export const SPACE_KIND_ICON: Record<SpaceKind, IconName> = {
  organization: 'building', community: 'user-multiple', group: 'groups', place: 'location',
};
