import { describe, expect, it } from 'vitest';
import type { Game } from '../src/game/game.ts';
import type { GameEvent } from '../src/game/types.ts';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import {
  RADIUS,
  click,
  judgements,
  makeGame,
  ofType,
  sliderOf,
  stableScoring,
} from './game-helpers.ts';
import { applied } from './mods.ts';

// 350 px to the right from (100, 100) at 0.28 px/ms: 1250 ms.
// Points: head 1000, ticks 1500 and 2000, tail 2214 (end 2250 minus 36).
const LONG = { hitObjects: ['100,100,1000,2,0,L|450:100,1,350'] };
// 200 px: head 1000, tick 1500, tail ~1678.3, end ~1714.3.
const THREE_POINTS = { hitObjects: ['100,100,1000,2,0,L|300:100,1,200'] };

/** Moves the cursor onto the ball every 4 ms in [from, to). */
function follow(game: Game, from: number, to: number, index = 0): GameEvent[] {
  const slider = sliderOf(game, index);
  const events: GameEvent[] = [];
  for (let time = from; time < to; time += 4) {
    const ball = sliderBallPositionAt(slider, time);
    events.push(...game.moveCursor(time, ball.x, ball.y));
  }
  return events;
}

function summary(events: readonly GameEvent[]): unknown[] {
  return events.map((event) => {
    switch (event.type) {
      case 'sliderPoint':
        return [event.kind, event.hit, Math.round(event.time)];
      case 'sliderTracking':
        return ['tracking', event.tracking, Math.round(event.time)];
      case 'judgement':
        return ['judgement', event.result, Math.round(event.time)];
      case 'sliderEnd':
        return ['sliderEnd', event.tailHit, Math.round(event.time)];
      case 'comboBreak':
        return ['comboBreak', event.combo, Math.round(event.time)];
      default:
        return [event.type, Math.round(event.time)];
    }
  });
}

describe('slider: a perfect play', () => {
  it('scores every point, tracks from the click and ends with a 300', () => {
    const game = makeGame(LONG);
    expect(sliderOf(game).events.map((event) => event.kind)).toEqual([
      'head',
      'tick',
      'tick',
      'tail',
    ]);
    // One object: no play time, so the density term is 16 and the multiplier
    // is round((6 + 4 + 8 + 16) / 38 * 5) = round(4.47) = 4.
    expect(stableScoring(game).difficultyMultiplier).toBe(4);

    const events = [
      ...game.moveCursor(1000, 100, 100),
      ...game.press(1000, 'k1'),
      ...follow(game, 1004, 2250),
      ...game.advance(2250),
    ];
    expect(summary(events)).toEqual([
      ['head', true, 1000],
      ['tracking', true, 1000],
      ['tick', true, 1500],
      ['tick', true, 2000],
      ['tail', true, 2214],
      ['tracking', false, 2250],
      ['sliderEnd', true, 2250],
      ['judgement', 300, 2250],
      ['completed', 2250],
    ]);
    expect(ofType(events, 'sliderPoint').map((event) => [event.scoreGained, event.combo])).toEqual([
      [30, 1],
      [10, 2],
      [10, 3],
      [30, 4],
    ]);
    // 300 + 300 * (4 - 1) * 4 / 25 = 444, and the slider's own result adds no combo.
    expect(judgements(events)).toEqual([
      {
        type: 'judgement',
        time: 2250,
        objectIndex: 0,
        objectKind: 'slider',
        result: 300,
        position: { x: 450, y: 100 },
        scoreGained: 444,
        combo: 4,
      },
    ]);
    expect(game.score).toBe(30 + 10 + 10 + 30 + 444);
    expect(game.combo).toBe(4);
    expect(game.maxCombo).toBe(game.beatmap.maxCombo);
    expect(game.counts.count300).toBe(1);
    expect(game.objects[0]).toEqual({
      kind: 'slider',
      result: 300,
      judgedTime: 2250,
      points: [true, true, true, true],
      headJudgedTime: 1000,
      tracking: false,
    });
  });

  it('reports the position of every point', () => {
    const game = makeGame(LONG);
    game.moveCursor(1000, 100, 100);
    const events = [...game.press(1000, 'k1'), ...follow(game, 1004, 2250), ...game.advance(2250)];
    expect(
      ofType(events, 'sliderPoint').map((event) => [event.eventIndex, event.position]),
    ).toEqual([
      [0, { x: 100, y: 100 }],
      [1, { x: 240, y: 100 }],
      [2, { x: 380, y: 100 }],
      [3, { x: 450, y: 100 }],
    ]);
  });

  it('scores repeats like the other edges', () => {
    // 140 px, two spans of 500 ms: head 1000, repeat 1500, tail 1964, end 2000.
    const game = makeGame({ hitObjects: ['100,100,1000,2,0,L|240:100,2,140'] });
    game.moveCursor(1000, 100, 100);
    const events = [...game.press(1000, 'k1'), ...follow(game, 1004, 2000), ...game.advance(2000)];
    expect(summary(events)).toEqual([
      ['head', true, 1000],
      ['tracking', true, 1000],
      ['repeat', true, 1500],
      ['tail', true, 1964],
      ['tracking', false, 2000],
      ['sliderEnd', true, 2000],
      ['judgement', 300, 2000],
      ['completed', 2000],
    ]);
    // 30 + 30 + 30 + 300 + 300 * 2 * 4 / 25.
    expect(game.score).toBe(90 + 300 + 96);
    expect(judgements(events)[0]!.position).toEqual({ x: 100, y: 100 });
  });
});

