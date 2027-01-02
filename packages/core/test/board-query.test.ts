/**
 * The board every clip that shows the play's place ranks it among, from the clip's own options:
 * which styles have the options (leaderboards, the cards and elements that read a place, texts
 * with `{rank}`, the thumbnail), what a new clip has (pp, 100, all scores), the one rule that reads
 * them (`boardQueryOf`), that they stay with the clip when its style changes or its options are
 * reset, and how many requests of the website the boards need.
 */
import { describe, expect, it } from 'vitest';
import { defaultOptions, resolveOptions } from '../src/styles/option-schema.ts';
import { carryOptions } from '../src/scenes/carry-options.ts';
import { keptByStandIn } from '../src/scenes/stored-options.ts';
import { boardQueryFromOptions } from '../src/widgets/board-query.ts';
import { newElementLook } from '../src/edit/element-look.ts';
import { boardQueriesOf, boardQueryOf, readsBoard } from '../src/scenes/stored-options.ts';
import {
  BOARD_DATA_KEYS,
  BOARD_SCORES_FROM_KEY,
  DEFAULT_BOARD_QUERY,
  boardQueryKey,
  isBoardDataKey,
  leaderboardQueryFromOptions,
  scoresFromOf,
  sourcedQuery,
  usesLocal,
  usesWebsite,
} from '../src/widgets/board-query.ts';
import type { UnsetScoresFrom } from '../src/widgets/board-query.ts';
import { leaderboardRequests, requestCount } from '../src/widgets/leaderboard-filter.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { ok, scenario } from './edit-ops-fixtures.ts';
import { element, videoTrack } from './edit-fixtures.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';

