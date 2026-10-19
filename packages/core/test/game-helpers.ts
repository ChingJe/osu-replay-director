import { parseBeatmap } from '../src/beatmap/parser.ts';
import { createGame } from '../src/game/game.ts';
import type { Game } from '../src/game/game.ts';
import type { GameEvent, GameInput, GameOptions, JudgementEvent } from '../src/game/types.ts';
import type { InputSource } from '../src/types.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { createRules } from '../src/rules/create.ts';
import { circleRadius } from '../src/rules/difficulty.ts';
import type { AppliedMod } from '../src/rules/mods.ts';
import { StableScoreProcessor } from '../src/rules/stable/score-processor.ts';
import type { RuleSet } from '../src/rules/types.ts';
import type { ProcessedBeatmap, Slider } from '../src/objects/types.ts';
import { DEFAULT_DIFFICULTY, osuFile } from '../../../test-support/osu-file.ts';

export interface MapOptions {
  /** Defaults: HP 6, CS 4, OD 8, AR 9. */
  hp?: number;
  cs?: number;
  od?: number;
  ar?: number;
  events?: string[];
  /** Default: 0, no stacking. */
  stackLeniency?: number;
  /** Default: one line, 120 BPM in 4/4 from time 0. */
  timingPoints?: string[];
  hitObjects: string[];
}

/**
 * Builds and processes a beatmap (with the beatmap-changing ones of
 * `mods`): 120 BPM, SliderMultiplier 1.4 (0.28 px/ms),
 * tick rate 1 (a tick every 140 px / 500 ms), no stacking unless set.
 *
 * With the defaults: radius 36.49 (`RADIUS`), preempt 600, hit windows of
 * 32 / 76 / 120 whole milliseconds.
 */
export function makeMap(options: MapOptions, mods: readonly AppliedMod[] = []): ProcessedBeatmap {
  const text = osuFile({
    difficulty: {
      HPDrainRate: options.hp ?? DEFAULT_DIFFICULTY.HPDrainRate,
      CircleSize: options.cs ?? DEFAULT_DIFFICULTY.CircleSize,
      OverallDifficulty: options.od ?? DEFAULT_DIFFICULTY.OverallDifficulty,
      ApproachRate: options.ar ?? DEFAULT_DIFFICULTY.ApproachRate,
    },
    ...(options.events ? { events: options.events } : {}),
    ...(options.stackLeniency !== undefined
      ? { general: { StackLeniency: options.stackLeniency } }
      : {}),
    ...(options.timingPoints ? { timingPoints: options.timingPoints } : {}),
    hitObjects: options.hitObjects,
  });
  return processBeatmap(parseBeatmap(text), { mods });
}

/** The score processor of a game that plays by stable's rules. */
export function stableScoring(game: Game): StableScoreProcessor {
  const processor = game.scoreProcessor;
  if (!(processor instanceof StableScoreProcessor)) throw new Error('not stable scoring');
  return processor;
}

/**
 * Stable's rules changed to judge everything at its own time, with sliders
 * and spinners also evaluated on an 8 ms grid, an input coming after what
 * happens at the same millisecond, and slider points and ends at their
 * exact times: for tests of the engine's mechanics that do not depend on
 * stable's frame rules.
 */
export function gridRules(mods: readonly AppliedMod[] = []): RuleSet {
  const stable = createRules({ client: 'stable', mods });
  const { ballPosition: _ball, endTime: _end, ...slider } = stable.slider;
  return {
    ...stable,
    evaluation: { kind: 'fixedGrid', interval: 8 },
    inputsBeforeEvents: false,
    timing: { scoringPoints: 'atTime', deadlines: 'atTime', maxPointsPerFrame: Infinity },
    slider: {
      ...slider,
      pointTiming: (_slider, point) => ({ time: point.time }),
      pointResult: (context) =>
        stable.slider.pointResult({ ...context, trackingSince: context.tracking ? 0 : null }),
    },
  };
}

export function makeGame(options: MapOptions, gameOptions: GameOptions = {}): Game {
  return createGame(makeMap(options), gameOptions);
}

/** Radius at the default CS 4: 36.48 x 1.00041, in single precision (see the difficulty tests). */
export const RADIUS = circleRadius(4);

/** Moves the cursor and presses and releases `source`, all at `time`. */
export function click(
  game: Game,
  time: number,
  x: number,
  y: number,
  source: InputSource = 'k1',
): GameEvent[] {
  return [
    ...game.moveCursor(time, x, y),
    ...game.press(time, source),
    ...game.release(time, source),
  ];
}

export function judgements(events: readonly GameEvent[]): JudgementEvent[] {
  return events.filter((event) => event.type === 'judgement');
}

export function ofType<T extends GameEvent['type']>(
  events: readonly GameEvent[],
  type: T,
): Extract<GameEvent, { type: T }>[] {
  return events.filter((event): event is Extract<GameEvent, { type: T }> => event.type === type);
}

export function sliderOf(game: Game, index = 0): Slider {
  const object = game.beatmap.hitObjects[index]!;
  if (object.kind !== 'slider') throw new Error(`Object ${index} is a ${object.kind}`);
  return object;
}

/** A small deterministic random number generator (mulberry32), 0 <= value < 1. */
function randomSource(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Makes a sloppy player out of a clean input sequence: some inputs are
 * dropped, presses and releases are shifted in time (mostly late), and cursor
 * positions are jittered or occasionally thrown far off. The result is sorted
 * by time.
 */
export function perturbInputs(inputs: readonly GameInput[], seed: number): GameInput[] {
  const random = randomSource(seed);
  const result: GameInput[] = [];
  for (const input of inputs) {
    const roll = random();
    if (input.type === 'move') {
      if (roll < 0.15) continue;
      const spread = roll > 0.97 ? 200 : 12;
      result.push({
        ...input,
        time: input.time + (random() < 0.2 ? random() * 20 : 0),
        x: input.x + (random() - 0.5) * spread,
        y: input.y + (random() - 0.5) * spread,
      });
    } else {
      if (roll < 0.08) continue;
      result.push({ ...input, time: input.time + (random() - 0.25) * 160 });
    }
  }
  // Array.prototype.sort is stable: equal times keep their order.
  return result.sort((a, b) => a.time - b.time);
}

/**
 * Feeds `inputs` to `game`, optionally with `advance` calls at random times
 * in between (never past the next input), then says no frame follows and
 * advances to `endTime`.
 */
export function playWithAdvances(
  game: Game,
  inputs: readonly GameInput[],
  endTime: number,
  advanceSeed: number | null,
): GameEvent[] {
  const random = advanceSeed === null ? null : randomSource(advanceSeed);
  const events: GameEvent[] = [];
  let previous = inputs[0]?.time ?? 0;
  const advances = (until: number): void => {
    if (!random || !(until > previous)) return;
    // Mostly none, sometimes one, sometimes a burst.
    const roll = random();
    const count = roll < 0.6 ? 0 : roll < 0.9 ? 1 : 1 + Math.floor(random() * 6);
    const times = Array.from({ length: count }, () => previous + random() * (until - previous));
    for (const time of times.sort((a, b) => a - b)) events.push(...game.advance(time));
  };
  for (const input of inputs) {
    advances(input.time);
    events.push(...game.applyInput(input));
    previous = Math.max(previous, input.time);
  }
  advances(endTime);
  events.push(...game.endInput());
  events.push(...game.advance(endTime));
  return events;
}
