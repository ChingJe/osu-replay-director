/** The built-in thumbnail styles that are style packs, in the order their styles are listed. */

import { LOOK_IDS } from '../../../theme/looks.ts';
import type { StylePackManifest } from '../../types.ts';
import { THUMBNAIL_BY_LOOK } from './thumbnail-sets.ts';

export const THUMBNAIL_MANIFESTS: readonly StylePackManifest[] = LOOK_IDS.map(
  (id) => THUMBNAIL_BY_LOOK[id],
);
