import { describe, expect, it } from 'vitest';
import {
  COMBO_FOLLOW_DELAY,
  COMBO_POP_ALPHA,
  COMBO_POP_DURATION,
  COMBO_POP_SCALE,
  buildComboTrack,
  comboViewAt,
  createComboView,
} from '../src/render/anim/combo-view.ts';
import type { ComboView } from '../src/render/anim/combo-view.ts';
import {
  SCORE_ROLL_DURATION,
  STABLE_ROLL_TIME_CONSTANT,
  buildScoreRoll,
  scoreRollAt,
} from '../src/render/anim/rolling-counter.ts';

function view(changes: { time: number; value: number }[], time: number): ComboView {
  return { ...comboViewAt(buildComboTrack(changes, 'lazer', 1), time, createComboView()) };
}

describe("the legacy combo counter's view", () => {
  const changes = [
    { time: 1000, value: 1 },
    { time: 1100, value: 2 },
    { time: 3000, value: 0 },
  ];

  it('shows nothing before the first combo', () => {
    expect(view(changes, 999)).toEqual({ shown: 0, alpha: 0, bump: 1, pop: null });
  });

  it('lags a new combo by 160 ms while a copy of the new number pops out', () => {
    const early = view(changes, 1000);
    expect(early.shown).toBe(0);
    expect(early.alpha).toBe(1);
    expect(early.pop).toEqual({ value: 1, alpha: COMBO_POP_ALPHA, scale: COMBO_POP_SCALE });
    expect(view(changes.slice(0, 1), 1000 + COMBO_FOLLOW_DELAY - 1).shown).toBe(0);
  });

  it('shrinks and fades the copy linearly over 300 ms', () => {
    const half = view(changes, 1000 + COMBO_POP_DURATION / 2 - 0.0).pop;
    // The second increase at 1100 replaced the first copy; look at the second one at its half.
    expect(half?.value).toBe(2);
    const second = view(changes, 1100 + COMBO_POP_DURATION / 2).pop!;
    expect(second.alpha).toBeCloseTo(COMBO_POP_ALPHA * 0.5, 9);
    expect(second.scale).toBeCloseTo((COMBO_POP_SCALE + 1) / 2, 9);
    expect(view(changes, 1100 + COMBO_POP_DURATION).pop).toBeNull();
  });

  it('follows with a small bump after the delay', () => {
    expect(view([{ time: 1000, value: 1 }], 1000 + COMBO_FOLLOW_DELAY)).toMatchObject({
      shown: 1,
      bump: 1,
    });
    const bumped = view([{ time: 1000, value: 1 }], 1000 + COMBO_FOLLOW_DELAY + 50);
    expect(bumped.shown).toBe(1);
    expect(bumped.bump).toBeCloseTo(1.1, 9);
    expect(view([{ time: 1000, value: 1 }], 1000 + COMBO_FOLLOW_DELAY + 100).bump).toBe(1);
  });

  it('drops the follow-up of an older increase when a newer one comes', () => {
    // The first increase would follow at 1160; the second, at 1100, takes the number to 1 at once
    // and follows at 1260.
    expect(view(changes, 1100)).toMatchObject({ shown: 1 });
    expect(view(changes, 1259).shown).toBe(1);
    expect(view(changes, 1260).shown).toBe(2);
  });

  it('rolls a lost combo down by 20 ms per point, then fades it out', () => {
    expect(view(changes, 3000).shown).toBe(2);
    expect(view(changes, 3020).shown).toBe(1);
    expect(view(changes, 3040)).toMatchObject({ shown: 0, alpha: 1 });
    expect(view(changes, 3090).alpha).toBeCloseTo(0.5, 9);
    expect(view(changes, 3140).alpha).toBe(0);
  });

  it('finishes a roll at once when the combo grows again, showing 0 until the follow-up', () => {
    const lost = [
      { time: 100, value: 50 },
      { time: 200, value: 0 },
      { time: 210, value: 1 },
    ];
    expect(view(lost, 199).shown).toBe(50);
    expect(view(lost, 205).shown).toBe(50 - Math.round(5 / 20));
    const regrown = view(lost, 210);
    expect(regrown).toMatchObject({ shown: 0, alpha: 1 });
    expect(regrown.pop?.value).toBe(1);
    expect(view(lost, 210 + COMBO_FOLLOW_DELAY).shown).toBe(1);
  });

  it('sets a jump of more than one straight away, without a copy', () => {
    const jump = [{ time: 100, value: 50 }];
    expect(view(jump, 100)).toMatchObject({ shown: 50, alpha: 1, pop: null });
  });

  it('is the same at a time however it was reached', () => {
    const track = buildComboTrack(changes, 'lazer', 1);
    const reused = createComboView();
    const forward: number[] = [];
    for (let t = 0; t <= 4000; t += 10) forward.push(comboViewAt(track, t, reused).shown);
    const backward: number[] = [];
    for (let t = 4000; t >= 0; t -= 10) backward.push(comboViewAt(track, t, reused).shown);
    expect(backward.reverse()).toEqual(forward);
  });
});

