// Builders for the tests of the studio's monitor: the boxes the clips of a time line are drawn
// in, the layers the frame plan puts on the picture, and a studio state that knows where
// everything is drawn.
import type { LayoutRect } from '@ord/core';
import { elementClipsOf, lookKey, framePlanAt, onePlay } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { pickTargets } from '../src/studio/monitor/monitor-pick.ts';
import type { PickTarget } from '../src/studio/monitor/monitor-pick.ts';
import type { StudioProject } from '../src/project/project.ts';
import { StudioState } from '../src/project/studio-state.ts';
import { FACTS, SKIN_LOOK, STYLE_CONTEXT } from './project-fixtures.ts';

export const T = 12_000;

/** The box every element look is drawn in unless its clip says otherwise. */
const DEFAULT_BOX: Readonly<LayoutRect> = { x: 100, y: 800, width: 300, height: 100 };

/** The drawn boxes of the playfield and of each look of `timeline`'s element clips. */
export function rectsOf(timeline: EditTimeline): Map<string, LayoutRect> {
  return new Map<string, LayoutRect>([
    ['playfield', { x: 384, y: 126, width: 1152, height: 864 }],
    ...elementClipsOf(timeline).map((clip): [string, LayoutRect] => [
      lookKey(clip),
      clip.transform.rect ?? DEFAULT_BOX,
    ]),
  ]);
}

export function targetsOf(timeline: EditTimeline, at = T): PickTarget[] {
  const rects = rectsOf(timeline);
  const plan = framePlanAt(
    {
      timeline,
      facts: onePlay(FACTS),
      frameMs: 1000 / 60,
      offline: new Map(),
      resolvedRects: rects,
    },
    at,
    at,
  );
  return pickTargets({ plan, timeline, resolvedRects: rects });
}

export function project(timeline: EditTimeline): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline,
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

/** A studio state whose edits know where everything is drawn (a group's pivot needs it). */
export function newState(project: StudioProject): StudioState {
  return new StudioState(project, () => ({
    ...STYLE_CONTEXT,
    facts: onePlay(FACTS),
    frameMs: 1000 / 60,
    mediaLengths: new Map(),
    resolvedRects: rectsOf(project.timeline),
  }));
}
