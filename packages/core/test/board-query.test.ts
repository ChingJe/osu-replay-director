/**
 * The board every clip that shows the play's place ranks it among, from the clip's own options:
 * which styles have the options (leaderboards, the cards and elements that read a place, texts
 * with `{rank}`, the thumbnail), what a new clip has (pp, 100, all scores), the one rule that reads
 * them (`boardQueryOf`), that they stay with the clip when its style changes or its options are
 * reset, and how many requests of the website the boards need.
 */
import { describe, expect, it } from 'vitest';
import { resolveOptions } from '../src/styles/option-schema.ts';
import { keptBoardData } from '../src/edit/stored-options.ts';
import { boardQueryFromOptions } from '../src/widgets/board-query.ts';
import { newElementLook } from '../src/edit/element-look.ts';
import { boardQueriesOf, boardQueryOf, readsBoard } from '../src/edit/stored-options.ts';
import { BOARD_DATA_KEYS, DEFAULT_BOARD_QUERY, boardQueryKey } from '../src/widgets/board-query.ts';
import { leaderboardRequests, requestCount } from '../src/widgets/leaderboard-filter.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { ok, scenario } from './edit-ops-fixtures.ts';
import { element, videoTrack } from './edit-fixtures.ts';

const LEADERBOARDS = [
  'arc',
  'block',
  'hairline',
  'arcade',
  'classic',
  'avatar',
  'compact',
  'card',
].map((name) => `builtin:leaderboard.${name}`);
const RESULTS = ['arc', 'block', 'hairline', 'arcade'].map((name) => `builtin:results.${name}`);

const hasAll = (style: StyleDefinition): boolean =>
  BOARD_DATA_KEYS.every((key) => style.options.some((spec) => spec.key === key));

describe('which styles have a board of their own', () => {
  it.each(LEADERBOARDS)('has it: the %s leaderboard, with 50 or 100 and pp for a new one', (id) => {
    const style = BUILTIN_STYLES.get(id)!;
    expect(hasAll(style)).toBe(true);
    const size = style.options.find((spec) => spec.key === 'boardSize')!;
    expect(size).toMatchObject({ kind: 'enum', default: '100' });
    expect(
      (size as unknown as { choices: { value: string }[] }).choices.map((c) => c.value),
    ).toEqual(['50', '100']);
    expect(style.options.find((spec) => spec.key === 'order')).toMatchObject({ default: 'pp' });
  });

  it.each(RESULTS)('has it: the %s results card, which reads the place', (id) => {
    const style = BUILTIN_STYLES.get(id)!;
    expect(style.needs).toContain('board');
    expect(hasAll(style)).toBe(true);
  });

  it('has it for every thumbnail style, and for a style that is made to write a place in its text', () => {
    for (const style of BUILTIN_STYLES.stylesOf('thumbnail'))
      expect(hasAll(style), style.id).toBe(true);
    const text = BUILTIN_STYLES.stylesOf('text');
    expect(text.length).toBeGreaterThan(0);
    for (const style of text) expect(hasAll(style), style.id).toBe(true);
  });

  it('is left to the styles that read it: an element that shows no place has none', () => {
    for (const id of ['builtin:pp.classic', 'builtin:combo.classic', 'builtin:score.classic']) {
      const style = BUILTIN_STYLES.get(id);
      if (style !== undefined)
        expect(style.options.some((spec) => BOARD_DATA_KEYS.includes(spec.key))).toBe(false);
    }
  });

  it('does not take the keys of a third-party style that declares one of them', () => {
    const base = BUILTIN_STYLES.get('builtin:results.arc')!;
    expect(base.options.some((spec) => spec.key === 'order')).toBe(true);
    const own = BUILTIN_STYLES.stylesOf('playerCard')[0]!;
    expect(own.options.some((spec) => spec.key === 'order')).toBe(false);
  });
});

