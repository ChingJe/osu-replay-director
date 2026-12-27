/** The layouts the home page video goes through: the built-in horizontal ones, in the app's order. */

import { BUILTIN_LAYOUT_PRESETS } from '../../packages/core/src/layout-presets/builtin-layout-presets.ts';

export const HERO_LAYOUTS = BUILTIN_LAYOUT_PRESETS.filter(
  (preset) => preset.shape === undefined,
).map(({ id, name }) => ({ id, name }));
