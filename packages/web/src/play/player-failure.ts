import type { LayoutRect } from '@ord/core';
import { failureClip, failureProgress, placementOf } from '@ord/core/edit';
import type { EditTimeline, FailClip } from '@ord/core/edit';
import { placementMap } from '../geometry/affine.ts';
import {
  REFERENCE_FRAME,
  boxOfPlay,
  centreOf,
  playfieldOfPlacement,
} from '../geometry/layer-place.ts';
import { failedPlay } from '../scenes/build-scene-data.ts';
import type { FailSources } from '../scenes/build-scene-data.ts';
import { createFailureEffect } from '../scenes/failure-effect.ts';
import type { FailureEffect } from '../scenes/failure-effect.ts';
import type { StageLook } from '../render/types.ts';
import type { FailPlan, FailingPlay } from './playback-controller.ts';

type SettingsFailure = Readonly<Pick<FailClip, 'style' | 'theme' | 'duration'>>;
type ShownFailure = Readonly<FailClip> | SettingsFailure;

export interface PlayerFailureInput {
  /** Where the replay failed, beatmap ms. */
  readonly time: number;
  readonly clockRate: number;
  /** Null before there is a project. */
  timeline(): Readonly<EditTimeline> | null;
  withoutProject(): SettingsFailure;
  /** Null until they are loaded. */
  sources(): FailSources | null;
  /** The boxes drawn, reference pixels (the playfield's under `playfield`). */
  boxes(): ReadonlyMap<string, LayoutRect>;
}

export class PlayerFailure implements FailPlan {
  readonly time: number;
  /** Where the clip whose effect shows puts the playfield (null: the layout's place); null while none shows. */
  place: { readonly playfield: LayoutRect | null } | null = null;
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
      effect: {
        display: effect.display,
        update: (look, progress, frame) => {
          if ('transform' in shown) this.drawPlaced(effect, shown, look, progress, frame);
          else effect.update(look, progress, frame);
        },
        destroy: () => {
          this.place = null;
          effect.destroy();
        },
      },
      progressAt: (time) => this.progressOf(shown, time),
      pictureAt: (progress) =>
        effect.gameplayTime(this.time, progress, duration, this.input.clockRate),
    };
  }

  /** Draws the effect where `clip` is then. As a play in the player, it is not turned or cropped. */
  private drawPlaced(
    effect: FailureEffect,
    clip: Readonly<FailClip>,
    look: StageLook,
    progress: number,
    frame: { width: number; height: number },
  ): void {
    const at = clip.start + progress * clip.duration;
    const placement = { ...placementOf(clip, this.input.clockRate, at), rotation: 0 };
    const boxes = this.input.boxes();
    this.place = { playfield: playfieldOfPlacement(placement, boxes) };
    effect.update(look, progress, frame, placement.opacity);
    look.play.y *= placement.scale;
    const centre = centreOf(boxOfPlay(placement.rect, boxes));
    const map = placementMap(placement, centre, frame.height / REFERENCE_FRAME.height);
    effect.display.position.set(map.tx, map.ty);
    effect.display.scale.set(placement.scale);
  }

  /** How fast the song runs at beatmap time `time` relative to its own speed: below 1 only while the classic effect slows it to a stop. */
  songSpeedAt(time: number): number {
    if (time <= this.time) return 1;
    const shown = this.shown();
    return shown?.style === 'classic' ? 1 - this.progressOf(shown, time) : 1;
  }
}
