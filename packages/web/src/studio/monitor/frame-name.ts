/**
 * What a frame of the plan shows, for the monitor's readout and for where the player goes when the
 * studio closes: the front-most play, card or failure effect of the frame. Pure.
 */

import { clipLayers, playOf } from '@ord/core/edit';
import type { ClipLayer, FramePlan } from '@ord/core/edit';
import type { SceneKind } from '@ord/core';
import { sceneName } from '../timeline/labels.ts';

type Shown = Extract<ClipLayer, { kind: 'play' | 'scene' | 'fail' }>;

/**
 * The front-most layer of `plan` that is a play, a card or a failure effect; null for none. A failed
 * play’s effect does not count while another play goes on.
 */
function frontMost(plan: FramePlan): Shown | null {
  const layers = clipLayers(plan.layers);
  for (let index = layers.length - 1; index >= 0; index--) {
    const layer = layers[index]!;
    if (layer.kind === 'play' || layer.kind === 'scene') return layer;
    if (layer.kind !== 'fail') continue;
    const other = layers.some((one) => one.kind === 'play' && playOf(one) !== playOf(layer));
    if (!other) return layer;
  }
  return null;
}

/** What the frame shows, in words: "Playfield", the card's name, "Failure", or black. */
export function frameName(plan: FramePlan): string {
  const layer = frontMost(plan);
  if (layer === null) return 'Black (nothing here)';
  if (layer.kind === 'scene') return sceneName(layer.scene);
  return layer.kind === 'play' ? 'Playfield' : 'Failure';
}

/** The card the frame shows in front, if it is a card. */
export function frameCard(plan: FramePlan): SceneKind | null {
  const layer = frontMost(plan);
  return layer?.kind === 'scene' ? layer.scene : null;
}

/** The beatmap time of the front-most play of the frame (where the player goes); null when it has none. */
export function playTimeOf(plan: FramePlan): number | null {
  const layers = clipLayers(plan.layers);
  for (let index = layers.length - 1; index >= 0; index--) {
    const layer = layers[index]!;
    if (layer.kind === 'play') return layer.time;
  }
  return null;
}
