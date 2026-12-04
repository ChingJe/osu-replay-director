/**
 * The mods filter as options every leaderboard style has: the same five options in the
 * application's styles and the styles of installed packs, valid defaults, and a pack that
 * declares one of them itself refused.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import {
  LEADERBOARD_FILTER_OPTIONS,
  isLeaderboardFilterKey,
} from '../src/style-packs/leaderboard-filter-options.ts';
import { acceptsValue, defaultOptions, schemaProblem } from '../src/styles/option-schema.ts';
import { modsFilterFromOptions } from '../src/widgets/leaderboard-filter.ts';
import { minimalPack } from './style-pack-fixtures.ts';

const KEYS = ['modsMode', 'modsCombos', 'modsHd', 'modsSd', 'modsPf'];

function leaderboardPack(params: unknown[] = []): Record<string, unknown> {
  return {
    ...minimalPack(),
    id: 'test:leaderboard.plain',
    type: 'leaderboard',
    root: [{ type: 'text', text: 'x', x: 0, y: 40, size: 40 }],
    params,
  };
}

describe('the leaderboard filter options', () => {
  it('are five with the defaults of the global leaderboard', () => {
    expect(LEADERBOARD_FILTER_OPTIONS.map((spec) => spec.key)).toEqual(KEYS);
    expect(defaultOptions(LEADERBOARD_FILTER_OPTIONS)).toEqual({
      modsMode: 'global',
      modsCombos: '',
      modsHd: true,
      modsSd: true,
      modsPf: true,
    });
    expect(schemaProblem(LEADERBOARD_FILTER_OPTIONS)).toBeNull();
    expect(modsFilterFromOptions(defaultOptions(LEADERBOARD_FILTER_OPTIONS))).toMatchObject({
      mode: 'global',
      combos: [],
    });
  });

  it('take the three modes and the longest list of combinations', () => {
    const [mode, combos] = LEADERBOARD_FILTER_OPTIONS;
    for (const value of ['global', 'replay', 'custom'])
      expect(acceptsValue(mode!, value)).toBe(true);
    expect(acceptsValue(mode!, 'everything')).toBe(false);
    const longest = Array(8).fill('EZNFHTHRDTFLSO').join(',');
    expect(acceptsValue(combos!, longest)).toBe(true);
  });

  it('know their keys', () => {
    for (const key of KEYS) expect(isLeaderboardFilterKey(key)).toBe(true);
    expect(isLeaderboardFilterKey('order')).toBe(false);
    expect(isLeaderboardFilterKey('rows')).toBe(false);
  });

  it('are in every style that ranks the play among a board, and in no other', () => {
    for (const style of BUILTIN_STYLES.styles) {
      const keys = style.options.map((option) => option.key);
      // The filter is the board data's, which the styles that rank the play among a board have: the
      // leaderboards, the thumbnail and those that read the place or write `{rank}` (board-query.test.ts).
      const ranks =
        style.type === 'leaderboard' ||
        style.type === 'thumbnail' ||
        style.needs.includes('board') ||
        style.options.some((option) => option.kind === 'template');
      expect(
        KEYS.every((key) => keys.includes(key)),
        style.id,
      ).toBe(ranks);
    }
    expect(BUILTIN_STYLES.stylesOf('leaderboard').length).toBeGreaterThan(1);
  });

  it('are added to the style of an installed leaderboard pack', () => {
    const manifest = leaderboardPack();
    const result = validateStylePack(manifest, ['style.json'], { allowBuiltin: false });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const style = packStyleDefinition(
      manifest as unknown as Parameters<typeof packStyleDefinition>[0],
      result.pack.needs,
      'a'.repeat(64),
    );
    // The mods filter, and where the scores come from.
    expect(style.options.map((option) => option.key)).toEqual([...KEYS, 'scoresFrom']);
  });

  it('are not added to the style of a pack of another type', () => {
    const manifest = minimalPack();
    const result = validateStylePack(manifest, ['style.json'], { allowBuiltin: false });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const style = packStyleDefinition(
      manifest as unknown as Parameters<typeof packStyleDefinition>[0],
      result.pack.needs,
      'a'.repeat(64),
    );
    expect(style.options).toEqual([]);
  });

  it('are refused as parameters of a leaderboard pack, which has them already', () => {
    const result = validateStylePack(
      leaderboardPack([{ key: 'modsMode', kind: 'boolean', label: 'x', default: true }]),
      ['style.json'],
      { allowBuiltin: false },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((error) => error.path === 'params[0].key')).toBe(true);
  });

  it('are refused as a parameter named after where the scores come from, too', () => {
    const result = validateStylePack(
      leaderboardPack([{ key: 'scoresFrom', kind: 'boolean', label: 'x', default: true }]),
      ['style.json'],
      { allowBuiltin: false },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.find((error) => error.path === 'params[0].key')?.message).toContain(
      'a setting every leaderboard has already',
    );
  });
});
