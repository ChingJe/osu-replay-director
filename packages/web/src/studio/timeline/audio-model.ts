/**
 * The geometry of an audio clip as the timeline draws it, without any DOM: where a clip's volume
 * line runs (in dB, straight between its points, held beyond the first and last), how a point's
 * place on the clip maps to source time and back, how high the line is drawn for a level, and how
 * a fade shapes the waveform. Points are stored in source time (a failure sound's: ms from the
 * clip's start); the drawing works in the clip's own time (ms from its start).
 */

import { VOLUME_LIMITS } from '@ord/core/edit';
import type { AudioClip } from '@ord/core/edit';

/** The levels (dB) the clip's strip shows: the top edge and the bottom edge. */
const LINE_RANGE = Object.freeze({ top: 12, bottom: -36 });

/** A point of a volume line. */
export interface Point {
  readonly id: string;
  readonly at: number;
  readonly db: number;
}

/** How many source ms a clip plays per video ms: the play's rate for the play's own sound, the storyboard's sounds and the song at play speed. */
export function sourceRate(clip: Readonly<AudioClip>, clockRate: number): number {
  switch (clip.kind) {
    case 'gameplayAudio':
      return clip.part === 'play' ? clockRate : 1;
    case 'song':
      return clip.speed === 'play' ? clockRate : 1;
    case 'media':
      return clip.speed;
    case 'storyboardAudio':
      return clockRate;
  }
}

/** The time a point is stored in at `rel` ms from the clip's start (a failure sound has no source: its own time). */
export function pointTimeAt(clip: Readonly<AudioClip>, rel: number, clockRate: number): number {
  if (clip.kind === 'gameplayAudio' && clip.part === 'fail') return rel;
  return clip.inPoint + rel * sourceRate(clip, clockRate);
}

/**
 * The time of its file `clip` sounds at `rel` ms from its start: the song's `songOffsetMs` further
 * than its points are stored at (`planMix`).
 */
export function fileTimeAt(
  clip: Readonly<AudioClip>,
  rel: number,
  clockRate: number,
  songOffsetMs: number,
): number {
  const ofSong = clip.kind === 'song' || clip.kind === 'gameplayAudio';
  const moved = ofSong ? songOffsetMs * sourceRate(clip, clockRate) : 0;
  return pointTimeAt(clip, rel, clockRate) + moved;
}

/** The ms from the clip's start of a point stored at `at`; the inverse of {@link pointTimeAt}. */
export function relOfPoint(clip: Readonly<AudioClip>, at: number, clockRate: number): number {
  if (clip.kind === 'gameplayAudio' && clip.part === 'fail') return at;
  return (at - clip.inPoint) / sourceRate(clip, clockRate);
}

/**
 * The level of the volume line at `at` (the points' time), dB relative to the clip's gain:
 * straight between points, the first's before it and the last's after; 0 without points.
 */
export function lineDbAt(points: readonly Point[], at: number): number {
  const first = points[0];
  if (first === undefined) return 0;
  if (at <= first.at) return first.db;
  const last = points[points.length - 1]!;
  if (at >= last.at) return last.db;
  let index = 1;
  while (points[index]!.at < at) index++;
  const a = points[index - 1]!;
  const b = points[index]!;
  return a.db + ((b.db - a.db) * (at - a.at)) / (b.at - a.at);
}

/** The height of a level in the strip, 0 (top) to 1 (bottom); levels beyond the range are held at its edges. */
export function levelToFraction(db: number): number {
  const { top, bottom } = LINE_RANGE;
  return (top - Math.min(top, Math.max(bottom, db))) / (top - bottom);
}

/** The level a height of the strip (0 top, 1 bottom) stands for; the inverse of {@link levelToFraction}. */
export function fractionToLevel(fraction: number): number {
  const { top, bottom } = LINE_RANGE;
  return top - Math.min(1, Math.max(0, fraction)) * (top - bottom);
}

/**
 * A point's level for the strip height `fraction` on a clip with gain `gainDb`: the level there
 * less the gain (points are relative to it), within what a point holds, to tenths of a dB.
 */
export function pointLevelAt(fraction: number, gainDb: number): number {
  const { min, max } = VOLUME_LIMITS.gain;
  const level = Math.round((fractionToLevel(fraction) - gainDb) * 10) / 10;
  return Math.min(max, Math.max(min, level));
}

/** How loud a fade leaves the clip `rel` ms in (0–1): linear in, linear out. */
export function fadeFactor(rel: number, length: number, fadeIn: number, fadeOut: number): number {
  const up = fadeIn > 0 ? Math.min(1, Math.max(0, rel / fadeIn)) : 1;
  const down = fadeOut > 0 ? Math.min(1, Math.max(0, (length - rel) / fadeOut)) : 1;
  return up * down;
}

/** The linear gain of `db`; below the lowest level a clip holds, silence. */
export function dbToGain(db: number): number {
  return db <= VOLUME_LIMITS.gain.min ? 0 : 10 ** (db / 20);
}

/**
 * The longest a fade can be set to: what the other fade leaves of the clip (the two together do
 * not exceed its length), on the frame grid and never over by rounding (the edit refuses a sum
 * that is over by the least bit).
 */
export function fadeLimit(length: number, otherFade: number, frameMs: number): number {
  const room = length - otherFade;
  if (room <= 0) return 0;
  let ms = Math.floor(room / frameMs + 1e-9) * frameMs;
  // Over by rounding alone: a hair less, which is still on the grid to a nanosecond.
  while (ms > 0 && ms + otherFade > length) ms -= 1e-9;
  return Math.max(0, ms);
}
