/**
 * The layers of a track inside a transition's window: what each kind draws of the two clips
 * around the cut, from the window's progress `u` (0–1).
 */

import type { GameplayClip } from '../edit-timeline.ts';
import type { Layer, Placement } from '../frame-plan.ts';
import type { PlayExtent } from '../play-facts.ts';
import { playEnd } from '../play-facts.ts';
import type { Join } from '../transition.ts';
import { copyPlacement } from './placement.ts';
import {
  clampMaxWins,
  ease,
  fadeBlack,
  fraction,
  GHOST_STEP_VIDEO_MS,
  MAX_GHOST_STEP_MS,
  timeJumpDim,
} from './window-math.ts';

export type PlayLayer = Extract<Layer, { kind: 'play' }>;

/** What a window draws, and which play layer the data of a follower reads on either side of the cut. */
export interface WindowLayers {
  layers: Layer[];
  /** Before the cut (`time < cut`) and from it on. The same layer when the window draws one. */
  before: PlayLayer;
  after: PlayLayer;
}

export interface WindowInput {
  join: Join;
  left: Readonly<GameplayClip>;
  right: Readonly<GameplayClip>;
  track: number;
  clockRate: number;
  play: Readonly<PlayExtent>;
  /** The video time of the layer (a subframe's). */
  time: number;
  /** A clip's placement at `time`. */
  placementOf: (clip: Readonly<GameplayClip>) => Placement;
}

/** The beatmap time `clip` plays at video time `t`, held at the edges of the play. */
export function playTime(
  clip: Readonly<GameplayClip>,
  t: number,
  clockRate: number,
  play: Readonly<PlayExtent>,
): number {
  return clampMaxWins(clip.inPoint + (t - clip.start) * clockRate, play.start, playEnd(play));
}

function playLayer(
  clip: Readonly<GameplayClip>,
  time: number,
  input: WindowInput,
  extra: { mix?: number; ghost?: PlayLayer['ghost'] } = {},
): PlayLayer {
  return {
    kind: 'play',
    clipId: clip.id,
    session: clip.id,
    track: input.track,
    time,
    placement: input.placementOf(clip),
    mix: extra.mix ?? 1,
    ghost: extra.ghost ?? null,
  };
}

/** The layers of `input.time`, which is inside the window of `input.join` (clamped at its ends). */
export function windowLayers(input: WindowInput): WindowLayers {
  const { join, left, right, clockRate, play, time } = input;
  const half = join.duration / 2;
  const u = fraction(time - (join.cut - half), join.duration);
  // The clip drawn by a window that draws one at a time: the left before the cut, the right after.
  const current = time < join.cut ? left : right;
  switch (join.kind) {
    case 'crossfade': {
      const below = playLayer(left, playTime(left, time, clockRate, play), input);
      const above = playLayer(right, playTime(right, time, clockRate, play), input, {
        mix: ease(u),
      });
      return { layers: [below, above], before: below, after: above };
    }
    case 'fade': {
      const layer = playLayer(current, playTime(current, time, clockRate, play), input);
      const cover: Layer = {
        kind: 'cover',
        track: input.track,
        placement: copyPlacement(layer.placement),
        cover: { kind: 'black', opacity: fadeBlack(u) },
      };
      return { layers: [layer, cover], before: layer, after: layer };
    }
    case 'fastForward': {
      const from = left.outPoint - half * clockRate;
      const to = right.inPoint + half * clockRate;
      const perVideoMs = (to - from) / join.duration;
      const layer = playLayer(
        current,
        clampMaxWins(from + (to - from) * u, play.start, playEnd(play)),
        input,
        {
          ghost: {
            step: Math.min(MAX_GHOST_STEP_MS, perVideoMs * GHOST_STEP_VIDEO_MS),
            speed: join.speed ?? 1,
          },
        },
      );
      return { layers: [layer], before: layer, after: layer };
    }
    case 'timeJump': {
      // Each half freezes the picture at the window's edge on its side.
      const frozen =
        time < join.cut ? left.outPoint - half * clockRate : right.inPoint + half * clockRate;
      const layer = playLayer(current, clampMaxWins(frozen, play.start, playEnd(play)), input);
      const cover: Layer = {
        kind: 'cover',
        track: input.track,
        placement: copyPlacement(layer.placement),
        cover: {
          kind: 'timeJump',
          dim: timeJumpDim(u),
          skippedFrom: left.outPoint,
          skippedTo: right.inPoint,
          progress: u,
        },
      };
      return { layers: [layer, cover], before: layer, after: layer };
    }
    case 'cut': {
      // A cut has no window; a plan never asks for one.
      const layer = playLayer(current, playTime(current, time, clockRate, play), input);
      return { layers: [layer], before: layer, after: layer };
    }
  }
}
