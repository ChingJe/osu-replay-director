import { LOOK_IDS } from '@ord/core';
import type { LayoutPreset, LookId } from '@ord/core';
import { forgetLayoutPreset, selectedLayoutPreset } from '../prefs/prefs-store.ts';
import { readStart } from './start-choice.ts';
import type { LayoutPresetSource } from './start-choice.ts';

/** The look a new video of two plays is laid out in: that of new projects when it is a built-in look, else Arc. */
export function lookOfNewComparison(): LookId {
  const chosen = selectedLayoutPreset()?.id;
  return LOOK_IDS.find((look) => chosen === `builtin:${look}`) ?? 'arc';
}

/** What a new comparison starts from: a built-in look, or the user's own layout preset of two plays. */
export interface ComparisonStart {
  readonly look: LookId;
  /** The user's layout preset; null: the built-in one of `look`. */
  readonly preset: LayoutPreset | null;
  readonly notice: string | null;
}

/**
 * The start `New comparisons start from` gives; the look of new projects when it names none, or
 * one that cannot be read (one that is gone is forgotten once told).
 */
export async function comparisonStart(source: LayoutPresetSource): Promise<ComparisonStart> {
  const selected = selectedLayoutPreset('comparison');
  const usual = { look: lookOfNewComparison(), preset: null, notice: null };
  if (selected === null) return usual;
  const chosen = await readStart(selected, 'horizontal', source, 2);
  switch (chosen.kind) {
    case 'builtin': {
      const look = LOOK_IDS.find((one) => chosen.preset.id === `builtin:${one}-of-two`);
      return { ...usual, look: look ?? 'arc' };
    }
    case 'saved':
      return { look: 'arc', preset: chosen.preset, notice: null };
    case 'none':
      if (chosen.gone) forgetLayoutPreset('comparison');
      return {
        ...usual,
        notice: chosen.told('the comparison starts from the look of new projects'),
      };
  }
}
