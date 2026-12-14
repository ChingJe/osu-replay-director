/**
 * The look of a saved element clip: the fields that applying a layout preset copies into a clip of
 * the project, and that the "Modified" comparison tells a change of. One list serves both, so a
 * field applying copies is always compared (a change to it is a change), and a field applying
 * leaves alone is never compared (applying a preset does not make it Modified at once: the
 * fades, for one, are clamped to the play's place when the clip is laid).
 */

import { withoutKept } from '../styles/kept-options.ts';
import type { LayoutPresetElementClip } from './preset-tracks.ts';

/**
 * The fields of a saved element clip's look: its style with the options and the theme, where it is
 * anchored, its skin (saved by name; a skin the clip draws with, or the skin of its mod icons)
 * with the beatmap-skin switch, and its transform.
 */
export const PRESET_LOOK_FIELDS = [
  'styleId',
  'options',
  'theme',
  'anchor',
  'skin',
  'transform',
] as const;

export type PresetLookField = (typeof PRESET_LOOK_FIELDS)[number];

/**
 * The value of `field` of a saved clip, for comparing (the skin is the name a layout preset keeps,
 * with the clip's beatmap-skin switch).
 */
export function presetLookValue(
  clip: Readonly<LayoutPresetElementClip>,
  field: PresetLookField,
): unknown {
  if (field === 'skin') return [clip.skinName, clip.ignoreBeatmapSkin];
  // What a clip keeps for other versions of its style is not part of its look.
  return field === 'options' ? withoutKept(clip.options) : clip[field];
}
