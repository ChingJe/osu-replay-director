/**
 * Facts for a layout change in a test: nothing says when an element is seen, so no element clip
 * is left out of the time line the change makes.
 */
import type { Appearances } from '../packages/core/src/edit/play-facts.ts';

export const ALWAYS_SEEN: Appearances = Object.freeze({});
