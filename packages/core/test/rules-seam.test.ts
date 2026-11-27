/**
 * The rule-set seam: small rule sets that differ from the default ones in
 * one respect each show that the engine leaves that respect to the rules.
 */
import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { beatmapEndTime, playFrames } from '../src/game/playback.ts';
import { playInputs } from './play-inputs.ts';
import type { Game } from '../src/game/game.ts';
import type { GameEvent, GameFrame } from '../src/game/types.ts';
import { createRules } from '../src/rules/create.ts';
import type { BaseResult } from '../src/rules/results.ts';
import type {
  RuleSet,
  SliderRules,
  SliderTracker,
  SpinnerModel,
  SpinnerSample,
  SpinnerSpin,
  TrackingSample,
} from '../src/rules/types.ts';
import type { Slider } from '../src/objects/types.ts';
import type { InputSource } from '../src/types.ts';
import { RADIUS, gridRules, judgements, makeGame, ofType } from './game-helpers.ts';
import { applied } from './mods.ts';

/** Stable's rules on a grid (see `gridRules`) with NF, so that nothing fails. */
const BASE = gridRules(applied('NF'));

function rules(overrides: Partial<RuleSet>): RuleSet {
  return { ...BASE, ...overrides };
}

function sliderRules(overrides: Partial<SliderRules>): SliderRules {
  return { ...BASE.slider, ...overrides };
}

function frame(time: number, x: number, y: number, keys: readonly InputSource[]): GameFrame {
  return { time, position: { x, y }, keys };
}

/** Points judged, as [kind, hit, time]. */
function points(events: readonly GameEvent[]): [string, boolean, number][] {
  return ofType(events, 'sliderPoint').map((event) => [event.kind, event.hit, event.time]);
}

// A slider from 1000 to 2000 along y = 100 at 0.28 px/ms: a tick at 1500,
// the tail judged at 1964. Hit windows 32 / 76 / 120, radius 36.48.
const SLIDER = { hitObjects: ['100,100,1000,2,0,L|380:100,1,280'] };
const ballX = (time: number): number => 100 + 0.28 * (time - 1000);
const SLIDER_OBJECT = makeGame(SLIDER).beatmap.hitObjects[0] as Slider;

/** Frames that click the head at 1000 and follow the ball every 10 ms up to `until`. */
function follow(until: number, keys: readonly InputSource[] = ['k1']): GameFrame[] {
  const frames: GameFrame[] = [];
  for (let time = 1000; time <= until; time += 10) frames.push(frame(time, ballX(time), 100, keys));
  return frames;
}

function play(game: Game, frames: readonly GameFrame[], until?: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (const f of frames) events.push(...game.applyFrame(f));
  if (until !== undefined) events.push(...game.advance(until));
  return events;
}

describe('inputsBeforeEvents applies to whole frames', () => {
  // Nothing is held before 1500; a frame at 1500 moves onto the ball and presses.
  const lateFrame = frame(1500, ballX(1500), 100, ['k1']);

  it('lets a frame that moves and presses at a tick’s time hit the tick', () => {
    const first = makeGame(SLIDER, { rules: rules({ inputsBeforeEvents: true }) });
    const events = play(first, [lateFrame], 1600);
    expect(points(events)).toContainEqual(['tick', true, 1500]);

    const after = makeGame(SLIDER, { rules: BASE });
    expect(points(play(after, [lateFrame], 1600))).toContainEqual(['tick', false, 1500]);
  });

  it('does so for input events at the same time too, which make one frame', () => {
    const game = makeGame(SLIDER, { rules: rules({ inputsBeforeEvents: true }) });
    const events = playInputs(game, [
      { type: 'move', time: 1500, x: ballX(1500), y: 100 },
      { type: 'press', time: 1500, source: 'k1' },
    ]);
    expect(points(events)).toContainEqual(['tick', true, 1500]);
  });
});

