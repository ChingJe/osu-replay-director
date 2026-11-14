import { timelineRulesOf } from '@ord/core/edit';
import type { PlaceParams } from '@ord/core/edit';
import type { Prefs } from '../../prefs/prefs.ts';
import type { StudioState } from '../../project/studio-state.ts';

/**
 * What placing media takes from the time line rules and the settings: the cards' lengths and the
 * failure effect as the project has them now (the settings where it has none), the dimming of the
 * background under the gameplay, and whether the card at the end follows a longer video.
 */
export function projectMediaParams(state: StudioState, prefs: Prefs): PlaceParams {
  return {
    rules: timelineRulesOf(state.committed.timeline, prefs.export.timeline),
    gameplayBackground: { dim: prefs.playback.backgroundDim / 100, blur: 0, colour: null },
    extendEndCard: prefs.media.extendEndCard,
  };
}
