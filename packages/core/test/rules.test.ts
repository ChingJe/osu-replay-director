import { describe, expect, it } from 'vitest';
import { approximateMods, supportedMods, unsupportedMods } from '../src/rules/create.ts';
import { clockRate, hasMod, normalizeMods } from '../src/rules/mods.ts';
import type { AppliedMod } from '../src/rules/mods.ts';
import type { RuleSet, TrackingSample } from '../src/rules/types.ts';
import { stableSliderRules } from '../src/rules/stable/slider.ts';
import type { Slider } from '../src/objects/types.ts';
import type { InputSource } from '../src/types.ts';
import { click, gridRules, judgements, makeGame, ofType } from './game-helpers.ts';
import { applied } from './mods.ts';

const speed = (acronym: string, speed_change?: unknown): AppliedMod =>
  speed_change === undefined
    ? { acronym }
    : { acronym, settings: { speed_change: speed_change as number } };

describe('clockRate', () => {
  it('defaults to 1.5 for DT and NC and 0.75 for HT and DC', () => {
    expect(clockRate(applied('DT'))).toBe(1.5);
    expect(clockRate(applied('NC'))).toBe(1.5);
    expect(clockRate(applied('HT'))).toBe(0.75);
    expect(clockRate(applied('DC'))).toBe(0.75);
    expect(clockRate([])).toBe(1);
    expect(clockRate(applied('NF', 'HD', 'HR', 'EZ'))).toBe(1);
  });

  it.each([
    ['DT', 1.2, 1.2],
    ['NC', 1.75, 1.75],
    ['NC', 2.5, 2],
    ['DT', 0.8, 1.01],
    ['HT', 0.6, 0.6],
    ['DC', 0.555, 0.56],
    ['HT', 1.2, 0.99],
    ['HT', 0.3, 0.5],
    ['DC', Number.NaN, 0.75],
    ['HT', '0.6', 0.75],
  ])('%s with speed_change %s runs at %d', (acronym, value, expected) => {
    expect(clockRate([speed(acronym, value)])).toBe(expected);
  });

  it('ignores speed_change on other mods and takes the first speed mod', () => {
    expect(clockRate([speed('HD', 1.3)])).toBe(1);
    expect(clockRate([speed('HT', 0.6), speed('DT', 1.8)])).toBe(0.6);
  });

  it('reaches the game', () => {
    const map = { hitObjects: ['256,192,1000,1,0'] };
    expect(makeGame(map, { mods: [speed('HT', 0.8)] }).clockRate).toBe(0.8);
    expect(makeGame(map, { mods: applied('NC') }).clockRate).toBe(1.5);
  });
});

describe('normalizeMods', () => {
  it('orders stable mods by their bits and others alphabetically after them', () => {
    const acronyms = normalizeMods(applied('ZZ', 'DT', 'DA', 'HR', 'NF', 'HD', 'EZ', 'CL')).map(
      (mod) => mod.acronym,
    );
    expect(acronyms).toEqual(['NF', 'EZ', 'HD', 'HR', 'DT', 'CL', 'DA', 'ZZ']);
  });

  it('keeps the first of a repeated acronym, settings included', () => {
    expect(normalizeMods([speed('DT', 1.2), speed('DT', 1.8), speed('HD')])).toEqual([
      speed('HD'),
      speed('DT', 1.2),
    ]);
  });

  it('copies the mods and their settings', () => {
    const input = [speed('DT', 1.2)];
    const output = normalizeMods(input);
    expect(output[0]).not.toBe(input[0]);
    expect(output[0]!.settings).not.toBe(input[0]!.settings);
  });

  it('finds mods by acronym', () => {
    expect(hasMod(applied('NF', 'HD'), 'HD')).toBe(true);
    expect(hasMod(applied('NF', 'HD'), 'DT')).toBe(false);
  });

  it('writes acronyms in upper case and compares them in any case', () => {
    expect(normalizeMods([speed('hd'), speed('Dt', 1.2), speed('DT', 1.8)])).toEqual([
      speed('HD'),
      speed('DT', 1.2),
    ]);
    expect(hasMod(applied('hd'), 'HD')).toBe(true);
    expect(hasMod(applied('HD'), 'hd')).toBe(true);
    expect(clockRate([speed('nc', 1.3)])).toBe(1.3);
  });
});

