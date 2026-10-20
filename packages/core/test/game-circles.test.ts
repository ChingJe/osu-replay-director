import { describe, expect, it } from 'vitest';
import { RADIUS, click, judgements, makeGame, ofType } from './game-helpers.ts';
import { applied } from './mods.ts';

// One circle at (100, 100), time 1000. OD 8: windows of 32 / 76 / 120 whole
// milliseconds (31.5 / 75.5 / 119.5 compared with <), missed after 120.5.
// AR 9: preempt 600.
const ONE = { hitObjects: ['100,100,1000,1,0'] };

describe('circle judgement: hit windows', () => {
  it.each([
    [0, 300],
    [31, 300],
    [-31, 300],
    [32, 100],
    [-32, 100],
    [75, 100],
    [-75, 100],
    [76, 50],
    [-76, 50],
    [119, 50],
    [-119, 50],
  ])('a click with error %d ms gives %d', (error, result) => {
    const game = makeGame(ONE);
    const events = click(game, 1000 + error, 100, 100);
    expect(judgements(events)).toEqual([
      {
        type: 'judgement',
        time: 1000 + error,
        objectIndex: 0,
        objectKind: 'circle',
        result,
        position: { x: 100, y: 100 },
        scoreGained: result,
        combo: 1,
        hitOffset: error,
        hitResult: result,
      },
    ]);
    expect(game.objects[0]).toEqual({
      kind: 'circle',
      result,
      judgedTime: 1000 + error,
    });
    expect(game.finished).toBe(true);
    expect(events.at(-1)).toEqual({ type: 'completed', time: 1000 + error });
  });

  it('misses the circle at the first frame after the 50 window', () => {
    const game = makeGame(ONE, { mods: applied('NF') });
    // Time alone judges nothing: only frames do.
    expect(game.advance(2000)).toEqual([]);
    const game2 = makeGame(ONE, { mods: applied('NF') });
    expect(game2.moveCursor(1120, 0, 0)).toEqual([]);
    expect(game2.objects[0]!.result).toBeNull();
    const events = game2.moveCursor(1121, 0, 0);
    expect(judgements(events)).toMatchObject([{ time: 1121, result: 0, scoreGained: 0, combo: 0 }]);
    // A miss has no timing error to show.
    expect(judgements(events)[0]).not.toHaveProperty('hitOffset');
    expect(judgements(events)[0]).not.toHaveProperty('hitResult');
    expect(game2.counts.countMiss).toBe(1);
  });

  it('a click exactly at the end of the 50 window is too late', () => {
    const game = makeGame(ONE, { mods: applied('NF') });
    const events = click(game, 1120, 100, 100);
    expect(judgements(events)).toMatchObject([{ time: 1120, result: 0 }]);
    expect(ofType(events, 'shake')).toEqual([]);
  });
});

describe('circle judgement: early clicks', () => {
  it.each([-120, -200, -399.999])('a click %d ms early is a miss', (error) => {
    const game = makeGame(ONE, { mods: applied('NF') });
    const events = click(game, 1000 + error, 100, 100);
    expect(judgements(events)).toMatchObject([{ time: 1000 + error, result: 0 }]);
    expect(ofType(events, 'shake')).toEqual([]);
    // The object is gone: clicking on time does nothing more.
    expect(click(game, 1000, 100, 100)).toEqual([]);
    expect(game.counts).toEqual({ count300: 0, count100: 0, count50: 0, countMiss: 1 });
  });

  it.each([-400, -500, -600])('a click %d ms early only shakes the circle', (error) => {
    const game = makeGame(ONE);
    const events = click(game, 1000 + error, 100, 100);
    expect(events).toEqual([
      { type: 'shake', time: 1000 + error, objectIndex: 0, reason: 'early' },
    ]);
    expect(game.objects[0]!.result).toBeNull();
    // It can still be hit.
    expect(judgements(click(game, 1000, 100, 100))).toMatchObject([{ result: 300 }]);
  });

  it('does not shake a circle that is not visible yet', () => {
    const game = makeGame(ONE);
    expect(click(game, 399, 100, 100)).toEqual([]);
    expect(click(game, 400, 100, 100)).toMatchObject([{ type: 'shake' }]);
  });
});