describe('slider: head', () => {
  it.each([-119.999, -50, 0, 50, 119.999])('is hit by a click with error %d ms', (error) => {
    const game = makeGame(LONG);
    const events = click(game, 1000 + error, 100, 100);
    expect(ofType(events, 'sliderPoint')).toMatchObject([
      { kind: 'head', hit: true, time: 1000 + error, scoreGained: 30, combo: 1 },
    ]);
    expect(judgements(events)).toEqual([]);
    expect(game.objects[0]).toMatchObject({ headJudgedTime: 1000 + error, result: null });
  });

  it('is missed, breaking the combo, when not clicked within the 50 window', () => {
    const game = makeGame(
      { hitObjects: ['300,300,500,1,0', ...LONG.hitObjects] },
      { mods: applied('NF') },
    );
    click(game, 500, 300, 300);
    expect(game.combo).toBe(1);
    expect(game.advance(1119)).toEqual([]);
    expect(summary(game.advance(1120))).toEqual([
      ['head', false, 1120],
      ['comboBreak', 1, 1120],
    ]);
    expect(game.combo).toBe(0);
  });

  it('is missed by a click that is early but within 400 ms', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    expect(summary(click(game, 800, 100, 100))).toEqual([['head', false, 800]]);
    // The head is gone; a later click only starts and stops tracking.
    expect(ofType(click(game, 1000, 100, 100), 'sliderPoint')).toEqual([]);
    expect(game.objects[0]).toMatchObject({ headJudgedTime: 800 });
  });

  it('only shakes on a click 400 ms or more early', () => {
    const game = makeGame(LONG);
    expect(click(game, 600, 100, 100)).toEqual([
      { type: 'shake', time: 600, objectIndex: 0, reason: 'early' },
    ]);
  });

  it('notelocks later objects only until the head is judged', () => {
    const game = makeGame({ hitObjects: [...LONG.hitObjects, '300,300,1100,1,0'] });
    expect(click(game, 990, 300, 300)).toMatchObject([{ type: 'shake', reason: 'notelock' }]);
    click(game, 1000, 100, 100);
    // The slider is still running, but its head is done.
    expect(judgements(click(game, 1100, 300, 300, 'k2'))).toMatchObject([
      { objectIndex: 1, result: 300 },
    ]);
  });

  it('can still be hit after a short slider has ended, which then gives the result', () => {
    // 28 px = 100 ms: head 1000, tail 1064, end 1100. The 50 window lasts until 1120.
    const game = makeGame({ hitObjects: ['100,100,1000,2,0,L|128:100,1,28'] });
    expect(summary(game.advance(1105))).toEqual([
      ['tail', false, 1064],
      ['sliderEnd', false, 1100],
    ]);
    expect(game.objects[0]!.result).toBeNull();
    const events = click(game, 1110, 100, 100);
    // Head hit, tail missed: half of the points, so a 100.
    expect(summary(events)).toEqual([
      ['head', true, 1110],
      ['judgement', 100, 1110],
      ['completed', 1110],
    ]);
  });

  it('a short slider nobody clicks is missed when the head window ends', () => {
    const game = makeGame(
      { hitObjects: ['100,100,1000,2,0,L|128:100,1,28'] },
      { mods: applied('NF') },
    );
    expect(summary(game.advance(2000))).toEqual([
      ['tail', false, 1064],
      ['sliderEnd', false, 1100],
      ['head', false, 1120],
      ['judgement', 0, 1120],
      ['completed', 1120],
    ]);
  });
});

