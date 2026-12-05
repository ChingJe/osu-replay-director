/**
 * Which values of a row of scores a style pack reads: the checker notes every `item.…` name under
 * the list its `repeat` or `polygon` goes over, the style keeps the names, and the names say which
 * of the values a clip can type for a row (a leaderboard's rows, the player's best scores) the
 * style shows.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import {
  BOARD_ROW_FIELDS,
  TOP_PLAY_FIELDS,
  boardRowFieldsRead,
  topPlayFieldsRead,
} from '../src/style-packs/row-reads.ts';
import { packReads, validateStylePack } from '../src/style-packs/validate.ts';
import type { StyleReads } from '../src/styles/registry.ts';
import { followPack, minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

const HASH = 'c'.repeat(64);
const TEXT = { x: 0, y: 0, size: 10 };

/** A leaderboard pack made of `parts`. */
function boardPack(parts: Json): Json {
  return {
    ...minimalPack(),
    formatVersion: 2,
    id: 'test:leaderboard.rows',
    type: 'leaderboard',
    name: 'Rows',
    box: { width: 320, height: 640, resize: 'scale' },
    ...parts,
  };
}

/** A results card made of `parts`. */
function resultsPack(parts: Json): Json {
  return {
    ...minimalPack(),
    formatVersion: 2,
    id: 'test:results.rows',
    type: 'results',
    name: 'Rows',
    box: { width: 1920, height: 1080, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene: { natural: 4200 },
    ...parts,
  };
}

/** A repeat over `each` whose item is `item` (a text when it is a template). */
function repeat(each: string, item: Json | string, more: Json = {}): Json {
  return {
    type: 'repeat',
    each,
    max: 20,
    item: typeof item === 'string' ? { type: 'text', text: item, ...TEXT } : item,
    ...more,
  };
}

/** What the sound pack `json` reads of its lists' items, with `files` beside its `style.json`. */
function readsOf(json: Json, files: readonly string[] = []): StyleReads {
  const result = validateStylePack(json, ['style.json', ...files]);
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
  return result.pack.reads;
}

/** The style an installed pack `json` becomes. */
function styleOf(json: Json) {
  const result = validateStylePack(json, ['style.json']);
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
  return packStyleDefinition(result.pack.manifest, result.pack.needs, HASH);
}

/** The results card whose rows of best scores each hold a repeat over the row's mods. */
function modsCard(): Json {
  return resultsPack({
    root: [
      repeat('online.topPlays', {
        type: 'group',
        children: [
          repeat('slice(online.topPlays.mods, item.modStart, item.modEnd)', '{item.acronym}'),
        ],
      }),
    ],
  });
}

describe('the names a pack reads in the items of a list', () => {
  it('are noted under the list a variable of the each holds', () => {
    const reads = readsOf(
      boardPack({
        vars: { shown: "take(leaderboard.rows, 5, 'live')" },
        root: [repeat('var(--shown)', '{item.mods}')],
      }),
    );
    expect(reads.items).toEqual({ 'leaderboard.rows': ['item.mods'] });
  });

  it('are noted under the list a slice in the each is cut from', () => {
    const reads = readsOf(
      resultsPack({ root: [repeat('slice(online.topPlays, 0, 5)', '{item.version}')] }),
    );
    expect(reads.items).toEqual({ 'online.topPlays': ['item.version'] });
  });

  it('are noted under the window of a board that follows the play', () => {
    const reads = readsOf({
      ...followPack(),
      root: [repeat('follow.rows', '{fixed(item.count.miss, 0)}')],
    });
    expect(reads.items).toEqual({ 'follow.rows': ['item.count.miss'] });
  });

  it('are noted for the points of a polygon over the list', () => {
    const reads = readsOf(
      boardPack({
        root: [
          {
            type: 'polygon',
            each: 'leaderboard.rows',
            pointX: 'index * 10',
            pointY: 'item.pp',
            fill: '#ffffff',
          },
        ],
      }),
    );
    expect(reads.items).toEqual({ 'leaderboard.rows': ['item.pp'] });
  });

  it('count when only a condition of a node reads them', () => {
    const reads = readsOf(
      boardPack({
        root: [
          repeat('leaderboard.rows', {
            type: 'group',
            children: [
              { type: 'text', text: '{item.name}', ...TEXT },
              {
                type: 'rect',
                width: 4,
                height: 4,
                fill: '#ff0000',
                visible: 'item.count.miss > 0',
              },
            ],
          }),
        ],
      }),
    );
    expect(reads.items).toEqual({ 'leaderboard.rows': ['item.count.miss', 'item.name'] });
  });

  it('count when only a branch a parameter switches on reads them', () => {
    const reads = readsOf(
      boardPack({
        params: [{ key: 'combo', kind: 'boolean', label: 'Combo', default: false }],
        root: [repeat('leaderboard.rows', "{var(--combo) ? fixed(item.combo.max, 0) : ''}")],
      }),
    );
    expect(reads.items).toEqual({ 'leaderboard.rows': ['item.combo.max'] });
  });

  it('are the outer list’s when the each of an inner repeat reads them', () => {
    expect(readsOf(modsCard()).items['online.topPlays']).toEqual(['item.modEnd', 'item.modStart']);
  });

  it('are the inner list’s under the item of an inner repeat', () => {
    const { items } = readsOf(modsCard());
    expect(items['online.topPlays.mods']).toEqual(['item.acronym']);
    expect(items['online.topPlays']).not.toContain('item.acronym');
  });

  // No pack can hold the judgements of a card inside a leaderboard's rows (each list is open to
  // its own kind of pack only), so the rule is shown with the pairs of lists a pack can nest.
  it('are not the outer list’s when another list’s inner item reads the same name', () => {
    const { items } = readsOf({
      ...followPack(),
      root: [
        repeat('follow.rows', {
          type: 'group',
          children: [
            { type: 'text', text: '{item.mods}', ...TEXT },
            repeat('leaderboard.rows', '{item.name}'),
          ],
        }),
      ],
    });
    expect(items).toEqual({ 'follow.rows': ['item.mods'], 'leaderboard.rows': ['item.name'] });
  });

  it('are not a card’s best scores’ when the judgements inside a row read them', () => {
    const { items } = readsOf(
      resultsPack({
        root: [
          repeat('online.topPlays', {
            type: 'group',
            children: [
              { type: 'text', text: '{item.title}', ...TEXT },
              repeat('play.judgements', '{item.name}'),
            ],
          }),
        ],
      }),
    );
    expect(items).toEqual({ 'online.topPlays': ['item.title'], 'play.judgements': ['item.name'] });
  });

  it('do not count in the key of a repeat, which draws nothing', () => {
    const reads = readsOf(
      boardPack({
        root: [
          repeat('leaderboard.rows', '{fixed(item.pp, 0)}', {
            key: 'item.name',
            move: { duration: 300, easing: 'out-cubic' },
          }),
        ],
      }),
    );
    expect(reads.items).toEqual({ 'leaderboard.rows': ['item.pp'] });
  });

  it('are noted under the one list a ?? or a condition in the each chooses from', () => {
    const fallback = readsOf(
      boardPack({
        vars: { shown: "take(leaderboard.rows, 5, 'live')" },
        root: [repeat('var(--shown) ?? leaderboard.rows', '{item.grade}')],
      }),
    );
    expect(fallback.items).toEqual({ 'leaderboard.rows': ['item.grade'] });
    const chosen = readsOf(
      boardPack({
        params: [{ key: 'top', kind: 'boolean', label: 'Top', default: true }],
        root: [repeat('var(--top) ? take(leaderboard.rows, 3) : leaderboard.rows', '{item.mods}')],
      }),
    );
    expect(chosen.items).toEqual({ 'leaderboard.rows': ['item.mods'] });
  });

  it('are noted under the list the bins of the each are cut from', () => {
    const reads = readsOf(
      resultsPack({ root: [repeat('bins(online.topPlays, 4)', '{item.title}')] }),
    );
    expect(reads.items).toEqual({ 'online.topPlays': ['item.title'] });
  });

  it('are none for a pack that repeats no list', () => {
    expect(readsOf(minimalPack())).toEqual({ items: {}, topPlayMods: false, rowMods: false });
    expect(readsOf(boardPack({ root: [repeat('leaderboard.rows', 'row')] })).items).toEqual({});
  });
});

describe('the reads a style keeps', () => {
  it('are those the check of its pack found', () => {
    const json = boardPack({ root: [repeat('leaderboard.rows', '{item.name} {item.mods}')] });
    expect(styleOf(json).reads).toEqual({
      items: { 'leaderboard.rows': ['item.mods', 'item.name'] },
      topPlayMods: false,
      rowMods: false,
    });
  });

  it('are found again without the pack’s files', () => {
    const json = boardPack({
      assets: { frame: { file: 'images/frame.png' } },
      root: [
        { type: 'image', src: 'frame', width: 10, height: 10 },
        repeat('leaderboard.rows', '{item.grade}'),
      ],
    });
    const result = validateStylePack(json, ['style.json', 'images/frame.png']);
    if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('\n'));
    // A copy is a manifest the check has not seen, as the one of an installed pack is.
    const manifest = structuredClone(result.pack.manifest);
    const style = packStyleDefinition(manifest, result.pack.needs, HASH);
    expect(style.reads).toEqual(result.pack.reads);
    expect(style.reads).not.toBe(result.pack.reads);
    expect(style.reads?.items).toEqual({ 'leaderboard.rows': ['item.grade'] });
  });

  it('are those of the check for the manifest the check gave, without another check', () => {
    const json = boardPack({ root: [repeat('leaderboard.rows', '{item.name}')] });
    const result = validateStylePack(json, ['style.json']);
    if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('\n'));
    expect(packReads(result.pack.manifest)).toBe(result.pack.reads);
    expect(packStyleDefinition(result.pack.manifest, result.pack.needs, HASH).reads).toBe(
      result.pack.reads,
    );
  });

  it('are found once for a manifest: a second call does not read the manifest again', () => {
    const json = boardPack({ root: [repeat('leaderboard.rows', '{item.name} {item.mods}')] });
    let looks = 0;
    const manifest = new Proxy(json, {
      get(target, key, receiver) {
        looks++;
        return Reflect.get(target, key, receiver);
      },
    }) as unknown as Parameters<typeof packReads>[0];
    const first = packReads(manifest);
    expect(first.items).toEqual({ 'leaderboard.rows': ['item.mods', 'item.name'] });
    expect(looks).toBeGreaterThan(0);
    looks = 0;
    expect(packReads(manifest)).toBe(first);
    expect(looks).toBe(0);
    expect(packStyleDefinition(manifest, [], HASH).reads).toBe(first);
  });

  it('are kept by every style that is a pack and by no style the renderer draws itself', () => {
    expect(styleOf(minimalPack()).reads).toEqual({ items: {}, topPlayMods: false, rowMods: false });
    expect(BUILTIN_STYLES.get('builtin:score.classic')!.reads).toEqual({
      items: {},
      topPlayMods: false,
      rowMods: false,
    });
    expect(BUILTIN_STYLES.get('builtin:score.skin')!.reads).toBeUndefined();
    expect(BUILTIN_STYLES.get('builtin:playfield.stable')!.reads).toBeUndefined();
  });
});

