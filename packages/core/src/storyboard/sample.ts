/**
 * The storyboard as plain values at a time: which objects are alive and how each looks, for a
 * check against another reader of the same files, and as the one function a picture is made from.
 */

import { LivingIndex } from './living.ts';
import { createSpriteState, spriteStateAt } from './state.ts';
import type { SpriteState, Storyboard, StoryboardObject } from './types.ts';

export interface SampledObject {
  readonly object: StoryboardObject;
  readonly state: SpriteState;
}

/**
 * Makes a function that answers the objects alive at a time of `storyboard` with their state, in
 * the order they are drawn in (every layer, back to front). The answer depends on the time alone:
 * asking for 5 s after 20 s gives the same as asking for 5 s first.
 */
export function createSampler(storyboard: Storyboard): (time: number) => SampledObject[] {
  const index = new LivingIndex(storyboard.objects);
  return (time) =>
    index
      .at(time)
      .map((object) => ({ object, state: spriteStateAt(object, time, createSpriteState()) }));
}

/** The objects of `storyboard` alive at `time` with their state (see {@link createSampler}). */
export function sampleStoryboard(storyboard: Storyboard, time: number): SampledObject[] {
  return createSampler(storyboard)(time);
}
