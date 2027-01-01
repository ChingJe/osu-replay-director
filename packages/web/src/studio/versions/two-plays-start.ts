import { builtinLayoutPresetById } from '@ord/core';
import { fitTimelineToPlay, lookOfTwoPlays, verticalTwoPlays } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { verticalContext } from './vertical-start.ts';
import type { VerticalStartSource } from './vertical-start.ts';
import type { VerticalStart } from './file-host.ts';

/** The vertical version of a project of two plays: in the vertical arrangement of the look it has. */
export function twoPlaysStart(
  source: Omit<VerticalStartSource, 'listSkins'>,
  timeline: Readonly<EditTimeline>,
): VerticalStart {
  const look = `builtin:${lookOfTwoPlays(timeline)}-of-two-vertical`;
  const { name, parts } = builtinLayoutPresetById(look)!;
  return {
    name,
    prepare: async () => {},
    make: (project) => {
      const context = source.context();
      const turned = verticalTwoPlays(project.timeline, verticalContext(context.styles));
      const timeline = fitTimelineToPlay(turned, context.facts);
      const scenes = structuredClone(parts.scenes);
      return { project: { ...project, layoutPresetId: null, scenes, timeline }, notes: [] };
    },
  };
}
