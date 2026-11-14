import { timelineRulesOf } from '@ord/core/edit';
import type { ProjectMediaParams } from '@ord/core/edit';
import type { Prefs } from '../../prefs/prefs.ts';
import type { StudioState } from '../../project/studio-state.ts';

/**
 * What the project's own media take from the time line rules and the settings: the cards'
 * lengths and the failure effect as the project has them now (the settings where it has none),
 * and the dimming of the background under the gameplay.
 */
export function projectMediaParams(state: StudioState, prefs: Prefs): ProjectMediaParams {
  return {
    rules: timelineRulesOf(state.committed.timeline, prefs.export.timeline),
    gameplayBackground: { dim: prefs.playback.backgroundDim / 100, blur: 0, colour: null },
  };
}
