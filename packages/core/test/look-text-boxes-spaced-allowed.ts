/**
 * What the checks of the widest letter spacing (`look-text-boxes-spaced-*.test.ts`) find in a
 * built-in style that it does not have at the spacing the style was made for, and let pass: the
 * problems of the style in a combination of fonts that come from the letters being capitals or
 * from the fonts, not from the spacing, listed so that they are not lost. Every entry must still
 * be found, or it is stale and the check fails, and each carries its reason. There are none now:
 * a label that would run into something at a wider spacing says so in the style (`fitSpacing`).
 */
import type { SpacedException } from './look-spacing.ts';

export const SPACED_EXCEPTIONS: readonly SpacedException[] = [];