describe('the board a clip ranks the play among', () => {
  it('is pp, 100 and every score for a new leaderboard, results card and thumbnail', () => {
    const expected = { ...DEFAULT_BOARD_QUERY };
    const look = newElementLook('leaderboard')!;
    expect(
      boardQueryOf(BUILTIN_STYLES, {
        type: 'leaderboard',
        styleId: look.styleId,
        options: look.options,
      }),
    ).toEqual(expected);
    expect(
      boardQueryOf(BUILTIN_STYLES, {
        type: 'results',
        styleId: 'builtin:results.arc',
        options: {},
      }),
    ).toEqual(expected);
    expect(
      boardQueryOf(BUILTIN_STYLES, {
        type: 'thumbnail',
        styleId: 'builtin:thumbnail.arc',
        options: {},
      }),
    ).toEqual(expected);
  });

  it('is what the clip stored, a value that is no choice reads as the default, and each clip has its own', () => {
    const of = (
      type: 'leaderboard' | 'results',
      styleId: string,
      options: Record<string, unknown>,
    ) => boardQueryOf(BUILTIN_STYLES, { type, styleId, options });
    const score50 = of('leaderboard', 'builtin:leaderboard.classic', {
      order: 'score',
      boardSize: '50',
    });
    expect(score50).toMatchObject({ order: 'score', size: 50 });
    expect(
      of('leaderboard', 'builtin:leaderboard.classic', { order: 'pp', boardSize: '100' }),
    ).toMatchObject({
      order: 'pp',
      size: 100,
    });
    expect(
      of('results', 'builtin:results.arc', { order: 'rank', boardSize: '7', modsMode: 'x' }),
    ).toEqual(DEFAULT_BOARD_QUERY);
    expect(of('results', 'builtin:results.block', { modsMode: 'replay' }).mods.mode).toBe('replay');
  });

  it('is what a pack declares when its leaderboard stores no usable order', () => {
    const base = BUILTIN_STYLES.get('builtin:leaderboard.classic')!;
    const options = (fallback: string) =>
      base.options.map((spec) => (spec.key === 'order' ? { ...spec, default: fallback } : spec));
    for (const fallback of ['pp', 'score'] as const) {
      const styles = registryWithPacks(BUILTIN_STYLES, [
        { ...base, id: 'pack:leaderboard.theirs', options: options(fallback) } as StyleDefinition,
      ]);
      const owner = { type: 'leaderboard' as const, styleId: 'pack:leaderboard.theirs' };
      expect(boardQueryOf(styles, { ...owner, options: {} }).order).toBe(fallback);
      expect(boardQueryOf(styles, { ...owner, options: { order: 'pp' } }).order).toBe('pp');
      expect(boardQueryOf(styles, { ...owner, options: { order: 'score' } }).order).toBe('score');
    }
  });

  it('is read from what the clip stored when its style is not installed', () => {
    const query = boardQueryOf(BUILTIN_STYLES, {
      type: 'leaderboard',
      styleId: 'pack:leaderboard.gone',
      options: { order: 'score', boardSize: '50' },
    });
    expect(query).toMatchObject({ order: 'score', size: 50 });
  });
});

describe('a clip in a style that is not installed', () => {
  it('keeps the board it stored whichever way its options are resolved', () => {
    const stored = { order: 'score', boardSize: '50', modsMode: 'replay' };
    const gone = { type: 'results' as const, styleId: 'pack:results.gone', options: stored };
    const asked = boardQueryOf(BUILTIN_STYLES, gone);
    const fallback = BUILTIN_STYLES.defaultOf('results')!;
    // What the drawing, the loader and an export job read of the clip's resolved options.
    const resolved = resolveOptions(fallback.options, keptBoardData(fallback, stored));
    expect(boardQueryFromOptions(resolved.values)).toEqual(asked);
    expect(asked).toMatchObject({ order: 'score', size: 50 });
  });
});

