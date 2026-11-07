/**
 * The gains of the audio schedule: decibels to linear gain, a clip's volume line and an audio
 * group's volume as gain curves over video time. A gain curve is straight between its points, so
 * a line that is straight in decibels is sampled finely enough to stay within 0.02 % of it.
 */

import type { Level } from './audio-schedule.ts';
import type { Animated, AudioGroup, MasterBus, VolumePoint } from './edit-timeline.ts';
import type { GainCurve } from './gain-curve.ts';
import { numberAt } from './keyframes.ts';
import { VOLUME_LIMITS } from './limits.ts';

/** Video time step of an audio group's volume samples between its keyframes, ms. */
export const GROUP_GAIN_STEP_MS = 5;

/** The widest change in decibels that one straight piece of a sampled line covers. */
const DB_STEP = 0.25;

/** How long a held volume step takes to change, ms (a jump of the line would click). */
const HOLD_RAMP_MS = 1;

/** The linear gain of `db`: exactly 1 at 0 dB, exactly 0 at the quietest setting (-60 dB) and below. */
export function dbGain(db: number): number {
  if (db === 0) return 1;
  if (db <= VOLUME_LIMITS.track.min) return 0;
  return 10 ** (db / 20);
}

/**
 * The gain of the master bus's volume. While the master normalises, its loudness target sets the
 * final level and the volume does not apply (the stored value stays for when normalising is
 * switched off), except at its silence setting (-60 dB), which still silences the mix.
 */
export function masterGain(master: Readonly<MasterBus>): number {
  if (master.normalize && master.volumeDb > VOLUME_LIMITS.track.min) return 1;
  return dbGain(master.volumeDb);
}

/** A level of one constant, without curves. */
export function constantLevel(constant: number): Level {
  return { constant, curves: [] };
}

/** `curves` without the empty ones (which are a constant 1). */
export function levelOf(constant: number, curves: readonly GainCurve[]): Level {
  return { constant, curves: curves.filter((curve) => curve.length > 0) };
}

/** A gain over a span: all one value (no curve needed), or a curve. */
export interface SpanGain {
  constant: number;
  curve: GainCurve;
}

/** Points of `gains` as a span gain: a single value when they are all the same. */
function spanGain(points: { at: number; gain: number }[]): SpanGain {
  const first = points[0];
  if (first === undefined) return { constant: 1, curve: [] };
  if (points.every((point) => point.gain === first.gain)) {
    return { constant: first.gain, curve: [] };
  }
  return { constant: 1, curve: points };
}

/** The decibels of a line straight in dB between `line`'s points, held beyond the first and last. */
function lineDbAt(line: readonly { at: number; db: number }[], at: number): number {
  const first = line[0]!;
  if (at <= first.at) return first.db;
  const last = line[line.length - 1]!;
  if (at >= last.at) return last.db;
  let index = 1;
  while (line[index]!.at < at) index++;
  const a = line[index - 1]!;
  const b = line[index]!;
  return a.db + ((b.db - a.db) * (at - a.at)) / (b.at - a.at);
}

/**
 * A clip's volume line over `[from, to]` of video time: its points (`toVideo` turns their source
 * time into video time) are straight in dB between them and hold their first and last dB beyond.
 * No points: no gain change.
 */
export function volumeLineGain(
  points: readonly VolumePoint[],
  toVideo: (sourceTime: number) => number,
  from: number,
  to: number,
): SpanGain {
  if (points.length === 0) return { constant: 1, curve: [] };
  const line = points.map((point) => ({ at: toVideo(point.at), db: point.db }));
  const knots = [{ at: from, db: lineDbAt(line, from) }];
  for (const point of line) if (point.at > from && point.at < to) knots.push(point);
  if (to > from) knots.push({ at: to, db: lineDbAt(line, to) });
  const gains: { at: number; gain: number }[] = [];
  for (let index = 0; index < knots.length; index++) {
    const knot = knots[index]!;
    const next = knots[index + 1];
    gains.push({ at: knot.at, gain: dbGain(knot.db) });
    if (next === undefined) break;
    const pieces = Math.ceil(Math.abs(next.db - knot.db) / DB_STEP);
    for (let piece = 1; piece < pieces; piece++) {
      const u = piece / pieces;
      gains.push({
        at: knot.at + (next.at - knot.at) * u,
        gain: dbGain(knot.db + (next.db - knot.db) * u),
      });
    }
  }
  return spanGain(gains);
}

/** The times in `(from, to)` where an animated dB value needs a point: its keys and its samples. */
function groupTimes(volume: Readonly<Animated<number>>, from: number, to: number): number[] {
  const times = new Set<number>([from, to]);
  const { keys } = volume;
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index]!;
    if (key.at > from && key.at < to) times.add(key.at);
    const next = keys[index + 1];
    if (next === undefined || key.value === next.value) continue;
    if (key.curve === 'hold') {
      // The value stays until the next key and then jumps: a short ramp stands for the jump.
      const before = next.at - Math.min(HOLD_RAMP_MS, next.at - key.at);
      if (before > from && before < to) times.add(before);
      continue;
    }
    const start = Math.max(from, key.at);
    const end = Math.min(to, next.at);
    const firstStep = Math.floor(start / GROUP_GAIN_STEP_MS) + 1;
    for (let step = firstStep; step * GROUP_GAIN_STEP_MS < end; step++) {
      times.add(step * GROUP_GAIN_STEP_MS);
    }
  }
  return [...times].sort((a, b) => a - b);
}

/**
 * An audio group's volume (`adjust.volumeDb`, keyed in video time) over `[from, to]` as a gain:
 * without keys, its constant; with keys, a curve with a point at every key (exact) and one every
 * {@link GROUP_GAIN_STEP_MS} of video time between keys whose values differ, the gain straight
 * between them. All the same gain (0 dB throughout, say) is a constant, never a curve.
 */
export function groupVolumeGain(group: Readonly<AudioGroup>, from: number, to: number): SpanGain {
  const volume = group.adjust.volumeDb;
  if (volume.keys.length === 0) return { constant: dbGain(volume.value), curve: [] };
  const times = to > from ? groupTimes(volume, from, to) : [from];
  return spanGain(times.map((at) => ({ at, gain: dbGain(numberAt(volume, at)) })));
}
