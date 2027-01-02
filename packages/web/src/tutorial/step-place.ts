// Opens a practice's studio for a step: on the sample replay a tutorial begins with, or on a project
// as it was when the step began.
import { STORED_FORMAT_VERSION, builtinSceneLooks, newProjectId } from '@ord/core';
import { call } from '../ipc.ts';
import { buildIndex } from '../library/library-index.ts';
import type { PlaybackPlace, ProjectCopy } from '../play/playback-types.ts';
import { openProject } from '../project/project.ts';
import { createProjectNow } from '../project/project-files.ts';
import { placeOf } from '../shell/screen/library-selection.ts';
import type { StudioCopy } from './tour-state.ts';
import type { StudioLayoutPrefs } from '../prefs/studio-layout-prefs.ts';

/** The studio on the sample replay with misses, as the library opens it; null when there is none. */
export async function sampleInStudio(): Promise<PlaybackPlace | null> {
  const [sets, replays] = await Promise.all([
    call('library.listBeatmapSets', {}),
    call('library.listReplays', {}),
  ]);
  const sample = buildIndex(sets, replays).replays.find(({ info }) => info.counts.miss > 0);
  if (sample === undefined || sample.difficulty === null) return null;
  return {
    ...placeOf(sample.difficulty),
    projectId: undefined,
    replay: sample.info,
    resume: { time: 0, playing: false, speed: 1, hudHidden: false, studio: true },
  };
}

export const studioCopy = (copy: ProjectCopy, panels: StudioLayoutPrefs): StudioCopy => ({
  ...copy,
  format: STORED_FORMAT_VERSION,
  panels,
});

/** Writes the project of `copy` into the practice's library: its id, or null when it cannot be used. */
export async function putBack({ meta, project }: StudioCopy): Promise<string | null> {
  if (openProject(builtinSceneLooks(), project).kept === null) return null;
  const id = newProjectId();
  return createProjectNow(id, meta, project).then(
    () => id,
    () => null,
  );
}
