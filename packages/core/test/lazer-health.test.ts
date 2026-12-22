/** Lazer's health and failing: drain, combo ends, the fail conditions of the mods. */
import { describe, expect, it } from 'vitest';
import type { GameFrame } from '../src/game/types.ts';
import type { AppliedMod } from '../src/mods.ts';
import { lazerCombos } from '../src/rules/lazer/health.ts';
import { makeMap } from './game-helpers.ts';
import { frame, lazerGame, play, results, tap } from './lazer-helpers.ts';
import { applied } from './mods.ts';

/** Circles every 500 ms from 1000, along y = 100. */
const circles = (count: number, hp = 6) => ({
  hp,
  hitObjects: Array.from({ length: count }, (_v, i) => `${100 + i * 10},100,${1000 + i * 500},1,0`),
});
/** Taps every circle of `circles` from index `from` on. */
const tapAll = (count: number, from = 0) =>
  Array.from({ length: count - from }, (_v, j) =>
    tap(1000 + (j + from) * 500, 100 + (j + from) * 10, 100),
  ).flat();

describe("lazer's combo flags for health", () => {
  // The flags osu!lazer 2026.1124.0 gives this beatmap (`NewCombo`, `LastInCombo`); its decoder
  // forces a combo after a break since 2023.1127.0 (`LegacyBeatmapDecoder.postProcessBreaks`).
  it('start combos on the first object, after spinners, after breaks and by flag', () => {
    const map = makeMap({
      events: ['2,1800,4800', '2,6100,7900'],
      hitObjects: [
        '100,100,1000,1,0',
        '100,100,1500,12,0,1700',
        '100,100,2000,1,0',
        '100,100,5000,1,0',
        '100,100,5500,5,0',
        '100,100,6000,1,0',
        '256,192,8000,8,0,8500',
        '100,100,9000,1,0',
      ],
    });
    expect(lazerCombos(map)).toEqual([
      { newCombo: true, lastInCombo: false },
      // The spinner carries its flag but starts no numbered combo; the
      // circle after it starts one, which ends the spinner's.
      { newCombo: true, lastInCombo: true },
      { newCombo: true, lastInCombo: true },
      // After the break.
      { newCombo: true, lastInCombo: true },
      { newCombo: true, lastInCombo: false },
      // A spinner follows, which ends no combo.
      { newCombo: false, lastInCombo: false },
      // The second break forces the flag on the spinner too.
      { newCombo: true, lastInCombo: true },
      // The last object of the beatmap ends no combo.
      { newCombo: true, lastInCombo: false },
    ]);
  });
});