describe('the values of a leaderboard’s row a style reads', () => {
  /** The style of a board whose rows are the text `text`. */
  const board = (text: string) => styleOf(boardPack({ root: [repeat('leaderboard.rows', text)] }));

  it('lists the nine values of a row', () => {
    expect(BOARD_ROW_FIELDS).toEqual([
      'name',
      'avatar',
      'grade',
      'mods',
      'accuracy',
      'combo',
      'misses',
      'pp',
      'score',
    ]);
  });

  it('has the score read by its total, whatever the order', () => {
    const { reads } = board('{fixed(item.score.total, 0)}');
    expect(boardRowFieldsRead(reads!, 'pp')).toEqual(['score']);
    expect(boardRowFieldsRead(reads!, 'score')).toEqual(['score']);
  });

  it('has the pp read by the value of the order when the board is ranked by pp', () => {
    const { reads } = board('{fixed(item.score, 0)}');
    expect(boardRowFieldsRead(reads!, 'pp')).toContain('pp');
  });

  it('does not have the score read by the value of the order when the board is ranked by pp', () => {
    const { reads } = board('{fixed(item.score, 0)}');
    expect(boardRowFieldsRead(reads!, 'pp')).not.toContain('score');
    expect(boardRowFieldsRead(reads!, 'pp')).toEqual(['pp']);
  });

  it('has the score read by the value of the order when the board is ranked by score', () => {
    const { reads } = board('{fixed(item.score, 0)}');
    expect(boardRowFieldsRead(reads!, 'score')).toEqual(['score']);
  });

  it('has the grade read by its colour alone', () => {
    const style = styleOf(
      boardPack({
        root: [
          repeat('leaderboard.rows', {
            type: 'rect',
            width: 4,
            height: 4,
            fill: 'item.grade.colour',
          }),
        ],
      }),
    );
    expect(style.reads!.items).toEqual({ 'leaderboard.rows': ['item.grade.colour'] });
    expect(boardRowFieldsRead(style.reads!, 'pp')).toEqual(['grade']);
  });

  it('has every value read by its name', () => {
    const { reads } = board(
      '{item.name}{item.mods}{item.grade}{item.accuracy.text}{fixed(item.combo.max, 0)}' +
        '{fixed(item.count.miss, 0)}{fixed(item.pp, 0)}{fixed(item.score.total, 0)}',
    );
    expect(boardRowFieldsRead(reads!, 'pp')).toEqual(
      BOARD_ROW_FIELDS.filter((field) => field !== 'avatar'),
    );
    const picture = styleOf(
      boardPack({
        root: [
          repeat('leaderboard.rows', { type: 'image', src: 'item.avatar', width: 8, height: 8 }),
        ],
      }),
    );
    expect(boardRowFieldsRead(picture.reads!, 'pp')).toEqual(['avatar']);
  });

  it('does not take the place, the live mark or the accuracy as a number of another value', () => {
    const { reads } = board("{item.rank.text}{item.live ? 'x' : ''}{fixed(item.rank, 0)}");
    expect(reads!.items['leaderboard.rows']).toEqual(['item.live', 'item.rank', 'item.rank.text']);
    expect(boardRowFieldsRead(reads!, 'pp')).toEqual([]);
    expect(boardRowFieldsRead(board('{fixed(item.accuracy, 2)}').reads!, 'pp')).toEqual([
      'accuracy',
    ]);
  });

  it('adds what the window of a following board reads to what the rows read', () => {
    const style = styleOf({
      ...followPack(),
      root: [
        repeat('follow.rows', '{item.name}', { visible: 'follow.height > 0' }),
        repeat('leaderboard.rows', '{item.mods}'),
      ],
    });
    expect(boardRowFieldsRead(style.reads!, 'pp')).toEqual(['name', 'mods']);
  });

  it('reads nothing of a row in a pack that draws no rows', () => {
    expect(boardRowFieldsRead({ items: {}, topPlayMods: false, rowMods: false }, 'pp')).toEqual([]);
    const card = resultsPack({ root: [repeat('online.topPlays', '{item.grade}{item.title}')] });
    expect(topPlayFieldsRead(readsOf(card))).toEqual(['title', 'grade']);
    expect(boardRowFieldsRead(readsOf(card), 'pp')).toEqual([]);
  });
});

