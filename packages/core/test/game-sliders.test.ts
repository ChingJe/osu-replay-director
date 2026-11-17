import { describe, expect, it } from 'vitest';
import { comboBreaksOf } from '../src/game/combo-breaks.ts';
import type { Game } from '../src/game/game.ts';
import type { GameEvent } from '../src/game/types.ts';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import type { InputSource } from '../src/types.ts';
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

// Stable judges slider times at the whole millisecond before the exact time,
// at the first frame at or after it, one point of a slider per frame.
//
// 350 px to the right from (100, 100) at 0.28 px/ms: 1250 ms. Points: head
// 1000, ticks 1500 and 2000 (judged from 1499 and 1999), the tail 36 ms
// before the end (2213); the end at 2249.
const LONG = { hitObjects: ['100,100,1000,2,0,L|450:100,1,350'] };
// 200 px: head 1000, tick 1500 (1499), tail 1678, end 1714.
const THREE_POINTS = { hitObjects: ['100,100,1000,2,0,L|300:100,1,200'] };

/** A frame: the cursor at (`x`, `y`) with `keys` held. */
function frame(
  game: Game,
  time: number,
  x: number,
  y: number,
  keys: readonly InputSource[] = [],
): GameEvent[] {
  return game.applyFrame({ time, position: { x, y }, keys });
}

/** Frames on the ball every `step` ms in [from, to), with `keys` held. */
function follow(
  game: Game,
  from: number,
  to: number,
  keys: readonly InputSource[] = ['k1'],
  step = 4,
): GameEvent[] {
  const slider = sliderOf(game);
  const events: GameEvent[] = [];
  for (let time = from; time < to; time += step) {
    const ball = sliderBallPositionAt(slider, time);
    events.push(...frame(game, time, ball.x, ball.y, keys));
  }
  return events;
}

/** Frames at (`x`, `y`) every 16 ms in [from, to), with `keys` held. */
function rest(
  game: Game,
  from: number,
  to: number,
  x: number,
  y: number,
  keys: readonly InputSource[],
): GameEvent[] {
  const events: GameEvent[] = [];
  for (let time = from; time < to; time += 16) events.push(...frame(game, time, x, y, keys));
  return events;
}

function summary(events: readonly GameEvent[]): unknown[] {
  return events.map((event) => {
    switch (event.type) {
      case 'sliderPoint':
        return [event.kind, event.hit, event.time];
      case 'sliderTracking':
        return ['tracking', event.tracking, event.time];
      case 'judgement':
        return ['judgement', event.result, event.time];
      case 'sliderEnd':
        return ['sliderEnd', event.tailHit, event.time];
      case 'comboBreak':
        return ['comboBreak', event.combo, event.time];
      default:
        return [event.type, event.time];
    }
  });
}

