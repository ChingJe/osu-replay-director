/**
 * What the player's renderer reads of the studio's time line while the studio is closed: the clock
 * of the elements, what the video shows of each element, and where it puts the playfield, each at
 * the video time that a beatmap time is shown at.
 */

import type { LayoutRect } from '@ord/core';
import { clipLayers, drawnPlayfieldLook } from '@ord/core/edit';
import type { VideoTiming } from '../../playback/video-look.ts';
import type { ElementShown } from '../../render/types.ts';
import type { PlanSource } from '../preview/plan-source.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { skinIdAt } from '../../playback/skin-at.ts';
import { videoTimeOfBeatmap } from '../timeline/playhead.ts';

/** What the timing reads: the project and the frame plans. */
export interface TimingSources {
  readonly state: StudioState;
  readonly plans: PlanSource;
  /** The studio's playhead, video ms: where the player's playback stands when the studio opens or closes. */
  playhead(): number;
}

/** The timing of the video the studio edits. */
export function studioTiming({ state, plans, playhead }: TimingSources): VideoTiming {
  // Where the playback is in video time: a beatmap time that the video shows more than once is
  // taken in the appearance the playhead is in, then in the one the playback has been in.
  let seenPlayhead = Number.NaN;
  let clocked: number | null = null;
  const videoTimeOf = (time: number): number | null => {
    const head = playhead();
    if (head !== seenPlayhead) {
      seenPlayhead = head;
      clocked = null;
    }
    const at = videoTimeOfBeatmap(state.timeline, time, clocked ?? head);
    if (at !== null) clocked = at;
    return at;
  };
  return {
    // The element clock: the video time that beatmap time `time` is shown at.
    clock: videoTimeOf,
    // What the video shows of each element then (the player's renderer draws the elements so, as
    // the monitor does); null where the time line has no play at `time` or cannot be planned.
    shown: (time): ReadonlyMap<string, ElementShown> | null => {
      const at = videoTimeOf(time);
      const plan = at === null ? null : plans.at(at);
      if (plan === null) return null;
      const shown = new Map<string, ElementShown>();
      for (const layer of clipLayers(plan.layers)) {
        if (layer.kind !== 'element') continue;
        // Each clip by its id, back to front.
        shown.set(layer.clipId, {
          look: layer.look,
          track: layer.track,
          anchor: layer.anchor,
          placement: layer.placement,
          opacity: layer.placement.opacity,
          clock: layer.clock,
        });
      }
      return shown;
    },
    // The skin the play is drawn with then (the `{skin}` of a text): the picture's own rule, the
    // front-most play layer of the frame at that video time, as the preview and the export read it.
    skinAt: (videoTime) => {
      const plan = videoTime === null ? null : plans.at(videoTime);
      return plan === null
        ? skinIdAt(state.timeline, videoTime)
        : drawnPlayfieldLook(state.timeline, plan.layers).skinId;
    },
    // Where the video puts the playfield then; null where the layout's place stands.
    playfield: (time): LayoutRect | null => {
      const at = videoTimeOf(time);
      return at === null ? null : plans.playfieldAt(at);
    },
  };
}
