/** Which of the website's beatmap values a style pack shows: the fields the inspector offers for a card drawn in it. */

import { BEATMAP_FIELDS } from '../styles/beatmap-overrides.ts';
import type { BeatmapField } from '../styles/beatmap-overrides.ts';
import type { StylePackManifest } from './types.ts';

// A name compared with null only asks whether the website knows the beatmap: a pack that does
// nothing else with it has no value to type (the built-in results card is one).
const SHOWN_NAME =
  /(?<![\w.])beatmap\.(status|favourites|playCount|rankedDate)(?:\.text)?(?![\w.]|\s*[!=]=\s*null\b)/g;

const PASS_RATE = /(?<![\w.])beatmap\.passRate(?!\w)/;

/** Whether a pack reads the pass rate, which only the website gives: no clip has one of its own. */
export function readsPassRate(manifest: Readonly<StylePackManifest>): boolean {
  return PASS_RATE.test(JSON.stringify([manifest.vars, manifest.root, manifest.keyframes]));
}

export function packBeatmapFields(manifest: Readonly<StylePackManifest>): BeatmapField[] {
  const text = JSON.stringify([manifest.vars, manifest.root, manifest.keyframes]);
  const found = new Set([...text.matchAll(SHOWN_NAME)].map((match) => match[1]));
  return BEATMAP_FIELDS.filter((field) => found.has(field));
}