/** Clicks the head of the first slider (at (100, 100), 1000) with k1 and follows the ball up to `to`. */
function clickAndFollow(game: Game, to: number): GameEvent[] {
  return [
    ...frame(game, 1000, 100, 100),
    ...frame(game, 1000, 100, 100, ['k1']),
    ...follow(game, 1004, to),
  ];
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

    // Frames every 4 ms from 1004 on: the tail (2213) is judged at 2216; no
    // frame reaches the end, which comes once no frame follows.
    const events = [...clickAndFollow(game, 2250), ...game.endInput(2300)];
    expect(summary(events)).toEqual([
      ['head', true, 1000],
      ['tracking', true, 1000],
      ['tick', true, 1500],
      ['tick', true, 2000],
      ['tail', true, 2216],
      ['tracking', false, 2249],
      ['sliderEnd', true, 2249],
      ['judgement', 300, 2249],
      ['completed', 2249],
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
        time: 2249,
        objectIndex: 0,
        objectKind: 'slider',
        result: 300,
        position: { x: 450, y: 100 },
        scoreGained: 444,
        combo: 4,
      },
    ]);
    expect(game.score).toBe(30 + 10 + 10 + 30 + 444);
    expect(game.maxCombo).toBe(game.beatmap.maxCombo);
    expect(game.objects[0]).toEqual({
      kind: 'slider',
      result: 300,
      judgedTime: 2249,
      points: [true, true, true, true],
      headJudgedTime: 1000,
      tracking: false,
    });
  });

  it('reports the position of every point', () => {
    const game = makeGame(LONG);
    const events = [...clickAndFollow(game, 2250), ...game.endInput(2300)];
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
    // 140 px, two spans of 500 ms: head 1000, repeat 1500 (1499), tail 1963, end 1999.
    const game = makeGame({ hitObjects: ['100,100,1000,2,0,L|240:100,2,140'] });
    const events = [...clickAndFollow(game, 2000), ...game.endInput(2100)];
    expect(summary(events)).toEqual([
      ['head', true, 1000],
      ['tracking', true, 1000],
      ['repeat', true, 1500],
      ['tail', true, 1964],
      ['tracking', false, 1999],
      ['sliderEnd', true, 1999],
      ['judgement', 300, 1999],
      ['completed', 1999],
    ]);
    // 30 + 30 + 30 + 300 + 300 * 2 * 4 / 25.
    expect(game.score).toBe(90 + 300 + 96);
    expect(judgements(events)[0]!.position).toEqual({ x: 100, y: 100 });
  });
});

describe('slider: head', () => {
  // OD 8: hit within 119 whole milliseconds, missed at 121.
  it.each([-119, -50, 0, 50, 119])('is hit by a click with error %d ms', (error) => {
    const game = makeGame(LONG);
    const events = click(game, 1000 + error, 100, 100);
    expect(ofType(events, 'sliderPoint')).toMatchObject([
      {
        kind: 'head',
        hit: true,
        time: 1000 + error,
        scoreGained: 30,
        combo: 1,
        hitOffset: error,
        // Stable's head is only hit; the click's own timing gives the result.
        hitResult: Math.abs(error) < 31.5 ? 300 : Math.abs(error) < 75.5 ? 100 : 50,
      },
    ]);
    expect(judgements(events)).toEqual([]);
    expect(game.objects[0]).toMatchObject({ headJudgedTime: 1000 + error, result: null });
  });

  it('is missed, breaking the combo, at the first frame after the 50 window', () => {
    const game = makeGame(
      { hitObjects: ['300,300,500,1,0', ...LONG.hitObjects] },
      { mods: applied('NF') },
    );
    click(game, 500, 300, 300);
    expect(game.combo).toBe(1);
    expect(ofType(frame(game, 1120, 0, 0), 'sliderPoint')).toEqual([]);
    expect(summary(frame(game, 1121, 0, 0))).toEqual([
      ['head', false, 1121],
      ['comboBreak', 1, 1121],
    ]);
    expect(game.combo).toBe(0);
  });

  it('is missed by a click that is early but within 400 ms', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    const early = click(game, 800, 100, 100);
    expect(summary(early)).toEqual([['head', false, 800]]);
    expect(ofType(early, 'sliderPoint')[0]).not.toHaveProperty('hitOffset');
    // The head is gone; a later click only starts and stops tracking.
    expect(ofType(click(game, 1000, 100, 100), 'sliderPoint')).toEqual([]);
    expect(game.objects[0]).toMatchObject({ headJudgedTime: 800 });
  });

  it('shows nothing for a click 400 ms or more early: stable never shakes a slider head', () => {
    const game = makeGame(LONG);
    expect(click(game, 600, 100, 100)).toEqual([]);
  });

  it('does not lock an object during the slider, but one after its end', () => {
    // A circle during the slider can be hit before the head ("2B").
    const during = makeGame({ hitObjects: [...LONG.hitObjects, '300,300,1100,1,0'] });
    expect(judgements(click(during, 1100, 300, 300))).toMatchObject([
      { objectIndex: 1, result: 300 },
    ]);
    // One after its end is locked while the slider goes on, head hit or not.
    const after = makeGame({ hitObjects: [...LONG.hitObjects, '300,300,2400,1,0'] });
    click(after, 1000, 100, 100);
    expect(ofType(click(after, 2200, 300, 300, 'k2'), 'shake')).toMatchObject([
      { type: 'shake', objectIndex: 1, reason: 'notelock' },
    ]);
  });

  it('gives a slider whose head is unjudged at its end its result then', () => {
    // 28 px = 100 ms: head 1000, tail 1063, end 1099. Missed at 1121.
    const game = makeGame(
      { hitObjects: ['100,100,1000,2,0,L|128:100,1,28', '300,300,2000,1,0'] },
      { mods: applied('NF') },
    );
    const events = frame(game, 1105, 0, 0);
    expect(summary(events)).toEqual([
      ['tail', false, 1105],
      ['sliderEnd', false, 1105],
      ['judgement', 0, 1105],
    ]);
    expect(ofType(events, 'sliderEnd')[0]).toMatchObject({ position: { x: 128, y: 100 } });
    // The head can no longer be clicked; it is missed at its deadline.
    expect(click(game, 1110, 100, 100)).toEqual([]);
    expect(summary(frame(game, 1121, 0, 0))).toEqual([['head', false, 1121]]);
  });

  it('counts a head unjudged at the end as missed in the result', () => {
    // The key goes down 400 ms early (nothing shows) and stays down on the ball:
    // the tail is hit, the head never: 1 of 2 points, a 100.
    const game = makeGame({ hitObjects: ['100,100,1000,2,0,L|128:100,1,28'] });
    expect(frame(game, 600, 100, 100, ['k1'])).toEqual([]);
    const events = [...follow(game, 1000, 1100, ['k1']), ...frame(game, 1104, 128, 100, ['k1'])];
    expect(summary(events)).toEqual([
      ['tracking', true, 1000],
      ['tail', true, 1064],
      ['tracking', false, 1104],
      ['sliderEnd', true, 1104],
      ['judgement', 100, 1104],
      ['completed', 1104],
    ]);
  });
});