describe('a frame is evaluated once, after all its changes', () => {
  const byFrames = rules({ inputsBeforeEvents: true, evaluation: { kind: 'frames' } });
  // On the ball up to 1200, then 1.5 radii beside it: within the follow
  // circle once tracked, but not within the circle itself.
  const beside = (time: number, keys: readonly InputSource[]): GameFrame =>
    frame(time, ballX(time), 100 + 1.5 * RADIUS, keys);
  const frames = [
    ...follow(1200),
    ...[1210, 1220, 1230, 1240, 1250].map((time) => beside(time, ['k1'])),
    // k1 up and k2 down in one frame.
    beside(1260, ['k2']),
    ...[1300, 1400, 1490].map((time) => beside(time, ['k2'])),
  ];

  it('keeps a slider tracked when one key takes over from another in one frame', () => {
    const events = play(makeGame(SLIDER, { rules: byFrames }), frames, 1600);
    expect(ofType(events, 'sliderTracking')).toEqual([
      { type: 'sliderTracking', time: 1000, objectIndex: 0, tracking: true },
    ]);
    expect(points(events)).toContainEqual(['tick', true, 1500]);
    // The legacy per-change rules see the frame without keys first and lose it.
    const legacy = play(makeGame(SLIDER, { rules: BASE }), frames, 1600);
    expect(ofType(legacy, 'sliderTracking').at(-1)).toMatchObject({ time: 1260, tracking: false });
    expect(points(legacy)).toContainEqual(['tick', false, 1500]);
  });

  it('gives a spinner one sample per frame, held throughout a key swap', () => {
    const samples: SpinnerSample[] = [];
    const recording = rules({
      inputsBeforeEvents: true,
      evaluation: { kind: 'frames' },
      spinner: {
        rpmWindow: BASE.spinner.rpmWindow,
        createModel: (spinner, difficulty) => {
          const model = BASE.spinner.createModel(spinner, difficulty);
          return {
            get requiredSpins() {
              return model.requiredSpins;
            },
            get angle() {
              return model.angle;
            },
            get totalRotation() {
              return model.totalRotation;
            },
            get spins() {
              return model.spins;
            },
            get progress() {
              return model.progress;
            },
            get cleared() {
              return model.cleared;
            },
            start: (sample) => model.start(sample),
            update: (sample) => {
              samples.push(sample);
              return model.update(sample);
            },
            result: () => model.result(),
          };
        },
      },
    });
    const game = makeGame({ hitObjects: ['256,192,1000,12,0,2000'] }, { rules: recording });
    play(game, [
      frame(1000, 306, 192, ['k1']),
      frame(1050, 306, 192, ['k1']),
      frame(1100, 256, 242, ['k2']),
      frame(1200, 206, 192, ['k2']),
    ]);
    expect(samples.map((sample) => [sample.time, sample.held])).toEqual([
      [1050, true],
      [1100, true],
      [1200, true],
    ]);
  });
});