const LEADERBOARDS = [...LOOK_IDS, 'classic', 'avatar', 'compact', 'card'].map(
  (name) => `builtin:leaderboard.${name}`,
);
const RESULTS = LOOK_IDS.map((name) => `builtin:results.${name}`);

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
        shape: 'horizontal',
        type: 'leaderboard',
        styleId: look.styleId,
        options: look.options,
      }),
    ).toEqual({ ...expected, scoresFrom: 'unset', leaderboard: true });
    expect(
      boardQueryOf(BUILTIN_STYLES, {
        shape: 'horizontal',
        type: 'results',
        styleId: 'builtin:results.arc',
        options: {},
      }),
    ).toEqual(expected);
    expect(
      boardQueryOf(BUILTIN_STYLES, {
        shape: 'horizontal',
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
    ) => boardQueryOf(BUILTIN_STYLES, { shape: 'horizontal', type, styleId, options });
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
      const owner = {
        type: 'leaderboard' as const,
        styleId: 'pack:leaderboard.theirs',
        shape: 'horizontal' as const,
      };
      expect(boardQueryOf(styles, { ...owner, options: {} }).order).toBe(fallback);
      expect(boardQueryOf(styles, { ...owner, options: { order: 'pp' } }).order).toBe('pp');
      expect(boardQueryOf(styles, { ...owner, options: { order: 'score' } }).order).toBe('score');
    }
  });

  it('is read from what the clip stored when its style is not installed', () => {
    const query = boardQueryOf(BUILTIN_STYLES, {
      shape: 'horizontal',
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
    const gone = {
      type: 'results' as const,
      styleId: 'pack:results.gone',
      options: stored,
      shape: 'horizontal' as const,
    };
    const asked = boardQueryOf(BUILTIN_STYLES, gone);
    const fallback = BUILTIN_STYLES.defaultOf('results')!;
    // What the drawing, the loader and an export job read of the clip's resolved options.
    const resolved = resolveOptions(fallback.options, keptByStandIn(fallback, stored));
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
    ) => readsBoard(BUILTIN_STYLES, { shape: 'horizontal', type, styleId, options });
    expect(own('leaderboard', 'builtin:leaderboard.arc')).toBe(true);
    expect(own('results', 'builtin:results.arc')).toBe(true);
    expect(own('thumbnail', 'builtin:thumbnail.arc')).toBe(true);
    expect(own('playerCard', 'builtin:playerCard.arc')).toBe(false);
    const text = (value: string) =>
      readsBoard(BUILTIN_STYLES, {
        shape: 'horizontal',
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
        options: { order: 'pp', boardSize: '100', scoresFrom: 'osuWebsite' },
        shape: 'horizontal' as const,
      },
      {
        type: 'leaderboard' as const,
        styleId: 'builtin:leaderboard.block',
        options: { order: 'score', boardSize: '50', scoresFrom: 'osuWebsite' },
        shape: 'horizontal' as const,
      },
      {
        type: 'results' as const,
        styleId: 'builtin:results.arc',
        options: {},
        shape: 'horizontal' as const,
      },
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
        shape: 'horizontal',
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

describe('where a leaderboard takes its scores from', () => {
  const key = BOARD_SCORES_FROM_KEY;
  const owner = (
    options: Record<string, unknown>,
    type: 'leaderboard' | 'results' = 'leaderboard',
  ) => ({
    type,
    styleId: type === 'leaderboard' ? 'builtin:leaderboard.arc' : 'builtin:results.arc',
    options,
    shape: 'horizontal' as const,
  });

  it.each(LEADERBOARDS)('is an option of the %s leaderboard: the website by default', (id) => {
    const spec = BUILTIN_STYLES.get(id)!.options.find((option) => option.key === key);
    expect(spec).toMatchObject({ kind: 'enum', label: 'Scores from', default: 'osuWebsite' });
    expect(
      (spec as unknown as { choices: { value: string }[] }).choices.map((c) => c.value),
    ).toEqual(['osuWebsite', 'local', 'both']);
  });

  it('is no option of the other owners of a board: only a leaderboard lists replays', () => {
    for (const id of [...RESULTS, 'builtin:thumbnail.arc']) {
      expect(
        BUILTIN_STYLES.get(id)!.options.some((spec) => spec.key === key),
        id,
      ).toBe(false);
    }
    for (const style of BUILTIN_STYLES.stylesOf('text')) {
      expect(
        style.options.some((spec) => spec.key === key),
        style.id,
      ).toBe(false);
    }
    // The seven keys every owner has are the same as before.
    expect(BOARD_DATA_KEYS).not.toContain(key);
    expect(isBoardDataKey(key)).toBe(true);
  });

  it('is what the clip stored; for anything else, what stands in for a choice nobody made', () => {
    const from = (options: Record<string, unknown>, unset: UnsetScoresFrom) =>
      scoresFromOf(sourcedQuery(boardQueryOf(BUILTIN_STYLES, owner(options)), unset));
    for (const unset of ['osuWebsite', 'local'] as const) {
      expect(from({}, unset)).toBe(unset);
      expect(from({ [key]: 'osuWebsite' }, unset)).toBe('osuWebsite');
      expect(from({ [key]: 'local' }, unset)).toBe('local');
      expect(from({ [key]: 'both' }, unset)).toBe('both');
      expect(from({ [key]: 'elsewhere' }, unset)).toBe(unset);
    }
    expect(usesWebsite({ scoresFrom: 'local' })).toBe(false);
    expect(usesWebsite({ scoresFrom: 'both' })).toBe(true);
    expect(usesLocal({ scoresFrom: 'osuWebsite' })).toBe(false);
    expect(usesLocal({})).toBe(false);
    expect(usesLocal({ scoresFrom: 'both' })).toBe(true);
  });

  it('is not written into a look until it is chosen', () => {
    const { options } = BUILTIN_STYLES.get('builtin:leaderboard.classic')!;
    expect(defaultOptions(options)).not.toHaveProperty(key);
    expect(resolveOptions(options, {}).values).not.toHaveProperty(key);
    expect(resolveOptions(options, { [key]: 'osuWebsite' }).values[key]).toBe('osuWebsite');
    // Another version of the style takes over a choice, and does not make one.
    expect(carryOptions(defaultOptions(options), options, options)).not.toHaveProperty(key);
    const chosen = { ...defaultOptions(options), [key]: 'osuWebsite' };
    expect(carryOptions(chosen, options, options)).toMatchObject(chosen);
  });

  it('leaves a clip of the website exactly the query and the key every clip had before there was a choice', () => {
    const options = { order: 'score', boardSize: '50', [key]: 'osuWebsite' };
    const query = boardQueryOf(BUILTIN_STYLES, owner(options));
    expect(query).not.toHaveProperty('scoresFrom');
    expect(boardQueryKey(query)).toBe(
      JSON.stringify(['score', 50, { mode: 'global', combos: [], hd: true, sd: true, pf: true }]),
    );
    const unset = sourcedQuery(boardQueryOf(BUILTIN_STYLES, owner({})), 'osuWebsite');
    const stored = boardQueryOf(BUILTIN_STYLES, owner({ [key]: 'osuWebsite' }));
    expect(boardQueryKey(stored)).toBe(boardQueryKey(unset));
  });

  it('is a board of its own: another source is another board, to load and to keep', () => {
    const queries = boardQueriesOf(BUILTIN_STYLES, [
      owner({ [key]: 'osuWebsite' }),
      owner({ [key]: 'local' }),
      owner({ [key]: 'both' }),
      owner({ [key]: 'both' }),
      // A card has no choice: it ranks the play among the website's scores whatever is stored.
      owner({}, 'results'),
    ]);
    expect(new Set(queries.map(boardQueryKey)).size).toBe(3);
    expect(queries).toHaveLength(3);
  });

  it('stays with the clip when its style changes and when the options are reset', () => {
    const draft = scenario();
    draft.video.push(
      videoTrack('board', [
        element('lb', 'leaderboard', 0, 5000, {
          styleId: 'builtin:leaderboard.classic',
          options: { rows: 5, [key]: 'local' },
        }),
      ]),
    );
    const clipOptions = (result: ReturnType<typeof ok>) =>
      (result.timeline.video.at(-1)!.clips[0] as { options: Record<string, unknown> }).options;
    expect(
      clipOptions(ok(draft, { op: 'setLook', clips: ['lb'], styleId: 'builtin:leaderboard.arc' })),
    ).toMatchObject({
      [key]: 'local',
    });
    expect(
      clipOptions(ok(draft, { op: 'setLook', clips: ['lb'], resetOptions: true })),
    ).toMatchObject({
      [key]: 'local',
    });
  });

  it('is kept from what a clip in a style that is not installed stored', () => {
    const gone = {
      type: 'leaderboard' as const,
      styleId: 'pack:leaderboard.gone',
      options: { [key]: 'both' },
      shape: 'horizontal' as const,
    };
    const asked = boardQueryOf(BUILTIN_STYLES, gone);
    expect(asked.scoresFrom).toBe('both');
    const fallback = BUILTIN_STYLES.defaultOf('leaderboard')!;
    const resolved = resolveOptions(fallback.options, keptByStandIn(fallback, gone.options));
    expect(leaderboardQueryFromOptions(resolved.values)).toEqual(asked);
  });
});