describe('slider: tracking', () => {
  it('starts within one radius and then allows 2.4 radii, both exclusive', () => {
    const game = makeGame(LONG);
    frame(game, 1000, 100, 100);
    frame(game, 1000, 100, 100, ['k1']);
    expect(game.objects[0]).toMatchObject({ tracking: true });

    // At 1100 the ball is at x = 128.
    expect(frame(game, 1100, 128, 100 + 2.39 * RADIUS, ['k1'])).toEqual([]);
    expect(summary(frame(game, 1100, 128, 100 + 2.4 * RADIUS, ['k1']))).toEqual([
      ['tracking', false, 1100],
    ]);
    // Back inside 2.4 radii is not enough to start again...
    expect(frame(game, 1100, 128, 100 + 1.01 * RADIUS, ['k1'])).toEqual([]);
    // ...nor exactly one radius...
    expect(frame(game, 1100, 128, 100 + RADIUS, ['k1'])).toEqual([]);
    expect(game.objects[0]).toMatchObject({ tracking: false });
    // ...less than one radius is.
    expect(summary(frame(game, 1100, 128, 100 + 0.99 * RADIUS, ['k1']))).toEqual([
      ['tracking', true, 1100],
    ]);
  });

  it('needs a held key', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    const events = [...follow(game, 1000, 2250, []), ...game.endInput(2300)];
    expect(ofType(events, 'sliderTracking')).toEqual([]);
    expect(summary(events)).toEqual([
      ['head', false, 1124],
      ['tick', false, 1500],
      ['tick', false, 2000],
      ['tail', false, 2216],
      ['sliderEnd', false, 2249],
      ['judgement', 0, 2249],
      ['completed', 2249],
    ]);
  });

  it('stops on release and resumes on the next press', () => {
    const game = makeGame(LONG);
    clickAndFollow(game, 1200);
    expect(summary(follow(game, 1200, 1204, []))).toEqual([['tracking', false, 1200]]);
    follow(game, 1204, 1300, []);
    expect(summary(follow(game, 1300, 1304, ['k2']))).toEqual([['tracking', true, 1300]]);
  });

  it('continues while any source is held', () => {
    const game = makeGame(LONG);
    clickAndFollow(game, 1200);
    expect(follow(game, 1200, 1210, ['k1', 'k2'])).toEqual([]);
    expect(follow(game, 1210, 1214, ['k2'])).toEqual([]);
    expect(game.objects[0]).toMatchObject({ tracking: true });
    const events = [...follow(game, 1214, 2250, ['k2']), ...game.endInput(2300)];
    expect(judgements(events)).toMatchObject([{ result: 300 }]);
  });

  it('is lost by the key that clicked the head when another one was held all along', () => {
    // k1 is held from 500 (nothing shows, far too early); k2 clicks the head
    // and owns the slider. Letting go of k2 leaves k1 held as before k2 went
    // down: that does not keep the slider.
    const game = makeGame(LONG);
    expect(frame(game, 500, 100, 100, ['k1'])).toEqual([]);
    expect(summary(frame(game, 1000, 100, 100, ['k1', 'k2']))).toEqual([
      ['head', true, 1000],
      ['tracking', true, 1000],
    ]);
    follow(game, 1004, 1100, ['k1', 'k2']);
    expect(summary(follow(game, 1100, 1104, ['k1']))).toEqual([['tracking', false, 1100]]);
  });

  it('is kept by the key that clicked the head when another one comes and goes', () => {
    const game = makeGame(LONG);
    clickAndFollow(game, 1100);
    expect(follow(game, 1100, 1150, ['k1', 'k2'])).toEqual([]);
    expect(follow(game, 1150, 1200, ['k1'])).toEqual([]);
    expect(game.objects[0]).toMatchObject({ tracking: true });
  });

  it('is lost when the ball leaves a resting cursor', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    frame(game, 1000, 100, 100);
    frame(game, 1000, 100, 100, ['k1']);
    // The ball is 2.4 radii (87.59 px) away after 312.8 ms; frames come every 16 ms.
    const events = [...rest(game, 1016, 2300, 100, 100, ['k1']), ...game.endInput(2300)];
    expect(summary(events)).toEqual([
      ['tracking', false, 1320],
      ['tick', false, 1512],
      ['comboBreak', 1, 1512],
      ['tick', false, 2008],
      ['tail', false, 2216],
      ['sliderEnd', false, 2264],
      ['judgement', 50, 2264], // 1 of 4 points
      ['completed', 2264],
    ]);
  });

  it('starts when the ball reaches a resting, held cursor (input held across objects)', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    // Frames every 16 ms from 500. The ball comes within one radius of
    // x = 240 after 1369.7 (frame 1380) and is 2.4 radii past it after 1812.8
    // (frame 1828). The first tick is judged at 1508, tracked since 1380.
    const events = [...rest(game, 500, 2300, 240, 100, ['k1']), ...game.endInput(2300)];
    expect(summary(events)).toEqual([
      ['head', false, 1124],
      ['tracking', true, 1380],
      ['tick', true, 1508],
      ['tracking', false, 1828],
      ['tick', false, 2004],
      ['comboBreak', 1, 2004],
      ['tail', false, 2228],
      ['sliderEnd', false, 2260],
      ['judgement', 50, 2260],
      ['completed', 2260],
    ]);
  });

  it('tracks from the start when a key is already held on the head', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    // 600 ms early: nothing shows, but the key stays down.
    expect(frame(game, 400, 100, 100, ['k1'])).toEqual([]);
    const events = [...follow(game, 1000, 2250), ...game.endInput(2300)];
    expect(summary(events)).toEqual([
      ['tracking', true, 1000],
      ['head', false, 1124],
      ['tick', true, 1500],
      ['tick', true, 2000],
      ['tail', true, 2216],
      ['tracking', false, 2249],
      ['sliderEnd', true, 2249],
      ['judgement', 100, 2249], // 3 of 4 points
      ['completed', 2249],
    ]);
  });

  it('starts at the slider start, not before, after an early head click', () => {
    const game = makeGame(LONG);
    expect(summary(frame(game, 950, 100, 100, ['k1']))).toEqual([['head', true, 950]]);
    expect(summary(frame(game, 990, 100, 100, ['k1']))).toEqual([]);
    expect(summary(frame(game, 1000, 100, 100, ['k1']))).toEqual([['tracking', true, 1000]]);
  });
});

