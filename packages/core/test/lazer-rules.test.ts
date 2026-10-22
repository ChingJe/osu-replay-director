/**
 * Lazer's rules (`createRules({ client: 'lazer' })`) on small beatmaps:
 * hit windows, hit policies, sliders, spinners, scoring and failing.
 */
import { describe, expect, it } from 'vitest';
import type { Game } from '../src/game/game.ts';
import type { GameEvent, GameFrame } from '../src/game/types.ts';
import { createRules } from '../src/rules/create.ts';
import { lazerScoreMultiplier } from '../src/rules/lazer/multipliers.ts';
import type { AppliedMod } from '../src/mods.ts';
import type { InputSource } from '../src/types.ts';
import { judgements, ofType } from './game-helpers.ts';
import { frame, lazerGame, play, results, tap } from './lazer-helpers.ts';
import { applied } from './mods.ts';

describe("lazer's rules", () => {
  it('are made by createRules', () => {
    const rules = createRules({ client: 'lazer', mods: applied('HD') });
    expect(rules.client).toBe('lazer');
    expect(rules.evaluation).toEqual({ kind: 'frames' });
  });

  describe('hit windows', () => {
    // OD 8.3: the 300 window is 80 - 6 × 8.3 = 30.2 ms.
    const circle = { od: 8.3, hitObjects: ['100,100,1000,1,0'] };

    it('are truncated to whole milliseconds for plays from 2025-07-10 on', () => {
      const game = lazerGame(circle, [], { playedAt: Date.UTC(2025, 6, 10) });
      expect(game.hitWindows.hit300).toBe(29.5);
      expect(results(play(game, tap(1030, 100, 100)))).toEqual([[0, 100]]);
    });

    it('are exact for plays before it', () => {
      const game = lazerGame(circle, [], { playedAt: Date.UTC(2025, 6, 9) });
      expect(game.hitWindows.hit300).toBeCloseTo(30.2, 4);
      expect(results(play(game, tap(1030, 100, 100)))).toEqual([[0, 300]]);
    });

    it('miss a circle at the first frame later than the 50 window', () => {
      // Before 2025-05-30, when frames still judge from their own time (see
      // lazer-recorded-frames.test.ts for the later releases).
      const game = lazerGame(circle, [], { playedAt: Date.UTC(2025, 4, 29) });
      // OD 8.3 (8.3000002 in single precision): the 50 window is 117 ms, a
      // little less.
      expect(game.hitWindows.hit50).toBeCloseTo(117, 4);
      const events = play(game, [frame(1116, 0, 0), frame(1117, 0, 0)]);
      expect(judgements(events).map((event) => [event.result, event.time])).toEqual([[0, 1117]]);
    });
  });

  describe('the default hit policy', () => {
    const two = { hitObjects: ['100,100,1000,1,0', '300,100,1100,1,0'] };

    it('blocks a click on the next object before the time of an unjudged earlier one', () => {
      const events = play(lazerGame(two), tap(990, 300, 100));
      expect(ofType(events, 'shake')).toMatchObject([{ objectIndex: 1, reason: 'notelock' }]);
    });

    it('misses the earlier objects, before the hit, once their time has come', () => {
      // The first circle is hit; the third is hit after the second's time,
      // skipping it: the miss comes first and breaks the combo, so the hit
      // starts a new one.
      const three = {
        hitObjects: ['100,100,1000,1,0', '200,100,1100,1,0', '300,100,1200,1,0'],
      };
      const game = lazerGame(three);
      const events = play(game, [...tap(1000, 100, 100), ...tap(1180, 300, 100)]);
      expect(
        judgements(events).map((event) => [event.objectIndex, event.result, event.combo]),
      ).toEqual([
        [0, 300, 1],
        [1, 0, 0],
        [2, 300, 1],
      ]);
      expect(game.maxCombo).toBe(1);
    });

    it('shakes a click too early to count', () => {
      const events = play(lazerGame({ hitObjects: ['100,100,1000,1,0'] }), tap(590, 100, 100));
      expect(ofType(events, 'shake')).toMatchObject([{ objectIndex: 0, reason: 'early' }]);
    });
  });

  it("uses stable's note lock with Classic", () => {
    // The first circle ends long before the second: it locks it, and the
    // click on the second only shakes, even after the first one's time.
    const two = { hitObjects: ['100,100,1000,1,0', '300,100,1100,1,0'] };
    const events = play(lazerGame(two, applied('CL')), tap(1080, 300, 100));
    expect(ofType(events, 'shake')).toMatchObject([{ objectIndex: 1, reason: 'notelock' }]);
  });

  describe('sliders', () => {
    // From 1000 to 2000 along y = 100 at 0.28 px/ms, a tick at 1500.
    const slider = { hitObjects: ['100,100,1000,2,0,L|380:100,1,280'] };
    const ballX = (time: number): number => 100 + 0.28 * (time - 1000);
    const follow = (from: number, to: number, keys: InputSource[]): GameFrame[] => {
      const frames: GameFrame[] = [];
      for (let time = from; time <= to; time += 16)
        frames.push(frame(time, ballX(time), 100, keys));
      return frames;
    };

    it('judge the head like a circle, the tail as a combo point and ignore the slider', () => {
      const game = lazerGame(slider);
      const events = play(game, [...follow(1040, 2000, ['left']), frame(2010, 0, 0)]);
      expect(ofType(events, 'sliderPoint').map((event) => [event.kind, event.result])).toEqual([
        ['head', 100],
        ['tick', 'largeTickHit'],
        ['tail', 'sliderTailHit'],
      ]);
      expect(results(events)).toEqual([[0, 'ignoreHit']]);
      expect(game.maxCombo).toBe(3);
    });

    it('judge the tail from 36 ms before the end', () => {
      // Frames every 16 ms up to 1960, one at 1966 (in the window from
      // 1964), then the key goes up at 1970.
      const frames = [
        ...follow(1000, 1960, ['left']),
        frame(1966, ballX(1966), 100, ['left']),
        frame(1970, ballX(1970), 100),
      ];
      const events = play(lazerGame(slider), frames);
      expect(ofType(events, 'sliderPoint').at(-1)).toMatchObject({
        kind: 'tail',
        hit: true,
        time: 1966,
      });
      const late = play(lazerGame(slider), [...follow(1000, 1960, ['left']), frame(1962, 0, 0)]);
      expect(ofType(late, 'sliderPoint').at(-1)).toMatchObject({ kind: 'tail', hit: false });
    });

    it('judge nothing before the head, then the passed points with a late head', () => {
      // The head is hit late, 100 ms after its time, with the cursor on the ball.
      const frames = [frame(1000, ballX(1100), 100), ...follow(1100, 2000, ['left'])];
      const events = play(lazerGame({ ...slider, od: 0 }), frames);
      expect(ofType(events, 'sliderPoint').map((event) => [event.kind, event.hit])).toEqual([
        ['head', true],
        ['tick', true],
        ['tail', true],
      ]);
    });

    it('miss the passed points when one was away from where the late head finds the cursor', () => {
      // A fast slider (1.12 px/ms) out to x 212 and back by 1200, with its
      // repeat at 1100. The head is clicked at 1190 (OD 0: 50 window 199.5
      // ms): the cursor is on the ball, far from where the repeat was.
      const back = lazerGame({
        od: 0,
        timingPoints: ['0,125,4,1,0,100,1,0'],
        hitObjects: ['100,100,1000,2,0,L|212:100,2,112'],
      });
      const events = play(back, [frame(1180, 100, 100), frame(1190, 100, 100, ['left'])]);
      const judged = ofType(events, 'sliderPoint').filter((event) => event.time === 1190);
      expect(judged.map((event) => [event.kind, event.hit])).toEqual([
        ['head', true],
        ['repeat', false],
        // Tracked from now on, and within 36 ms of the end: the tail is hit.
        ['tail', true],
      ]);
    });

    describe('a short, fast slider whose head is judged after its end', () => {
      // 1000 to 1100 out to x 212 (1.12 px/ms); OD 0: 50 window 199.5 ms.
      const fast = {
        od: 0,
        timingPoints: ['0,125,4,1,0,100,1,0'],
        hitObjects: ['100,100,1000,2,0,L|212:100,1,112'],
      };
      const sliderEvents = (events: readonly GameEvent[]) =>
        events
          .filter((event) => event.type === 'sliderPoint' || event.type === 'judgement')
          .map((event) =>
            event.type === 'sliderPoint'
              ? `${event.kind} ${String(event.result)} @${event.time}`
              : `slider ${String(event.result)} @${event.time}`,
          );

      it('waits for the points the late head left before its result', () => {
        // Clicked at the head, far from where the ball ended: the head
        // judges nothing it passed; the frame's evaluation misses the tail,
        // and only then the slider gets its result.
        const events = play(lazerGame(fast), [
          frame(900, 0, 0),
          frame(1150, 100, 100, ['left']),
          frame(1170, 100, 100),
        ]);
        expect(sliderEvents(events)).toEqual([
          'head 50 @1150',
          'tail ignoreMiss @1150',
          'slider ignoreHit @1150',
        ]);
      });

      it('gets its result when the last frame comes at the head’s deadline', () => {
        const game = lazerGame(fast);
        const events = play(game, [frame(900, 0, 0), frame(1200, 0, 0)]);
        expect(sliderEvents(events)).toEqual([
          'head 0 @1200',
          'tail ignoreMiss @1200',
          'slider ignoreMiss @1200',
        ]);
      });
    });

    it('only let the key that hit the head track while another was held before', () => {
      // `right` is held from before the slider; `left` hits the head. When
      // `left` is let go, `right` alone does not track the slider.
      const frames = [
        frame(900, 0, 0, ['right']),
        frame(1000, 100, 100, ['right', 'left']),
        ...follow(1016, 1200, ['right', 'left']),
        ...follow(1216, 2000, ['right']),
      ];
      const events = play(lazerGame(slider), frames);
      expect(ofType(events, 'sliderPoint').map((event) => [event.kind, event.hit])).toEqual([
        ['head', true],
        ['tick', false],
        ['tail', false],
      ]);
    });

    it('let any key track from a frame before the start that began without the other key', () => {
      // `left` hits the head 40 ms early while `right` is held. The frame at
      // 984 begins with `left` alone held: from then on any key tracks,
      // although `right` is down again before the slider starts.
      const frames = [
        frame(900, 0, 0, ['right']),
        frame(960, 100, 100, ['right', 'left']),
        frame(976, 100, 100, ['left']),
        frame(984, 100, 100, ['left']),
        frame(992, 100, 100, ['left', 'right']),
        frame(1000, 100, 100, ['left', 'right']),
        ...follow(1016, 1200, ['left', 'right']),
        ...follow(1216, 2000, ['right']),
      ];
      const events = play(lazerGame(slider), frames);
      expect(ofType(events, 'sliderPoint').map((event) => [event.kind, event.hit])).toEqual([
        ['head', true],
        ['tick', true],
        ['tail', true],
      ]);
    });

    it('miss the tail with Strict Tracking when a late head ends the tracking', () => {
      // Out to x 212 by 1100 and back by 1200 (1.12 px/ms), OD 0. Tracked
      // with the right key, pressed away from the head, from the start
      // (unclicked, any key tracks); at 1150 the cursor goes back to
      // the head and the left key hits it: the repeat it passed at x 212 is
      // too far, and the ball (x 156) is over a radius away, so the tracking
      // ends there, which misses the tail at once.
      const back = {
        od: 0,
        timingPoints: ['0,125,4,1,0,100,1,0'],
        hitObjects: ['100,100,1000,2,0,L|212:100,2,112'],
      };
      const ball = (time: number) =>
        time <= 1100 ? 100 + 1.12 * (time - 1000) : 212 - 1.12 * (time - 1100);
      const frames = [
        frame(500, 0, 0, ['right']),
        ...[1000, 1020, 1040, 1060, 1080, 1100, 1120, 1140].map((time) =>
          frame(time, ball(time), 100, ['right']),
        ),
        frame(1150, 100, 100, ['right', 'left']),
        ...[1166, 1180, 1196].map((time) => frame(time, ball(time), 100, ['right', 'left'])),
        frame(1210, 0, 0),
      ];
      const tail = (mods: readonly AppliedMod[]) =>
        ofType(play(lazerGame(back, mods), frames), 'sliderPoint').find(
          (event) => event.kind === 'tail',
        );
      expect(tail(applied('ST'))).toMatchObject({ result: 'largeTickMiss', time: 1150 });
      expect(tail([])).toMatchObject({ result: 'sliderTailHit' });
    });

    it('judge the tail of Strict Tracking like a circle before 2025-07-10', () => {
      const strict = applied('ST');
      const frames = [...follow(1000, 2000, ['left']), frame(2010, 0, 0)];
      const before = play(lazerGame(slider, strict, { playedAt: Date.UTC(2025, 6, 9) }), frames);
      expect(ofType(before, 'sliderPoint').at(-1)).toMatchObject({ kind: 'tail', result: 300 });
      const after = play(lazerGame(slider, strict, { playedAt: Date.UTC(2025, 6, 10) }), frames);
      expect(ofType(after, 'sliderPoint').at(-1)).toMatchObject({
        kind: 'tail',
        result: 'sliderTailHit',
      });
      // Losing the slider misses the tail, seen at the next update: a miss,
      // or a large tick miss.
      const lost = [
        ...follow(1000, 1600, ['left']),
        frame(1616, 0, 0, ['left']),
        frame(1632, 0, 0, ['left']),
      ];
      const lostBefore = play(lazerGame(slider, strict, { playedAt: Date.UTC(2025, 6, 9) }), lost);
      expect(ofType(lostBefore, 'sliderPoint').at(-1)).toMatchObject({ kind: 'tail', result: 0 });
      const lostAfter = play(lazerGame(slider, strict, { playedAt: Date.UTC(2025, 6, 10) }), lost);
      expect(ofType(lostAfter, 'sliderPoint').at(-1)).toMatchObject({
        kind: 'tail',
        result: 'largeTickMiss',
        time: 1632,
      });
    });

    // The slider appears at 400 (preempt 600). The key goes down far from
    // the head at 300, so the head is never clicked: any key tracks.
    const keyDown = frame(300, 0, 0, ['left']);
    /** The ball followed 55 px (1.5 radii) below it, from the start to the end. */
    const below = (keys: InputSource[]): GameFrame[] => [
      ...follow(1000, 2000, keys).map((f) => frame(f.time, f.position!.x, 155, keys)),
      frame(2010, 0, 0),
    ];
    const tick = (events: readonly GameEvent[]) =>
      ofType(events, 'sliderPoint').find((event) => event.kind === 'tick')?.result;

    it('track from when the slider appears, with the ball at the head', () => {
      // On the head before the start: tracked, so from the start the
      // follow area is 2.4 radii and 55 px below the ball is within it.
      // Not tracked before the start, the cursor never reaches the ball.
      const early = (time: number) => [
        keyDown,
        frame(time, 100, 100, ['left']),
        ...below(['left']),
      ];
      expect(tick(play(lazerGame(slider), early(950)))).toBe('largeTickHit');
      expect(tick(play(lazerGame(slider), early(400)))).toBe('largeTickHit');
      expect(tick(play(lazerGame(slider), early(399)))).toBe('largeTickMiss');
      expect(tick(play(lazerGame(slider), [keyDown, ...below(['left'])]))).toBe('largeTickMiss');
      // Tracked before the start, the wider area holds before it too.
      const wider = [keyDown, frame(950, 100, 100, ['left']), frame(980, 100, 155, ['left'])];
      expect(tick(play(lazerGame(slider), [...wider, ...below(['left'])]))).toBe('largeTickHit');
      // The tracking shows (follow circle, slide sound) from the start only.
      const shown = ofType(play(lazerGame(slider), early(950)), 'sliderTracking');
      expect(shown[0]).toMatchObject({ time: 1000, tracking: true });
    });

    it('see the tracking one update late with Strict Tracking, also when lost before the start', () => {
      // Tracked at 950, lost at 990, before the start; at 1010 the right
      // key hits the head on the ball. Strict Tracking sees the loss at the
      // first update from the start on, and misses the tail, although the
      // slider is tracked again by then.
      const frames = [
        keyDown,
        frame(950, 100, 100, ['left']),
        frame(990, 100, 300, ['left']),
        frame(1010, ballX(1010), 100, ['left', 'right']),
        ...follow(1026, 2000, ['left', 'right']),
        frame(2010, 0, 0),
      ];
      const tail = (mods: readonly AppliedMod[]) =>
        ofType(play(lazerGame(slider, mods), frames), 'sliderPoint').find(
          (event) => event.kind === 'tail',
        );
      expect(tail(applied('ST'))).toMatchObject({ result: 'largeTickMiss', time: 1010 });
      expect(tail([])).toMatchObject({ result: 'sliderTailHit' });
      // Tracked again before the start: nothing is lost.
      const back = [...frames.slice(0, 3), frame(995, 100, 100, ['left']), ...frames.slice(3)];
      expect(
        ofType(play(lazerGame(slider, applied('ST')), back), 'sliderPoint').at(-1),
      ).toMatchObject({ kind: 'tail', result: 'sliderTailHit' });
    });

    it('see a loss at a scoring point one update late with Strict Tracking', () => {
      // Followed with the key held to 1488; the frame at 1500, the tick's
      // time, is far from the ball, so the slider is evaluated twice there
      // (the frame, then the tick). Strict Tracking sees the loss at the
      // next update, 1516, not at the second evaluation of 1500.
      const frames = [
        ...follow(1000, 1490, ['left']),
        frame(1500, 240, 300, ['left']),
        frame(1516, 244, 300, ['left']),
        frame(2010, 0, 0),
      ];
      const judged = ofType(play(lazerGame(slider, applied('ST')), frames), 'sliderPoint');
      expect(judged.find((event) => event.kind === 'tick')).toMatchObject({
        result: 'largeTickMiss',
        time: 1500,
      });
      expect(judged.find((event) => event.kind === 'tail')).toMatchObject({
        result: 'largeTickMiss',
        time: 1516,
      });
    });
  });

  describe('spinners', () => {
    // A 2-second spinner at OD 8: 6 rotations required (195 rpm).
    const spinner = { hitObjects: ['256,192,1000,12,0,3000'] };
    const spin = (rpm: number, rate: number): GameFrame[] => {
      const frames: GameFrame[] = [];
      for (let time = 900; time <= 3000; time += 16) {
        const angle = (((time - 900) / 60000) * rpm * 2 * Math.PI) / rate;
        frames.push(
          frame(time, 256 + 100 * Math.sin(angle), 192 - 100 * Math.cos(angle), ['left']),
        );
      }
      return frames;
    };

    it('count every rotation, without a speed limit', () => {
      const game = lazerGame(spinner);
      const events = play(game, spin(1200, 1));
      expect(results(events)).toEqual([[0, 300]]);
      // 1200 rpm for 2 s is 40 rotations, nearly; the ticks run out first.
      const state = game.objects[0]!;
      expect(state.kind === 'spinner' && state.spins).toBeGreaterThan(30);
      expect(game.statistics.largeBonus).toBeGreaterThan(0);
    });

    it('count rotations times the clock rate', () => {
      // At 1.5 times the speed, the cursor turns 2/3 as far in beatmap time.
      const slow = lazerGame(spinner, applied('DT'));
      play(slow, spin(150, 1.5));
      const normal = lazerGame(spinner);
      play(normal, spin(150, 1));
      const spins = (game: Game) => {
        const state = game.objects[0]!;
        return state.kind === 'spinner' ? state.totalRotation : 0;
      };
      expect(spins(slow)).toBeCloseTo(spins(normal), 0);
    });

    it('turn by themselves with Spun Out, whatever the cursor does', () => {
      // 1.01 times the 6 rotations required, the cursor’s own turns aside.
      const spunOut = lazerGame(spinner, applied('SO'));
      const events = play(spunOut, spin(1200, 1));
      expect(results(events)).toEqual([[0, 300]]);
      const state = spunOut.objects[0]!;
      expect(state.kind === 'spinner' && state.spins).toBe(6);
      expect(spunOut.statistics.largeBonus ?? 0).toBe(0);
    });
  });

  describe('scoring', () => {
    it('gives 1,000,000 for a perfect play, times the mod multiplier', () => {
      const circles = { hitObjects: ['100,100,1000,1,0', '300,100,1500,1,0'] };
      const nomod = lazerGame(circles);
      play(nomod, [...tap(1000, 100, 100), ...tap(1500, 300, 100)]);
      expect(nomod.score).toBe(1_000_000);
      expect(nomod.grade).toBe('SS');
      const hidden = lazerGame(circles, applied('HD'));
      play(hidden, [...tap(1000, 100, 100), ...tap(1500, 300, 100)]);
      expect(hidden.score).toBe(1_040_000);
      expect(hidden.grade).toBe('SSH');
      const flashlight = lazerGame(circles, applied('FL'));
      play(flashlight, [...tap(1000, 100, 100), ...tap(1500, 300, 100)]);
      expect(flashlight.grade).toBe('SSH');
    });

    it('scores with the rebalanced multipliers from release 2026.620.0 on', () => {
      const circles = { hitObjects: ['100,100,1000,1,0', '300,100,1500,1,0'] };
      const score = (playedAt: number, version: number) => {
        const game = lazerGame(circles, applied('HD'), { playedAt, replayVersion: version });
        play(game, [...tap(1000, 100, 100), ...tap(1500, 300, 100)]);
        return game.score;
      };
      expect(score(Date.UTC(2026, 5, 19), 30_000_016)).toBe(1_060_000);
      expect(score(Date.UTC(2026, 5, 20), 30_000_016)).toBe(1_040_000);
      expect(score(Date.UTC(2026, 5, 19), 30_000_017)).toBe(1_040_000);
    });

    it('takes the multipliers of the first or the rebalanced table', () => {
      const settings = { circleSize: 4, approachRate: 9, overallDifficulty: 8, hpDrainRate: 6 };
      const hddt = applied('HD', 'DT');
      // First: HD 1.06, DT 1.1. Rebalanced: HD 1.04, DT 1.23.
      expect(lazerScoreMultiplier(hddt, false, settings)).toBeCloseTo(1.166, 10);
      expect(lazerScoreMultiplier(hddt, true, settings)).toBeCloseTo(1.04 * 1.23, 10);
      // Custom rates: DT 1.3 is 1.06 first, 1.128 rebalanced; DA by its changes.
      const dt13 = [{ acronym: 'DT', settings: { speed_change: 1.3 } }];
      expect(lazerScoreMultiplier(dt13, false, settings)).toBeCloseTo(1.06, 10);
      expect(lazerScoreMultiplier(dt13, true, settings)).toBeCloseTo(1.128, 10);
      const da = [{ acronym: 'DA', settings: { approach_rate: 9.5 } }];
      expect(lazerScoreMultiplier(da, false, settings)).toBe(0.5);
      expect(lazerScoreMultiplier(da, true, settings)).toBeCloseTo(0.75, 10);
      // A value beyond the limits counts as clamped: AR 11.5 as 11, 1 from 10 (not 1.5).
      const near = [{ acronym: 'DA', settings: { approach_rate: 11.5 } }];
      expect(lazerScoreMultiplier(near, true, { ...settings, approachRate: 10 })).toBeCloseTo(
        0.5,
        10,
      );
    });
  });

  describe('failing', () => {
    const circles = {
      hp: 10,
      hitObjects: ['100,100,1000,1,0', '300,100,1500,1,0', '300,300,2000,1,0'],
    };

    it('fails with SD on a miss, never with NF', () => {
      const sd = lazerGame(circles, applied('SD'));
      play(sd, tap(1500, 300, 100));
      expect(sd.failed).toBe(true);
      const nf = lazerGame(circles, applied('NF'));
      play(nf, []);
      expect(nf.failed).toBe(false);
    });
  });

  describe('mods that change the beatmap', () => {
    it('set the settings of Difficulty Adjust', () => {
      const game = lazerGame({ hitObjects: ['100,100,1000,1,0'] }, [
        {
          acronym: 'DA',
          settings: { overall_difficulty: 10, approach_rate: 10.5, extended_limits: true },
        },
      ]);
      expect(game.hitWindows.hit300).toBe(19.5);
      // As lazer computes it: 1200 - 750 × 1.1 is just below 375, truncated.
      expect(game.beatmap.difficulty.preempt).toBe(374);
    });
  });
});
