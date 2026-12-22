import { describe, expect, it } from 'vitest';
import { osuFile } from '../../../test-support/osu-file.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { pressSpot } from '../src/auto/natural/aim.ts';
import { naturalStyle } from '../src/auto/natural/style.ts';
import type { Context, NaturalObject, NaturalRun, Vec } from '../src/auto/natural/types.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { createGame } from '../src/game/game.ts';
import { playInputs } from './play-inputs.ts';
import type { CursorMoveInput } from '../src/game/types.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { createRules } from '../src/rules/create.ts';
import { expectPerfect, moves } from './auto-cursor-checks.ts';
import { makeMap } from './game-helpers.ts';
import { applied } from './mods.ts';
import { NATURAL_TUNING_DEFAULTS } from '../src/auto/natural/tuning.ts';

// The natural cursor's frames: like a replay's between objects, exact on objects.

describe("the natural cursor's frames", () => {
  it('keeps up with very fast sliders under every mod', () => {
    // Sliders at ten times the speed (slider multiplier 3.6), with four ticks
    // a beat, straight, curved and repeating, one after the other.
    const hitObjects: string[] = [];
    let t = 1000;
    for (let i = 0; i < 12; i++) {
      const x = 60 + (i % 4) * 40;
      const y = 60 + (i % 3) * 100;
      if (i % 3 === 0) hitObjects.push(`${x},${y},${t},2,0,L|${x + 380}:${y + 40},3,420`);
      else if (i % 3 === 1) {
        hitObjects.push(`${x},${y},${t},2,0,B|${x + 200}:${y + 250}|${x + 400}:${y},2,500`);
      } else
        hitObjects.push(`${x},${y},${t},2,0,P|${x + 150}:${y + 200}|${x + 380}:${y + 20},5,450`);
      t += 900;
    }
    for (const cs of [4, 7]) {
      for (const mods of [applied('HR', 'DT'), applied('HR'), applied('DT'), []]) {
        const rules = createRules({ client: 'stable', mods });
        const text = osuFile({
          difficulty: { CircleSize: cs, SliderMultiplier: 3.6, SliderTickRate: 4 },
          timingPoints: ['0,300,4,1,0,100,1,0', '0,-10,4,1,0,100,0,0'],
          hitObjects,
        });
        const map = processBeatmap(parseBeatmap(text, rules.client), { mods: rules.mods });
        for (let seed = 1; seed <= 20; seed++) {
          const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed }, mods });
          expectPerfect(map, inputs, { rules });
        }
      }
    }
  }, 60_000);

  /** A circle, and another 3 s later 300 px away: a wait and a move, no slider. */
  const wait = makeMap({ hitObjects: ['100,192,1000,1,0', '400,192,4000,1,0'] });
  const between = (list: readonly CursorMoveInput[]): CursorMoveInput[] =>
    list.filter((move) => move.time > 1050 && move.time < 3950);

  it('show where the pen was last reported, between objects', () => {
    // Seeds whose pen reports every 7.5 ms and every 1 ms.
    const slow: number[] = [];
    const fast: number[] = [];
    for (let seed = 1; slow.length < 6 || fast.length < 6; seed++) {
      const period = naturalStyle(seed).reportPeriod;
      if (period === 7.5 && slow.length < 6) slow.push(seed);
      if (period === 1 && fast.length < 6) fast.push(seed);
    }
    /**
     * The frames 1.5 to 7.5 ms after the one before at the same spot, and
     * all those frames, while the cursor moves (from the frame before to the
     * one after).
     */
    const repeated = (seed: number): [same: number, close: number] => {
      const list = between(moves(generateAutoInputs(wait, { cursor: { style: 'natural', seed } })));
      let close = 0;
      let same = 0;
      for (let k = 1; k + 1 < list.length; k++) {
        const [a, b, c] = [list[k - 1]!, list[k]!, list[k + 1]!];
        const apart = b.time - a.time;
        if (apart < 1.5 || apart >= 7.5 || Math.hypot(c.x - a.x, c.y - a.y) < 2) continue;
        close++;
        if (a.x === b.x && a.y === b.y) same++;
      }
      return [same, close];
    };
    // Over the seeds together (a calm wait has few frames that move).
    const share = (seeds: readonly number[]): number => {
      const [same, close] = seeds.map(repeated).reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
      expect(close).toBeGreaterThan(30);
      return same / close;
    };
    // Frames within one report of the frame before often show the same
    // report; with a pen reporting every ms, hardly ever (where it stops
    // dead).
    expect(share(slow)).toBeGreaterThan(0.1);
    expect(share(fast)).toBeLessThan(0.06);
  });

  it('come about 60 a second, with another frame in between now and then', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const list = between(moves(generateAutoInputs(wait, { cursor: { style: 'natural', seed } })));
      const gaps = list.slice(1).map((move, k) => move.time - list[k]!.time);
      const regular = gaps.filter((gap) => Math.abs(gap - 1000 / 60) < 0.01).length;
      // Players: about half the frames 16 to 17 ms apart, a third closer.
      expect(regular / gaps.length, `seed ${seed}`).toBeGreaterThan(0.3);
      expect(regular / gaps.length, `seed ${seed}`).toBeLessThan(0.8);
      expect(gaps.filter((gap) => gap < 15).length / gaps.length).toBeGreaterThan(0.15);
    }
  });
});

