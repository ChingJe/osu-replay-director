/**
 * How a failed replay ends in the player: with the project's failure effect clip, the one the
 * export draws, or at the fail itself when the project has none.
 */

import { failureClip, failureProgress } from '@ord/core/edit';
import type { EditTimeline, FailClip } from '@ord/core/edit';
import { createFailureEffect } from '../scenes/failure-effect.ts';
import type { FailPlan, FailingPlay } from './playback-controller.ts';

type ShownFailure = Readonly<Pick<FailClip, 'style' | 'theme' | 'duration'>>;

export interface PlayerFailureInput {
  /** Where the replay failed, beatmap ms. */
  readonly time: number;
  readonly clockRate: number;
  /** The project's time line now; null before there is one. */
  timeline(): Readonly<EditTimeline> | null;
  /** The failure effect of a playback without a project. */
  withoutProject(): ShownFailure;
}

export class PlayerFailure implements FailPlan {
  readonly time: number;
  private readonly input: PlayerFailureInput;

  constructor(input: PlayerFailureInput) {
    this.time = input.time;
    this.input = input;
  }

  private shown(): ShownFailure | null {
    const timeline = this.input.timeline();
    return timeline === null ? this.input.withoutProject() : failureClip(timeline);
  }

  private progressOf(shown: ShownFailure, time: number): number {
    return failureProgress(shown.style, time - this.time, shown.duration, this.input.clockRate);
  }

  begin(): FailingPlay | null {
    const shown = this.shown();
    if (shown === null) return null;
    const { style, theme, duration } = shown;
    const effect = createFailureEffect(style, { data: null, theme });
    return {
      effect,
      progressAt: (time) => this.progressOf(shown, time),
      pictureAt: (progress) =>
        effect.gameplayTime(this.time, progress, duration, this.input.clockRate),
    };
  }

  /** How fast the song runs at beatmap time `time` relative to its own speed: below 1 only while the classic effect slows it to a stop. */
  songSpeedAt(time: number): number {
    if (time <= this.time) return 1;
    const shown = this.shown();
    return shown?.style === 'classic' ? 1 - this.progressOf(shown, time) : 1;
  }
}
