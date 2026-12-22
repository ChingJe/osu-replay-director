import { referenceFrameOf, referenceScale } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { failureClip, failureProgress, placementOf } from '@ord/core/edit';
import type { EditTimeline, FailClip } from '@ord/core/edit';
import { placementMap } from '../geometry/affine.ts';
import { boxOfPlay, centreOf } from '../geometry/layer-place.ts';
import { failedPlay } from '../scenes/build-scene-data.ts';
import type { FailSources } from '../scenes/build-scene-data.ts';
import { createFailureEffect } from '../scenes/failure-effect.ts';
import type { FailureEffect } from '../scenes/failure-effect.ts';
import type { PlayerTiming } from '../playback/video-look.ts';
import type { StageLook } from '../render/types.ts';
import { momentShown } from '../studio/timeline/playhead.ts';
import type { FailPlan, FailingPlay } from './playback-controller.ts';

type ShownFailure = Readonly<Pick<FailClip, 'style' | 'theme' | 'duration'>>;

export interface PlayerFailureInput {
  /** Where the replay failed, beatmap ms. */
  readonly time: number;
  readonly clockRate: number;
  /** Null before there is a project. */
  timeline(): Readonly<EditTimeline> | null;
  withoutProject(): ShownFailure;
  /** Null until they are loaded. */
  sources(): FailSources | null;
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
    return timeline === null ? this.input.withoutProject() : failureClip(timeline);
  }

  private progressOf(shown: ShownFailure, time: number): number {
    return failureProgress(shown.style, time - this.time, shown.duration, this.input.clockRate);
  }

  begin(): FailingPlay | null {
    const shown = this.shown();
    if (shown === null) return null;
    const { style, theme, duration } = shown;
    const sources = this.input.sources();
    const data = sources === null ? null : { play: { failed: failedPlay(sources) } };
    const effect = createFailureEffect(style, { data, theme });
    return {
      display: effect.display,
      progressAt: (time) => this.progressOf(shown, time),
      moveTo: (progress) => {
        this.progress = progress;
        return effect.gameplayTime(this.time, progress, duration, this.input.clockRate);
      },
      draw: (picture, frame) => this.draw(effect, picture, frame),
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
    picture: StageLook,
    frame: { width: number; height: number },
  ): void {
    const reached = this.progress ?? 0;
    const timeline = this.input.timeline();
    const moment = timeline === null ? null : momentShown(timeline, this.time, reached);
    const failing = moment === null || this.input.failing(moment);
    const progress = failing ? reached : 0;
    if (timeline === null || moment?.clip.kind !== 'fail') {
      effect.update(picture, progress, frame);
      return;
    }
    const placement = { ...placementOf(moment.clip, timeline.clockRate, moment.at), rotation: 0 };
    effect.update(picture, progress, frame, failing ? placement.opacity : 1);
    picture.play.y *= placement.scale;
    const centre = centreOf(boxOfPlay(placement.rect, this.input.boxes(), referenceFrameOf(frame)));
    const map = placementMap(placement, centre, referenceScale(frame));
    effect.display.position.set(map.tx, map.ty);
    effect.display.scale.set(placement.scale);
  }

  songSpeedAt(time: number): number {
    if (time <= this.time) return 1;
    const shown = this.shown();
    return shown?.style === 'classic' ? 1 - this.progressOf(shown, time) : 1;
  }
}