describe('scoring points judged at the next frame', () => {
  const evaluated = (scoringPoints: 'atTime' | 'atNextFrame', maxPointsPerFrame = 1): RuleSet =>
    rules({
      inputsBeforeEvents: true,
      evaluation: { kind: 'frames' },
      timing: { scoringPoints, deadlines: 'atTime', maxPointsPerFrame },
    });
  // Held on the ball up to 1490; at 1510 released, far away.
  const frames = [...follow(1490), frame(1510, 400, 300, [])];

  it('uses the state of the frame after the point', () => {
    const events = play(makeGame(SLIDER, { rules: evaluated('atNextFrame') }), frames, 1520);
    expect(points(events)).toEqual([
      ['head', true, 1000],
      ['tick', false, 1510],
    ]);
  });

  it('or, at its own time, the state of the frame before', () => {
    const events = play(makeGame(SLIDER, { rules: evaluated('atTime') }), frames, 1520);
    expect(points(events)).toEqual([
      ['head', true, 1000],
      ['tick', true, 1500],
    ]);
  });

  // 480 BPM: a 1000 ms slider from x = 0 at 1.12 px/ms with a tick every 125 ms.
  const FAST = {
    timingPoints: ['0,125,4,1,0,100,1,0'],
    hitObjects: ['0,100,1000,2,0,L|1120:100,1,1120'],
  };
  const fastFrames = (times: readonly number[]): GameFrame[] =>
    times.map((time) => frame(time, 1.12 * (time - 1000), 100, ['k1']));

  it('judges at most the rule set’s number of points of a slider per frame', () => {
    // Ticks at 1125, 1250 and 1375 are all due at the frame at 1400.
    const times = [1000, 1050, 1100, 1400, 1410, 1420];
    const one = play(makeGame(FAST, { rules: evaluated('atNextFrame', 1) }), fastFrames(times));
    expect(points(one).slice(1, 4)).toEqual([
      ['tick', true, 1400],
      ['tick', true, 1410],
      ['tick', true, 1420],
    ]);
    const all = play(
      makeGame(FAST, { rules: evaluated('atNextFrame', Number.POSITIVE_INFINITY) }),
      fastFrames(times),
    );
    expect(points(all).slice(1, 4)).toEqual([
      ['tick', true, 1400],
      ['tick', true, 1400],
      ['tick', true, 1400],
    ]);
  });

  it('judges what waits for a frame at its own time once no frame follows', () => {
    const game = makeGame(SLIDER, { rules: evaluated('atNextFrame') });
    play(game, follow(1490));
    expect(points(game.advance(1600))).toEqual([]);
    // Judged at once, at the time reached, from the tracking then: the held
    // cursor is still within reach.
    expect(points(game.endInput())).toEqual([['tick', true, 1600]]);
    expect(game.endInput()).toEqual([]);
  });

  it('judges what a frame held back at that frame’s time once no frame follows', () => {
    // Ticks at 1125, 1250 and 1375 are due at the last frame, at 1400: it
    // judges one, and the end of the input the other two, still at 1400.
    const game = makeGame(FAST, { rules: evaluated('atNextFrame', 1) });
    const frames = play(game, fastFrames([1000, 1050, 1100, 1400]));
    expect(points(frames).slice(1)).toEqual([['tick', true, 1400]]);
    expect(points(game.endInput())).toEqual([
      ['tick', true, 1400],
      ['tick', true, 1400],
    ]);
    // The rest at its own time.
    expect(points(game.advance(1500)).map(([kind, , time]) => [kind, time])).toEqual([
      ['tick', 1500],
    ]);
  });

  it('judges up to the time given to endInput', () => {
    const game = makeGame(SLIDER, { rules: evaluated('atNextFrame') });
    play(game, follow(1490));
    expect(points(game.endInput(1600))).toEqual([['tick', true, 1500]]);
    expect(game.time).toBe(1600);
  });

  it('can make deadlines wait for a frame too', () => {
    const circle = { hitObjects: ['100,100,1000,1,0'] };
    const deadlines = rules({
      inputsBeforeEvents: true,
      timing: { scoringPoints: 'atTime', deadlines: 'atNextFrame', maxPointsPerFrame: 1 },
    });
    const game = makeGame(circle, { rules: deadlines });
    expect(judgements(game.advance(1300))).toEqual([]);
    const events = game.applyFrame(frame(1300, 0, 0, []));
    expect(judgements(events)).toMatchObject([{ time: 1300, result: 0 }]);
  });

  it('is refused unless frames come before what happens at the same time', () => {
    for (const timing of [
      { scoringPoints: 'atNextFrame', deadlines: 'atTime', maxPointsPerFrame: 1 },
      { scoringPoints: 'atTime', deadlines: 'atNextFrame', maxPointsPerFrame: 1 },
    ] as const) {
      expect(() => makeGame(SLIDER, { rules: rules({ timing }) })).toThrow(RangeError);
      expect(() =>
        makeGame(SLIDER, { rules: rules({ timing, inputsBeforeEvents: true }) }),
      ).not.toThrow();
    }
  });
});

