/**
 * The count of slider breaks of a play (`sliderBreaksUntilFail`), on plays of the real engine under
 * each client's rules: which missed part of a slider breaks the combo is the engine's (both
 * clients keep the combo through a missed tail; lazer's Strict mod breaks it), and the count
 * only has to take the engine's combo breaks that no missed object caused, up to the fail.
 */
import { describe, expect, it } from 'vitest';
import { comboBreaksOf, sliderBreaksUntilFail } from '../src/game/combo-breaks.ts';
import type { Game } from '../src/game/game.ts';
import type { GameEvent, GameFrame } from '../src/game/types.ts';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import { makeGame, sliderOf } from './game-helpers.ts';
import { frame as lazerFrame, lazerGame } from './lazer-helpers.ts';

// 350 px at 0.28 px/ms: head 1000, ticks 1500 and 2000, the tail near 2213, the end 2249.
const MAP = { hitObjects: ['100,100,1000,2,0,L|450:100,1,350', '300,300,3000,1,0'] };

/**
 * The frames of a play that clicks the head, follows the ball until `until` and then lets go of
 * it.
 */
function framesLosingTheBallAt(game: Game, until: number): GameFrame[] {
  const slider = sliderOf(game);
  const frames: GameFrame[] = [lazerFrame(1000, 100, 100), lazerFrame(1000, 100, 100, ['k1'])];
  for (let time = 1004; time < 2300; time += 4) {
    if (time < until) {
      const ball = sliderBallPositionAt(slider, time);
      frames.push(lazerFrame(time, ball.x, ball.y, ['k1']));
    } else frames.push(lazerFrame(time, 0, 0, ['k1']));
  }
  return frames;
}

function eventsOf(game: Game, frames: readonly GameFrame[]): GameEvent[] {
  return [...frames.flatMap((f) => game.applyFrame(f)), ...game.endInput(2400)];
}

describe('the slider breaks of a play', () => {
  it('count a missed tick once, under both clients', () => {
    for (const make of [() => makeGame(MAP), () => lazerGame(MAP)]) {
      const game = make();
      const events = eventsOf(game, framesLosingTheBallAt(game, 1400));
      expect(sliderBreaksUntilFail(events).length).toBe(1);
      expect(sliderBreaksUntilFail(events).every((info) => !info.byMiss)).toBe(true);
    }
  });

  it('do not count a missed tail, which keeps the combo under both clients', () => {
    for (const game of [makeGame(MAP), lazerGame(MAP)]) {
      const events = eventsOf(game, framesLosingTheBallAt(game, 2150));
      // The tail really was missed, and no combo broke because of it.
      expect(
        events.some((event) => event.type === 'sliderPoint' && event.kind === 'tail' && !event.hit),
      ).toBe(true);
      expect(sliderBreaksUntilFail(events)).toEqual([]);
    }
  });

  it('is the comboBreaksOf that no missed object caused', () => {
    const game = makeGame(MAP);
    const events = eventsOf(game, framesLosingTheBallAt(game, 1400));
    expect(sliderBreaksUntilFail(events)).toEqual(
      comboBreaksOf(events).filter((info) => !info.byMiss),
    );
  });

  it('stop at the fail, whatever the engine breaks after it', () => {
    const events: GameEvent[] = [
      { type: 'comboBreak', time: 100, combo: 5 },
      { type: 'failed', time: 150 },
      { type: 'comboBreak', time: 200, combo: 7 },
    ];
    expect(sliderBreaksUntilFail(events).map((info) => info.time)).toEqual([100]);
  });
});
