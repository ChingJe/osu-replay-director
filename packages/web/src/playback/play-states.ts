/**
 * Keeps the renderer's per-object play state (`ObjectPlayState`) in step with
 * the engine: discrete changes come from the engine's events, the continuous
 * spinner values are copied from the engine's object state every frame.
 * No DOM, no audio.
 */

import type { GameEvent, ObjectState, ProcessedBeatmap, RulesClient } from '@ord/core';
import { missMarkKind } from '../render/anim/slider-miss-mark.ts';
import { createObjectPlayStates } from '../render/types.ts';
import type { ObjectPlayState } from '../render/types.ts';

export class PlayStates {
  /** One state per hit object, indexed like `beatmap.hitObjects`; handed to the renderer as is. */
  readonly objects: ObjectPlayState[];
  private readonly beatmap: ProcessedBeatmap;
  /** Only lazer's rules show a mark for a missed tail, tick, repeat or head. */
  private readonly showMissMarks: boolean;
  private readonly spinnerIndexes: number[] = [];
  /** Sliders being tracked right now, in the order tracking began. */
  private readonly tracked: number[] = [];

  constructor(beatmap: ProcessedBeatmap, client: RulesClient) {
    this.beatmap = beatmap;
    this.showMissMarks = client === 'lazer';
    this.objects = createObjectPlayStates(beatmap);
    beatmap.hitObjects.forEach((object, index) => {
      if (object.kind === 'spinner') this.spinnerIndexes.push(index);
    });
  }

  /** Applies one engine event. Events must be applied in the order the engine returned them. */
  apply(event: GameEvent): void {
    switch (event.type) {
      case 'judgement': {
        const state = this.objects[event.objectIndex];
        if (!state) return;
        state.result = event.result;
        state.judgedTime = event.time;
        return;
      }
      case 'sliderPoint': {
        const state = this.objects[event.objectIndex];
        const object = this.beatmap.hitObjects[event.objectIndex];
        if (!state || !object || object.kind !== 'slider') return;
        state.sliderPoints ??= object.events.map(() => null);
        state.sliderPoints[event.eventIndex] = event.hit;
        if (event.kind === 'head') {
          state.headJudgedTime = event.time;
          state.headResult = typeof event.result === 'number' ? event.result : null;
        }
        const kind = missMarkKind(event.result);
        if (this.showMissMarks && kind !== null) {
          state.sliderMisses ??= [];
          state.sliderMisses.push({
            eventIndex: event.eventIndex,
            kind,
            time: event.time,
          });
        }
        return;
      }
      case 'sliderTracking': {
        const state = this.objects[event.objectIndex];
        if (!state) return;
        state.tracking = event.tracking;
        state.trackingChangedAt = event.time;
        const position = this.tracked.indexOf(event.objectIndex);
        if (position >= 0) this.tracked.splice(position, 1);
        if (event.tracking) this.tracked.push(event.objectIndex);
        return;
      }
      case 'spinnerSpin': {
        const state = this.objects[event.objectIndex];
        if (state && event.cleared && state.spinnerClearedAt === null) {
          state.spinnerClearedAt = event.time;
        }
        if (state && event.bonus) {
          state.spinnerBonus = { time: event.time, score: event.bonusScore, max: event.bonusMax };
        }
        return;
      }
      case 'sliderEnd':
      case 'shake':
      case 'comboBreak':
      case 'failed':
      case 'markedFailed':
      case 'completed':
        return;
    }
  }

  /**
   * Copies rotation, progress and RPM of every spinner from the engine's
   * object state (`Game.objects`). Call once per frame, after the events of
   * that frame were applied.
   */
  syncSpinners(engineObjects: readonly ObjectState[]): void {
    for (const index of this.spinnerIndexes) {
      const source = engineObjects[index];
      const state = this.objects[index];
      if (!state || !source || source.kind !== 'spinner') continue;
      state.spinnerRotation = source.angle;
      state.spinnerProgress = source.progress;
      state.spinnerRpm = source.rpm;
      // A spinner that requires nothing is cleared from the start and never
      // reports it with an event.
      if (source.cleared && state.spinnerClearedAt === null) {
        state.spinnerClearedAt = this.beatmap.hitObjects[index]!.time;
      }
    }
  }

  /**
   * The slider whose slide sound should be looping: the one that began to be
   * tracked last. Null when none is tracked.
   */
  get slidingSlider(): number | null {
    return this.tracked.length === 0 ? null : this.tracked[this.tracked.length - 1]!;
  }

  /**
   * The spinner that is being spun at `time` (it is running and turning), for
   * the spin sound. Null when there is none.
   */
  spinningSpinner(engineObjects: readonly ObjectState[], time: number): number | null {
    for (const index of this.spinnerIndexes) {
      const object = this.beatmap.hitObjects[index]!;
      if (time < object.time || time >= object.endTime) continue;
      const source = engineObjects[index];
      if (source && source.kind === 'spinner' && source.rpm > 0) return index;
    }
    return null;
  }
}
