/**
 * The beatmap's storyboard in a project that is new: with the setting on and a storyboard in the
 * beatmap, a clip of it is put on its own track, above the background and the beatmap's video and
 * under the playfield, from where the play starts. The project is as it was when the beatmap has
 * none; a project that exists is never touched (Media › Project adds it there).
 */

import { applyEdit, playfieldClipsOf } from '@ord/core/edit';
import type { LayoutPresetLibrary } from '../layout-presets/layout-preset-library.ts';
import type { PlayData } from '../playback/load.ts';
import type { Prefs } from '../prefs/prefs.ts';
import type { StudioState } from '../project/studio-state.ts';
import { projectMediaParams } from '../studio/media/project-media-params.ts';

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
  if (!prefs.playback.beatmapStoryboard || data.storyboard === null) return false;
  const base = state.committed;
  const at = playfieldClipsOf(base.timeline)[0]?.start ?? 0;
  const placed = applyEdit(
    base.timeline,
    {
      op: 'placeMedia',
      item: { kind: 'project', item: 'storyboard' },
      at,
      track: null,
      params: projectMediaParams(state, prefs, config.layoutPresets),
    },
    state.editContext(),
  );
  if (!placed.ok) return false;
  state.commit({ timeline: placed.timeline }, placed.label);
  return true;
}
