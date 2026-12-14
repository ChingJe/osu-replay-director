import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';

/**
 * The name a style made from another starts with: the other's with ` (copy)` after it, cut so
 * that the whole is not longer than a style's name may be. Two styles of one name would be listed
 * as two entries of the same name.
 */
export function copiedStyleName(name: string): string {
  const suffix = ' (copy)';
  return `${name.slice(0, STYLE_PACK_LIMITS.nameChars - suffix.length).trimEnd()}${suffix}`;
}
