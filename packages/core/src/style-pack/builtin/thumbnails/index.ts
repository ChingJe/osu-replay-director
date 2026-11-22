/** The built-in thumbnail styles that are style packs, in the order their styles are listed. */

import type { StylePackManifest } from '../../types.ts';
import { THUMBNAIL_BOLD } from './thumbnail-bold.ts';
import { THUMBNAIL_MINIMAL } from './thumbnail-minimal.ts';
import { THUMBNAIL_PANEL } from './thumbnail-panel.ts';

export const THUMBNAIL_MANIFESTS: readonly StylePackManifest[] = [
  THUMBNAIL_BOLD,
  THUMBNAIL_MINIMAL,
  THUMBNAIL_PANEL,
];
