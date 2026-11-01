// Helpers of the tests of the studio's project: the facts of a play, a project loaded or made
// for it, and a studio state over it (its edits read the facts and a 60 fps frame).
import { defaultLayout } from '@ord/core';
import type { VideoLayout } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { openProject, projectOf } from '../src/studio/project.ts';
import type { ProjectStorage, SceneDefaults, StudioProject } from '../src/studio/project.ts';
import { StudioState } from '../src/studio/studio-state.ts';

/** A play from -1 s to 9 s of a 60 s song, not failed, at the normal rate. */
export const FACTS: PlayFacts = {
  play: { start: -1000, end: 9000, failTime: null, clockRate: 1 },
  previewTime: -1,
  songLength: 60_000,
};

/** The project of `key` for the play `facts`, as the studio opens it. */
export function loadProject(
  key: string,
  scenes: SceneDefaults,
  store?: ProjectStorage | null,
  facts: PlayFacts = FACTS,
): StudioProject {
  return projectOf(openProject(key, scenes, store), DEFAULT_TIMELINE_RULES, facts).project;
}

/** The time line of a new project with `layout` for `facts`. */
export function newTimeline(
  layout: VideoLayout = defaultLayout(),
  facts: PlayFacts = FACTS,
): EditTimeline {
  return buildEditTimeline({ rules: DEFAULT_TIMELINE_RULES, layout, tracks: null, facts });
}

/** A studio state over `project`, editing for `facts`. */
export function newState(project: StudioProject, facts: PlayFacts = FACTS): StudioState {
  return new StudioState(project, () => ({
    facts,
    frameMs: 1000 / 60,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  }));
}