describe('slider: when points are judged', () => {
  it('misses a point whose tracking began after its time', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    click(game, 1000, 100, 100);
    // On the ball from 1400 without a key; the key goes down at 1502, after
    // the tick (1499): the frame finds the slider tracked, but only since 1502.
    follow(game, 1400, 1500, []);
    expect(summary(follow(game, 1502, 1503, ['k1']))).toEqual([
      ['tracking', true, 1502],
      ['tick', false, 1502],
      ['comboBreak', 1, 1502],
    ]);
  });

  it('judges at most one point of a slider per frame', () => {
    const game = makeGame(LONG);
    clickAndFollow(game, 1100);
    // No frame between 1100 and 2100: both ticks are due at 2100; the second
    // waits for the next frame.
    expect(summary(follow(game, 2100, 2101))).toEqual([['tick', true, 2100]]);
    expect(summary(follow(game, 2104, 2105))).toEqual([['tick', true, 2104]]);
  });

  it('judges the tail after a tick that is due with it', () => {
    // 285 px over 1017.9 ms: a tick at 3000 exactly (judged from 2999), 18 ms
    // before the end; the tail, 36 ms before the end, waits for the tick and
    // then for a frame of its own.
    const game = makeGame({ hitObjects: ['268,9,2000,2,0,L|92:233,1,285'] });
    expect(sliderOf(game).events.map((event) => event.kind)).toEqual([
      'head',
      'tick',
      'tail',
      'tick',
    ]);
    frame(game, 2000, 268, 9);
    frame(game, 2000, 268, 9, ['k1']);
    follow(game, 2004, 2996);
    expect(summary(follow(game, 3000, 3001))).toEqual([['tick', true, 3000]]);
    expect(summary(follow(game, 3004, 3005))).toEqual([['tail', true, 3004]]);
  });
});