describe('circle judgement: position', () => {
  it('hits at exactly one radius from the centre', () => {
    const game = makeGame(ONE);
    expect(judgements(click(game, 1000, 100 + RADIUS, 100))).toMatchObject([{ result: 300 }]);
  });

  it('ignores a click just outside the circle', () => {
    const game = makeGame(ONE);
    expect(click(game, 1000, 100 + RADIUS + 0.01, 100)).toEqual([]);
    expect(game.objects[0]!.result).toBeNull();
  });

  it('clicks where the cursor is, not where it was', () => {
    const game = makeGame(ONE);
    game.moveCursor(900, 100, 100);
    game.moveCursor(950, 300, 300);
    expect(game.press(1000, 'k1')).toEqual([]);
    game.release(1001, 'k1');
    game.moveCursor(1002, 100, 100);
    expect(judgements(game.press(1003, 'k1'))).toMatchObject([{ result: 300 }]);
  });

  it('uses the cursor option until the first move', () => {
    const game = makeGame(ONE, { cursor: { x: 100, y: 100 } });
    expect(judgements(game.press(1000, 'k1'))).toMatchObject([{ result: 300 }]);
  });
});

describe('notelock', () => {
  // A at (100, 100) time 1000, B at (300, 100) time 1100.
  const TWO = { hitObjects: ['100,100,1000,1,0', '300,100,1100,1,0'] };

  it('shakes a later circle clicked while an earlier one is unjudged', () => {
    const game = makeGame(TWO, { mods: applied('NF') });
    const events = click(game, 1100, 300, 100);
    expect(events).toEqual([{ type: 'shake', time: 1100, objectIndex: 1, reason: 'notelock' }]);
    expect(game.objects[1]!.result).toBeNull();
  });

  it('unlocks the later circle once the earlier one is hit', () => {
    const game = makeGame(TWO);
    expect(judgements(click(game, 1000, 100, 100))).toMatchObject([{ objectIndex: 0 }]);
    expect(judgements(click(game, 1100, 300, 100))).toMatchObject([
      { objectIndex: 1, result: 300, combo: 2 },
    ]);
  });

  it('unlocks the later circle once the earlier one is missed', () => {
    const game = makeGame(TWO, { mods: applied('NF') });
    // A's deadline has passed at 1125, but a frame judges deadlines after its
    // clicks: the click on B still finds A unjudged.
    const events = game.applyFrame({ time: 1125, position: { x: 300, y: 100 }, keys: ['k1'] });
    expect(events).toMatchObject([
      { type: 'shake', objectIndex: 1, reason: 'notelock' },
      { type: 'judgement', objectIndex: 0, time: 1125, result: 0 },
    ]);
    expect(judgements(click(game, 1126, 300, 100, 'k2'))).toMatchObject([
      { objectIndex: 1, time: 1126, result: 300 },
    ]);
  });

  it('does not shake a later circle that is not visible yet', () => {
    const game = makeGame({ hitObjects: ['100,100,1000,1,0', '300,100,3000,1,0'] });
    expect(click(game, 900, 300, 100)).toEqual([]);
  });

  it('gives one click to one circle only', () => {
    // Two circles on the same spot (stacking disabled by the helper).
    const game = makeGame({ hitObjects: ['100,100,1000,1,0', '100,100,1050,1,0'] });
    expect(judgements(click(game, 1020, 100, 100))).toMatchObject([{ objectIndex: 0 }]);
    expect(game.objects[1]!.result).toBeNull();
    expect(judgements(click(game, 1040, 100, 100, 'k2'))).toMatchObject([{ objectIndex: 1 }]);
  });

  it('applies the early-miss rule to the earliest circle before considering later ones', () => {
    const game = makeGame(TWO, { mods: applied('NF') });
    // Click on A 150 ms early: A is missed, B untouched.
    expect(judgements(click(game, 850, 100, 100))).toMatchObject([{ objectIndex: 0, result: 0 }]);
    // B is now the earliest; 250 ms early is inside the 400 ms miss range.
    expect(judgements(click(game, 851, 300, 100))).toMatchObject([{ objectIndex: 1, result: 0 }]);
  });

  it('a spinner does not lock the objects after it', () => {
    const game = makeGame({ hitObjects: ['256,192,1000,12,0,2000', '100,100,1500,1,0'] });
    expect(judgements(click(game, 1500, 100, 100))).toMatchObject([
      { objectIndex: 1, result: 300 },
    ]);
  });
});

