/**
 * The studio timeline's horizontal axis: the intro cards, then the play (beatmap time, the whole
 * of it, so that a kept part can be trimmed back out into what is skipped), then the results,
 * all at one scale (ms per pixel), as long as each lasts. Gameplay clips, markers, element spans
 * and the playhead are placed in the play's part by beatmap time; the scene clips have parts of
 * their own before and after it.
 */

import type { Timeline } from '@ord/core';
import type { TimelineRange } from '../playback/timeline-range.ts';

/** A part of the axis, in fractions (0–1) of its width. */
export interface AxisSpan {
  readonly left: number;
  readonly width: number;
}

export class TimelineAxis {
  /** The scene clips before and after the play, by id, in ms of the axis. */
  private readonly scenes = new Map<string, { start: number; length: number }>();
  private readonly playStart: number;
  private readonly range: TimelineRange;
  /** The axis' length, ms. */
  readonly total: number;

  constructor(timeline: Pick<Timeline, 'clips'>, range: TimelineRange) {
    this.range = range;
    let at = 0;
    const play = range.end - range.start;
    let afterPlay = false;
    let playStart = 0;
    for (const clip of timeline.clips) {
      if (clip.kind === 'scene') {
        this.scenes.set(clip.id, { start: at, length: clip.durationMs });
        at += clip.durationMs;
      } else if (!afterPlay) {
        afterPlay = true;
        playStart = at;
        at += play;
      }
    }
    this.playStart = playStart;
    this.total = Math.max(1, at);
  }

  /** Where beatmap time `time` is (clamped to the play). */
  playX(time: number): number {
    const clamped = Math.min(this.range.end, Math.max(this.range.start, time));
    return (this.playStart + clamped - this.range.start) / this.total;
  }

  /** The beatmap time at `x`, clamped to the play. */
  timeAt(x: number): number {
    const ms = x * this.total - this.playStart + this.range.start;
    return Math.min(this.range.end, Math.max(this.range.start, ms));
  }

  /** Whether `x` falls in the play's part. */
  inPlay(x: number): boolean {
    const ms = x * this.total - this.playStart;
    return ms >= 0 && ms <= this.range.end - this.range.start;
  }

  /** The part of the play from `start` to `end` (beatmap ms). */
  playSpan(start: number, end: number): AxisSpan {
    const left = this.playX(start);
    return { left, width: Math.max(0, this.playX(end) - left) };
  }

  /** The part of the scene clip `id`; null when it has none. */
  sceneSpan(id: string): AxisSpan | null {
    const scene = this.scenes.get(id);
    return scene === undefined
      ? null
      : { left: scene.start / this.total, width: scene.length / this.total };
  }

  /** The axis' ms in a fraction `dx` of its width. */
  msIn(dx: number): number {
    return dx * this.total;
  }
}
