/**
 * Baking an audio group's volume into the tracks that leave the group, so that every moment
 * sounds as it did.
 *
 * A constant volume adds to the track's volume (or, when that would leave its range, to each
 * clip's gain). An animated one becomes volume points on each clip, in source time: when every
 * segment of the group's curve is straight the points are exact (dB add to dB, and a straight
 * line maps to a straight line), else the volume is sampled at every frame and simplified.
 */

import type { Animated, AudioClip, AudioGroup, AudioTrack } from '../edit-timeline.ts';
import { clipEnd, TIME_EPSILON } from '../clips.ts';
import { numberAt } from '../keyframes.ts';
import { MAX_VOLUME_POINTS, VOLUME_LIMITS } from '../limits.ts';
import { flat, framesOf } from './bake-keys.ts';
import { clipName, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { BAKE_TOLERANCE, keptSamples } from './simplify.ts';

/** A level at or under the track's lowest value is taken as silence. */
const SILENCE_DB = VOLUME_LIMITS.track.min;

/** How a clip's source time follows video time: `source = offset + (t − start) × rate`. */
function sourceOf(clip: Readonly<AudioClip>, clockRate: number): { offset: number; rate: number } {
  switch (clip.kind) {
    case 'gameplayAudio':
      return clip.part === 'play'
        ? { offset: clip.inPoint, rate: clockRate }
        : { offset: 0, rate: 1 };
    case 'song':
      return { offset: clip.inPoint, rate: clip.speed === 'play' ? clockRate : 1 };
    case 'media':
      return { offset: clip.inPoint, rate: 1 };
  }
}

/** A volume line's level at source time `at`: straight in dB between points, level outside; 0 without points. */
function lineAt(points: readonly { at: number; db: number }[], at: number): number {
  if (points.length === 0) return 0;
  if (at <= points[0]!.at) return points[0]!.db;
  const last = points[points.length - 1]!;
  if (at >= last.at) return last.db;
  let index = 1;
  while (points[index]!.at < at) index++;
  const from = points[index - 1]!;
  const to = points[index]!;
  return from.db + ((to.db - from.db) * (at - from.at)) / (to.at - from.at);
}

/** Whether the group's curve is made of straight segments (the last key's curve is not used). */
function isStraight(volume: Readonly<Animated<number>>): boolean {
  return volume.keys.slice(0, -1).every((key) => {
    const { curve } = key;
    return curve !== 'hold' && curve[0] === curve[1] && curve[2] === curve[3];
  });
}

/** A level to store in a volume point: silence below the floor; refuses what no point can hold. */
function pointLevel(
  draft: Draft,
  clip: Readonly<AudioClip>,
  group: Readonly<AudioGroup>,
  db: number,
): number {
  if (db > VOLUME_LIMITS.gain.max) {
    refuse(
      `The volume of ‘${group.name}’ pushes ‘${clipName(draft, clip)}’ out of range; lower its volume line first`,
    );
  }
  return Math.max(VOLUME_LIMITS.gain.min, db);
}

function bakeConstant(
  draft: Draft,
  track: AudioTrack,
  group: Readonly<AudioGroup>,
  db: number,
): void {
  for (const clip of track.clips) touch(draft, clip.id, 'own');
  if (db <= SILENCE_DB) {
    track.volumeDb = SILENCE_DB;
    return;
  }
  const sum = track.volumeDb + db;
  if (sum > SILENCE_DB && sum <= VOLUME_LIMITS.track.max) {
    track.volumeDb = sum;
    return;
  }
  for (const clip of track.clips) {
    const gain = clip.gainDb + db;
    if (gain > VOLUME_LIMITS.gain.max) {
      refuse(
        `The volume of ‘${group.name}’ pushes ‘${clipName(draft, clip)}’ out of range; lower its gain first`,
      );
    }
    clip.gainDb = Math.max(VOLUME_LIMITS.gain.min, gain);
  }
}

/** The points of `clip`'s new volume line over its span. */
function animatedLine(
  draft: Draft,
  clip: Readonly<AudioClip>,
  group: Readonly<AudioGroup>,
): { at: number; db: number }[] {
  const volume = flat(group.adjust.volumeDb);
  const clockRate = draft.tl.clockRate;
  const { offset, rate } = sourceOf(clip, clockRate);
  const from = clip.start;
  const to = clipEnd(clip, clockRate);
  const source = (t: number): number => offset + (t - from) * rate;
  const video = (s: number): number => from + (s - offset) / rate;
  const own = clip.volume;
  const level = (s: number, t: number): number => lineAt(own, s) + numberAt(volume, t);
  const points: { at: number; db: number }[] = [];
  if (isStraight(volume)) {
    const s0 = source(from);
    const s1 = source(to);
    const at = [s0, s1, ...own.map((p) => p.at), ...volume.keys.map((k) => source(k.at))]
      .filter((s) => s >= s0 && s <= s1)
      .sort((a, b) => a - b);
    for (const s of at) {
      if (points.length > 0 && s - points[points.length - 1]!.at <= TIME_EPSILON) continue;
      points.push({ at: s, db: pointLevel(draft, clip, group, level(s, video(s))) });
    }
  } else {
    const times = framesOf(from, to, draft.ctx.frameMs, clipName(draft, clip));
    const values = times.map((t) => [level(source(t), t)]);
    const jumps = new Array<boolean>(times.length).fill(false);
    for (const index of keptSamples(times, values, jumps, BAKE_TOLERANCE.volume)) {
      points.push({
        at: source(times[index]!),
        db: pointLevel(draft, clip, group, values[index]![0]!),
      });
    }
  }
  return points.every((p) => p.db === points[0]!.db) ? points.slice(0, 1) : points;
}

/** Bakes the volume of `group` into the audio tracks `leaving` (ids). */
export function bakeVolume(draft: Draft, group: AudioGroup, tracks: readonly AudioTrack[]): void {
  const volume = flat(group.adjust.volumeDb);
  for (const track of tracks) {
    // A silent track stays silent whatever the group does.
    if (track.volumeDb <= SILENCE_DB) continue;
    if (volume.keys.length === 0) {
      bakeConstant(draft, track, group, volume.value);
      continue;
    }
    for (const clip of track.clips) {
      touch(draft, clip.id, 'own');
      const points = animatedLine(draft, clip, group);
      if (points.length > MAX_VOLUME_POINTS) {
        refuse(
          `Too many volume points to bake ‘${clipName(draft, clip)}’; simplify the group animation first`,
        );
      }
      clip.volume = points.map((point, n) => ({ id: `p${n + 1}`, ...point }));
    }
  }
}