describe('click sources', () => {
  const STREAM = {
    hitObjects: ['100,100,1000,1,0', '150,100,1100,1,0', '200,100,1200,1,0', '250,100,1300,1,0'],
  };

  it('two alternating, overlapping sources each click', () => {
    const game = makeGame(STREAM);
    const hits: number[] = [];
    const note = (events: ReturnType<typeof game.press>): void => {
      for (const event of judgements(events)) hits.push(event.objectIndex);
    };
    game.moveCursor(1000, 100, 100);
    note(game.press(1000, 'k1'));
    expect(game.held).toBe(true);
    game.moveCursor(1100, 150, 100);
    note(game.press(1100, 'k2')); // k1 still down
    note(game.release(1150, 'k1'));
    expect(game.held).toBe(true); // k2 still down
    game.moveCursor(1200, 200, 100);
    note(game.press(1200, 'k1'));
    note(game.release(1250, 'k2'));
    note(game.release(1260, 'k1'));
    expect(game.held).toBe(false);
    game.moveCursor(1300, 250, 100);
    note(game.press(1300, 'k2'));
    expect(hits).toEqual([0, 1, 2, 3]);
    expect(game.counts.count300).toBe(4);
    expect(game.maxCombo).toBe(4);
  });

  it('ignores a repeated press of a source that is already down', () => {
    const game = makeGame(STREAM);
    game.moveCursor(1000, 100, 100);
    expect(judgements(game.press(1000, 'k1'))).toHaveLength(1);
    game.moveCursor(1100, 150, 100);
    expect(game.press(1100, 'k1')).toEqual([]);
    expect(game.objects[1]!.result).toBeNull();
  });

  it('ignores the release of a source that is not down', () => {
    const game = makeGame(STREAM);
    game.press(500, 'k1');
    expect(game.release(600, 'k2')).toEqual([]);
    expect(game.held).toBe(true);
  });

  it('supports four sources', () => {
    const game = makeGame(STREAM);
    const sources = ['k1', 'k2', 'm1', 'm2'];
    sources.forEach((source, i) => {
      game.moveCursor(1000 + i * 100, 100 + i * 50, 100);
      game.press(1000 + i * 100, source);
    });
    expect(game.counts.count300).toBe(4);
    expect(game.finished).toBe(true);
  });
});

describe('time handling', () => {
  it('treats a time in the past as the current time', () => {
    const game = makeGame(ONE);
    game.advance(1010);
    const events = click(game, 900, 100, 100);
    expect(judgements(events)).toMatchObject([{ time: 1010, result: 300 }]);
    expect(game.time).toBe(1010);
  });

  it('rejects NaN', () => {
    const game = makeGame(ONE);
    expect(() => game.advance(Number.NaN)).toThrow(RangeError);
  });

  it('once no frame follows, judges everything at its own time, in order', () => {
    const map = {
      hitObjects: [
        '100,100,1000,1,0',
        '100,200,2000,2,0,L|450:200,1,350', // ticks 2500, 3000; end 3250
        '256,192,4000,12,0,5000',
        '100,100,6000,1,0',
      ],
    };
    const game = makeGame(map, { mods: applied('NF') });
    const events = game.endInput(1_000_000);
    // Deadlines 120.5 ms after the objects; stable's slider times are the
    // whole milliseconds before the exact ones: ticks 2499 and 2999, the end
    // 3249 and the tail 36 ms before it.
    expect(events.map((event) => [event.type, event.time])).toEqual([
      ['judgement', 1120.5],
      ['sliderPoint', 2120.5], // head
      ['sliderPoint', 2499],
      ['sliderPoint', 2999],
      ['sliderPoint', 3213],
      ['sliderEnd', 3249],
      ['judgement', 3249],
      ['judgement', 5000],
      ['judgement', 6120.5],
      ['completed', 6120.5],
    ]);
    // The clock stops when the game ends.
    expect(game.time).toBe(6120.5);
    expect(game.counts.countMiss).toBe(4);

    // The same in small steps gives the same state.
    const again = makeGame(map, { mods: applied('NF') });
    const steppedEvents = [...again.endInput(0)];
    for (let time = 0; time <= 7000; time += 7) steppedEvents.push(...again.advance(time));
    steppedEvents.push(...again.advance(1_000_000));
    expect(steppedEvents).toEqual(events);
    expect(again.snapshot()).toEqual(game.snapshot());
  });

  it('ignores everything after completion', () => {
    const game = makeGame(ONE);
    click(game, 1000, 100, 100);
    expect(game.finished).toBe(true);
    const before = game.snapshot();
    expect(game.advance(5000)).toEqual([]);
    expect(game.moveCursor(5000, 1, 1)).toEqual([]);
    expect(game.press(5000, 'k1')).toEqual([]);
    expect(game.snapshot()).toEqual(before);
  });

  it('snapshots are independent, serialisable copies', () => {
    const game = makeGame({ hitObjects: ['100,100,1000,1,0', '100,200,2000,2,0,L|450:200,1,350'] });
    game.advance(0);
    const snapshot = game.snapshot();
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
    click(game, 1000, 100, 100);
    expect(snapshot.score).toBe(0);
    expect(snapshot.objects[0]!.result).toBeNull();
    expect(game.snapshot().objects[0]!.result).toBe(300);
  });
});