describe("the natural cursor's slider heads", () => {
  it('presses buzz sliders whose repeats come within a ms of the head', () => {
    // Sliders of 10 px with 3 slides, 1.4 to 3.5 ms long (slider multiplier
    // 3.6, slider velocity 4 to 12 times, 300 BPM).
    for (const svMul of [4, 8, 12]) {
      const hitObjects = Array.from({ length: 12 }, (_, k) => {
        const [x, y] = [80 + (k % 4) * 110, 80 + Math.floor(k / 4) * 110];
        return `${x},${y},${1000 + k * 400},2,0,L|${x + 10}:${y},3,10`;
      });
      for (const mods of [applied('HR', 'DT'), applied('DT'), applied('HR'), []]) {
        const rules = createRules({ client: 'stable', mods });
        const text = osuFile({
          difficulty: { CircleSize: 7, SliderMultiplier: 3.6, SliderTickRate: 1 },
          timingPoints: ['0,200,4,1,0,100,1,0', `0,${-100 / svMul},4,1,0,100,0,0`],
          hitObjects,
        });
        const map = processBeatmap(parseBeatmap(text, rules.client), { mods: rules.mods });
        for (let seed = 1; seed <= 20; seed++) {
          const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed }, mods });
          expectPerfect(map, inputs, { rules });
        }
      }
    }
  }, 60_000);

  it('presses kick sliders whose ball leaves the head within a ms or two', () => {
    // Sliders of 0.65 to 1.05 radii with 1 to 6 slides, 0.5 to 6 ms long
    // (slider multiplier 3.6, slider velocity 8 or 16 times, 300 BPM): the
    // press has to be within a radius of the ball wherever it goes until
    // the frame after the press.
    for (const cs of [4, 7]) {
      for (const share of [0.65, 0.85, 1.05]) {
        for (const slides of [1, 2, 6]) {
          for (const svMul of [8, 16]) {
            for (const mods of [applied('HR', 'DT'), applied('DT'), applied('HR'), []]) {
              const rules = createRules({ client: 'stable', mods });
              const text = (radius: number): string => {
                const length = Math.max(1, Math.round(share * radius));
                return osuFile({
                  difficulty: { CircleSize: cs, SliderMultiplier: 3.6, SliderTickRate: 1 },
                  timingPoints: ['0,200,4,1,0,100,1,0', `0,${-100 / svMul},4,1,0,100,0,0`],
                  hitObjects: Array.from({ length: 8 }, (_, k) => {
                    const [x, y] = [80 + (k % 4) * 110, 80 + Math.floor(k / 4) * 150];
                    const end = `${x + (k % 2 ? 1 : -1) * length}:${y + (k % 3 === 0 ? length / 2 : 0)}`;
                    return `${x},${y},${1000 + k * 400},2,0,L|${end},${slides},${length}`;
                  }),
                });
              };
              const sized = processBeatmap(parseBeatmap(text(32), rules.client), {
                mods: rules.mods,
              });
              const map = processBeatmap(
                parseBeatmap(text(sized.difficulty.radius), rules.client),
                {
                  mods: rules.mods,
                },
              );
              // Only where the game's own Auto (on the ball) plays it perfectly.
              const game = createGame(map, { rules });
              playInputs(game, generateAutoInputs(map, { cursor: { style: 'lazer' }, mods }));
              if (game.counts.count300 !== map.hitObjects.length) continue;
              for (let seed = 1; seed <= 5; seed++) {
                const inputs = generateAutoInputs(map, {
                  cursor: { style: 'natural', seed },
                  mods,
                });
                expectPerfect(map, inputs, { rules });
              }
            }
          }
        }
      }
    }
  }, 120_000);

  /**
   * The defaults, and the tuning that strays furthest from the ball at a
   * slider's start: the loosest follow, the fastest arrival and the widest
   * scatter together.
   */
  const TRACKING_TUNINGS = [{}, { followSlack: 1.6, arriveSpeed: 1.6, scatter: 1.8 }];

  it('presses curved kick sliders within reach of the ball as either client tracks it', () => {
    // Half circles back towards the head (perfect circles, which stable cuts
    // into chords of its own) and zigzags, 0.3 to 0.9 radii across, over
    // within a few ms. Stable's ball moves along straight pieces with whole
    // millisecond times, up to a millisecond ahead of the exact one.
    const shapes = {
      arc: (x: number, y: number, a: number): [string, number] => [
        `P|${x + a}:${y + a}|${x}:${y + 2 * a}`,
        Math.round(Math.PI * a * 0.9),
      ],
      zig: (x: number, y: number, a: number): [string, number] => [
        `L|${x + a}:${y}|${x}:${y + a / 3}|${x + a}:${y + (2 * a) / 3}`,
        Math.round(2.5 * a),
      ],
    };
    const cases = [
      ['arc', [0.3, 0.45, 0.6, 0.9]],
      ['zig', [0.6, 0.75, 0.9]],
    ] as const;
    for (const cs of [5, 7]) {
      for (const [name, shares] of cases) {
        for (const share of shares) {
          for (const slides of [1, 3, 8]) {
            for (const svMul of [10, 20]) {
              for (const mods of [
                applied('HR', 'DT'),
                applied('HR'),
                applied('DT'),
                applied('HT'),
                [],
              ]) {
                const rules = createRules({ client: 'stable', mods });
                const text = (radius: number): string =>
                  osuFile({
                    difficulty: {
                      CircleSize: cs,
                      SliderMultiplier: 3.6,
                      SliderTickRate: 1,
                      OverallDifficulty: 9,
                    },
                    timingPoints: ['0,200,4,1,0,100,1,0', `0,${-100 / svMul},4,1,0,100,0,0`],
                    hitObjects: Array.from({ length: 8 }, (_, k) => {
                      const [x, y] = [70 + (k % 4) * 110, 70 + Math.floor(k / 4) * 150];
                      const [path, length] = shapes[name](x, y, Math.max(1, share * radius));
                      return `${x},${y},${1000 + k * 350},2,0,${path},${slides},${Math.max(1, length)}`;
                    }),
                  });
                const sized = processBeatmap(parseBeatmap(text(32), rules.client), {
                  mods: rules.mods,
                });
                const map = processBeatmap(
                  parseBeatmap(text(sized.difficulty.radius), rules.client),
                  {
                    mods: rules.mods,
                  },
                );
                const game = createGame(map, { rules });
                playInputs(game, generateAutoInputs(map, { cursor: { style: 'lazer' }, mods }));
                if (game.counts.count300 !== map.hitObjects.length) continue;
                for (let seed = 1; seed <= 4; seed++) {
                  for (const tuning of TRACKING_TUNINGS) {
                    const inputs = generateAutoInputs(map, {
                      cursor: { style: 'natural', seed, tuning },
                      mods,
                    });
                    expectPerfect(map, inputs, { rules });
                  }
                }
              }
            }
          }
        }
      }
    }
  }, 120_000);
});

