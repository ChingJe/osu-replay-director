/**
 * The storyboard's sounds in the audio schedule: each sample of the layers a clip draws is a
 * one-shot of the storyboard's sound clip it falls in. See `audio-schedule.ts`.
 *
 * - **When**: a sample plays where the clip's beatmap time (`storyboardTime`: its in-point at its
 *   start, then the play's rate, slowed or stopped by the failure effects) reaches its time: those
 *   from the in-point (included) to the beatmap time at the clip's end (not included). One before
 *   the clip's start does not play (osu!lazer's `DrawableStoryboardSample` plays a sample only when
 *   the clock passes its time, and not when it is over 100 ms late).
 * - **How fast**: at the play's rate, the pitch moving with it (osu!lazer's rate mods add the
 *   speed change to every storyboard sample's frequency, `ModRateAdjust.ApplyToSample`), also while
 *   a classic failure slows the clock down.
 * - **How loud**: the sample's volume (0–100, linear, held within 0–1 as osu!framework's volume is)
 *   × the clip's level (track, gain, fades, volume line, master); no stems.
 * - **Where it stops**: a sample plays to its own end, but not past the end of the clip it belongs
 *   to, nor past where a freeze stops the clock: a 40 ms ramp brings it to silence there (the
 *   mixer ends a sound where its level reaches 0). None starts inside a freeze, also where a clip
 *   starts inside one. Clips of one track that touch and carry on one
 *   another's time (a split that changed nothing) are one stretch: only its end cuts a sample.
 */

import { audible, clipLevel } from './audio-context.ts';
import type { Context } from './audio-context.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import type { AudioTrack, StoryboardAudioClip } from './edit-timeline.ts';
import { failSpans, storyboardTime, storyboardTimeReached } from './fail-clock.ts';
import type { FailSpan } from './fail-clock.ts';
import { rampDown } from './gain-curve.ts';
import { partitionPoint } from '../math.ts';
import { playedSamples } from '../storyboard/parts.ts';

/** How long a sample that is cut (at the end of its clip, or by a freeze) takes to fall silent, ms. */
const STORYBOARD_CUT_MS = 40;

/** Where the sounds of a storyboard sound clip stop: its end, or that of the stretch it starts. */
interface Stretch {
  /** The beatmap time its own samples end before (that of the clip after it, when it carries on). */
  readonly until: number;
  /** Video ms: the end of the stretch of touching clips that carry one another's time on. */
  readonly end: number;
}

/**
 * The stretches of the enabled storyboard sound clips of `track`, by clip id: a clip touching the
 * one before it (within `TIME_EPSILON`) whose in-point is the beatmap time that clip reaches at
 * its end carries it on, as the halves of a split do.
 */
function stretchesOf(
  track: Readonly<AudioTrack>,
  rate: number,
  spans: readonly FailSpan[],
): Map<string, Stretch> {
  const clips = track.clips.filter(
    (clip): clip is StoryboardAudioClip => clip.kind === 'storyboardAudio' && !clip.disabled,
  );
  const result = new Map<string, Stretch>();
  let end = Number.NaN;
  // From the last clip back, so that each knows where the stretch it starts ends.
  for (let index = clips.length - 1; index >= 0; index--) {
    const clip = clips[index]!;
    const next = clips[index + 1];
    const clipStop = clipEnd(clip, rate);
    const reached = storyboardTime(clip, clipStop, rate, spans);
    const carries =
      next !== undefined &&
      Math.abs(next.start - clipStop) <= TIME_EPSILON &&
      Math.abs(next.inPoint - reached) <= TIME_EPSILON * rate;
    end = carries ? end : clipStop;
    result.set(clip.id, { until: carries ? next.inPoint : reached, end });
  }
  return result;
}

/** The stretches of every mixed track's storyboard sound clips, by clip id. */
export function collectStoryboardStretches(ctx: Context): Map<string, Stretch> {
  const result = new Map<string, Stretch>();
  const spans = failSpans(ctx.timeline);
  for (const track of ctx.timeline.audio) {
    if (!audible(ctx, track)) continue;
    for (const [id, stretch] of stretchesOf(track, ctx.timeline.clockRate, spans)) {
      result.set(id, stretch);
    }
  }
  return result;
}

export function addStoryboardSounds(
  ctx: Context,
  out: AudioSchedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<StoryboardAudioClip>,
  stretch: Stretch,
): void {
  const samples = playedSamples(ctx.facts.storyboard, ctx.facts.storyboardFailing);
  const first = partitionPoint(samples.length, (index) => samples[index]!.time < clip.inPoint);
  if (first >= samples.length || !(samples[first]!.time < stretch.until)) return;
  const rate = ctx.timeline.clockRate;
  const spans = failSpans(ctx.timeline);
  const start = clip.start;
  const stop = clipEnd(clip, rate);
  // The volume line's points are beatmap ms; before the clip they run back at the play's rate.
  const toVideo = (time: number): number =>
    time < clip.inPoint
      ? start - (clip.inPoint - time) / rate
      : storyboardTimeReached(clip, time, rate, spans);
  const plain = clipLevel(ctx, track, clip, { start, end: stop, at: start, last: stop }, toVideo, [
    rampDown(stretch.end - STORYBOARD_CUT_MS, stretch.end),
  ]);
  const freezes = spans.filter((span) => span.style === 'freeze');
  for (let index = first; index < samples.length; index++) {
    const sample = samples[index]!;
    if (!(sample.time < stretch.until)) break;
    const at = Math.min(stop, Math.max(start, toVideo(sample.time)));
    if (!(at < stop)) continue;
    // A freeze stops what still sounds where it starts; nothing starts in it, as no time passes:
    // not even the sample at the in-point of a clip that starts inside it.
    if (freezes.some((span) => span.from < at && at < span.to)) continue;
    const stops = freezes
      .filter((span) => span.from >= at && span.from < stretch.end)
      .map((span) => rampDown(span.from, span.from + STORYBOARD_CUT_MS));
    out.oneShots.push({
      track: track.id,
      at,
      duration: 0,
      offset: 0,
      sample: { storyboard: sample.path },
      rate,
      level: {
        constant: plain.constant * (Math.min(100, Math.max(0, sample.volume)) / 100),
        curves: [...plain.curves, ...stops],
      },
      ignoreBeatmapHitsounds: false,
      skinId: clip.skinId,
    });
  }
}