describe('slider: slider breaks under stable', () => {
  it('a missed tick is a slider break, a missed tail (which keeps the combo) is none', () => {
    const tick = makeGame(LONG, { mods: applied('NF') });
    clickAndFollow(tick, 1400);
    const tickEvents = follow(tick, 1400, 1504, []);
    expect(comboBreaksOf(tickEvents)).toEqual([
      { order: 2, time: 1500, combo: 1, objectIndex: 0, byMiss: false },
    ]);
    const tail = makeGame({ hitObjects: [...LONG.hitObjects, '300,300,3000,1,0'] });
    clickAndFollow(tail, 2100);
    const tailEvents = [...follow(tail, 2100, 2252, []), ...frame(tail, 2252, 0, 0)];
    expect(comboBreaksOf(tailEvents)).toEqual([]);
  });

  it('a missed head is a combo break of the slider head, not of a missed object', () => {
    const game = makeGame(
      { hitObjects: ['300,300,500,1,0', ...LONG.hitObjects] },
      { mods: applied('NF') },
    );
    click(game, 500, 300, 300);
    const events = frame(game, 1121, 0, 0);
    expect(comboBreaksOf(events).map((info) => info.byMiss)).toEqual([false]);
  });
});

describe('slider: points and result', () => {
  it('a missed tick breaks the combo', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    clickAndFollow(game, 1400);
    expect(summary(follow(game, 1400, 1504, []))).toEqual([
      ['tracking', false, 1400],
      ['tick', false, 1500],
      ['comboBreak', 1, 1500],
    ]);
    expect(game.combo).toBe(0);
    expect(game.maxCombo).toBe(1);
  });

  it('a missed tail keeps the combo and turns the 300 into a 100', () => {
    const game = makeGame({ hitObjects: [...LONG.hitObjects, '300,300,3000,1,0'] });
    clickAndFollow(game, 2100);
    const events = [...follow(game, 2100, 2252, []), ...frame(game, 2252, 0, 0)];
    expect(summary(events)).toEqual([
      ['tracking', false, 2100],
      ['tail', false, 2216],
      ['sliderEnd', false, 2252],
      ['judgement', 100, 2252],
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
    expect(summary(frame(game, 1500, 0, 0))).toEqual([
      ['repeat', false, 1500],
      ['comboBreak', 1, 1500],
    ]);
  });

  /** Plays a slider hitting exactly the points named, then lets no frame follow. */
  function play(map: typeof LONG, hits: { head: boolean; from: number; to: number }): Game {
    const game = makeGame(map, { mods: applied('NF') });
    if (hits.head) click(game, 1000, 100, 100);
    if (hits.to > hits.from) {
      follow(game, hits.from, hits.to, ['k2']);
      follow(game, hits.to, hits.to + 1, []);
    }
    game.endInput(5000);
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
    ['3 of 3', { head: true, from: 1001, to: 1714 }, [true, true, true], 300],
    ['2 of 3', { head: true, from: 1001, to: 1600 }, [true, true, false], 100],
    ['1 of 3', { head: true, from: 0, to: 0 }, [true, false, false], 50],
    ['0 of 3', { head: false, from: 0, to: 0 }, [false, false, false], 0],
  ] as const)('three-point slider with %s points', (_name, hits, points, result) => {
    const game = play(THREE_POINTS, hits);
    expect(game.objects[0]).toMatchObject({ points, result });
  });

  it('a slider with no point hit is a miss and counts as one', () => {
    const game = makeGame(LONG, { mods: applied('NF') });
    game.endInput(5000);
    expect(game.counts).toEqual({ count300: 0, count100: 0, count50: 0, countMiss: 1 });
    expect(game.accuracy).toBe(0);
  });
});