describe('slider rules', () => {
  /** Tracks only while the key that clicked the head is held. */
  function ownedTracker(): SliderTracker {
    let owner: InputSource | null = null;
    return {
      headClicked: (source) => {
        owner ??= source;
      },
      isTracking: (sample: TrackingSample) => {
        if (owner === null || !sample.keys.includes(owner)) return false;
        const reach = sample.radius * (sample.tracking ? 2.4 : 1);
        const dx = sample.cursor.x - sample.ball.x;
        const dy = sample.cursor.y - sample.ball.y;
        return dx * dx + dy * dy <= reach * reach;
      },
    };
  }

  it('leave tracking, key ownership included, to the tracker', () => {
    // Click the head with k1, add k2 at 1200, let go of k1 at 1300.
    const frames = follow(1490).map((f) => ({
      ...f,
      keys: f.time < 1200 ? ['k1'] : f.time < 1300 ? ['k1', 'k2'] : ['k2'],
    }));
    const owned = makeGame(SLIDER, {
      rules: rules({ slider: sliderRules({ createTracker: ownedTracker }) }),
    });
    expect(points(play(owned, frames, 1600))).toContainEqual(['tick', false, 1500]);
    const anyKey = makeGame(SLIDER, { rules: BASE });
    expect(points(play(anyKey, frames, 1600))).toContainEqual(['tick', true, 1500]);
  });

  it('can judge a point early within a window (lazer’s tail)', () => {
    const slider = makeGame(SLIDER).beatmap.hitObjects[0]!;
    // The tail at the slider's end, hit by any tracked evaluation from 36 ms before.
    const tail = sliderRules({
      pointTiming: (_slider, point) =>
        point.kind === 'tail'
          ? { time: slider.endTime, earlyFrom: slider.endTime - 36 }
          : { time: point.time },
    });
    // Let go at 1970, before the end.
    const frames = [...follow(1960), frame(1970, ballX(1970), 100, [])];
    const early = makeGame(SLIDER, { rules: rules({ slider: tail }) });
    // The first evaluation from 1964 on is the grid's, at 1968.
    expect(points(play(early, frames, 2100)).at(-1)).toEqual(['tail', true, 1968]);

    const late = sliderRules({
      pointTiming: (_slider, point) => ({
        time: point.kind === 'tail' ? slider.endTime : point.time,
      }),
    });
    const onlyAtEnd = makeGame(SLIDER, { rules: rules({ slider: late }) });
    expect(points(play(onlyAtEnd, frames, 2100)).at(-1)).toEqual(['tail', false, 2000]);
  });

  it('judges a point early from the very start of its window', () => {
    const slider = makeGame(SLIDER).beatmap.hitObjects[0]!;
    const tail = rules({
      inputsBeforeEvents: true,
      evaluation: { kind: 'frames' },
      slider: sliderRules({
        pointTiming: (_slider, point) =>
          point.kind === 'tail'
            ? { time: slider.endTime, earlyFrom: slider.endTime - 36 }
            : { time: point.time },
      }),
    });
    // A frame exactly at 1964, then the key goes up.
    const frames = [...follow(1960), frame(1964, ballX(1964), 100, ['k1']), frame(1970, 0, 0, [])];
    const events = play(makeGame(SLIDER, { rules: tail }), frames, 2100);
    expect(points(events).at(-1)).toEqual(['tail', true, 1964]);
  });

  it('do not judge a point early before the head when it waits for the head', () => {
    // A 100 ms slider (no tick): its tail is hit by any tracked evaluation
    // from 1064 on, but not before the head; the head can be hit up to 1200.
    const SHORT = { hitObjects: ['100,100,1000,2,0,L|128:100,1,28'] };
    const waiting = rules({
      inputsBeforeEvents: true,
      evaluation: { kind: 'frames' },
      hitWindows: () => ({ hit300: 20, hit100: 60, hit50: 200, missAfter: 200 }),
      slider: sliderRules({
        pointTiming: (_slider, point) =>
          point.kind === 'tail'
            ? { time: 1100, earlyFrom: 1064, afterHead: true }
            : { time: point.time },
      }),
    });
    // k1 goes down away from the head, then follows the ball; k2 clicks the head at 1095.
    const frames = [frame(950, 400, 300, ['k1'])];
    for (let time = 1000; time <= 1090; time += 10)
      frames.push(frame(time, ballX(time), 100, ['k1']));
    frames.push(frame(1095, ballX(1095), 100, ['k1', 'k2']));
    const events = play(makeGame(SHORT, { rules: waiting }), frames);
    expect(points(events)).toEqual([
      ['head', true, 1095],
      ['tail', true, 1095],
    ]);
  });

  it('judge the points that waited for the head normally where the rules say null', () => {
    const FAST = {
      timingPoints: ['0,125,4,1,0,100,1,0'],
      hitObjects: ['0,100,1000,2,0,L|1120:100,1,1120'],
    };
    const late = (results: 'none' | 'someNull'): RuleSet =>
      rules({
        hitWindows: () => ({ hit300: 20, hit100: 60, hit50: 300, missAfter: 300 }),
        slider: sliderRules({
          pointTiming: (_slider, point) => ({ time: point.time, afterHead: true }),
          passedPointsResults: (context) =>
            results === 'none'
              ? null
              : { results: context.points.map((_point, i) => (i === 0 ? 'largeTickHit' : null)) },
        }),
      });
    // The head is clicked late, at 1260, after the ticks at 1125 and 1250,
    // far from the ball: judged normally, those ticks are missed.
    const frames = [frame(1260, 0, 100, ['k1'])];
    const someNull = play(makeGame(FAST, { rules: late('someNull') }), frames, 1270);
    expect(points(someNull)).toEqual([
      ['head', true, 1260],
      ['tick', true, 1260],
      ['tick', false, 1260],
    ]);
    const none = play(makeGame(FAST, { rules: late('none') }), frames, 1270);
    expect(points(none).slice(1)).toEqual([
      ['tick', false, 1260],
      ['tick', false, 1260],
    ]);
  });

  it('tell trackers which frame a sample belongs to', () => {
    const seen: [number, number][] = [];
    const recording = rules({
      slider: sliderRules({
        createTracker: () => ({
          isTracking: (sample) => {
            seen.push([sample.time, sample.frame]);
            return BASE.slider.createTracker(SLIDER_OBJECT).isTracking(sample);
          },
        }),
      }),
    });
    const game = makeGame(SLIDER, { rules: recording });
    play(game, [frame(1000, 100, 100, ['k1']), frame(1000, 100, 100, ['k1', 'k2'])], 1020);
    // The start, two frames at 1000 (each evaluated after its move and after
    // its press, by these legacy per-change rules), then the grid.
    expect(seen).toEqual([
      [1000, 0],
      [1000, 1],
      [1000, 1],
      [1000, 2],
      [1000, 2],
      [1008, 2],
      [1016, 2],
    ]);
  });

  it('can make points wait for the head and judge them with it', () => {
    const FAST = {
      timingPoints: ['0,125,4,1,0,100,1,0'],
      hitObjects: ['0,100,1000,2,0,L|1120:100,1,1120'],
    };
    const passed: string[] = [];
    const afterHead = rules({
      hitWindows: () => ({ hit300: 20, hit100: 60, hit50: 200, missAfter: 200 }),
      slider: sliderRules({
        pointTiming: (_slider, point) => ({ time: point.time, afterHead: true }),
        passedPointsResults: (context) => {
          passed.push(...context.points.map((point) => `${point.kind}@${point.time}`));
          return { results: context.points.map(() => 'largeTickHit') };
        },
      }),
    });
    // The head is clicked late, at 1180, after the tick at 1125.
    const frames = [frame(1180, 0, 100, ['k1'])];
    const events = play(makeGame(FAST, { rules: afterHead }), frames, 1190);
    expect(points(events)).toEqual([
      ['head', true, 1180],
      ['tick', true, 1180],
    ]);
    expect(passed).toEqual(['tick@1125']);
  });

  it('give results the statistics count under their own name', () => {
    // lazer-like: the head keeps its timing result, the slider itself is ignored.
    const lazerish = rules({
      slider: sliderRules({
        headResult: (result) => result,
        result: () => 'ignoreHit',
      }),
    });
    const game = makeGame(SLIDER, { rules: lazerish });
    const events = playInputs(game, generateAutoInputs(game.beatmap));
    expect(ofType(events, 'sliderPoint')[0]).toMatchObject({ kind: 'head', result: 300 });
    expect(judgements(events)).toMatchObject([{ objectKind: 'slider', result: 'ignoreHit' }]);
    expect(game.statistics).toEqual({ 300: 1, largeTickHit: 1, sliderTailHit: 1, ignoreHit: 1 });
    expect(game.counts).toEqual({ count300: 1, count100: 0, count50: 0, countMiss: 0 });

    const stable = makeGame(SLIDER);
    playInputs(stable, generateAutoInputs(stable.beatmap));
    expect(stable.statistics).toEqual({ 300: 1, largeTickHit: 2, sliderTailHit: 1 });
    expect(stable.snapshot()).toMatchObject({ statistics: stable.statistics, count300: 1 });
  });
});