describe('slider: tracking', () => {
  it('starts within one radius and then allows 2.4 radii', () => {
    const game = makeGame(LONG);
    game.moveCursor(1000, 100, 100);
    game.press(1000, 'k1');
    expect(game.objects[0]).toMatchObject({ tracking: true });

    // At 1100 the ball is at x = 128.
    expect(game.moveCursor(1100, 128, 100 + 2.39 * RADIUS)).toEqual([]);
    expect(summary(game.moveCursor(1100, 128, 100 + 2.41 * RADIUS))).toEqual([
      ['tracking', false, 1100],
    ]);
    // Back inside 2.4 radii is not enough to start again...
    expect(game.moveCursor(1100, 128, 100 + 1.01 * RADIUS)).toEqual([]);
    expect(game.objects[0]).toMatchObject({ tracking: false });
    // ...one radius is.
    expect(summary(game.moveCursor(1100, 128, 100 + 0.99 * RADIUS))).toEqual([
      ['tracking', true, 1100],
    ]);
  });

  it('needs a held key', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    const events = [...follow(game, 1000, 2250), ...game.advance(2250)];
    expect(ofType(events, 'sliderTracking')).toEqual([]);
    expect(summary(events)).toEqual([
      ['head', false, 1120],
      ['tick', false, 1500],
      ['tick', false, 2000],
      ['tail', false, 2214],
      ['sliderEnd', false, 2250],
      ['judgement', 0, 2250],
      ['completed', 2250],
    ]);
  });

  it('stops on release and resumes on the next press', () => {
    const game = makeGame(LONG);
    game.moveCursor(1000, 100, 100);
    game.press(1000, 'k1');
    follow(game, 1004, 1200);
    expect(summary(game.release(1200, 'k1'))).toEqual([['tracking', false, 1200]]);
    follow(game, 1200, 1300);
    expect(summary(game.press(1300, 'k2'))).toEqual([['tracking', true, 1300]]);
  });

  it('continues while any source is held', () => {
    const game = makeGame(LONG);
    game.moveCursor(1000, 100, 100);
    game.press(1000, 'k1');
    follow(game, 1004, 1200);
    expect(game.press(1200, 'k2')).toEqual([]);
    expect(game.release(1210, 'k1')).toEqual([]);
    expect(game.objects[0]).toMatchObject({ tracking: true });
    const events = [...follow(game, 1212, 2250), ...game.advance(2250)];
    expect(judgements(events)).toMatchObject([{ result: 300 }]);
  });

  it('is lost when the ball leaves a resting cursor, without any input', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    game.moveCursor(1000, 100, 100);
    game.press(1000, 'k1');
    // The ball is 2.4 radii (87.55 px) away after 312.7 ms; the next point
    // of the 8 ms tracking grid is 1320.
    const events = game.advance(3000);
    expect(summary(events)).toEqual([
      ['tracking', false, 1320],
      ['tick', false, 1500],
      ['comboBreak', 1, 1500],
      ['tick', false, 2000],
      ['tail', false, 2214],
      ['sliderEnd', false, 2250],
      ['judgement', 50, 2250], // 1 of 4 points
      ['completed', 2250],
    ]);
  });

  it('starts when the ball reaches a resting, held cursor (input held across objects)', () => {
    const run = (advanceStep: number | null): GameEvent[] => {
      const game = makeGame(LONG, { mods: applied('NF') });
      const events = [...game.moveCursor(400, 240, 100), ...game.press(500, 'k1')];
      if (advanceStep !== null) {
        for (let time = 500; time < 3000; time += advanceStep) events.push(...game.advance(time));
      }
      events.push(...game.advance(3000));
      return events;
    };
    // The ball comes within one radius of x = 240 at 1369.7 (grid: 1376) and
    // is 2.4 radii past it at 1812.7 (grid: 1816).
    const events = run(null);
    expect(summary(events)).toEqual([
      ['head', false, 1120],
      ['tracking', true, 1376],
      ['tick', true, 1500],
      ['tracking', false, 1816],
      ['tick', false, 2000],
      ['comboBreak', 1, 2000],
      ['tail', false, 2214],
      ['sliderEnd', false, 2250],
      ['judgement', 50, 2250],
      ['completed', 2250],
    ]);
    // Independent of how often the engine is advanced.
    expect(run(1)).toEqual(events);
    expect(run(16.67)).toEqual(events);
    expect(run(250)).toEqual(events);
  });

  it('tracks from the start when a key is already held on the head', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    game.moveCursor(400, 100, 100);
    // 600 ms early: only a shake, but the key stays down.
    expect(game.press(400, 'k1')).toMatchObject([{ type: 'shake' }]);
    const events = [...game.advance(1000), ...follow(game, 1004, 2250), ...game.advance(2250)];
    expect(summary(events)).toEqual([
      ['tracking', true, 1000],
      ['head', false, 1120],
      ['tick', true, 1500],
      ['tick', true, 2000],
      ['tail', true, 2214],
      ['tracking', false, 2250],
      ['sliderEnd', true, 2250],
      ['judgement', 100, 2250], // 3 of 4 points
      ['completed', 2250],
    ]);
  });

  it('starts at the slider start, not before, after an early head click', () => {
    const game = makeGame(LONG);
    game.moveCursor(950, 100, 100);
    expect(summary(game.press(950, 'k1'))).toEqual([['head', true, 950]]);
    expect(summary(game.advance(1000))).toEqual([['tracking', true, 1000]]);
  });
});

