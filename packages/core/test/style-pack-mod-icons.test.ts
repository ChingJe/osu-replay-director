/**
 * What a style pack may read of the icons of mods: `item.icon` and `item.icon.aspect` in the
 * lists of mods, the list `leaderboard.rowMods` and where a row's mods start and end. They need
 * format version 3, and reading them counts as showing the Mods column of a row.
 */
import { describe, expect, it } from 'vitest';
import { LIST_FIELDS } from '../src/style-packs/catalogue-lists.ts';
import { VALUES } from '../src/style-packs/catalogue-values.ts';
import { boardRowFieldsRead } from '../src/style-packs/row-reads.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StyleReads } from '../src/styles/registry.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** A leaderboard pack of `version` whose rows repeat `item`; `extra` is more of the manifest. */
function boardPack(version: number, root: Json[]): Json {
  return {
    ...minimalPack(),
    formatVersion: version,
    id: 'test:leaderboard.icons',
    type: 'leaderboard',
    name: 'Icons',
    box: { width: 300, height: 200, resize: 'scale' },
    root,
  };
}

/** A card pack of `version` that repeats `each` and draws `item` for each of its items. */
function cardPack(version: number, each: string, item: Json): Json {
  return {
    ...minimalPack(),
    formatVersion: version,
    id: 'test:results.icons',
    type: 'results',
    name: 'Icons',
    box: { width: 1920, height: 1080, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene: { natural: 4200 },
    root: [{ type: 'repeat', each, max: 8, item }],
  };
}

function problems(pack: Json): string[] {
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

function readsOf(pack: Json): StyleReads {
  const result = validateStylePack(pack, ['style.json']);
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.reads;
}

const ICON_ITEM = { type: 'image', src: 'item.icon', width: 20, height: 16 };
const ASPECT_ITEM = { type: 'text', text: '{fixed(item.icon.aspect ?? 0, 1)}', size: 10 };

describe('the icons in the lists of mods', () => {
  it('are fields of the four lists of mods, from format version 3', () => {
    for (const list of [
      'play.modList',
      'play.modBadges',
      'online.topPlays.mods',
      'leaderboard.rowMods',
    ]) {
      expect(LIST_FIELDS[list], list).toMatchObject({
        acronym: 'text',
        icon: 'image',
        'icon.aspect': 'number',
      });
    }
  });

  it('are read by a pack of version 3 and refused, with the version, in version 2', () => {
    expect(problems(cardPack(3, 'play.modList', ICON_ITEM))).toEqual([]);
    expect(problems(cardPack(3, 'play.modList', ASPECT_ITEM))).toEqual([]);
    const refused = problems(cardPack(2, 'play.modBadges', ICON_ITEM));
    expect(refused.join('\n')).toContain('item.icon');
    expect(refused.join('\n')).toContain('needs formatVersion 3 or later (this pack says 2)');
    expect(problems(cardPack(1, 'online.topPlays.mods', ASPECT_ITEM)).join('\n')).toContain(
      'item.icon.aspect',
    );
    expect(problems(cardPack(3, 'online.topPlays.mods', ICON_ITEM))).toEqual([]);
  });

  it('are read from the items of the mods of every row of a leaderboard', () => {
    const rows = {
      type: 'repeat',
      each: 'leaderboard.rows',
      max: 8,
      item: {
        type: 'repeat',
        each: 'slice(leaderboard.rowMods, item.modStart, item.modEnd)',
        max: 6,
        item: ICON_ITEM,
      },
    };
    expect(problems(boardPack(3, [rows]))).toEqual([]);
    const refused = problems(boardPack(2, [rows])).join('\n');
    expect(refused).toContain('leaderboard.rowMods');
    expect(refused).toContain('needs formatVersion 3 or later (this pack says 2)');
  });

  it('are read in the rows of a leaderboard through where a row’s mods start and end', () => {
    const rows = (text: string): Json => ({
      type: 'repeat',
      each: 'leaderboard.rows',
      max: 8,
      item: { type: 'text', text, size: 10 },
    });
    // The row's place in the list is read from version 3 on, as the list is.
    expect(problems(boardPack(3, [rows('{fixed(item.modStart, 0)}')]))).toEqual([]);
    expect(problems(boardPack(2, [rows('{fixed(item.modEnd, 0)}')])).join('\n')).toContain(
      'needs formatVersion 3 or later',
    );
  });
});

describe('whether the mods of the play have an icon', () => {
  const says = (version: number, type: string, text: string): string[] =>
    problems({
      ...cardPack(version, 'play.modList', { type: 'text', text, size: 10 }),
      type,
      id: `test:${type}.icons`,
    });

  it('is read as play.hasModIcons by a card of version 3 and refused in version 2', () => {
    const text = "{play.hasModIcons ? 'icons' : 'badges'}";
    expect(says(3, 'results', text)).toEqual([]);
    const refused = says(2, 'results', text).join('\n');
    expect(refused).toContain('play.hasModIcons');
    expect(refused).toContain('needs formatVersion 3 or later (this pack says 2)');
    expect(says(2, 'playerCard', text).join('\n')).toContain('play.hasModIcons');
  });

  it('is read as item.hasModIcons of a best score by version 3 and refused in version 2', () => {
    const row = { type: 'text', text: "{item.hasModIcons ? 'icons' : 'badges'}", size: 10 };
    expect(problems(cardPack(3, 'online.topPlays', row))).toEqual([]);
    const refused = problems(cardPack(2, 'online.topPlays', row)).join('\n');
    expect(refused).toContain('item.hasModIcons');
    expect(refused).toContain('needs formatVersion 3 or later (this pack says 2)');
  });

  it('is told in the catalogue as a value that needs version 3', () => {
    expect(VALUES['play.hasModIcons']!.since).toBe(3);
    expect(VALUES['leaderboard.rowMods']!.since).toBe(3);
  });
});

describe('the Mods column of a leaderboard’s rows', () => {
  const rowsPack = (text: string): Json =>
    boardPack(3, [
      {
        type: 'repeat',
        each: 'leaderboard.rows',
        max: 8,
        item: { type: 'text', text, size: 10 },
      },
    ]);

  it('counts as shown by a pack that reads where a row’s mods start or end', () => {
    expect(boardRowFieldsRead(readsOf(rowsPack('{fixed(item.modStart, 0)}')), 'pp')).toEqual([
      'mods',
    ]);
    expect(boardRowFieldsRead(readsOf(rowsPack('{fixed(item.modEnd, 0)}')), 'pp')).toEqual([
      'mods',
    ]);
  });

  it('counts as shown by a pack that reads the list of the rows’ mods anywhere', () => {
    const pack = boardPack(3, [
      { type: 'text', text: '{fixed(length(leaderboard.rowMods), 0)}', size: 10 },
    ]);
    const reads = readsOf(pack);
    expect(reads.rowMods).toBe(true);
    expect(boardRowFieldsRead(reads, 'pp')).toEqual(['mods']);
  });

  it('is not shown by a pack that reads none of them', () => {
    const reads = readsOf(rowsPack('{item.name}'));
    expect(reads.rowMods).toBe(false);
    expect(boardRowFieldsRead(reads, 'pp')).toEqual(['name']);
  });

  it('is not a value a pack of another element can read', () => {
    expect(VALUES['leaderboard.rowMods']).toMatchObject({ type: 'list', scope: 'leaderboard' });
    const pack = { ...minimalPack(), formatVersion: 3 } as Json;
    pack.root = [{ type: 'text', text: '{fixed(length(leaderboard.rowMods), 0)}', size: 10 }];
    expect(problems(pack).join('\n')).toContain('leaderboard.rowMods');
  });
});

describe('a pack of an earlier format that has parameters named like the clip’s new field', () => {
  const NAMES = ['modIcons', 'skinId', 'skin', 'icon'];

  it('loads as it is written, in versions 1 and 2, and reads no icon', () => {
    for (const version of [1, 2]) {
      const pack = {
        ...minimalPack(),
        formatVersion: version,
        params: NAMES.map((key) => ({
          key,
          kind: 'number',
          label: key,
          default: 3,
          min: 0,
          max: 9,
          step: 1,
        })),
        root: [
          { type: 'text', text: 'x', x: 0, y: 40, size: 'var(--modIcons)' },
          {
            type: 'rect',
            x: 0,
            y: 0,
            width: 'var(--skinId)',
            height: 'var(--skin)',
            fill: '#ffffff',
          },
        ],
      };
      expect(problems(pack), `version ${version}`).toEqual([]);
      expect(readsOf(pack).items ?? {}, `version ${version}`).toEqual({});
    }
  });
});