describe('spinner models', () => {
  /** One "spin" per 100 ms held, no cap; two are needed. */
  class CountingModel implements SpinnerModel {
    readonly requiredSpins = 2;
    angle = 0;
    totalRotation = 0;
    spins = 0;
    progress = 0;
    cleared = false;
    readonly samples: SpinnerSample[] = [];
    private heldSince: number | null = null;
    private readonly end: number;
    constructor(end: number) {
      this.end = end;
    }
    start(sample: SpinnerSample): SpinnerSpin[] {
      this.samples.push(sample);
      this.heldSince = sample.held ? sample.time : null;
      return [];
    }
    update(sample: SpinnerSample): SpinnerSpin[] {
      this.samples.push(sample);
      if (sample.time > this.end) throw new Error('updated past the end');
      const result: SpinnerSpin[] = [];
      while (this.heldSince !== null && sample.time - this.heldSince >= 100) {
        this.heldSince += 100;
        this.spins++;
        this.angle = this.totalRotation = this.spins;
        this.progress = Math.min(1, this.spins / 2);
        this.cleared = this.spins >= 2;
        result.push({
          spins: this.spins,
          cleared: this.spins === 2,
          bonus: this.spins > 2,
          result: this.spins > 2 ? 'largeBonus' : 'smallBonus',
          bonusScore: this.spins > 2 ? (this.spins - 2) * 50 : 0,
          bonusMax: false,
        });
      }
      if (sample.held !== (this.heldSince !== null)) {
        this.heldSince = sample.held ? sample.time : null;
      }
      return result;
    }
    result(): BaseResult {
      return this.spins >= 2 ? 300 : 0;
    }
  }

  function counting(overrides: Partial<RuleSet> = {}): { rules: RuleSet; models: CountingModel[] } {
    const models: CountingModel[] = [];
    const made = rules({
      evaluation: { kind: 'frames' },
      spinner: {
        rpmWindow: 600,
        createModel: (spinner) => {
          const model = new CountingModel(spinner.endTime);
          models.push(model);
          return model;
        },
      },
      ...overrides,
    });
    return { rules: made, models };
  }

  it('turn, count and judge spinners', () => {
    const { rules: countingRules, models } = counting();
    const game = makeGame({ hitObjects: ['256,192,1000,12,0,1450'] }, { rules: countingRules });
    const frames = [1000, 1250, 1600].map((time) => frame(time, 256, 100, ['k1']));
    const events = playFrames(game, frames);
    expect(
      ofType(events, 'spinnerSpin').map((spin) => [spin.spins, spin.time, spin.bonus]),
    ).toEqual([
      [1, 1250, false],
      [2, 1250, false],
      [3, 1450, true],
      [4, 1450, true],
    ]);
    expect(judgements(events)).toMatchObject([{ objectKind: 'spinner', result: 300, time: 1450 }]);
    expect(game.objects[0]).toMatchObject({ spins: 4, cleared: true, progress: 1 });
    expect(game.statistics).toMatchObject({ smallBonus: 2, largeBonus: 2, 300: 1 });
    expect(models[0]!.samples.map((sample) => [sample.time, sample.held])).toEqual([
      [1000, false],
      [1000, true],
      [1250, true],
      [1450, true],
    ]);
  });

  it('are not updated by a frame after their end, and turn up to the end only', () => {
    const { rules: countingRules, models } = counting({
      inputsBeforeEvents: true,
      timing: { scoringPoints: 'atTime', deadlines: 'atNextFrame', maxPointsPerFrame: 1 },
    });
    const game = makeGame({ hitObjects: ['256,192,1000,12,0,1450'] }, { rules: countingRules });
    // The last frame is after the end, somewhere else, without keys.
    const events = playFrames(game, [
      frame(1000, 256, 100, ['k1']),
      frame(1250, 256, 100, ['k1']),
      frame(1600, 0, 0, []),
    ]);
    expect(models[0]!.samples.map((sample) => [sample.time, sample.held, sample.cursor])).toEqual([
      // The start comes after the frame at its time.
      [1000, true, { x: 256, y: 100 }],
      [1250, true, { x: 256, y: 100 }],
      // The end's update: at the end time, with what the spinner saw last.
      [1450, true, { x: 256, y: 100 }],
    ]);
    expect(ofType(events, 'spinnerSpin').map((spin) => [spin.spins, spin.time])).toEqual([
      [1, 1250],
      [2, 1250],
      [3, 1450],
      [4, 1450],
    ]);
    expect(judgements(events)).toMatchObject([{ objectKind: 'spinner', result: 300, time: 1600 }]);
  });
});

