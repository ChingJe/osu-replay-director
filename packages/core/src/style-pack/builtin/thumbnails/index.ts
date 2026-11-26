/** The built-in thumbnail styles that are style packs, in the order their styles are listed. */

import type { StylePackManifest } from '../../types.ts';
import {
  THUMBNAIL_ARC,
  THUMBNAIL_ARCADE,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
} from './thumbnail-sets.ts';

export const THUMBNAIL_MANIFESTS: readonly StylePackManifest[] = [
  THUMBNAIL_ARC,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
  THUMBNAIL_ARCADE,
];