describe('GameOptions.rules', () => {
  // OD 8: stable's windows are 31.5 / 75.5 / 119.5.
  const CIRCLE = { hitObjects: ['256,192,1000,1,0'] };
  const noFail = gridRules(applied('NF'));
  const wide: RuleSet = {
    ...noFail,
    hitWindows: () => ({ hit300: 10, hit100: 20, hit50: 200, missAfter: 200 }),
  };

  it('defaults to stable', () => {
    expect(makeGame(CIRCLE).rules.client).toBe('stable');
  });

  it('takes the hit windows from the rule set', () => {
    const stable = makeGame(CIRCLE);
    expect(judgements(click(stable, 1050, 256, 192))[0]!.result).toBe(100);
    const custom = makeGame(CIRCLE, { rules: wide });
    expect(custom.hitWindows).toEqual({ hit300: 10, hit100: 20, hit50: 200, missAfter: 200 });
    expect(judgements(click(custom, 1050, 256, 192))[0]!.result).toBe(50);
  });

  it('misses at the end of the rule set’s 50 window', () => {
    const custom = makeGame(CIRCLE, { rules: wide, mods: applied('NF') });
    expect(judgements(custom.advance(1199))).toEqual([]);
    expect(judgements(custom.advance(1200))[0]).toMatchObject({ time: 1200, result: 0 });
  });

  // A slider from 1000 to 2000 along y = 100 at 0.28 px/ms, with a tick at 1500.
  const SLIDER = { hitObjects: ['100,100,1000,2,0,L|380:100,1,280'] };

  /** Follows the ball from the head up to `until`, every 4 ms. */
  function follow(game: ReturnType<typeof makeGame>, until: number): void {
    game.moveCursor(1000, 100, 100);
    game.press(1000, 'k1');
    for (let time = 1004; time <= until; time += 4) {
      game.moveCursor(time, 100 + 0.28 * (time - 1000), 100);
    }
  }

  it('processes an input before or after what happens at the same time', () => {
    const after = makeGame(SLIDER, { rules: noFail });
    follow(after, 1496);
    const afterEvents = after.release(1500, 'k1');
    expect(ofType(afterEvents, 'sliderPoint').map((event) => [event.kind, event.hit])).toEqual([
      ['tick', true],
    ]);
    expect(afterEvents.map((event) => event.type)).toEqual(['sliderPoint', 'sliderTracking']);

    const before = makeGame(SLIDER, { rules: { ...noFail, inputsBeforeEvents: true } });
    follow(before, 1496);
    const events = before.release(1500, 'k1');
    const tick = ofType(events, 'sliderPoint');
    expect(tick.map((event) => [event.kind, event.hit])).toEqual([['tick', false]]);
    // The release (and the tracking it ends) comes before the tick.
    expect(events.map((event) => event.type)).toEqual([
      'sliderTracking',
      'sliderPoint',
      'comboBreak',
    ]);
  });

  it('evaluates sliders on the grid or only at frames', () => {
    const lostAt = (rules: RuleSet): number => {
      const game = makeGame(SLIDER, { rules });
      // Press on the head and never move: the ball leaves the cursor.
      game.moveCursor(1000, 100, 100);
      game.press(1000, 'k1');
      const lost = ofType(game.advance(1600), 'sliderTracking').find((event) => !event.tracking);
      return lost!.time;
    };
    const onGrid = lostAt(noFail);
    expect(onGrid).toBeLessThan(1500);
    expect((onGrid - 1000) % 8).toBe(0);
    // Without inputs the next evaluation point is the tick.
    expect(lostAt({ ...noFail, evaluation: { kind: 'frames' } })).toBe(1500);
  });
});

