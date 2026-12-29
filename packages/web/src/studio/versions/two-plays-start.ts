import { builtinLayoutPresetById } from '@ord/core';
import { fitTimelineToPlay, lookOfTwoPlays, verticalTwoPlays } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { withPreset } from '../../layout-presets/preset-on-project.ts';
import { verticalContext } from './vertical-start.ts';
import type { VerticalStartSource } from './vertical-start.ts';
import type { VerticalStart } from './file-host.ts';

/** The vertical version of a project of two plays: in the vertical arrangement of the look it has. */
export function twoPlaysStart(
  source: Omit<VerticalStartSource, 'listSkins'>,
  timeline: Readonly<EditTimeline>,
): VerticalStart {
  const { name, parts } = builtinLayoutPresetById(`builtin:${lookOfTwoPlays(timeline)}-vertical`)!;
  return {
    name,
    prepare: async () => {},
    make: (project) => {
      const context = source.context();
      const turned = verticalTwoPlays(project.timeline, verticalContext(context.styles));
      const notes: string[] = [];
      const made = withPreset(
        { shape: 'vertical', parts: { scenes: parts.scenes } },
        { ...project, layoutPresetId: null, timeline: turned },
        { skins: null, prefs: source.prefs(), context, warn: (note) => void notes.push(note) },
      );
      const fitted = fitTimelineToPlay(made.timeline, context.facts);
      return { project: { ...made, timeline: fitted }, notes };
    },
  };
}
