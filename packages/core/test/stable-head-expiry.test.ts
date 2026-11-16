import { describe, expect, it } from 'vitest';
import { createGame } from '../src/game/game.ts';
import type { Game } from '../src/game/game.ts';
import type { GameEvent } from '../src/game/types.ts';
import { createRules } from '../src/rules/create.ts';
import { makeMap, ofType } from './game-helpers.ts';
import { applied } from './mods.ts';

// A slider whose head nobody clicks expires at the first whole millisecond
// after the whole-millisecond 50 window (at OD 8: 120 ms, so at 121). A frame
// judges what is due in order of time, and at the same millisecond a scoring
// point goes before the expiry.
//
// Heads at 1000 on a slider 44 px long (0.28 px/ms): it ends at 1157 (stable
// takes the last whole millisecond before 1157.14) and its tail is judged at
// 1121 = end - 36, the millisecond the head expires at. At 44.5 px it ends
// at 1158 and the tail is judged at 1122, a millisecond after the head
// expires.

function play(pixelLength: number): Game {
  const rules = createRules({ client: 'stable', mods: applied('NF') });
  const map = makeMap({ hitObjects: [`100,100,1000,2,0,L|300:100,1,${pixelLength}`] }, rules.mods);
  return createGame(map, { rules });
}

/** The scoring points a frame at `time` judges, in order, after the key was held on the ball. */
function pointsAt(game: Game, time: number): string[] {
  // The key goes down away from the head, then the cursor comes onto the ball.
  game.applyFrame({ time: 900, position: { x: 400, y: 300 }, keys: ['k1'] });
  game.applyFrame({ time: 1050, position: { x: 100 + 0.28 * 50, y: 100 }, keys: ['k1'] });
  const events: GameEvent[] = game.applyFrame({
    time,
    position: { x: 100 + 0.28 * 115, y: 100 },
    keys: ['k1'],
  });
  return ofType(events, 'sliderPoint').map((event) => `${event.kind}:${event.hit}`);
}

describe('a slider head that expires in the frame its tail is judged in', () => {
  it('is missed after the tail when both are due the same millisecond', () => {
    expect(pointsAt(play(44), 1125)).toEqual(['tail:true', 'head:false']);
  });

  it('is missed before the tail when it expired a millisecond earlier', () => {
    expect(pointsAt(play(44.5), 1125)).toEqual(['head:false', 'tail:true']);
  });
});

describe('the hit windows', () => {
  it('give the expiry at the whole millisecond after the 50 window', () => {
    const rules = createRules({ client: 'stable' });
    const beatmap = makeMap({ hitObjects: ['100,100,1000,1,0'] });
    expect(rules.hitWindows(beatmap.difficulty).missAfter).toBe(121);
  });
});