describe("lazer's health", () => {
  it('does not move in a gap between objects, however many breaks are in it', () => {
    const row = (from: number) =>
      Array.from({ length: 6 }, (_v, i) => ({ time: from + i * 500, x: 100 + i * 10 }));
    const healthInTheGap = (events: string[]): number[] => {
      const game = lazerGame({
        hp: 8,
        events,
        hitObjects: [...row(1000), ...row(13500)].map(({ time, x }) => `${x},100,${time},1,0`),
      });
      // One circle is missed, so that the health is not at its top.
      const hit = row(1000).filter((_circle, i) => i !== 3);
      const frames = hit.flatMap(({ time, x }) => tap(time, x, 100));
      for (const at of frames) game.applyFrame(at);
      return [4000, 6000, 8000, 10_000, 13_400].map((time) => {
        game.applyFrame(frame(time, 0, 0));
        return game.health;
      });
    };
    const one = healthInTheGap(['2,3700,13000']);
    expect(one[0]).toBeGreaterThan(0.1);
    expect(one[0]).toBeLessThan(0.95);
    expect(new Set(one).size).toBe(1);
    expect(healthInTheGap(['2,3700,7000', '2,8000,13000'])).toEqual(one);
    expect(healthInTheGap(['2,3700,9000', '2,5000,13000'])).toEqual(one);
  });

  it('drains between objects, and gains on hits', () => {
    const game = lazerGame(circles(4, 8));
    play(game, [...tap(1000, 100, 100), frame(2400, 0, 0)]);
    // Two circles missed and 1.4 s of drain.
    expect(game.health).toBeLessThan(0.7);
    // The same with the two circles hit: their gains instead of the misses' losses.
    const hit = lazerGame(circles(4, 8));
    play(hit, [...tapAll(3), frame(2400, 0, 0)]);
    expect(hit.health).toBeGreaterThan(game.health + 0.3);
    const drained = lazerGame(circles(4, 8));
    play(drained, [...tap(1000, 100, 100), frame(1990, 0, 0)]);
    // Drained during the half second before the second circle's time.
    expect(drained.health).toBeLessThan(1);
  });

  it('gives a bonus to a hit that ends a combo', () => {
    // A miss first lowers the bar. Then a combo of two: the first hit gains
    // 0.03, the second ends the combo and gains 0.07 more for its perfect combo.
    const map = {
      hp: 5,
      hitObjects: [
        '100,100,1000,1,0',
        '110,100,1500,5,0',
        '120,100,1600,1,0',
        '130,100,2000,5,0',
        '140,100,2100,1,0',
      ],
    };
    const game = lazerGame(map);
    const healthAfter = (frames: readonly GameFrame[]) => {
      for (const at of frames) game.applyFrame(at);
      return game.health;
    };
    const missed = healthAfter([frame(1300, 0, 0)]);
    const first = healthAfter(tap(1500, 110, 100)) - missed;
    const second = healthAfter(tap(1600, 120, 100)) - (missed + first);
    expect(second - first).toBeGreaterThan(0.065);
  });

  it('multiplies the gains of Classic health to leave enough recovery', () => {
    // At HP 0 the classic processor needs 0.04 of recovery per object, more
    // than a 300's 0.03: its gains are multiplied until there is. A miss
    // first lowers the bar; the 300 after it gains more than 0.03 despite
    // the drain.
    const game = lazerGame(circles(10, 0), [{ acronym: 'CL', settings: { classic_health: true } }]);
    game.applyFrame(frame(1300, 0, 0));
    const missed = game.health;
    for (const at of tap(1500, 110, 100)) game.applyFrame(at);
    expect(game.health - missed).toBeGreaterThan(0.03);
  });

  /** Plays `circles(count, 10)` missing all, a frame every 500 ms; the game. */
  const missAll = (count: number, mods: readonly AppliedMod[], until = 1200 + count * 500) => {
    const game = lazerGame(circles(count, 10), mods);
    for (let time = 1200; time <= until; time += 500) game.applyFrame(frame(time, 0, 0));
    return game;
  };

  it('fails on a miss that empties the bar, and EZ refills it while it has lives', () => {
    // HP 10: four misses (and the drain) empty the bar; at EZ's HP 5 seven.
    expect(missAll(6, []).failed).toBe(true);
    expect(missAll(6, applied('NF')).failed).toBe(false);
    expect(missAll(14, [{ acronym: 'EZ', settings: { retries: 0 } }]).failed).toBe(true);
    expect(missAll(12, [{ acronym: 'EZ', settings: { retries: 1 } }]).failed).toBe(false);
    expect(missAll(20, [{ acronym: 'EZ', settings: { retries: 1 } }]).failed).toBe(true);
    expect(missAll(20, applied('EZ')).failed).toBe(false);
  });

  it('lets EZ refill the bar before NF keeps the player from failing', () => {
    // Just after the bar first empties (the seventh miss at EZ's HP 5).
    expect(missAll(20, applied('NF'), 4200).health).toBe(0);
    expect(missAll(20, applied('EZ', 'NF'), 4200).health).toBeGreaterThan(0.9);
  });
});