describe('slider: points and result', () => {
  it('a missed tick breaks the combo', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    game.moveCursor(1000, 100, 100);
    game.press(1000, 'k1');
    follow(game, 1004, 1400);
    game.release(1400, 'k1');
    expect(summary(game.advance(1500))).toEqual([
      ['tick', false, 1500],
      ['comboBreak', 1, 1500],
    ]);
    expect(game.combo).toBe(0);
    expect(game.maxCombo).toBe(1);
  });

  it('a missed tail keeps the combo and turns the 300 into a 100', () => {
    const game = makeGame({ hitObjects: [...LONG.hitObjects, '300,300,3000,1,0'] });
    game.moveCursor(1000, 100, 100);
    game.press(1000, 'k1');
    follow(game, 1004, 2100);
    const events = [...game.release(2100, 'k1'), ...game.advance(2250)];
    expect(summary(events)).toEqual([
      ['tracking', false, 2100],
      ['tail', false, 2214],
      ['sliderEnd', false, 2250],
      ['judgement', 100, 2250],
    ]);
    expect(ofType(events, 'sliderPoint')[0]).toMatchObject({ scoreGained: 0, combo: 3 });
    expect(ofType(events, 'comboBreak')).toEqual([]);
    expect(game.combo).toBe(3);
    // The combo carries on into the next object.
    expect(judgements(click(game, 3000, 300, 300))).toMatchObject([{ combo: 4 }]);
  });

  it('a missed repeat breaks the combo', () => {
    const game = makeGame(
      { hitObjects: ['100,100,1000,2,0,L|240:100,2,140'] },
      { mods: applied('NF') },
    );
    click(game, 1000, 100, 100);
    expect(summary(game.advance(1500))).toEqual([
      ['repeat', false, 1500],
      ['comboBreak', 1, 1500],
    ]);
  });

  /** Plays LONG hitting exactly the points named. */
  function play(map: typeof LONG, hits: { head: boolean; from: number; to: number }): Game {
    const game = makeGame(map, { mods: applied('NF') });
    if (hits.head) click(game, 1000, 100, 100);
    if (hits.to > hits.from) {
      const start = sliderBallPositionAt(sliderOf(game), hits.from);
      game.moveCursor(hits.from, start.x, start.y);
      game.press(hits.from, 'k2');
      follow(game, hits.from, hits.to);
      game.release(hits.to, 'k2');
    }
    game.advance(5000);
    return game;
  }

  it.each([
    ['4 of 4', { head: true, from: 1001, to: 2250 }, [true, true, true, true], 300],
    ['3 of 4', { head: true, from: 1001, to: 2100 }, [true, true, true, false], 100],
    ['2 of 4', { head: true, from: 1001, to: 1600 }, [true, true, false, false], 100],
    ['1 of 4 (head)', { head: true, from: 0, to: 0 }, [true, false, false, false], 50],
    ['1 of 4 (tail)', { head: false, from: 2100, to: 2250 }, [false, false, false, true], 50],
    ['0 of 4', { head: false, from: 0, to: 0 }, [false, false, false, false], 0],
  ] as const)('long slider with %s points', (_name, hits, points, result) => {
    const game = play(LONG, hits);
    expect(game.objects[0]).toMatchObject({ points, result });
  });

  it.each([
    ['3 of 3', { head: true, from: 1001, to: 1700 }, [true, true, true], 300],
    ['2 of 3', { head: true, from: 1001, to: 1600 }, [true, true, false], 100],
    ['1 of 3', { head: true, from: 0, to: 0 }, [true, false, false], 50],
    ['0 of 3', { head: false, from: 0, to: 0 }, [false, false, false], 0],
  ] as const)('three-point slider with %s points', (_name, hits, points, result) => {
    const game = play(THREE_POINTS, hits);
    expect(game.objects[0]).toMatchObject({ points, result });
  });

  it('a slider with no point hit is a miss and counts as one', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    game.advance(5000);
    expect(game.counts).toEqual({ count300: 0, count100: 0, count50: 0, countMiss: 1 });
    expect(game.accuracy).toBe(0);
  });
});

