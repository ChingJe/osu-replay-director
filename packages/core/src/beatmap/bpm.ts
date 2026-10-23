/**
 * The main tempo of a beatmap: the beat length that lasts longest up to the last hit object, as
 * osu!lazer's `Beatmap.GetMostCommonBeatLength` finds it (ppy/osu, MIT licence, Copyright (c)
 * ppy Pty Ltd <contact@ppy.sh>). lazer stores `60000 / GetMostCommonBeatLength()` as a
 * beatmap's BPM, so the value here is the one osu!lazer shows and filters by. Also the range of
 * a difficulty's tempos as osu! shows it beside that.
 */

import type { TimingPoint } from './types.ts';

/** An uninherited timing point (a red line): where a beat length starts. */
export interface BeatLengthPoint {
  readonly time: number;
  /** Milliseconds per beat, as the `.osu` gives it. */
  readonly beatLength: number;
}

/** lazer's bounds of a timing point's beat length (`TimingControlPoint.BeatLengthBindable`). */
const MIN_BEAT_LENGTH = 6;
const MAX_BEAT_LENGTH = 60_000;

/**
 * The beat length (ms) that lasts longest from time 0 to `lastTime` (the end of the last hit
 * object): each red line lasts until the next one, the first from time 0 (as osu!stable forced
 * it) and the last until `lastTime`; lines after `lastTime` count for nothing. Beat lengths
 * equal to 3 decimals are one tempo; of equally long ones the first wins. `points` are the
 * uninherited timing points in any order; of points at the same time the later one in the
 * list wins, as in a `.osu` file. Null when there are none (or none with a finite length).
 */
export function mostCommonBeatLength(
  points: readonly BeatLengthPoint[],
  lastTime: number,
): number | null {
  const byTime = new Map<number, number>();
  for (const point of points) {
    if (!Number.isFinite(point.time) || !Number.isFinite(point.beatLength)) continue;
    // A later point at the same time replaces an earlier one (and keeps its place in time).
    byTime.set(point.time, Math.min(MAX_BEAT_LENGTH, Math.max(MIN_BEAT_LENGTH, point.beatLength)));
  }
  const sorted = [...byTime].sort(([a], [b]) => a - b);
  const durations = new Map<number, number>();
  sorted.forEach(([time, beatLength], i) => {
    const key = Math.round(beatLength * 1000) / 1000;
    let duration = 0;
    if (time <= lastTime) {
      const from = i === 0 ? 0 : time;
      const to = i === sorted.length - 1 ? lastTime : sorted[i + 1]![0];
      duration = to - from;
    }
    durations.set(key, (durations.get(key) ?? 0) + duration);
  });
  let best: number | null = null;
  let longest = Number.NEGATIVE_INFINITY;
  for (const [beatLength, duration] of durations) {
    if (duration > longest) {
      longest = duration;
      best = beatLength;
    }
  }
  return best;
}

/** `60000 / beatLength`, rounded to 2 decimals. */
export function bpmOfBeatLength(beatLength: number): number {
  return Math.round((60_000 / beatLength) * 100) / 100;
}

/**
 * The main BPM (see {@link mostCommonBeatLength}), rounded to 2 decimals; null without a red
 * line. This is `DifficultyInfo.bpm`.
 */
export function mainBpm(points: readonly BeatLengthPoint[], lastTime: number): number | null {
  const beatLength = mostCommonBeatLength(points, lastTime);
  return beatLength === null ? null : bpmOfBeatLength(beatLength);
}

/** A difficulty's tempos, BPM; null without a red line. */
export interface BeatmapTempo {
  /** The slowest and fastest red line up to the end of the last object (the first counts). */
  readonly min: number | null;
  readonly max: number | null;
  /** The tempo that lasts longest there ({@link mainBpm}). */
  readonly main: number | null;
}

/**
 * The tempos of a difficulty with timing points `timingPoints` whose last object ends at
 * `lastTime` (ms; with no mods, which do not move objects in time).
 */
export function beatmapTempo(timingPoints: readonly TimingPoint[], lastTime: number): BeatmapTempo {
  const red = timingPoints.filter((point) => point.uninherited && point.beatLength > 0);
  let min: number | null = null;
  let max: number | null = null;
  const first = Math.min(...red.map((point) => point.time));
  for (const point of red) {
    if (point.time > lastTime && point.time !== first) continue;
    const bpm = bpmOfBeatLength(point.beatLength);
    min = min === null ? bpm : Math.min(min, bpm);
    max = max === null ? bpm : Math.max(max, bpm);
  }
  return { min, max, main: mainBpm(red, lastTime) };
}
