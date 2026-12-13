/**
 * The beatmap's storyboard in a project that is new: with the setting on and a storyboard in the
 * beatmap, a clip of it is put on its own track, above the background and the beatmap's video and
 * under the playfield, from where the play starts. The project is as it was when the beatmap has
 * none; a project that exists is never touched (Media › Project adds it there).
 *
 * The clip is made by `timelineWithStoryboard`, as an export job's new project has it.
 */

import { rulesBaseOf } from '../layout-presets/layout-preset-look.ts';
import type { LayoutPresetLibrary } from '../layout-presets/layout-preset-library.ts';
import type { PlayData } from '../playback/load.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { timelineWithStoryboard } from '../project/new-project-media.ts';
import type { StudioState } from '../project/studio-state.ts';

export interface NewProjectStoryboard {
  readonly state: StudioState;
  readonly data: Pick<PlayData, 'storyboard'>;
  prefs(): Prefs;
  readonly layoutPresets: Pick<LayoutPresetLibrary, 'find'>;
}

/** Puts the storyboard clip in when the setting is on and the beatmap has one; returns whether it did. */
export function addStoryboardToNewProject(config: NewProjectStoryboard): boolean {
  const { state, data } = config;
  const prefs = config.prefs();
  const placed = timelineWithStoryboard({
    project: state.committed,
    data,
    prefs,
    rulesBase: rulesBaseOf(state.committed, config.layoutPresets, prefs),
    context: state.editContext(),
  });
  if (placed === null) return false;
  state.commit({ timeline: placed.timeline }, placed.label);
  return true;
}
