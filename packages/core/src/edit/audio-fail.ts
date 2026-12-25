/**
 * The failure sound of the audio schedule: whether a failure effect goes with it, the join from
 * the gameplay sound before it, and the entry of the sound and of the skin's failsound.
 */

import { ALONE_FADE_MS } from './audio-edges.ts';
import { audible, clipLevel, songGoesOnAt, stemsOf } from './audio-context.ts';
import type { Context, FailAudio } from './audio-context.ts';
import { constantLevel, dbGain } from './audio-levels.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import { TIME_EPSILON } from './clips.ts';
import type { AudioTrack, VideoClip } from './edit-timeline.ts';
import { rampDown, rampUp } from './gain-curve.ts';
import { linkOf } from './links.ts';
import { playEnd } from './play-facts.ts';
import { factsOf, playField, playOf } from './plays.ts';

/** The sound of a failure effect fades in and out this long at its ends, ms. */
const FAIL_EDGE_MS = 40;

function isEffectOf(candidate: Readonly<VideoClip>, clip: Readonly<FailAudio>): boolean {
  return candidate.kind === 'fail' && playOf(candidate) === playOf(clip);
}

/** Whether a failure effect goes with a failure sound: its link's, else one starting with it. */
function hasEffect(ctx: Context, clip: Readonly<FailAudio>): boolean {
  for (const id of linkOf(ctx.timeline, clip.id)?.clips ?? []) {
    const linked = ctx.places.get(id);
    if (linked?.kind === 'video' && isEffectOf(linked.clip, clip)) return true;
  }
  return ctx.timeline.video.some((track) =>
    track.clips.some(
      (candidate) =>
        isEffectOf(candidate, clip) && Math.abs(candidate.start - clip.start) <= TIME_EPSILON,
    ),
  );
}

/** Finds the failure sounds that go with an effect, for the joins with the gameplay sounds. */
export function collectFailJoins(ctx: Context): void {
  for (const track of ctx.timeline.audio) {
    if (!audible(ctx, track)) continue;
    for (const clip of track.clips) {
      if (clip.disabled || clip.kind !== 'gameplayAudio' || clip.part !== 'fail') continue;
      if (!hasEffect(ctx, clip)) continue;
      ctx.failJoins.push({
        play: playOf(clip),
        start: clip.start,
        edge: Math.min(FAIL_EDGE_MS, clip.duration / 2),
      });
    }
  }
}

export function addFail(
  ctx: Context,
  out: AudioSchedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<FailAudio>,
): void {
  const { play } = factsOf(ctx.facts, playOf(clip));
  const stems = stemsOf(clip);
  // Beside another play the song may run on through the failure, and it plays once.
  if (ctx.timeline.others !== undefined && playOf(clip) === 1 && songGoesOnAt(ctx, clip.start)) {
    stems.music = constantLevel(0);
  }
  const end = clip.start + clip.duration;
  const effect = hasEffect(ctx, clip);
  const edge = Math.min(effect ? FAIL_EDGE_MS : ALONE_FADE_MS, clip.duration / 2);
  const shape = [rampUp(clip.start, clip.start + edge), rampDown(end - edge, end)];
  const span = { start: clip.start, end, at: clip.start, last: end };
  // The volume points of a failure's sound are ms from its start.
  const toVideo = (time: number): number => clip.start + time;
  out.gameplay.push({
    clipId: clip.id,
    ...playField(playOf(clip)),
    track: track.id,
    at: clip.start,
    duration: clip.duration,
    source: { from: play.failTime ?? playEnd(play), rate: ctx.timeline.clockRate },
    kind: 'fail',
    // Beside another play the song keeps its time: it is that play's too.
    windDown:
      effect && ctx.timeline.others === undefined ? { elapsed: 0, total: clip.duration } : null,
    level: clipLevel(ctx, track, clip, span, toVideo, shape),
    stems,
    ignoreBeatmapHitsounds: clip.ignoreBeatmapHitsounds,
    skinId: clip.skinId ?? null,
  });
  // The skin's failsound is an effect; it follows the clip's own gains but not the music's shape,
  // and it plays to its own end: the clip's fade out would cut it off where the failure effect
  // ends, and the sound goes on into whatever follows.
  const plain = clipLevel(ctx, track, { ...clip, fadeOutMs: 0 }, span, toVideo, []);
  out.oneShots.push({
    ...playField(playOf(clip)),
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
