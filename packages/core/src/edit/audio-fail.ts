/**
 * The failure sound of the audio schedule: the style of the failure effect it goes with, the
 * join from the gameplay sound before it, and the entry of the sound and of the skin's
 * failsound. See `audio-schedule.ts`.
 */

import { ALONE_FADE_MS } from './audio-edges.ts';
import { audible, clipLevel, stemsOf } from './audio-context.ts';
import type { Context, FailAudio } from './audio-context.ts';
import { dbGain } from './audio-levels.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import { TIME_EPSILON } from './clips.ts';
import type { AudioTrack } from './edit-timeline.ts';
import { rampDown, rampUp } from './gain-curve.ts';
import { linkOf } from './links.ts';
import { playEnd } from './play-facts.ts';

/** The classic failure effect's sound fades in and out this long at its ends, ms. */
const FAIL_EDGE_MS = 40;
/** The freeze failure's sound fades out over this long from the fail, ms. */
const FREEZE_FADE_MS = 500;

/** The style of the failure effect a failure sound goes with: its link's, else one starting with it. */
function failStyle(ctx: Context, clip: Readonly<FailAudio>): 'classic' | 'freeze' | null {
  for (const id of linkOf(ctx.timeline, clip.id)?.clips ?? []) {
    const linked = ctx.places.get(id);
    if (linked?.kind === 'video' && linked.clip.kind === 'fail') return linked.clip.style;
  }
  for (const track of ctx.timeline.video) {
    for (const candidate of track.clips) {
      if (candidate.kind === 'fail' && Math.abs(candidate.start - clip.start) <= TIME_EPSILON) {
        return candidate.style;
      }
    }
  }
  return null;
}

/** Finds the mixed failure sounds and gameplay sounds, for the joins between them. */
export function collectFailJoins(ctx: Context): void {
  const rate = ctx.timeline.clockRate;
  for (const track of ctx.timeline.audio) {
    if (!audible(ctx, track)) continue;
    for (const clip of track.clips) {
      if (clip.disabled || clip.kind !== 'gameplayAudio') continue;
      if (clip.part === 'play') {
        // A play lengthened past the replay's end is silent there: the sound ends with the replay.
        const out = Math.min(clip.outPoint, ctx.timeline.playExtent.end);
        ctx.playEnds.push(clip.start + (Math.max(clip.inPoint, out) - clip.inPoint) / rate);
        continue;
      }
      const style = failStyle(ctx, clip);
      if (style === null) continue;
      const edge = Math.min(FAIL_EDGE_MS, clip.duration / 2);
      ctx.failJoins.push({ start: clip.start, style, edge });
    }
  }
}

export function addFail(
  ctx: Context,
  out: AudioSchedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<FailAudio>,
): void {
  const { facts } = ctx;
  const end = clip.start + clip.duration;
  const style = failStyle(ctx, clip);
  const edge = Math.min(style === 'classic' ? FAIL_EDGE_MS : ALONE_FADE_MS, clip.duration / 2);
  // A freeze that follows gameplay sound carries it on: no fade in, only the 500 ms fade out.
  const followsPlay = ctx.playEnds.some((at) => Math.abs(at - clip.start) <= TIME_EPSILON);
  const shape =
    style === 'freeze'
      ? [
          ...(followsPlay ? [] : [rampUp(clip.start, clip.start + edge)]),
          rampDown(clip.start, clip.start + Math.min(FREEZE_FADE_MS, clip.duration)),
        ]
      : [rampUp(clip.start, clip.start + edge), rampDown(end - edge, end)];
  const span = { start: clip.start, end, at: clip.start, last: end };
  // The volume points of a failure's sound are ms from its start.
  const toVideo = (time: number): number => clip.start + time;
  out.gameplay.push({
    clipId: clip.id,
    track: track.id,
    at: clip.start,
    duration: clip.duration,
    source: { from: facts.play.failTime ?? playEnd(facts.play), rate: ctx.timeline.clockRate },
    kind: 'fail',
    windDown: style === 'classic' ? { elapsed: 0, total: clip.duration } : null,
    level: clipLevel(ctx, track, clip, span, toVideo, shape),
    stems: stemsOf(clip),
    ignoreBeatmapHitsounds: clip.ignoreBeatmapHitsounds,
    skinId: clip.skinId ?? null,
  });
  // The skin's failsound is an effect; it follows the clip's own gains but not the music's shape,
  // and it plays to its own end: the clip's fade out would cut it off where the failure effect
  // ends, and the sound goes on into whatever follows.
  const plain = clipLevel(ctx, track, { ...clip, fadeOutMs: 0 }, span, toVideo, []);
  out.oneShots.push({
    track: track.id,
    at: clip.start,
    duration: 0,
    offset: 0,
    sample: 'failsound',
    level: { constant: plain.constant * dbGain(clip.stems.effectsDb), curves: plain.curves },
    ignoreBeatmapHitsounds: clip.ignoreBeatmapHitsounds,
    skinId: clip.skinId ?? null,
  });
}