describe('the values of a best score a style reads', () => {
  /** The style of a results card whose rows of best scores are the text `text`. */
  const card = (text: string) => styleOf(resultsPack({ root: [repeat('online.topPlays', text)] }));

  it('lists the nine values of a best score', () => {
    expect(TOP_PLAY_FIELDS).toEqual([
      'title',
      'version',
      'cover',
      'grade',
      'mods',
      'accuracy',
      'combo',
      'pp',
      'date',
    ]);
  });

  it('has the mods read by a pack that reads the list of mods anywhere', () => {
    const style = styleOf(
      resultsPack({
        root: [{ type: 'text', text: '{fixed(length(online.topPlays.mods), 0)}', ...TEXT }],
      }),
    );
    expect(style.reads).toEqual({ items: {}, topPlayMods: true, rowMods: false });
    expect(topPlayFieldsRead(style.reads!)).toEqual(['mods']);
  });

  it('has the mods read by where a row’s mods start or end', () => {
    expect(topPlayFieldsRead(card('{fixed(item.modStart, 0)}').reads!)).toEqual(['mods']);
    expect(topPlayFieldsRead(card('{fixed(item.modEnd, 0)}').reads!)).toEqual(['mods']);
    expect(topPlayFieldsRead(readsOf(modsCard()))).toEqual(['mods']);
  });

  it('has the difficulty read by a pack of another author that writes the version', () => {
    const style = card('{item.version}');
    expect(style.pack).toBeDefined();
    expect(topPlayFieldsRead(style.reads!)).toEqual(['version']);
  });

  it('has the accuracy read by a pack of another author that writes it as text', () => {
    const style = card('{item.accuracy.text}');
    expect(style.pack).toBeDefined();
    expect(topPlayFieldsRead(style.reads!)).toEqual(['accuracy']);
  });

  it('has every value read by its name', () => {
    const style = styleOf(
      resultsPack({
        root: [
          repeat('online.topPlays', {
            type: 'group',
            children: [
              {
                type: 'text',
                text:
                  '{item.title}{item.version}{item.grade}{item.accuracy.text}' +
                  '{fixed(item.combo.max, 0)}{fixed(item.pp, 0)}{item.ago}{fixed(item.modEnd, 0)}',
                ...TEXT,
              },
              { type: 'image', src: 'item.cover', width: 8, height: 8 },
            ],
          }),
        ],
      }),
    );
    expect(topPlayFieldsRead(style.reads!)).toEqual([...TOP_PLAY_FIELDS]);
  });

  it('does not take the place of a row or its live mark as a value', () => {
    const { reads } = card("{fixed(item.rank, 0)}{fixed(item.at, 0)}{item.live ? 'x' : ''}");
    expect(reads!.items['online.topPlays']).toEqual(['item.at', 'item.live', 'item.rank']);
    expect(topPlayFieldsRead(reads!)).toEqual([]);
  });

  it('reads nothing of a best score in a pack that draws a leaderboard', () => {
    const style = styleOf(
      boardPack({ root: [repeat('leaderboard.rows', '{item.name}{item.grade}{item.mods}')] }),
    );
    expect(boardRowFieldsRead(style.reads!, 'pp')).toEqual(['name', 'grade', 'mods']);
    expect(topPlayFieldsRead(style.reads!)).toEqual([]);
  });
});
