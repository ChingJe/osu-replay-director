import { DEFAULT_BACKGROUNDS, newCardLooksOf, timelineRulesOf } from '@ord/core/edit';
import type { ProjectMediaParams } from '@ord/core/edit';
import type { LayoutPresetLibrary } from '../../layout-presets/layout-preset-library.ts';
import { rulesBaseOf } from '../../layout-presets/layout-preset-look.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { StudioState } from '../../project/studio-state.ts';

/**
 * What placing media takes from the time line rules and the settings: the cards' lengths and the
 * failure effect as the project has them now (read back as saving a layout preset reads them: a
 * card the project lacks is as long as the layout preset it is made with has it, see
 * `rulesBaseOf`), the look of each kind of card (that of the first card there is, else the
 * project's look for new cards), and the dimming of the background under the gameplay.
 */
export function projectMediaParams(
  state: StudioState,
  prefs: Prefs,
  layoutPresets: Pick<LayoutPresetLibrary, 'find'>,
): ProjectMediaParams {
  const { timeline } = state.committed;
  return {
    rules: timelineRulesOf(
      timeline,
      rulesBaseOf(state.committed, layoutPresets, prefs),
      state.editContext().facts.play.failTime !== null,
    ),
    cards: newCardLooksOf(timeline, state.committed.scenes),
    gameplayBackground: {
      ...DEFAULT_BACKGROUNDS.gameplay,
      dim: prefs.playback.backgroundDim / 100,
    },
  };
}