describe("the natural cursor's press on a slider head", () => {
  it('moves smoothly from the head towards the ball as the ball gets further, and back', () => {
    // A slider 1 ms long, straight to the right of the head, of every length
    // from none to three radii; the spot aimed at is left of the head.
    const R = 30;
    const pressAt = (length: number): Vec => {
      const slider: NaturalObject = {
        kind: 'slider',
        index: 0,
        t: 1000,
        end: 1001,
        x: 200,
        y: 200,
        ex: 200 + length,
        ey: 200,
        last: 1001,
        checks: [1001, 1002],
        slides: 1,
        appear: 0,
        halfSpins: 0,
      };
      const ball = (_k: number, time: number): Vec => [
        200 + length * Math.min(1, Math.max(0, time - 1000)),
        200,
      ];
      const context: Context = {
        run: {
          radius: R,
          objects: [slider],
          ballAt: ball,
          checkedBallsAt: (k: number, time: number) => [ball(k, time)],
        } as unknown as NaturalRun,
        seed: 1,
        rate: 1,
        style: naturalStyle(1),
        tuning: NATURAL_TUNING_DEFAULTS,
      };
      return pressSpot(context, 0, [200 - 0.5 * R, 205], 1000);
    };
    let last = pressAt(0);
    for (let length = 0.01 * R; length <= 3 * R; length += 0.01 * R) {
      const press = pressAt(length);
      // Continuous: no jump as the length grows a little.
      expect(Math.hypot(press[0] - last[0], press[1] - last[1])).toBeLessThan(0.05 * R);
      // Never further than 0.85 radii from the head.
      expect(Math.hypot(press[0] - 200, press[1] - 200)).toBeLessThan(0.85 * R + 1e-6);
      // Within 0.85 radii of the ball wherever it gets, while that can be.
      const reach = Math.max(
        Math.hypot(press[0] - 200, press[1] - 200),
        Math.hypot(press[0] - 200 - length, press[1] - 200),
      );
      if (length <= 1.65 * R) expect(reach).toBeLessThan(0.85 * R + 1e-3);
      last = press;
    }
    // A ball that gets far: pressed on the head.
    const far = pressAt(3 * R);
    expect(Math.hypot(far[0] - 200, far[1] - 200)).toBeLessThan(0.15 * R + 1e-6);
  });
});

