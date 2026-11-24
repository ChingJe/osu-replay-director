import { DEFAULT_BACKGROUNDS, newCardLooksOf, timelineRulesOf } from '@ord/core/edit';
import type { ProjectMediaParams } from '@ord/core/edit';
import type { Prefs } from '../../prefs/prefs.ts';
import type { StudioState } from '../../project/studio-state.ts';

/**
 * What placing media takes from the time line rules and the settings: the cards' lengths and the
 * failure effect as the project has them now (the settings where it has none), the look of each
 * kind of card (that of the first card there is, else the project's look for new cards), and the
 * dimming of the background under the gameplay.
 */
export function projectMediaParams(state: StudioState, prefs: Prefs): ProjectMediaParams {
  return {
    rules: timelineRulesOf(state.committed.timeline, prefs.export.timeline),
    cards: newCardLooksOf(state.committed.timeline, state.committed.scenes),
    gameplayBackground: {
      ...DEFAULT_BACKGROUNDS.gameplay,
      dim: prefs.playback.backgroundDim / 100,
    },
  };
}
