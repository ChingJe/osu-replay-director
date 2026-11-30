/**
 * How many of the API's scores a leaderboard lists: the option the eight built-in styles have
 * (50 or 100, 100 for a new one and for one stored without it), the one rule that reads it
 * (`leaderboardSizeOf`), and that it stays with the leaderboard when its style changes or its
 * options are reset, as the order and the mods filter do.
 */
import { describe, expect, it } from 'vitest';
import {
  isLeaderboardDataKey,
  leaderboardSizeOf,
  resolveStoredOptions,
} from '../src/edit/stored-options.ts';
import { newElementLook } from '../src/edit/element-look.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import { leaderboardSizeFrom } from '../src/widgets/leaderboard-size.ts';
import { ok, scenario } from './edit-ops-fixtures.ts';
import { element, videoTrack } from './edit-fixtures.ts';

const ids = ['arc', 'block', 'hairline', 'arcade', 'classic', 'avatar', 'compact', 'card'].map(
  (name) => `builtin:leaderboard.${name}`,
);

describe('the leaderboard size option', () => {
  it.each(ids)('is 50 or 100, and 100 for a new %s', (styleId) => {
    const spec = BUILTIN_STYLES.get(styleId)!.options.find((entry) => entry.key === 'boardSize')!;
    expect(spec).toMatchObject({ kind: 'enum', label: 'Leaderboard size', default: '100' });
    expect(
      (spec as unknown as { choices: { value: string }[] }).choices.map((c) => c.value),
    ).toEqual(['50', '100']);
  });

  it('is 100 for the leaderboard a new element has', () => {
    expect(newElementLook('leaderboard')!.options.boardSize).toBe('100');
  });

  it('is a data setting, with the order and the mods filter', () => {
    for (const key of ['order', 'boardSize', 'modsMode', 'modsCombos']) {
      expect(isLeaderboardDataKey(key), key).toBe(true);
    }
    for (const key of ['rows', 'listMode', 'anchor']) expect(isLeaderboardDataKey(key)).toBe(false);
  });
});

describe('how many scores a stored leaderboard lists', () => {
  const of = (options: unknown, styleId = 'builtin:leaderboard.classic') =>
    leaderboardSizeOf(BUILTIN_STYLES, { styleId, options });

  it('is what it stored, and 100 when it stored none or none that is a size', () => {
    expect(of({ boardSize: '50' })).toBe(50);
    expect(of({ boardSize: '100' })).toBe(100);
    // Stored by v0.1.0 and the v0.2.0 test builds: no such option.
    expect(of({ rows: 5, order: 'score' })).toBe(100);
    expect(of({})).toBe(100);
    expect(of(null)).toBe(100);
    for (const value of ['25', 'big', 50, 100, null]) expect(of({ boardSize: value })).toBe(100);
    // A style this version does not have is drawn in the default style.
    expect(of({ boardSize: '50' }, 'pack:leaderboard.gone')).toBe(100);
  });

  it.each(ids)('is one rule for the data and for what is drawn: %s', (styleId) => {
    const style = BUILTIN_STYLES.get(styleId)!;
    for (const options of [{}, { rows: 6 }, { boardSize: '50' }, { boardSize: '7' }]) {
      expect(String(of(options, styleId))).toBe(
        resolveStoredOptions(style, options).values.boardSize,
      );
    }
  });

  it('is 100 for the style of a pack that has no such option', () => {
    const base = BUILTIN_STYLES.get('builtin:leaderboard.classic')!;
    const theirs = {
      ...base,
      id: 'pack:leaderboard.theirs',
      options: base.options.filter((spec) => spec.key !== 'boardSize'),
    };
    const styles = registryWithPacks(BUILTIN_STYLES, [theirs]);
    expect(
      leaderboardSizeOf(styles, {
        styleId: 'pack:leaderboard.theirs',
        options: { boardSize: '50' },
      }),
    ).toBe(100);
  });

  it('reads the option text as the number it names', () => {
    expect(leaderboardSizeFrom('50')).toBe(50);
    expect(leaderboardSizeFrom(50)).toBe(50);
    expect(leaderboardSizeFrom('100')).toBe(100);
    expect(leaderboardSizeFrom(undefined)).toBe(100);
    expect(leaderboardSizeFrom('51')).toBe(100);
  });
});

describe('changing the style of a leaderboard', () => {
  const optionsOf = (result: ReturnType<typeof ok>) =>
    (result.timeline.video.at(-1)!.clips[0] as { options: Record<string, unknown> }).options;
  const base = (options: Record<string, string | number>) => {
    const board = element('lb', 'leaderboard', 0, 5000, {
      styleId: 'builtin:leaderboard.classic',
      options,
    });
    const draft = scenario();
    draft.video.push(videoTrack('board', [board]));
    return draft;
  };

  it('keeps the size it lists, and so does resetting its options', () => {
    const draft = base({ rows: 5, order: 'pp', boardSize: '50' });
    const changed = ok(draft, { op: 'setLook', clips: ['lb'], styleId: 'builtin:leaderboard.arc' });
    expect(optionsOf(changed).boardSize).toBe('50');
    const reset = ok(draft, { op: 'setLook', clips: ['lb'], resetOptions: true });
    expect(optionsOf(reset).boardSize).toBe('50');
  });

  it('keeps listing 100 for a leaderboard stored without the option', () => {
    const draft = base({ rows: 5 });
    const changed = ok(draft, { op: 'setLook', clips: ['lb'], styleId: 'builtin:leaderboard.arc' });
    expect(optionsOf(changed).boardSize).toBe('100');
  });

  it('changes the size when the option is set', () => {
    const changed = ok(base({ boardSize: '100' }), {
      op: 'setLook',
      clips: ['lb'],
      option: { key: 'boardSize', value: '50' },
    });
    expect(optionsOf(changed).boardSize).toBe('50');
  });
});
