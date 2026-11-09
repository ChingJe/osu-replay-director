// Builders for the tests of the studio's monitor: the boxes of a default layout, the layers the
// frame plan puts on the picture, and a studio state that knows where everything is drawn.
import type { LayoutRect, VideoLayout } from '@ord/core';
import { framePlanAt } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { pickTargets } from '../src/studio/monitor/monitor-pick.ts';
import type { PickTarget } from '../src/studio/monitor/monitor-pick.ts';
import type { StudioProject } from '../src/project/project.ts';
import { StudioState } from '../src/project/studio-state.ts';
import { elementNames } from '../src/studio/timeline/labels.ts';
import { FACTS } from './project-fixtures.ts';

export const T = 12_000;

export function rectsOf(layout: VideoLayout): Map<string, LayoutRect> {
  return new Map<string, LayoutRect>([
    ['playfield', { x: 384, y: 126, width: 1152, height: 864 }],
    ...layout.elements.map((e): [string, LayoutRect] => [
      e.id,
      e.rect ?? { x: 100, y: 800, width: 300, height: 100 },
    ]),
  ]);
}

export function targetsOf(layout: VideoLayout, timeline: EditTimeline, at = T): PickTarget[] {
  const rects = rectsOf(layout);
  const plan = framePlanAt(
    {
      timeline,
      facts: FACTS,
      preview: true,
      frameMs: 1000 / 60,
      elements: new Map(layout.elements.map((e) => [e.id, { type: e.type, asset: null }])),
      offline: new Map(),
      resolvedRects: rects,
      range: null,
    },
    at,
    at,
  );
  return pickTargets({
    plan,
    timeline,
    names: elementNames(layout),
    resolvedRects: rects,
    cardFade: () => 1,
  });
}

export function project(layout: VideoLayout, timeline: EditTimeline): StudioProject {
  return {
    layout,
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline,
    inOut: { in: null, out: null },
    loudness: null,
    layoutPresetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

/** A studio state whose edits know where everything is drawn (a group's pivot needs it). */
export function newState(project: StudioProject): StudioState {
  return new StudioState(project, () => ({
    facts: FACTS,
    frameMs: 1000 / 60,
    mediaLengths: new Map(),
    resolvedRects: rectsOf(project.layout),
  }));
}