describe('click rules', () => {
  it('leave whether the cursor is on an object to the rule set', () => {
    const CIRCLE = { hitObjects: ['100,100,1000,1,0'] };
    // A rule set whose circles take clicks up to twice their radius away.
    const generous = rules({
      resolveClick: (context) => {
        const target = context.objects[0]!;
        const { x, y } = target.stackedPosition;
        const distance = Math.hypot(context.cursor.x - x, context.cursor.y - y);
        if (!context.isPending(target) || distance > 2 * context.radius) return null;
        return { target, action: 'hit', result: 300 };
      },
    });
    const at = frame(1000, 100 + 1.5 * RADIUS, 100, ['k1']);
    expect(judgements(makeGame(CIRCLE, { rules: generous }).applyFrame(at))).toMatchObject([
      { result: 300 },
    ]);
    expect(judgements(makeGame(CIRCLE, { rules: BASE }).applyFrame(at))).toEqual([]);
  });

  it('judge the objects a click skips over as missed before it (missedBefore)', () => {
    const TWO = { hitObjects: ['100,100,1000,1,0', '300,100,1050,1,0'] };
    const skipping = rules({
      resolveClick: (context) => {
        const second = context.objects[1]!;
        const { x, y } = second.stackedPosition;
        if (Math.hypot(context.cursor.x - x, context.cursor.y - y) > context.radius) return null;
        const missedBefore = context.objects.slice(0, 1).filter((o) => context.isPending(o));
        return { target: second, action: 'hit', result: 300, missedBefore };
      },
    });
    const game = makeGame(TWO, { rules: skipping });
    const events = game.applyFrame(frame(1050, 300, 100, ['k1']));
    expect(
      judgements(events).map((event) => [event.objectIndex, event.result, event.time]),
    ).toEqual([
      [0, 0, 1050],
      [1, 300, 1050],
    ]);
  });

  it('see the click source, spinners and unfinished objects', () => {
    const contexts: { source: InputSource; first: number; unfinished: number; kinds: string[] }[] =
      [];
    const watching = rules({
      resolveClick: (context) => {
        contexts.push({
          source: context.source,
          first: context.firstPending,
          unfinished: context.firstUnfinished,
          kinds: context.objects
            .filter((object) => !context.isFinished(object))
            .map((object) => object.kind),
        });
        return BASE.resolveClick(context);
      },
    });
    const map = {
      hitObjects: [
        '100,100,1000,2,0,L|380:100,1,280',
        '256,192,1100,12,0,1400',
        '300,300,1200,1,0',
      ],
    };
    const game = makeGame(map, { rules: watching });
    game.applyFrame(frame(1000, 100, 100, ['k1']));
    game.applyFrame(frame(1210, 300, 300, ['k1', 'k2']));
    expect(contexts).toEqual([
      { source: 'k1', first: 0, unfinished: 0, kinds: ['slider', 'spinner', 'circle'] },
      { source: 'k2', first: 2, unfinished: 0, kinds: ['slider', 'spinner', 'circle'] },
    ]);
  });
});