describe('supportedMods', () => {
  it("lists the mods stable's rules judge as the game does", () => {
    for (const acronym of [
      'CL',
      'NF',
      'HD',
      'FL',
      'DT',
      'NC',
      'HT',
      'DC',
      'SD',
      'PF',
      'SO',
      'TD',
      'HR',
      'EZ',
      'RX',
      'SV2',
    ]) {
      expect(supportedMods('stable').has(acronym), acronym).toBe(true);
    }
    for (const acronym of ['MR', 'DA', 'AP']) {
      expect(supportedMods('stable').has(acronym), acronym).toBe(false);
    }
    for (const acronym of ['CL', 'DA', 'MR', 'HR', 'DT', 'DC', 'AP', 'RX']) {
      expect(supportedMods('lazer').has(acronym), acronym).toBe(true);
    }
    for (const acronym of ['WU', 'GR', 'TP']) {
      expect(supportedMods('lazer').has(acronym), acronym).toBe(false);
    }
  });

  it('names the mods that are not supported, normalised', () => {
    expect(unsupportedMods(applied('HD', 'DT', 'CL'), 'stable')).toEqual([]);
    expect(
      unsupportedMods([{ acronym: 'mr' }, { acronym: 'DA' }, { acronym: 'hd' }], 'stable'),
    ).toEqual(['DA', 'MR']);
    expect(unsupportedMods(applied('HD', 'MR', 'WU', 'gr'), 'lazer')).toEqual(['GR', 'WU']);
  });

  it('names Autopilot as judged only approximately, and not as unsupported', () => {
    expect(approximateMods([{ acronym: 'ap' }, { acronym: 'HD' }], 'stable')).toEqual(['AP']);
    expect(unsupportedMods(applied('AP'), 'stable')).toEqual([]);
    expect(approximateMods(applied('HD', 'HR'), 'stable')).toEqual([]);
    expect(approximateMods(applied('AP'), 'lazer')).toEqual([]);
    expect(unsupportedMods(applied('AP'), 'lazer')).toEqual([]);
  });
});

describe("stable slider tracking's keys", () => {
  const tracker = () => stableSliderRules.createTracker({} as Slider);
  const at = (
    keys: readonly InputSource[],
    pressed: readonly InputSource[],
    heldBefore: readonly (readonly InputSource[])[],
  ): TrackingSample => ({
    time: 0,
    frame: 0,
    cursor: { x: 0, y: 0 },
    keys,
    pressed,
    previousKeys: heldBefore[0] ?? [],
    heldBefore,
    tracking: true,
    ball: { x: 0, y: 0 },
    radius: 30,
  });

  it('lets keys that go down together as the owner lets go track (not a roll back)', () => {
    const slider = tracker();
    expect(slider.isTracking(at(['a'], ['a'], [[]]))).toBe(true);
    // 'a' owns the slider; 'b' and 'c' go down in the frame 'a' goes up.
    expect(slider.isTracking(at(['b', 'c'], ['b', 'c'], [['a'], []]))).toBe(true);
  });

  it('lets only an owner track right after a roll back', () => {
    const slider = tracker();
    expect(slider.isTracking(at(['a'], ['a'], [[]]))).toBe(true);
    expect(slider.isTracking(at(['a', 'b'], ['b'], [['a'], []]))).toBe(true);
    // 'a' alone again is a roll back, and 'a' still owns the slider.
    expect(slider.isTracking(at(['a'], [], [['a', 'b'], ['a']]))).toBe(true);
    const owned = tracker();
    owned.headJudged?.('b');
    expect(owned.isTracking(at(['a'], [], [['a', 'b'], ['a']]))).toBe(false);
    expect(owned.isTracking(at([], [], [['a'], ['a', 'b']]))).toBe(false);
  });
});
