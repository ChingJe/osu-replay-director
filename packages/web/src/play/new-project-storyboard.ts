/**
 * The beatmap's storyboard in a project that is new: with the setting on and a storyboard in the
 * beatmap, a clip of the part behind the objects is put on its own track, above the background and
 * the beatmap's video and under the playfield, and one of the part in front of them right above
 * the playfield, each when the beatmap has it, and a sound clip of its samples on an audio track
 * of its own when it has any, from where the play starts. The project is as it
 * was when the beatmap has none; a project that exists is never touched (Media › Project adds it
 * there).
 *
 * The clips are made by `timelineWithStoryboard`, as an export job's new project has them; the
 * play facts of the studio's edit context say what the storyboard holds.
 */

import { rulesBaseOf } from '../layout-presets/layout-preset-look.ts';
import type { LayoutPresetLibrary } from '../layout-presets/layout-preset-library.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { timelineWithStoryboard } from '../project/new-project-media.ts';
import type { StudioState } from '../project/studio-state.ts';

export interface NewProjectStoryboard {
  readonly state: StudioState;
  prefs(): Prefs;
  readonly layoutPresets: Pick<LayoutPresetLibrary, 'find'>;
}

/** Puts the storyboard clips in when the setting is on and the beatmap has a storyboard; returns whether it did. */
export function addStoryboardToNewProject(config: NewProjectStoryboard): boolean {
  const { state } = config;
  const prefs = config.prefs();
  const placed = timelineWithStoryboard({
    project: state.committed,
    prefs,
    rulesBase: rulesBaseOf(state.committed, config.layoutPresets, prefs),
    context: state.editContext(),
  });
  if (placed === null) return false;
  state.commit({ timeline: placed.timeline }, placed.label);
  return true;
}