describe('createRules', () => {
  it('makes stable’s rules for the mods, normalised', () => {
    const made = createRules({ client: 'stable', mods: [{ acronym: 'dt' }, { acronym: 'hd' }] });
    expect(made.client).toBe('stable');
    expect(made.mods).toEqual(applied('HD', 'DT'));
    expect(makeGame(SLIDER, { rules: made }).clockRate).toBe(1.5);
  });

  it('give the time by which everything is judged', () => {
    const map = makeGame(SLIDER).beatmap;
    // Stable's rules: the end, plus the 50 window of OD 8 (120 ms) and a half.
    expect(beatmapEndTime(map, createRules({ client: 'stable' }))).toBe(2000 + 121);
    const wide = rules({
      hitWindows: () => ({ hit300: 20, hit100: 60, hit50: 200, missAfter: 200 }),
    });
    expect(beatmapEndTime(map, wide)).toBe(2000 + 200);
    // A rule set that judges the tail after the end.
    const lateTail = rules({
      slider: sliderRules({
        pointTiming: (slider, point) => ({
          time: point.kind === 'tail' ? slider.endTime + 50 : point.time,
        }),
      }),
    });
    expect(beatmapEndTime(map, lateTail)).toBe(2050 + 121);
  });

  it('takes the replay version: before build 2019-05-06 deadlines are judged between frames', () => {
    const older = createRules({ client: 'stable', replayVersion: 20190505 });
    expect(older.client).toBe('stable');
    const newer = createRules({ client: 'stable', replayVersion: 20190506 });
    expect(newer.timing).toEqual(createRules({ client: 'stable' }).timing);
    expect(older.timing).toEqual({ ...newer.timing, deadlines: 'atTime' });
  });

  it('judges stable at frames only, a frame before what is due at its time', () => {
    const stable = createRules({ client: 'stable', mods: applied('HD') });
    expect(stable.evaluation).toEqual({ kind: 'frames' });
    expect(stable.inputsBeforeEvents).toBe(true);
    expect(stable.timing).toEqual({
      scoringPoints: 'atNextFrame',
      deadlines: 'atNextFrame',
      maxPointsPerFrame: 1,
    });
    expect(stable.mods).toEqual(applied('HD'));
  });

  it('makes lazer rules for lazer', () => {
    const lazer = createRules({ client: 'lazer', mods: applied('HD') });
    expect(lazer.client).toBe('lazer');
    expect(lazer.evaluation).toEqual({ kind: 'frames' });
    expect(lazer.timing.maxPointsPerFrame).toBe(Number.POSITIVE_INFINITY);
  });

  it('refuses a game whose mods are not the rules’ mods', () => {
    expect(() => makeGame(SLIDER, { rules: BASE, mods: applied('HD') })).toThrow(RangeError);
    expect(makeGame(SLIDER, { rules: BASE, mods: applied('nf') }).mods).toEqual(applied('NF'));
  });
});
