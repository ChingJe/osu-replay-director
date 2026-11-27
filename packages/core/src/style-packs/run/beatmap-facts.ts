/**
 * What a style pack can read of the beatmap itself, as a pure function of the beatmap time: the
 * beat (`beat.index`, `beat.phase`, `beat.length`, `beat.inMeasure`, `beat.bpm`), kiai, whether
 * the time is in a break, and the beatmap's settings under the play's mods. None of it depends on
 * anything but the time, so a frame is the same however the playback reached it.
 *
 * The beat follows the beatmap's clock, so with DT the beats come faster in real time; the
 * lengths in milliseconds (`beat.length`) are real time, the beatmap's divided by the clock rate,
 * and the tempo (`beat.bpm`) is the beats per minute as heard, the beatmap's times the rate.
 */

import {
  approachPreempt,
  approachRateOfPreempt,
  overallDifficultyOfWindow,
} from '../../beatmap/difficulty.ts';
import { effectiveBreaks } from '../../objects/breaks.ts';
import type { ProcessedBeatmap } from '../../objects/types.ts';
import { lastObjectEnd, playableLength } from '../../game/playback.ts';

/** The beat at one time. */
export interface BeatAt {
  /** Whole beats since the red line in effect; null before the first red line. */
  readonly index: number | null;
  /** 0 on the beat up to (not including) 1; null before the first red line. */
  readonly phase: number | null;
  /** Beat of the measure, from 0 (the red line's meter); null before the first red line. */
  readonly inMeasure: number | null;
  /** One beat in real ms (before the first red line: the first one's). */
  readonly length: number;
  /** The tempo as heard in beats per minute: the red line's times the clock rate. */
  readonly bpm: number;
}

/** Absorbs the rounding of a time that is exactly on a beat (0.9999999999 beats is one). */
const BEAT_EPSILON = 1e-9;

export class PackBeatmap {
  readonly #beatmap: ProcessedBeatmap;
  #last: { time: number; rate: number; beat: BeatAt } | null = null;
  readonly #breaks: readonly { readonly startTime: number; readonly endTime: number }[];

  constructor(beatmap: ProcessedBeatmap) {
    this.#beatmap = beatmap;
    this.#breaks = effectiveBreaks(beatmap.breaks);
  }

  /** The breaks that count, as the key counting and the break overlay see them (beatmap ms). */
  get breaks(): readonly { readonly startTime: number; readonly endTime: number }[] {
    return this.#breaks;
  }

  /**
   * The beat at beatmap `time` at clock rate `rate`. Each red line starts its own count: the
   * index is the beats since the line in effect, so it starts again from 0 at a tempo change.
   */
  beatAt(time: number, rate: number): BeatAt {
    // A frame reads several beat values at one time: the last answer is kept.
    const last = this.#last;
    if (last !== null && last.time === time && last.rate === rate) return last.beat;
    const beat = this.#beatAt(time, rate);
    this.#last = { time, rate, beat };
    return beat;
  }

  #beatAt(time: number, rate: number): BeatAt {
    const { timing } = this.#beatmap;
    const section = timing.timingPointAt(time);
    const length = section.beatLength / rate;
    const bpm = (60_000 / section.beatLength) * rate;
    if (timing.timing.length === 0 || time < timing.timing[0]!.time) {
      return { index: null, phase: null, inMeasure: null, length, bpm };
    }
    const beats = Math.max(0, (time - section.time) / section.beatLength);
    const index = Math.floor(beats + BEAT_EPSILON);
    return {
      index,
      phase: Math.min(1 - BEAT_EPSILON, Math.max(0, beats - index)),
      inMeasure: index % section.meter,
      length,
      bpm,
    };
  }

  /** Whether the effect flag of the timing point in effect is kiai; false before the first. */
  kiaiAt(time: number): boolean {
    return this.#beatmap.timing.kiaiAt(time);
  }

  /** Whether `time` is inside a break (its start included, its end not). */
  inBreakAt(time: number): boolean {
    return this.#breaks.some((period) => time >= period.startTime && time < period.endTime);
  }

  /**
   * Circle size, approach rate, overall difficulty and HP drain under the play's mods. The
   * approach rate and overall difficulty are those the clock rate `rate` makes the play feel
   * like (the preempt and the 300 window shrink with it), as the Auto tab shows them; circle
   * size and HP drain do not depend on the speed.
   */
  settings(rate: number): { cs: number; ar: number; od: number; hp: number } {
    const { difficulty } = this.#beatmap;
    return {
      cs: difficulty.circleSize,
      ar: approachRateOfPreempt(approachPreempt(difficulty.approachRate) / rate),
      od: overallDifficultyOfWindow((80 - 6 * difficulty.overallDifficulty) / rate),
      hp: difficulty.hpDrainRate,
    };
  }

  /** The combo of a full combo. */
  get maxCombo(): number {
    return this.#beatmap.maxCombo;
  }

  /** From the first object to the end of the last, in real ms at clock rate `rate`. */
  lengthMs(rate: number): number {
    const { hitObjects } = this.#beatmap;
    const first = hitObjects[0]?.time ?? 0;
    return playableLength(first, lastObjectEnd(hitObjects)) / rate;
  }
}