describe('slider: failing and releasing', () => {
  it('stops tracking, and says so, when the player fails while tracking', () => {
    // With SD a circle missed during the slider fails the player: it is at
    // 1500 elsewhere, missed at the first frame after 1620.5.
    const game = makeGame(
      { hitObjects: ['100,100,1000,2,0,L|450:100,1,350', '400,300,1500,1,0'] },
      { mods: applied('SD') },
    );
    const events = clickAndFollow(game, 1700);
    expect(game.failed).toBe(true);
    expect(game.objects[0]).toMatchObject({ tracking: false });
    expect(summary(events).slice(-6)).toEqual([
      ['tick', true, 1500],
      ['judgement', 0, 1624],
      ['comboBreak', 2, 1624],
      ['tracking', false, 1624],
      ['failed', 1624],
      // The fail animation lets the slider end: 2 of its 4 points, a 100.
      ['judgement', 100, 2249],
    ]);
    expect(ofType(events, 'sliderEnd')).toEqual([]);
  });

  it('releaseAll lets go of every source', () => {
    const game = makeGame(LONG);
    clickAndFollow(game, 1100);
    follow(game, 1100, 1200, ['k1', 'k2']);
    expect(game.held).toBe(true);
    expect(summary(game.releaseAll(1200))).toEqual([['tracking', false, 1200]]);
    expect(game.held).toBe(false);
    expect(game.releaseAll(1210)).toEqual([]);
    // The sources can be pressed again.
    follow(game, 1212, 1300, []);
    expect(summary(follow(game, 1300, 1301, ['k1']))).toEqual([['tracking', true, 1300]]);
  });
});
