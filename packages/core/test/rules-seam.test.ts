/**
 * The rule-set seam: small rule sets that differ from the default ones in
 * one respect each show that the engine leaves that respect to the rules.
 */
import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { beatmapEndTime, playFrames, playInputs } from '../src/game/playback.ts';
import type { Game } from '../src/game/game.ts';
import type { GameEvent, GameFrame } from '../src/game/types.ts';
import { createRules } from '../src/rules/create.ts';
import type { BaseResult } from '../src/rules/results.ts';
import type {
  RuleSet,
  SliderRules,
  SliderTracker,
  SpinnerModel,
  SpinnerSpin,
  TrackingSample,
} from '../src/rules/types.ts';
import type { InputSource } from '../src/types.ts';
import { judgements, makeGame, ofType } from './game-helpers.ts';
import { applied } from './mods.ts';

/** Stable's rules with NF, so that nothing fails. */
const BASE = createRules({ client: 'stable', mods: applied('NF') });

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

describe('scoring points judged at the next frame', () => {
  const evaluated = (scoringPoints: 'atTime' | 'atNextFrame', maxPointsPerFrame = 1): RuleSet =>
    rules({
      inputsBeforeEvents: true,
      evaluation: { kind: 'inputTimes' },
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
    game.endInput();
    // Judged now, from the tracking now: the held cursor is still within reach.
    expect(points(game.advance(1600))).toEqual([['tick', true, 1600]]);
  });

  it('can make deadlines wait for a frame too', () => {
    const circle = { hitObjects: ['100,100,1000,1,0'] };
    const deadlines = rules({
      timing: { scoringPoints: 'atTime', deadlines: 'atNextFrame', maxPointsPerFrame: 1 },
    });
    const game = makeGame(circle, { rules: deadlines });
    expect(judgements(game.advance(1300))).toEqual([]);
    const events = game.applyFrame(frame(1300, 0, 0, []));
    expect(judgements(events)).toMatchObject([{ time: 1300, result: 0 }]);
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

  it('can make points wait for the head and judge them with it', () => {
    const FAST = {
      timingPoints: ['0,125,4,1,0,100,1,0'],
      hitObjects: ['0,100,1000,2,0,L|1120:100,1,1120'],
    };
    const passed: string[] = [];
    const afterHead = rules({
      hitWindows: () => ({ hit300: 20, hit100: 60, hit50: 200 }),
      slider: sliderRules({
        pointTiming: (_slider, point) => ({ time: point.time, afterHead: true }),
        passedPointsResults: (context) => {
          passed.push(...context.points.map((point) => `${point.kind}@${point.time}`));
          return context.points.map(() => 'largeTickHit');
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
    latestTurn = Number.NEGATIVE_INFINITY;
    private heldSince: number | null = null;
    private readonly end: number;
    constructor(end: number) {
      this.end = end;
    }
    start(): void {}
    moveCursor(): void {}
    setHeld(held: boolean, _cursor: unknown, time: number): void {
      this.heldSince = held ? time : null;
    }
    turn(time: number, held: boolean): SpinnerSpin[] {
      this.latestTurn = Math.max(this.latestTurn, time);
      if (time > this.end) throw new Error('turned past the end');
      const result: SpinnerSpin[] = [];
      while (held && this.heldSince !== null && time - this.heldSince >= 100) {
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
        });
      }
      return result;
    }
    result(): BaseResult {
      return this.spins >= 2 ? 300 : 0;
    }
  }

  it('turn, count and judge spinners', () => {
    const models: CountingModel[] = [];
    const counting = rules({
      evaluation: { kind: 'inputTimes' },
      spinner: {
        createModel: (spinner) => {
          const model = new CountingModel(spinner.endTime);
          models.push(model);
          return model;
        },
      },
    });
    const game = makeGame({ hitObjects: ['256,192,1000,12,0,1450'] }, { rules: counting });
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
    expect(models[0]!.latestTurn).toBe(1450);
  });
});

describe('click rules', () => {
  it('judge the objects a click skips over as missed first (missedBefore)', () => {
    const TWO = { hitObjects: ['100,100,1000,1,0', '300,100,1050,1,0'] };
    const skipping = rules({
      resolveClick: (context) => {
        const second = context.objects[1]!;
        if (!context.isUnderCursor(second)) return null;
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
    expect(beatmapEndTime(map)).toBe(2000 + 120);
    const wide = rules({ hitWindows: () => ({ hit300: 20, hit100: 60, hit50: 200 }) });
    expect(beatmapEndTime(map, wide)).toBe(2000 + 200);
    // A rule set that judges the tail after the end.
    const lateTail = rules({
      slider: sliderRules({
        pointTiming: (slider, point) => ({
          time: point.kind === 'tail' ? slider.endTime + 50 : point.time,
        }),
      }),
    });
    expect(beatmapEndTime(map, lateTail)).toBe(2050 + 120);
  });

  it('has no lazer rules yet', () => {
    expect(() => createRules({ client: 'lazer' })).toThrow(RangeError);
  });

  it('refuses a game whose mods are not the rules’ mods', () => {
    expect(() => makeGame(SLIDER, { rules: BASE, mods: applied('HD') })).toThrow(RangeError);
    expect(makeGame(SLIDER, { rules: BASE, mods: applied('nf') }).mods).toEqual(applied('NF'));
  });
});
