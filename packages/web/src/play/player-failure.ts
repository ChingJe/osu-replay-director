import { referenceFrameOf, referenceScale } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { failureClip, failureProgress, placementOf, slowedTime } from '@ord/core/edit';
import type { EditTimeline, FailClip } from '@ord/core/edit';
import { placementMap } from '../geometry/affine.ts';
import { boxOfPlay, centreOf } from '../geometry/layer-place.ts';
import { createFailureEffect } from '../scenes/failure-effect.ts';
import type { FailureEffect } from '../scenes/failure-effect.ts';
import type { PlayerTiming } from '../playback/video-look.ts';
import type { LookTarget } from '../render/types.ts';
import { momentShown } from '../studio/timeline/playhead.ts';
import type { FailPlan, FailingPlay } from './playback-controller.ts';

type ShownFailure = Readonly<Pick<FailClip, 'duration'>>;

export interface PlayerFailureInput {
  /** Where the replay failed, beatmap ms. */
  readonly time: number;
  readonly clockRate: number;
  /** Null before there is a project. */
  timeline(): Readonly<EditTimeline> | null;
  withoutProject(): ShownFailure;
  /** The boxes drawn, reference pixels (the playfield's under `playfield`). */
  boxes(): ReadonlyMap<string, LayoutRect>;
  readonly failing: PlayerTiming['failing'];
}

export class PlayerFailure implements FailPlan {
  readonly time: number;
  /** How far the effect is (0 to 1); null while it does not show. */
  progress: number | null = null;
  private readonly input: PlayerFailureInput;

  constructor(input: PlayerFailureInput) {
    this.time = input.time;
    this.input = input;
  }

  private shown(): ShownFailure | null {
    const timeline = this.input.timeline();
    return timeline === null ? this.input.withoutProject() : failureClip(timeline, 1);
  }

  private progressOf(shown: ShownFailure, time: number): number {
    return failureProgress(time - this.time, shown.duration, this.input.clockRate);
  }

  begin(): FailingPlay | null {
    const shown = this.shown();
    if (shown === null) return null;
    const { duration } = shown;
    const effect = createFailureEffect();
    return {
      display: effect.display,
      progressAt: (time) => this.progressOf(shown, time),
      moveTo: (progress) => {
        this.progress = progress;
        return slowedTime(this.time, progress, duration, this.input.clockRate);
      },
      draw: (play, frame) => this.draw(effect, play, frame),
      end: () => {
        this.progress = null;
        effect.destroy();
      },
    };
  }

  /**
   * Draws the effect where its clip is then, without the clip's transitions: they lead to a clip
   * the player does not show. As a play in the player, it is not turned or cropped.
   */
  private draw(
    effect: FailureEffect,
    play: LookTarget,
    frame: { width: number; height: number },
  ): void {
    const reached = this.progress ?? 0;
    const timeline = this.input.timeline();
    const moment = timeline === null ? null : momentShown(timeline, this.time, reached);
    const rests = timeline?.others !== undefined;
    const failing = moment === null || this.input.failing(moment);
    const progress = failing ? reached : 0;
    if (timeline === null || moment?.clip.kind !== 'fail') {
      effect.update(play, progress, frame, rests);
      return;
    }
    const placement = { ...placementOf(moment.clip, timeline.clockRate, moment.at), rotation: 0 };
    effect.update(play, progress, frame, rests, failing ? placement.opacity : 1);
    play.y *= placement.scale;
    const centre = centreOf(boxOfPlay(placement.rect, this.input.boxes(), referenceFrameOf(frame)));
    const map = placementMap(placement, centre, referenceScale(frame));
    effect.display.position.set(map.tx, map.ty);
    effect.display.scale.set(placement.scale);
  }

  songSpeedAt(time: number): number {
    if (time <= this.time) return 1;
    const shown = this.shown();
    return shown === null ? 1 : 1 - this.progressOf(shown, time);
  }
}