describe('the fail conditions of lazer’s mods', () => {
  // A hit on a circle misses the earlier circles still waiting first
  // (StartTimeOrderedHitPolicy). When such a miss fails the play, lazer's
  // HealthProcessor marks every later result as failed at judgement and
  // ScoreProcessor skips those: the hit that caused the miss is not counted.
  /** Circles at 1000 and 1100, the second hit at 1080 while the first waits. */
  const pair = { hitObjects: ['100,100,1000,1,0', '300,100,1100,1,0'] };
  const hitSecond = (mods: readonly AppliedMod[]) => {
    const game = lazerGame(pair, mods);
    const events = play(game, tap(1080, 300, 100));
    return { game, events };
  };

  it('drop the hit whose forced miss fails Sudden Death or Perfect', () => {
    for (const mod of ['SD', 'PF']) {
      const { game, events } = hitSecond(applied(mod));
      expect(game.failed).toBe(true);
      expect(results(events)).toEqual([[0, 0]]);
      expect(game.statistics).toEqual({ 0: 1 });
      expect(game.combo).toBe(0);
    }
    const { game, events } = hitSecond([]);
    expect(game.failed).toBe(false);
    expect(results(events)).toEqual([
      [0, 0],
      [1, 300],
    ]);
  });

  it('drop the hit whose forced miss empties the bar', () => {
    /** `misses` circles missed, then the pair of `hitSecond` after them. */
    const playWith = (misses: number) => {
      const end = 1000 + misses * 500;
      const objects = Array.from(
        { length: misses },
        (_v, i) => `${100 + i * 10},50,${1000 + i * 500},1,0`,
      );
      objects.push(`100,100,${end},1,0`, `300,100,${end + 100},1,0`);
      const game = lazerGame({ hp: 10, hitObjects: objects });
      const frames: GameFrame[] = [];
      for (let time = 1200; time < end; time += 500) frames.push(frame(time, 0, 0));
      frames.push(...tap(end + 80, 300, 100));
      play(game, frames);
      return game;
    };
    let misses = 0;
    while (misses < 20 && !playWith(misses).failed) misses++;
    // The forced miss is the one that fails: one fewer, and the hit counts.
    expect(misses).toBeGreaterThan(0);
    expect(misses).toBeLessThan(20);
    const failed = playWith(misses);
    expect(failed.statistics).toEqual({ 0: misses + 1 });
    const survived = playWith(misses - 1);
    expect(survived.failed).toBe(false);
    expect(survived.statistics).toEqual({ 0: misses, 300: 1 });
  });

  it('fail Perfect on a missed slider tail', () => {
    // A slider from 1000 to 2000: the head and tick are hit, the key goes up before the tail.
    const slider = { hitObjects: ['100,100,1000,2,0,L|380:100,1,280'] };
    const frames = [];
    for (let time = 1000; time <= 1600; time += 16) {
      frames.push(frame(time, 100 + 0.28 * (time - 1000), 100, ['left']));
    }
    frames.push(frame(1616, 270, 100), frame(2100, 0, 0));
    const pf = lazerGame(slider, applied('PF'));
    play(pf, frames);
    expect(pf.failed).toBe(true);
    const nomod = lazerGame(slider);
    play(nomod, frames);
    expect(nomod.failed).toBe(false);
  });

  it('fail Accuracy Challenge below its accuracy, counting results that fail otherwise too', () => {
    // SD fails the miss; EZ's one life takes it. Then the accuracy is 50 %,
    // below 90 %, which fails with no life left: only if the miss counted.
    const mods: AppliedMod[] = [
      { acronym: 'SD' },
      { acronym: 'EZ', settings: { retries: 1 } },
      { acronym: 'AC', settings: { minimum_accuracy: 0.9, accuracy_judge_mode: '1' } },
    ];
    const game = lazerGame(circles(2), mods);
    play(game, [frame(1300, 0, 0), ...tap(1500, 110, 100)]);
    expect(game.failed).toBe(true);
    // The best accuracy still possible (the default) stays above 90 % longer.
    const lenient = lazerGame(circles(20), [
      { acronym: 'AC', settings: { minimum_accuracy: 0.9 } },
    ]);
    play(lenient, [frame(1300, 0, 0), ...tapAll(20, 1)]);
    expect(lenient.failed).toBe(false);
    const strict = lazerGame(circles(20), [
      { acronym: 'AC', settings: { minimum_accuracy: 0.9, accuracy_judge_mode: '1' } },
    ]);
    play(strict, [frame(1300, 0, 0), ...tapAll(20, 1)]);
    expect(strict.failed).toBe(true);
  });
});