describe("the natural cursor's very short spinners", () => {
  it('clears spinners just long enough for the game to clear them under DT', () => {
    // 181 ms at OD 10 under DT leaves 120 real ms: one wasted sample is a 100.
    for (const length of [150, 181, 220, 260, 280]) {
      const hitObjects = [
        '100,100,1000,1,0',
        `256,192,2000,12,0,${2000 + length}`,
        '400,300,3000,1,0',
      ];
      for (const mods of [applied('HR', 'DT'), applied('DT'), applied('HR'), []]) {
        const rules = createRules({ client: 'stable', mods });
        const text = osuFile({ difficulty: { OverallDifficulty: 10 }, hitObjects });
        const map = processBeatmap(parseBeatmap(text, rules.client), { mods: rules.mods });
        // Only where the game's own Auto (spinning as fast as it counts) clears it.
        const game = createGame(map, { rules });
        playInputs(game, generateAutoInputs(map, { cursor: { style: 'lazer' }, mods }));
        if (game.counts.count300 !== map.hitObjects.length) continue;
        for (let seed = 1; seed <= 40; seed++) {
          const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed }, mods });
          expectPerfect(map, inputs, { rules });
        }
      }
    }
  });
  it('samples spinners once per 60 fps frame of real time', () => {
    const hitObjects = ['100,100,1000,1,0', '256,192,2000,12,0,5000', '400,300,6000,1,0'];
    for (const [mods, rate] of [
      [applied('DT'), 1.5],
      [applied('HT'), 0.75],
      [[], 1],
    ] as const) {
      const map = makeMap({ hitObjects });
      for (let seed = 1; seed <= 5; seed++) {
        const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed }, mods });
        const times = moves(inputs)
          .map((m) => m.time)
          .filter((t) => t >= 2000 && t < 4999);
        // The samples within a ms of the start only note the angle: the
        // next one follows the last of them within a frame.
        const first = times.findIndex((t) => t > 2001);
        // A sample within a ms after the start is kept.
        expect(times.some((t) => t > 2000 && t <= 2001)).toBe(true);
        expect(first).toBeGreaterThan(0);
        expect((times[first]! - times[first - 1]!) / rate).toBeLessThan(1000 / 60 + 0.02);
        for (let k = first + 1; k < times.length; k++) {
          const real = (times[k]! - times[k - 1]!) / rate;
          // Closer samples count as slower spinning; much further ones waste turn.
          expect(real).toBeGreaterThan(1000 / 60 - 0.02);
          expect(real).toBeLessThan(2 * (1000 / 60));
        }
      }
    }
  });
  it('spins a spinner another object overlaps the direct way, sampled as the direct styles do', () => {
    // The circle at 3000 overlaps the spinner: both are played the direct way.
    const map = makeMap({
      hitObjects: ['100,100,1000,1,0', '256,192,2000,12,0,5000', '400,300,3000,1,0'],
    });
    for (const mods of [applied('DT'), applied('HT'), []]) {
      const within = (style: 'natural' | 'lazer'): number[] =>
        moves(generateAutoInputs(map, { cursor: { style, seed: 3 }, mods }))
          .map((m) => m.time)
          .filter((t) => t > 2001 && t < 2999);
      expect(within('natural')).toEqual(within('lazer'));
    }
  });

  it('starts spinning clear of the circles already shown on the spinner', () => {
    // Pressing an object while the one before is not done shakes it: the
    // circles after a short spinner are shown at its start, where the
    // spinning cursor may lie on one.
    let shakes = 0;
    for (const cs of [2, 5]) {
      for (const at of ['256,192', '161,188', '300,250']) {
        const layouts = [
          { ar: 9, after: [`${at},2550,1,0`] },
          // A low approach rate: the circle after the next one is shown too.
          { ar: 3, after: ['420,60,2550,1,0', `${at},3300,1,0`] },
        ];
        for (const { ar, after } of layouts) {
          const map = makeMap({
            cs,
            ar,
            hitObjects: ['100,100,1000,1,0', '256,192,2000,12,0,2466', ...after],
          });
          for (let seed = 1; seed <= 40; seed++) {
            const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
            const game = createGame(map, { rules: createRules({ client: 'stable' }) });
            shakes += playInputs(game, inputs).filter((event) => event.type === 'shake').length;
          }
        }
      }
    }
    expect(shakes).toBe(0);
  });
});
