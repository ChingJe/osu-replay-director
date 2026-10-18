/**
 * What a click does: the rule set decides which circle or slider head it
 * lands on and with what result (`RuleSet.resolveClick`); this applies the
 * decision.
 */

import { distanceSquared } from '../math.ts';
import type { HitObject, ProcessedBeatmap } from '../objects/types.ts';
import type { BaseResult } from '../rules/results.ts';
import type { ClickResolution, HitWindows, RuleSet } from '../rules/types.ts';
import type { InputSource } from '../types.ts';
import type { Judge, MutableObjectState } from './judge.ts';
import type { PlayerInput } from './player.ts';
import type { SliderPlay } from './sliders.ts';
import type { GameEvent } from './types.ts';

export class Clicks {
  private readonly beatmap: ProcessedBeatmap;
  private readonly rules: RuleSet;
  private readonly hitWindows: Readonly<HitWindows>;
  private readonly states: readonly MutableObjectState[];
  private readonly sliders: SliderPlay;
  private readonly judge: Judge;
  private readonly player: PlayerInput;
  private readonly radius: number;
  /** Index of the earliest circle or slider whose circle or head may be unjudged. */
  private firstPending = 0;
  /** Index of the earliest object that may not be finished. */
  private firstUnfinished = 0;

  constructor(
    beatmap: ProcessedBeatmap,
    rules: RuleSet,
    hitWindows: Readonly<HitWindows>,
    states: readonly MutableObjectState[],
    sliders: SliderPlay,
    judge: Judge,
    player: PlayerInput,
  ) {
    this.beatmap = beatmap;
    this.rules = rules;
    this.hitWindows = hitWindows;
    this.states = states;
    this.sliders = sliders;
    this.judge = judge;
    this.player = player;
    this.radius = beatmap.difficulty.radius;
  }

  /** One click with `source`: it judges or shakes at most the objects the rule set says. */
  click(time: number, source: InputSource, events: GameEvent[]): void {
    const objects = this.beatmap.hitObjects;
    while (this.firstPending < objects.length && !this.isPending(objects[this.firstPending]!)) {
      this.firstPending++;
    }
    while (
      this.firstUnfinished < objects.length &&
      this.isFinished(objects[this.firstUnfinished]!)
    ) {
      this.firstUnfinished++;
    }

    const click = this.rules.resolveClick({
      time,
      source,
      cursor: this.player.cursor,
      objects,
      firstPending: this.firstPending,
      firstUnfinished: this.firstUnfinished,
      preempt: this.beatmap.difficulty.preempt,
      hitWindows: this.hitWindows,
      isUnderCursor: (object) => this.isUnderCursor(object),
      isPending: (object) => this.isPending(object),
      isFinished: (object) => this.isFinished(object),
    });
    if (click) this.apply(click, source, time, events);
  }

  /** Whether the circle or slider head is still unjudged; never true for a spinner. */
  private isPending(object: HitObject): boolean {
    const slider = this.sliders.runtimes[object.index];
    if (slider) return this.sliders.isHeadPending(slider);
    return object.kind === 'circle' && this.states[object.index]!.result === null;
  }

  private isFinished(object: HitObject): boolean {
    return this.states[object.index]!.result !== null;
  }

  /** The cursor is on the circle or slider head. */
  private isUnderCursor(object: HitObject): boolean {
    return distanceSquared(this.player.cursor, object.stackedPosition) <= this.radius * this.radius;
  }

  private apply(
    click: ClickResolution,
    source: InputSource,
    time: number,
    events: GameEvent[],
  ): void {
    const object = click.target;
    const slider = this.sliders.runtimes[object.index];
    if (slider) this.sliders.headClicked(slider, source, time);
    if (click.action === 'shake') {
      events.push({ type: 'shake', time, objectIndex: object.index, reason: click.reason });
      return;
    }
    for (const missed of click.missedBefore ?? []) {
      if (this.judge.ended) return;
      if (this.isPending(missed)) this.judgeTarget(missed, 0, null, time, events);
    }
    if (!this.judge.ended) this.judgeTarget(object, click.result, source, time, events);
  }

  /** Judges a circle or a slider head with a timing result. */
  private judgeTarget(
    object: HitObject,
    result: BaseResult,
    source: InputSource | null,
    time: number,
    events: GameEvent[],
  ): void {
    const slider = this.sliders.runtimes[object.index];
    if (slider) this.sliders.judgeHead(slider, result, source, time, events);
    else this.judge.judgeObject(object, result, time, events);
  }
}