describe("the legacy score counter's roll-up", () => {
  const changes = [
    { time: 1000, value: 300 },
    { time: 1400, value: 900 },
  ];
  const roll = buildScoreRoll(changes, 'lazer', 1);

  it('shows 0 before the first score and the new score after a second', () => {
    expect(scoreRollAt(roll, 999)).toBe(0);
    expect(
      scoreRollAt(buildScoreRoll(changes.slice(0, 1), 'lazer', 1), 1000 + SCORE_ROLL_DURATION),
    ).toBe(300);
  });

  it('eases out: three quarters of the way at half the time', () => {
    const single = buildScoreRoll([{ time: 0, value: 1000 }], 'lazer', 1);
    expect(scoreRollAt(single, 500)).toBe(750);
    expect(scoreRollAt(single, 1000)).toBe(1000);
    expect(scoreRollAt(single, 5000)).toBe(1000);
  });

  it('starts the next roll from the number shown, cutting the last one', () => {
    // At 1400 the first roll has covered 1 - (1 - 0.4)^2 = 0.64 of 300.
    const shown = Math.round(300 * 0.64);
    expect(scoreRollAt(roll, 1399)).toBeLessThan(shown + 2);
    expect(scoreRollAt(roll, 1400)).toBe(shown);
    expect(scoreRollAt(roll, 1400 + SCORE_ROLL_DURATION)).toBe(900);
  });

  it('can roll down when the score falls', () => {
    const down = buildScoreRoll(
      [
        { time: 0, value: 1000 },
        { time: 2000, value: 400 },
      ],
      'lazer',
      1,
    );
    expect(scoreRollAt(down, 2000)).toBe(1000);
    expect(scoreRollAt(down, 3000)).toBe(400);
  });
});

describe("stable's score counter's roll-up", () => {
  const rate = 1;
  const roll = (changes: { time: number; value: number }[]) =>
    buildScoreRoll(changes, 'stable', rate);

  it('closes a gap by a fixed fraction in a fixed time, whatever its size', () => {
    for (const gap of [200, 1765, 50_000]) {
      const single = roll([{ time: 0, value: gap }]);
      expect(scoreRollAt(single, 0)).toBe(0);
      // The gap left after t ms is exp(-t / 58) of it.
      expect(gap - scoreRollAt(single, STABLE_ROLL_TIME_CONSTANT)).toBeCloseTo(gap / Math.E, -1);
      expect(scoreRollAt(single, 1000)).toBe(gap);
    }
  });

  it('matches what was measured on stable: 1765 to 742 in 50 ms', () => {
    const single = roll([{ time: 0, value: 1765 }]);
    expect(1765 - scoreRollAt(single, 50)).toBeGreaterThan(735);
    expect(1765 - scoreRollAt(single, 50)).toBeLessThan(750);
  });

  it('lets each change decay by itself, so a new one does not restart the old', () => {
    const two = roll([
      { time: 0, value: 1000 },
      { time: 50, value: 1500 },
    ]);
    const expected = 1500 - 1000 * Math.exp(-100 / 58) - 500 * Math.exp(-50 / 58);
    expect(scoreRollAt(two, 100)).toBe(Math.round(expected));
  });

  it('is much faster than lazer’s roll for the same change', () => {
    const changes = [{ time: 0, value: 10_000 }];
    expect(scoreRollAt(roll(changes), 300)).toBeGreaterThan(9900);
    expect(scoreRollAt(buildScoreRoll(changes, 'lazer', 1), 300)).toBeLessThan(9200);
  });
});

describe('the counters at a speed other than 1', () => {
  const DT = 1.5;

  it('keeps stable’s score roll in real time: the same gap closes in the same real ms', () => {
    const at1 = buildScoreRoll([{ time: 0, value: 10_000 }], 'stable', 1);
    const atDt = buildScoreRoll([{ time: 0, value: 10_000 }], 'stable', DT);
    // 50 real ms are 75 beatmap ms at DT.
    expect(scoreRollAt(atDt, 50 * DT)).toBe(scoreRollAt(at1, 50));
    expect(scoreRollAt(atDt, 50)).toBeLessThan(scoreRollAt(at1, 50));
  });

  it('keeps lazer’s score roll in beatmap time, whatever the speed', () => {
    const changes = [{ time: 0, value: 10_000 }];
    expect(scoreRollAt(buildScoreRoll(changes, 'lazer', DT), 500)).toBe(
      scoreRollAt(buildScoreRoll(changes, 'lazer', 1), 500),
    );
  });

  it('keeps stable’s combo delay, pop and bump in real time', () => {
    const changes = [{ time: 1000, value: 1 }];
    const track = buildComboTrack(changes, 'stable', DT);
    const read = (time: number) => ({ ...comboViewAt(track, time, createComboView()) });
    // The number follows 138 real ms after, which is 207 beatmap ms at DT.
    expect(read(1000 + 138 * DT - 1).shown).toBe(0);
    expect(read(1000 + 138 * DT).shown).toBe(1);
    // The copy has gone after 300 real ms and is half way at 150.
    expect(read(1000 + 150 * DT).pop?.alpha).toBeCloseTo(COMBO_POP_ALPHA / 2, 9);
    expect(read(1000 + 300 * DT).pop).toBeNull();
    // The bump (100 real ms) peaks 50 real ms after the number followed.
    expect(read(1000 + 138 * DT + 50 * DT).bump).toBeCloseTo(1.1, 9);
  });

  it('keeps lazer’s combo timings in beatmap time', () => {
    const track = buildComboTrack([{ time: 1000, value: 1 }], 'lazer', DT);
    expect(comboViewAt(track, 1000 + COMBO_FOLLOW_DELAY, createComboView()).shown).toBe(1);
    expect(comboViewAt(track, 1000 + COMBO_POP_DURATION, createComboView()).pop).toBeNull();
  });
});