describe('which clips read a board, and how many requests the boards take', () => {
  const textStyle = BUILTIN_STYLES.stylesOf('text')[0]!;
  const template = textStyle.options.find((spec) => spec.kind === 'template')!;

  it('are the leaderboards, the cards that read a place, the thumbnail and a text that writes {rank}', () => {
    const own = (
      type: 'leaderboard' | 'results' | 'playerCard' | 'thumbnail',
      styleId: string,
      options = {},
    ) => readsBoard(BUILTIN_STYLES, { type, styleId, options });
    expect(own('leaderboard', 'builtin:leaderboard.arc')).toBe(true);
    expect(own('results', 'builtin:results.arc')).toBe(true);
    expect(own('thumbnail', 'builtin:thumbnail.arc')).toBe(true);
    expect(own('playerCard', 'builtin:playerCard.arc')).toBe(false);
    const text = (value: string) =>
      readsBoard(BUILTIN_STYLES, {
        type: 'text',
        styleId: textStyle.id,
        options: { [template.key]: value },
      });
    expect(text('Plain words')).toBe(false);
    expect(text('Place {rank}')).toBe(true);
  });

  it('are asked of the website once for the same filter: Order and Size add no request', () => {
    const owners = [
      {
        type: 'leaderboard' as const,
        styleId: 'builtin:leaderboard.arc',
        options: { order: 'pp', boardSize: '100' },
      },
      {
        type: 'leaderboard' as const,
        styleId: 'builtin:leaderboard.block',
        options: { order: 'score', boardSize: '50' },
      },
      { type: 'results' as const, styleId: 'builtin:results.arc', options: {} },
    ];
    const queries = boardQueriesOf(BUILTIN_STYLES, owners);
    // Three clips ask for two boards (the card and the first leaderboard ask the same one) that
    // are made of one global request.
    expect(queries).toHaveLength(2);
    expect(new Set(queries.map(boardQueryKey)).size).toBe(2);
    const requests = new Set(
      queries.map((query) => JSON.stringify(leaderboardRequests(query.mods, []))),
    );
    expect(requests.size).toBe(1);
    for (const query of queries) expect(requestCount(query.mods, [])).toBe(1);
  });

  it('asks for what a filter names: one clip with another filter adds that filter’s requests only', () => {
    const query = boardQueriesOf(BUILTIN_STYLES, [
      {
        type: 'results',
        styleId: 'builtin:results.arc',
        options: { modsMode: 'custom', modsCombos: 'HR,DT', modsHd: true },
      },
    ])[0]!;
    // HR with and without HD, DT and NC each with and without HD.
    expect(requestCount(query.mods, [])).toBe(6);
  });
});

describe('the board stays with its clip', () => {
  const optionsOf = (result: ReturnType<typeof ok>, index = -1) =>
    (result.timeline.video.at(index)!.clips[0] as { options: Record<string, unknown> }).options;

  const board = (type: 'leaderboard' | 'scene', options: Record<string, string | number>) => {
    const clip =
      type === 'leaderboard'
        ? element('lb', 'leaderboard', 0, 5000, { styleId: 'builtin:leaderboard.classic', options })
        : element('lb', 'leaderboard', 0, 5000, {
            styleId: 'builtin:leaderboard.classic',
            options,
          });
    const draft = scenario();
    draft.video.push(videoTrack('board', [clip]));
    return draft;
  };

  it('when the style changes, and when the options are reset', () => {
    const draft = board('leaderboard', {
      rows: 5,
      order: 'score',
      boardSize: '50',
      modsMode: 'replay',
    });
    const changed = ok(draft, { op: 'setLook', clips: ['lb'], styleId: 'builtin:leaderboard.arc' });
    expect(optionsOf(changed)).toMatchObject({
      order: 'score',
      boardSize: '50',
      modsMode: 'replay',
    });
    const reset = ok(draft, { op: 'setLook', clips: ['lb'], resetOptions: true });
    expect(optionsOf(reset)).toMatchObject({ order: 'score', boardSize: '50', modsMode: 'replay' });
  });

  it('and changes when the option is set, for that clip alone', () => {
    const changed = ok(board('leaderboard', { boardSize: '100' }), {
      op: 'setLook',
      clips: ['lb'],
      option: { key: 'boardSize', value: '50' },
    });
    expect(optionsOf(changed).boardSize).toBe('50');
  });
});
