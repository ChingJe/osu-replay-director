/** Lazer's spinners: where the turning starts and the bonus rotations not spun. */
import { describe, expect, it } from 'vitest';
import type { Game } from '../src/game/game.ts';
import { frame, lazerGame, play } from './lazer-helpers.ts';

// A 2-second spinner at OD 8: 6 rotations required, 8 small and 5 large
// bonus ticks (410 rpm for everything).
const spinner = { hitObjects: ['256,192,1000,12,0,3000'] };

function rotation(game: Game): number {
  const state = game.objects[0]!;
  return state.kind === 'spinner' ? state.totalRotation : Number.NaN;
}

describe("lazer's spinners", () => {
  it('turn from where the cursor was at the frame before the start', () => {
    // Above the centre before the start, right of it at the first frame
    // after: a quarter turn.
    const game = lazerGame(spinner);
    for (const at of [frame(990, 256, 92, ['left']), frame(1010, 356, 192, ['left'])]) {
      game.applyFrame(at);
    }
    expect(rotation(game)).toBeCloseTo(Math.PI / 2, 5);
  });

  it('count the bonus ticks of the rotations not spun as ignored misses', () => {
    const game = lazerGame(spinner);
    play(game, [frame(900, 0, 0), frame(3100, 0, 0)]);
    expect(game.statistics[0]).toBe(1);
    expect(game.statistics.ignoreMiss).toBe(13);
  });

  it('show the bonus counter of the rotations beyond the requirement, up to the maximum', () => {
    // 500 rpm for the whole spinner: every rotation is spun, 13 ticks.
    const game = lazerGame(spinner);
    const radiansPerMs = (500 * 2 * Math.PI) / 60000;
    const frames = [];
    for (let time = 900; time <= 3100; time += 10) {
      const angle = radiansPerMs * (time - 1000);
      frames.push(frame(time, 256 + 80 * Math.cos(angle), 192 + 80 * Math.sin(angle), ['left']));
    }
    const spins = play(game, frames).filter((event) => event.type === 'spinnerSpin');
    const bonus = spins.filter((event) => event.bonus);
    // Ticks 9 to 13 are the large bonuses; the counter shows 50 points for each so far.
    expect(spins).toHaveLength(13);
    expect(bonus.map((event) => event.bonusScore)).toEqual([50, 100, 150, 200, 250]);
    expect(bonus.map((event) => event.bonusMax)).toEqual([false, false, false, false, true]);
    // The two rotations between the requirement and the bonus show no bonus.
    expect(spins.filter((event) => !event.bonus).every((event) => event.bonusScore === 0)).toBe(
      true,
    );
  });
});
