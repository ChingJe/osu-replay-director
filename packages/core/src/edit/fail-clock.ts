/**
 * The failure effect's clock, and the storyboard's time that follows it. In the classic effect
 * the play slows to a stop (its speed falls linearly from the play's rate to 0 over the effect);
 * in the freeze it stops at once. A storyboard runs on the same clock, as the game's storyboard
 * runs on the game's clock: through a failure effect drawn on the time line it slows (or stops)
 * with the play, and after the effect it goes on at the play's rate from where it stopped.
 */

import { clampUnit } from '../math.ts';
import { clipEnd } from './clips.ts';
import type { EditTimeline, VideoClip } from './edit-timeline.ts';
import type { FailureStyle } from './play-facts.ts';

/**
 * The beatmap time of the classic effect at `progress` (0 to 1) into it, from `at`: the play's
 * rate falling linearly to 0 over `effectMs` of video, so `at + effectMs × rate × (p − p² / 2)`.
 * The picture of the play and the storyboard both take their time from it.
 */
export function slowedTime(
  at: number,
  progress: number,
  effectMs: number,
  clockRate: number,
): number {
  const p = clampUnit(progress);
  return at + effectMs * clockRate * (p - (p * p) / 2);
}

/** A failure effect drawn on the time line, as the storyboard's clock sees it. */
export interface FailSpan {
  /** Where its clock runs, video ms: the clip, less any part an earlier effect already covers. */
  readonly from: number;
  readonly to: number;
  /** The clip's own start and length, video ms, which its progress is measured by. */
  readonly start: number;
  readonly duration: number;
  readonly style: FailureStyle;
}

/**
 * The failure effects a frame can draw (enabled clips on enabled tracks), by start. Where two
 * overlap, the earlier one's clock runs until it ends and the later one's after it.
 */
export function failSpans(timeline: Readonly<Pick<EditTimeline, 'video'>>): FailSpan[] {
  const clips: Extract<VideoClip, { kind: 'fail' }>[] = [];
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind === 'fail' && !clip.disabled) clips.push(clip);
    }
  }
  clips.sort((a, b) => a.start - b.start);
  const spans: FailSpan[] = [];
  let covered = Number.NEGATIVE_INFINITY;
  for (const clip of clips) {
    const end = clipEnd(clip, 1);
    const from = Math.max(clip.start, covered);
    if (end > from) {
      spans.push({ from, to: end, start: clip.start, duration: clip.duration, style: clip.style });
    }
    covered = Math.max(covered, end);
  }
  return spans;
}

/** How far the clock moves through `span` from video time `a` to `b` (inside it, `a ≤ b`). */
function throughEffect(span: FailSpan, a: number, b: number, rate: number): number {
  if (span.style === 'freeze') return 0;
  const { start, duration } = span;
  return (
    slowedTime(0, (b - start) / duration, duration, rate) -
    slowedTime(0, (a - start) / duration, duration, rate)
  );
}

/**
 * How far the storyboard's clock moves from video time `a` to `b` (`a ≤ b`): `rate` per video ms,
 * except inside a failure effect. Exactly `(b − a) × rate` when no effect is in between.
 */
function advance(a: number, b: number, rate: number, spans: readonly FailSpan[]): number {
  let moved = 0;
  let at = a;
  for (const span of spans) {
    if (span.to <= at || span.from >= b) continue;
    const from = Math.max(at, span.from);
    const to = Math.min(b, span.to);
    if (from > at) moved += (from - at) * rate;
    moved += throughEffect(span, from, to, rate);
    at = to;
  }
  if (at === a) return (b - a) * rate;
  return moved + (b - at) * rate;
}

/**
 * The beatmap time a storyboard clip shows at video time `time`: its in-point at its start, then
 * the play's rate per video ms, slowed or stopped inside the failure effects of `spans`
 * (`failSpans`). Before the clip's start (a trim that makes it start earlier) it runs backwards
 * the same way. With no effect in between it is `inPoint + (time − start) × rate`, exactly.
 */
export function storyboardTime(
  clip: Readonly<{ start: number; inPoint: number }>,
  time: number,
  rate: number,
  spans: readonly FailSpan[],
): number {
  return time >= clip.start
    ? clip.inPoint + advance(clip.start, time, rate, spans)
    : clip.inPoint - advance(time, clip.start, rate, spans);
}
