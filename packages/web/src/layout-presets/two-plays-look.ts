import { LOOK_IDS } from '@ord/core';
import type { LookId } from '@ord/core';
import { selectedLayoutPreset } from '../prefs/prefs-store.ts';

/** The look a new video of two plays is laid out in: that of new projects when it is a built-in look, else Arc. */
export function lookOfNewComparison(): LookId {
  const chosen = selectedLayoutPreset()?.id;
  return LOOK_IDS.find((look) => chosen === `builtin:${look}`) ?? 'arc';
}
