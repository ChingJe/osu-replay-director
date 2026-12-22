/**
 * What the player's renderer reads of the studio's time line while the studio is closed: which
 * moment of the video a frame is, and what the frame plan of that moment draws.
 */

import type { LayoutRect } from '@ord/core';
import { clipLayers, drawnPlayfieldLook, failureClip, primaryPlayfieldLook } from '@ord/core/edit';
import type { EditTimeline, FramePlan, PlayfieldLook } from '@ord/core/edit';
import type { DrawnPlay, VideoTiming } from '../../playback/video-look.ts';
import type { ElementShown } from '../../render/types.ts';
import type { PlanSource } from '../preview/plan-source.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { momentShown } from '../timeline/playhead.ts';
import { enabledPlays } from '../timeline/regions.ts';

/** What the timing reads: the project and the frame plans. */
export interface TimingSources {
  readonly state: StudioState;
  readonly plans: PlanSource;
}

/** How `plan` draws the play and its background; of a dissolve, the clip that shows more. */
function playOfPlan(timeline: Readonly<EditTimeline>, plan: FramePlan | null): DrawnPlay {
  let look: Readonly<PlayfieldLook> | undefined;
  let background: DrawnPlay['background'] = { dim: 1, blur: 0 };
  for (const layer of plan?.layers ?? []) {
    const clip = layer.kind !== 'dissolve' ? layer : layer.amount < 0.5 ? layer.from : layer.to;
    if (clip.kind === 'play') look = clip.look;
    else if (clip.kind === 'fail') look = failureClip(timeline)?.look;
    else if (clip.kind === 'background') background = clip;
  }
  return { look: look ?? primaryPlayfieldLook(timeline), background };
}

/** The timing of the video the studio edits. */
export function studioTiming({ state, plans }: TimingSources): VideoTiming {
  return {
    clock: (time, failing = null) => momentShown(state.timeline, time, failing),
    // What the video shows of each element then (the player's renderer draws the elements so, as
    // the monitor does); null where the video never shows it or cannot be planned.
    shown: (at): ReadonlyMap<string, ElementShown> | null => {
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
    // A beatmap time the video never shows is drawn as the start of its first play.
    play: (at) => {
      const { timeline } = state;
      const moment = at ?? Math.min(...enabledPlays(timeline).map((clip) => clip.start));
      return playOfPlan(timeline, Number.isFinite(moment) ? plans.at(moment) : null);
    },
    // The skin of the `{skin}` of a text: the export's own rule.
    skinAt: (at) => {
      const plan = at === null ? null : plans.at(at);
      return drawnPlayfieldLook(state.timeline, plan?.layers ?? []).skinId;
    },
    // Where the video puts the playfield then; null where the layout's place stands.
    playfield: (at): LayoutRect | null => (at === null ? null : plans.playfieldAt(at)),
  };
}
