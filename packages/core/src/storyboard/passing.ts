/**
 * Whether a play is passing, as a storyboard's Pass and Fail layers read it. osu!lazer's
 * `DrawableStoryboard` (MIT license; see THIRD_PARTY_NOTICES.md) takes a play as passing while its
 * health is at least half, and shows a layer only in the state it is visible in: the Pass layer
 * while passing, the Fail layer while failing, every other layer always.
 */

import type { Storyboard } from './types.ts';

/** A health sample: the health from `time` (beatmap ms) until the next sample. */
interface HealthSample {
  readonly time: number;
  readonly value: number;
}

/** The health from which a play counts as passing. */
const PASSING_HEALTH = 0.5;

/** A stretch of a play while it is failing (beatmap ms; `end` excluded; null: open). */
export interface FailingSpan {
  readonly start: number | null;
  readonly end: number | null;
}

/** The stretches while the health is below half, in time order. */
export function failingSpans(
  health: readonly HealthSample[],
  initialHealth: number,
): readonly FailingSpan[] {
  const spans: FailingSpan[] = [];
  let failing = initialHealth < PASSING_HEALTH;
  let from: number | null = null;
  for (const { time, value } of health) {
    const now = value < PASSING_HEALTH;
    if (now === failing) continue;
    if (now) from = time;
    else spans.push({ start: from, end: time });
    failing = now;
  }
  if (failing) spans.push({ start: from, end: null });
  return spans;
}

/** Whether the play is passing at `time`; without spans it passes throughout. */
export function passingAt(spans: readonly FailingSpan[] | undefined, time: number): boolean {
  if (spans === undefined) return true;
  // The spans are in time order and do not overlap: the last one starting at or before `time`
  // is the only one that can hold it.
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const start = spans[middle]!.start;
    if (start === null || start <= time) low = middle + 1;
    else high = middle;
  }
  if (low === 0) return true;
  const end = spans[low - 1]!.end;
  return end !== null && time >= end;
}

/** Whether the layer named `name` is shown in the play's state. */
export function layerShown(name: string, passing: boolean): boolean {
  if (name === 'Pass') return passing;
  if (name === 'Fail') return !passing;
  return true;
}

/**
 * The failing stretches of a play the storyboard's pictures, samples and triggers depend on:
 * undefined when the Pass and Fail layers hold nothing, no object has a `Passing` or `Failing`
 * trigger, or the play never fails, so that such a play reads exactly as one taken to pass.
 * `triggered`: the storyboard has trigger groups (`StoryboardContents.triggers`); the objects are
 * looked through for those two only then.
 */
export function storyboardFailingSpans(
  storyboard: Storyboard,
  health: readonly HealthSample[],
  initialHealth: number,
  triggered = false,
): readonly FailingSpan[] | undefined {
  const switches =
    storyboard.layers.some(
      (layer) => (layer.name === 'Pass' || layer.name === 'Fail') && layer.elements.length > 0,
    ) ||
    (triggered &&
      storyboard.objects.some((object) =>
        object.triggers.some(
          (trigger) => trigger.triggerName === 'Passing' || trigger.triggerName === 'Failing',
        ),
      ));
  if (!switches) return undefined;
  const spans = failingSpans(health, initialHealth);
  return spans.length > 0 ? spans : undefined;
}
