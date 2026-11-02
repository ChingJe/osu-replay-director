/** Starts the preview of the whole video: every clip in turn from the start, at normal speed. */

import { timelineEnd } from '@ord/core/edit';
import type { PlanPreview } from './plan-preview.ts';
import type { PlanSource } from './plan-source.ts';
import type { StudioState } from './studio-state.ts';
import type { StudioController } from './studio-config.ts';
import type { StudioPlayhead } from './studio-playhead.ts';
import type { StudioTimeline } from './timeline/timeline.ts';

export interface WholePreviewDeps {
  readonly controller: StudioController;
  readonly state: StudioState;
  readonly preview: PlanPreview;
  readonly plans: PlanSource;
  readonly playhead: StudioPlayhead;
  readonly timeline: StudioTimeline;
  /** Where the playback is now, beatmap ms: the preview returns there when it ends. */
  readonly time: number;
  readonly toast: (message: string) => void;
}

export function previewWholeVideo(deps: WholePreviewDeps): void {
  const { controller, state, preview, plans, playhead, timeline, toast } = deps;
  controller.endOverride();
  controller.setOverride({
    frame: (session) => preview.frame(session),
    end: () => {
      preview.end();
      playhead.showPicture();
    },
  });
  preview.start({
    plan: (ms) => plans.at(ms)!,
    clockRate: state.timeline.clockRate,
    durationMs: timelineEnd(state.timeline),
    speed: 1,
    from: 0,
    label: 'Previewing the whole video',
    returnTo: deps.time,
    progress: (ms) => {
      if (ms !== null) timeline.setPlayhead(ms);
    },
    finished: () => toast('Preview finished'),
  });
}
