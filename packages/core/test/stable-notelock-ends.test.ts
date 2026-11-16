import { describe, expect, it } from 'vitest';
import { createGame } from '../src/game/game.ts';
import type { Game } from '../src/game/game.ts';
import type { GameEvent } from '../src/game/types.ts';
import { createRules } from '../src/rules/create.ts';
import type { InputSource } from '../src/types.ts';
import { judgements, makeMap, ofType } from './game-helpers.ts';
import type { MapOptions } from './game-helpers.ts';
import { applied } from './mods.ts';

// Whether an earlier slider or spinner still locks the objects after it
// depends on when stable judges its end: from build 2019-05-06 only at replay
// frames, after that frame's clicks; before it, in between frames.

/** From the build that judges deadlines at frames only. */
const NEW = 20190506;
/** The last build before it. */
const OLD = 20190505;

/** The slider (28 px, 100 ms at 0.28 px/ms): head 1000, tail 1063, end 1099 (stable's time). */
const SLIDER = '100,100,1000,2,0,L|128:100,1,28';
/** The spinner: 1000 to 1100. */
const SPINNER = '256,192,1000,12,0,1100';
/** A circle that the end of either locks: it starts more than 3 ms after the end. */
const CIRCLE = '300,300,1200,1,0';

function play(map: MapOptions, replayVersion: number): Game {
  const rules = createRules({ client: 'stable', mods: applied('NF'), replayVersion });
  return createGame(makeMap(map, rules.mods), { rules });
}

/** A frame with the cursor at (`x`, `y`) and `keys` held. */
function frame(
  game: Game,
  time: number,
  x: number,
  y: number,
  keys: readonly InputSource[] = [],
): GameEvent[] {
  return game.applyFrame({ time, position: { x, y }, keys });
}

/** Follows the slider from its head to a frame on its tail with k1 held. */
function followSlider(game: Game): void {
  frame(game, 1000, 100, 100, ['k1']);
  frame(game, 1070, 128, 100, ['k1']);
}

/** What plays an object from its start up to just before its end. */
type Start = (game: Game) => void;

const CASES: ['slider' | 'spinner', string, Start][] = [
  ['slider', SLIDER, followSlider],
  ['spinner', SPINNER, (game) => void frame(game, 1000, 256, 192)],
];

describe.each(CASES)(
  'notelock behind a %s whose end falls between frames',
  (kind, first, start) => {
    const map = { hitObjects: [first, CIRCLE] };
    const nextClick = (game: Game, time: number): GameEvent[] =>
      frame(game, time, 300, 300, ['k2']);

    it('still locks the circle for the click at the first frame after the end', () => {
      const game = play(map, NEW);
      start(game);
      const events = nextClick(game, 1195);
      expect(ofType(events, 'shake')).toMatchObject([{ objectIndex: 1, reason: 'notelock' }]);
      // The end is judged at that frame, after the click.
      expect(judgements(events)).toMatchObject([{ objectKind: kind, time: 1195 }]);
      expect(game.objects[1]!.result).toBeNull();
      // The click is gone with the frame, but the circle is free from then on.
      frame(game, 1196, 300, 300, []);
      expect(judgements(nextClick(game, 1197))).toMatchObject([{ objectIndex: 1, result: 300 }]);
    });

    it('does not lock the circle once an earlier frame has judged the end', () => {
      const game = play(map, NEW);
      start(game);
      expect(judgements(frame(game, 1110, 300, 300, []))).toMatchObject([{ objectKind: kind }]);
      const events = nextClick(game, 1195);
      expect(ofType(events, 'shake')).toEqual([]);
      expect(judgements(events)).toMatchObject([{ objectIndex: 1, result: 300 }]);
    });

    it('does not lock the circle in an older build, which judges the end in between frames', () => {
      const game = play(map, OLD);
      start(game);
      const events = nextClick(game, 1195);
      expect(ofType(events, 'shake')).toEqual([]);
      expect(judgements(events)).toMatchObject([
        { objectKind: kind, time: kind === 'slider' ? 1099 : 1100 },
        { objectIndex: 1, result: 300 },
      ]);
    });

    it('locks the circle in an older build only for a click at the very time of the end', () => {
      const end = kind === 'slider' ? 1099 : 1100;
      const game = play(map, OLD);
      start(game);
      const events = nextClick(game, end);
      expect(ofType(events, 'shake')).toMatchObject([{ objectIndex: 1, reason: 'notelock' }]);
      expect(judgements(events)).toMatchObject([{ objectKind: kind, time: end }]);
    });
  },
);

