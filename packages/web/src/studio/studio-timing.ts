/**
 * What the player's renderer reads of the studio's time line while the studio is closed: the clock
 * of the elements, what the video shows of each element, and where it puts the playfield, each at
 * the video time that a beatmap time is shown at.
 */

import type { LayoutRect } from '@ord/core';
import { elementOpacity } from '../geometry/layer-place.ts';
import type { VideoTiming } from '../playback/video-look.ts';
import type { ElementShown } from '../render/types.ts';
import type { PlanSource } from './plan-source.ts';
import type { StudioScenes } from './studio-scenes.ts';
import type { StudioState } from '../project/studio-state.ts';
import { videoTimeOfBeatmap } from './timeline/playhead.ts';

/** What the timing reads: the project, the frame plans and the cards' fades. */
export interface TimingSources {
  readonly state: StudioState;
  readonly plans: PlanSource;
  readonly scenes: () => StudioScenes;
}

/** The timing of the video the studio edits. */
export function studioTiming({ state, plans, scenes }: TimingSources): VideoTiming {
  return {
    // The element clock: the video time that beatmap time `time` is shown at.
    clock: (time) => videoTimeOfBeatmap(state.timeline, time),
    // What the video shows of each element then (the player's renderer draws the elements so, as
    // the monitor does); null where the time line has no play at `time` or cannot be planned.
    shown: (time): ReadonlyMap<string, ElementShown> | null => {
      const at = videoTimeOfBeatmap(state.timeline, time);
      const plan = at === null ? null : plans.at(at);
      if (plan === null) return null;
      const shown = new Map<string, ElementShown>();
      for (const layer of plan.layers) {
        if (layer.kind !== 'element') continue;
        // Of two layers of an element, the one in front is drawn.
        shown.set(layer.elementId, {
          placement: layer.placement,
          opacity: elementOpacity(layer, (card) => scenes().fade(card)),
        });
      }
      return shown;
    },
    // Where the video puts the playfield then; null where the layout's place stands.
    playfield: (time): LayoutRect | null => {
      const at = videoTimeOfBeatmap(state.timeline, time);
      return at === null ? null : plans.playfieldAt(at);
    },
  };
}
