/**
 * Which values of a row of scores each of the application's own styles reads: the leaderboards
 * (ranked by pp, the order a new one has) and the best scores of the results cards. A value a
 * style does not read is one a clip drawn in it cannot type in, so a change to a built-in pack
 * that moves these lists changes what the inspector offers.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  BOARD_ROW_FIELDS,
  boardRowFieldsRead,
  topPlayFieldsRead,
} from '../src/style-packs/row-reads.ts';
import type { BoardRowField } from '../src/style-packs/row-reads.ts';

const readsOf = (id: string) => BUILTIN_STYLES.get(id)!.reads!;
const board = (name: string, order: 'pp' | 'score' = 'pp') =>
  boardRowFieldsRead(readsOf(`builtin:leaderboard.${name}`), order);
const without = (...fields: BoardRowField[]) =>
  BOARD_ROW_FIELDS.filter((field) => !fields.includes(field));

describe('the values of a row the built-in leaderboards read, ranked by pp', () => {
  it('Classic: the name, the mods and the pp', () => {
    expect(board('classic')).toEqual(['name', 'mods', 'pp']);
  });

  it('Compact rows: the name, the mods and the pp', () => {
    expect(board('compact')).toEqual(['name', 'mods', 'pp']);
  });

  it('Avatar + grade: all but the misses and the score', () => {
    expect(board('avatar')).toEqual(['name', 'avatar', 'grade', 'mods', 'accuracy', 'combo', 'pp']);
  });

  it('Showcase cards: the name, the grade, the mods, the accuracy and the pp', () => {
    expect(board('card')).toEqual(['name', 'grade', 'mods', 'accuracy', 'pp']);
  });

  it('Arc: all nine', () => {
    expect(board('arc')).toEqual([...BOARD_ROW_FIELDS]);
  });

  it('Block: all nine', () => {
    expect(board('block')).toEqual([...BOARD_ROW_FIELDS]);
  });

  it('Hairline: all but the picture and the grade', () => {
    expect(board('hairline')).toEqual(without('avatar', 'grade'));
  });

  it('Arcade: all but the picture', () => {
    expect(board('arcade')).toEqual(without('avatar'));
  });

  it('read the score too once ranked by score, and the same values besides', () => {
    const names = ['classic', 'compact', 'avatar', 'card', 'arc', 'block', 'hairline', 'arcade'];
    for (const name of names) {
      const ranked = board(name, 'pp');
      expect(board(name, 'score'), name).toEqual(
        BOARD_ROW_FIELDS.filter((field) => field === 'score' || ranked.includes(field)),
      );
    }
  });
});

describe('the values of a best score the built-in results cards read', () => {
  it.each(['arc', 'block', 'hairline', 'arcade'])(
    '%s: the beatmap, the cover, the grade, the mods, the pp and the date',
    (look) => {
      expect(topPlayFieldsRead(readsOf(`builtin:results.${look}`))).toEqual([
        'title',
        'cover',
        'grade',
        'mods',
        'pp',
        'date',
      ]);
    },
  );
});

describe('the names every built-in pack reads in the items of its lists', () => {
  // When this changes, look at the lists above: a leaderboard or a results card that reads
  // another value of a row lets a clip type that value in.
  it('are the ones recorded', () => {
    const lines = BUILTIN_PACKS.flatMap(({ manifest }) => {
      const { items, topPlayMods } = readsOf(manifest.id);
      const lists = Object.entries(items).map(([list, names]) => `  ${list}: ${names.join(' ')}`);
      return [`${manifest.id}${topPlayMods ? ' (reads online.topPlays.mods)' : ''}`, ...lists];
    });
    expect(lines.filter((line) => !line.startsWith(' '))).toHaveLength(BUILTIN_PACKS.length);
    expect(lines.join('\n')).toMatchSnapshot();
  });
});
