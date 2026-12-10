/**
 * The gains of the audio schedule: decibels to linear gain and a clip's volume line as a gain
 * curve over video time. A gain curve is straight between its points, so a line that is straight
 * in decibels is sampled finely enough to stay within 0.02 % of it.
 */

import type { Level } from './audio-schedule.ts';
import type { MasterBus, VolumePoint } from './edit-timeline.ts';
import type { GainCurve } from './gain-curve.ts';
import { fillGains, gainAt } from './gain-curve.ts';
import { VOLUME_LIMITS } from './limits.ts';

/** The widest change in decibels that one straight piece of a sampled line covers. */
const DB_STEP = 0.25;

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

/** The gain of `level` at video time `time`: its constant times each of its curves. */
export function levelGainAt(level: Readonly<Level>, time: number): number {
  let value = level.constant;
  for (const curve of level.curves) value *= gainAt(curve, time);
  return value;
}

/**
 * Writes the gain of `level` for `count` successive frames starting at `firstFrame` (frame `i` at
 * `i * msPerFrame`) to `out`: the values `levelGainAt` gives at those times. `scratch` holds one
 * curve's gains.
 */
export function fillLevel(
  level: Readonly<Level>,
  firstFrame: number,
  msPerFrame: number,
  out: Float32Array,
  scratch: Float32Array,
  count: number,
): void {
  out.fill(level.constant, 0, count);
  for (const curve of level.curves) {
    if (curve.length === 0) continue;
    fillGains(curve, firstFrame, msPerFrame, scratch, count);
    for (let i = 0; i < count; i++) out[i]! *= scratch[i]!;
  }
}