describe('the time a slider is judged as over', () => {
  it('is the first frame at or after its end, in a build that judges at frames', () => {
    const game = play({ hitObjects: [SLIDER] }, NEW);
    followSlider(game);
    expect(judgements(frame(game, 1098, 128, 100, ['k1']))).toEqual([]);
    expect(judgements(frame(game, 1099, 128, 100, ['k1']))).toMatchObject([
      { objectKind: 'slider', time: 1099, result: 300 },
    ]);
  });

  it('is its end, in a build that judges between frames', () => {
    const game = play({ hitObjects: [SLIDER] }, OLD);
    followSlider(game);
    expect(judgements(frame(game, 1150, 128, 100, ['k1']))).toMatchObject([
      { objectKind: 'slider', time: 1099, result: 300 },
    ]);
  });
});

describe('a click in a frame that comes back in time', () => {
  // A circle at 1000. A frame at 1100 comes first; the frame after it holds
  // the key from the time stamp 1002, so the click is timed by that stamp.
  it('is timed by the frame time stamp, and judged at the latest time', () => {
    const game = play({ hitObjects: ['100,100,1000,1,0'] }, NEW);
    frame(game, 900, 400, 300, []);
    frame(game, 1100, 400, 300, []);
    const events = game.applyFrame({
      time: 1100,
      recordedTime: 1002,
      position: { x: 100, y: 100 },
      keys: ['k1'],
    });
    expect(judgements(events)).toMatchObject([{ objectIndex: 0, result: 300, time: 1100 }]);
    expect(ofType(events, 'judgement')[0]).toMatchObject({ hitOffset: 2 });
  });
});

describe('a slider whose points all come due in one gap between frames', () => {
  // 350 px at 0.28 px/ms: head 1000, ticks 1500 and 2000, tail 2213 (36 ms
  // before the end), end 2249. The next frame after the head's is at 2300,
  // so every point is due by then; a frame judges one point of a slider, and
  // the end waits for the points: ticks at 2300 and 2316, the tail and the
  // end at 2332. A circle at 2400 stays locked behind the slider until that
  // frame has judged the end.
  const map = { hitObjects: ['100,100,1000,2,0,L|450:100,1,350', '300,300,2400,1,0'] };

  it('judges the end after the last point, one frame each, and locks the next object meanwhile', () => {
    const game = play(map, NEW);
    frame(game, 1000, 100, 100, ['k1']);
    frame(game, 1100, 128, 100, ['k1']);
    const points: string[] = [];
    let locked = 0;
    let ended = 0;
    // k2 goes down on the circle at every other frame, and up in between.
    for (let time = 2300; time <= 2380; time += 16) {
      const down = (time - 2300) % 32 === 0;
      const events = frame(game, time, 300, 300, down ? ['k2'] : []);
      for (const event of ofType(events, 'sliderPoint')) points.push(`${time} ${event.kind}`);
      locked += ofType(events, 'shake').length;
      if (judgements(events).some((event) => event.objectKind === 'slider')) ended = time;
    }
    expect(points).toEqual(['2300 tick', '2316 tick', '2332 tail']);
    expect(ended).toBe(2332);
    // The clicks at 2300, 2332 and 2364: the first two come before the end is judged
    // (a frame judges its clicks first); without the wait the one at 2332 would hit.
    expect(locked).toBe(2);
    expect(game.objects[1]!.result).not.toBeNull();
  });
});

describe('a frame that comes back in time', () => {
  // 350 px from (100, 100): the ball is at x = 100 + 0.28 (t - 1000).
  const map = { hitObjects: ['100,100,1000,2,0,L|450:100,1,350'] };

  it('does not drop the tracking of a slider with its earlier cursor', () => {
    const game = play(map, NEW);
    frame(game, 1000, 100, 100, ['k1']);
    frame(game, 1480, 100 + 0.28 * 480, 100, ['k1']);
    // The cursor of a frame stamped 1400 is far off; it is not tracking evidence.
    const back = game.applyFrame({
      time: 1480,
      recordedTime: 1400,
      position: { x: 400, y: 380 },
      keys: ['k1'],
    });
    expect(ofType(back, 'sliderTracking')).toEqual([]);
    const next = frame(game, 1520, 100 + 0.28 * 520, 100, ['k1']);
    expect(ofType(next, 'sliderTracking')).toEqual([]);
    const state = game.objects[0]!;
    expect(state.kind === 'slider' && state.tracking).toBe(true);
  });
});
