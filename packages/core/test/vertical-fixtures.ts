import type { LookId } from '../src/theme/looks.ts';

/** The looks made for vertical videos too, in the order they are listed. */
export const VERTICAL_LOOKS = [
  'arc',
  'riso',
  'visor',
  'facet',
] as const satisfies readonly LookId[];