describe('slider: failing and releasing', () => {
  it('stops tracking, and says so, when the player fails while tracking', () => {
    // Eight missed circles leave little health; the slider is then tracked
    // while a ninth circle elsewhere is missed at 1620.
    const game = makeGame({
      hitObjects: [
        ...Array.from({ length: 8 }, (_, i) => `400,300,${i * 10},1,0`),
        '100,100,1000,2,0,L|450:100,1,350',
        '400,300,1500,1,0',
      ],
    });
    game.advance(999);
    expect(game.failed).toBe(false);
    game.moveCursor(1000, 100, 100);
    game.press(1000, 'k1');
    const events = [...follow(game, 1004, 1700, 8), ...game.advance(1700)];
    expect(game.failed).toBe(true);
    expect(game.objects[8]).toMatchObject({ tracking: false, result: null });
    expect(summary(events).slice(-5)).toEqual([
      ['tick', true, 1500],
      ['judgement', 0, 1620],
      ['comboBreak', 2, 1620],
      ['tracking', false, 1620],
      ['failed', 1620],
    ]);
    expect(ofType(events, 'sliderEnd')).toEqual([]);
  });

  it('releaseAll lets go of every source', () => {
    const game = makeGame(LONG);
    game.moveCursor(1000, 100, 100);
    game.press(1000, 'k1');
    game.press(1010, 'k2');
    follow(game, 1012, 1200);
    expect(game.held).toBe(true);
    expect(summary(game.releaseAll(1200))).toEqual([['tracking', false, 1200]]);
    expect(game.held).toBe(false);
    expect(game.releaseAll(1210)).toEqual([]);
    // The sources can be pressed again.
    follow(game, 1212, 1300);
    expect(summary(game.press(1300, 'k1'))).toEqual([['tracking', true, 1300]]);
  });

  it('emits sliderEnd at the end time even when the judgement waits for the head', () => {
    const game = makeGame({ hitObjects: ['100,100,1000,2,0,L|128:100,1,28'] });
    const events = game.advance(1105);
    expect(ofType(events, 'sliderEnd')).toEqual([
      {
        type: 'sliderEnd',
        time: 1100,
        objectIndex: 0,
        tailHit: false,
        position: { x: 128, y: 100 },
      },
    ]);
    expect(judgements(events)).toEqual([]);
  });
});
