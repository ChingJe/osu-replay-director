/**
 * The icons of mods in what a style pack reads while a play is shown: the play's mods, and the
 * rows of a leaderboard with where each row's mods are in the list of all of them.
 */
import { describe, expect, it } from 'vitest';
import { modIconRef } from '@ord/core';
import type {
  HitWindows,
  Item,
  LeaderboardRow,
  ModIconLookup,
  Value,
  WidgetFrame,
  WidgetSources,
} from '@ord/core';
import { leaderboardRowItems, leaderboardRowMods } from '../src/render/pack/leaderboard-items.ts';
import { modItems } from '../src/render/pack/mod-items.ts';
import { readPackValues } from '../src/render/pack/pack-values.ts';
import type { HudState } from '../src/render/types.ts';

/** A skin with icons for `HD` (wide) and `HR` (square). */
const SKIN: ModIconLookup = (acronym) =>
  acronym === 'HD'
    ? { image: modIconRef('skin:a', 'HD'), aspect: 1.3 }
    : acronym === 'HR'
      ? { image: modIconRef('skin:a', 'HR'), aspect: 1 }
      : null;

function row(name: string, mods: string[], more: Partial<LeaderboardRow> = {}): LeaderboardRow {
  return {
    rank: 1,
    username: name,
    userId: null,
    pp: 100,
    score: 100,
    total: 100,
    accuracy: 0.98,
    maxCombo: 100,
    misses: 0,
    mods,
    grade: 'S',
    live: false,
    ...more,
  };
}

const ROWS = [
  row('A', ['HD', 'DT']),
  row('B', []),
  row('C', ['CL', 'HR', 'HD']),
  row('D', ['DT'], { live: true }),
];

const acronyms = (list: readonly Item[]): unknown[] => list.map((mod) => mod.acronym);

describe('the mods of a leaderboard’s rows', () => {
  it('are one list, each row saying where its mods are in it', () => {
    const items = leaderboardRowItems(ROWS, null, 'lazer', undefined, null, SKIN);
    const mods = leaderboardRowMods(ROWS, SKIN);
    // Classic is left out, as it is from a row's `mods` text.
    expect(acronyms(mods)).toEqual(['HD', 'DT', 'HD', 'HR', 'DT']);
    expect(items.map((item) => [item.modStart, item.modEnd])).toEqual([
      [0, 2],
      [2, 2],
      [2, 4],
      [4, 5],
    ]);
    for (const item of items) {
      const own = acronyms(mods.slice(item.modStart as number, item.modEnd as number)).join('');
      expect(own).toBe(item.mods);
    }
  });

  it('carry the skin’s icons for the mods it has them for, and none for the rest', () => {
    const mods = leaderboardRowMods(ROWS, SKIN);
    expect(mods.map((mod) => mod['icon.aspect'] ?? null)).toEqual([1.3, null, 1.3, 1, null]);
    expect(mods[0]!.icon).toEqual({ kind: 'image', source: 'modIcon', id: 'HD|skin:a' });
    expect('icon' in mods[1]!).toBe(false);
  });

  it('say which rows are drawn with icons: those with a mod the skin has an icon for', () => {
    const items = leaderboardRowItems(ROWS, null, 'lazer', undefined, null, SKIN);
    expect(items.map((item) => item.hasModIcons)).toEqual([true, false, true, false]);
    const plain = leaderboardRowItems(ROWS, null, 'lazer');
    expect(plain.map((item) => item.hasModIcons)).toEqual([false, false, false, false]);
    expect(acronyms(leaderboardRowMods(ROWS, null))).toEqual(['HD', 'DT', 'HD', 'HR', 'DT']);
    expect(leaderboardRowMods(ROWS, null).every((mod) => !('icon' in mod))).toBe(true);
  });

  it('say how fast a row was played only when that is a rate of its own', () => {
    const rows = [row('A', ['DT'], { rateMods: ['DT'], rate: 1.15 }), row('B', ['DT'])];
    const items = leaderboardRowItems(rows, null, 'lazer');
    expect(items.map((item) => item.speed)).toEqual([1.15, null]);
  });

  it('follow a row whose mods were changed: the list holds the mods it shows', () => {
    // A row whose Mods the clip changed to HR comes with `mods: ['HR']`.
    const edited = [row('A', ['HR']), row('B', ['HD', 'DT'])];
    const mods = leaderboardRowMods(edited, SKIN);
    expect(acronyms(mods)).toEqual(['HR', 'HD', 'DT']);
    expect(mods[0]!.icon).toEqual({ kind: 'image', source: 'modIcon', id: 'HR|skin:a' });
    const items = leaderboardRowItems(edited, null, 'stable', undefined, null, SKIN);
    expect(items.map((item) => [item.mods, item.modStart, item.modEnd])).toEqual([
      ['HR', 0, 1],
      ['HDDT', 1, 3],
    ]);
  });

  it('keep every row’s own mods in range even when there are more than the list holds', () => {
    const many = Array.from({ length: 101 }, (_, at) =>
      row(
        `P${at}`,
        Array.from({ length: 40 }, () => 'HD'),
      ),
    );
    const mods = leaderboardRowMods(many, null);
    const items = leaderboardRowItems(many, null, 'lazer');
    expect(mods.length).toBe(3232);
    for (const item of items) {
      expect(item.modStart as number).toBeLessThanOrEqual(mods.length);
      expect(item.modEnd as number).toBeLessThanOrEqual(mods.length);
      expect((item.modEnd as number) - (item.modStart as number)).toBeLessThanOrEqual(32);
    }
  });
});

describe('the mods of the play', () => {
  const sources = {
    client: 'lazer',
    mods: [{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'CL' }],
  } as unknown as WidgetSources;

  it('carry icons the way the rows’ do', () => {
    const items = modItems(sources, SKIN) as readonly Item[];
    expect(acronyms(items)).toEqual(['HD', 'DT', 'CL']);
    expect(items.map((mod) => mod['icon.aspect'] ?? null)).toEqual([1.3, null, null]);
    expect((modItems(sources) as readonly Item[]).every((mod) => !('icon' in mod))).toBe(true);
    expect(modItems(null, SKIN)).toBeNull();
  });
});

describe('the values a style reads of a frame', () => {
  const WINDOWS: HitWindows = { hit300: 40, hit100: 80, hit50: 120, missAfter: 130 };
  const widgets = {
    board: () => ({ rows: ROWS, liveRank: 4 }),
  } as unknown as WidgetFrame;
  const state = {
    client: 'lazer',
    widgets,
    widgetSources: { clientMods: [], mods: [{ acronym: 'HD' }], client: 'lazer' },
  } as unknown as HudState;

  function read(icons: ModIconLookup | null): Map<string, Value> {
    const into = new Map<string, Value>();
    readPackValues(
      into,
      ['leaderboard.rows', 'leaderboard.rowMods', 'play.modList'],
      state,
      WINDOWS,
      0,
      null,
      null,
      false,
      undefined,
      undefined,
      icons,
    );
    return into;
  }

  it('has `leaderboard.rowMods` beside `leaderboard.rows`, from the same rows', () => {
    const values = read(SKIN);
    const rows = values.get('leaderboard.rows') as readonly Item[];
    const mods = values.get('leaderboard.rowMods') as readonly Item[];
    expect(rows.length).toBe(4);
    expect(acronyms(mods)).toEqual(['HD', 'DT', 'HD', 'HR', 'DT']);
    expect(rows[2]!.modStart).toBe(2);
    expect(rows[2]!.modEnd).toBe(4);
    expect((values.get('play.modList') as readonly Item[])[0]!['icon.aspect']).toBe(1.3);
  });

  it('says in `play.hasModIcons` whether any of the play’s mods is an icon', () => {
    const asked = (icons: ModIconLookup | null, mods: string[]): Value => {
      const into = new Map<string, Value>();
      const sources = { client: 'lazer', mods: mods.map((acronym) => ({ acronym })) };
      readPackValues(
        into,
        ['play.hasModIcons'],
        { client: 'lazer', widgetSources: sources } as unknown as HudState,
        WINDOWS,
        0,
        null,
        null,
        false,
        undefined,
        undefined,
        icons,
      );
      return into.get('play.hasModIcons') ?? null;
    };
    expect(asked(SKIN, ['HD', 'DT'])).toBe(true);
    expect(asked(SKIN, ['DT', 'FL'])).toBe(false);
    expect(asked(SKIN, [])).toBe(false);
    expect(asked(null, ['HD'])).toBe(false);
  });

  it('has no icon anywhere without a skin', () => {
    const values = read(null);
    for (const name of ['leaderboard.rowMods', 'play.modList']) {
      for (const mod of values.get(name) as readonly Item[]) {
        expect('icon' in mod, `${name} ${String(mod.acronym)}`).toBe(false);
      }
    }
  });
});

describe('a mod set to a rate of its own', () => {
  /** A skin with the icons of HD and DT. */
  const BOTH: ModIconLookup = (acronym) =>
    acronym === 'HD' || acronym === 'DT'
      ? { image: modIconRef('skin:a', acronym), aspect: 1.3 }
      : null;

  it('has no icon in the list of the play’s mods, which writes only its acronym', () => {
    const sources = {
      client: 'lazer',
      mods: [{ acronym: 'HD' }, { acronym: 'DT', settings: { speed_change: 1.3 } }],
    } as unknown as WidgetSources;
    const items = modItems(sources, BOTH) as readonly Item[];
    expect(acronyms(items)).toEqual(['HD', 'DT']);
    expect(items.map((mod) => 'icon' in mod)).toEqual([true, false]);
    // At the default rate it is the plain mod, with its icon.
    const plain = {
      client: 'lazer',
      mods: [{ acronym: 'DT', settings: { speed_change: 1.5 } }],
    } as unknown as WidgetSources;
    expect((modItems(plain, BOTH) as readonly Item[]).map((mod) => 'icon' in mod)).toEqual([true]);
  });

  it('has no icon in a row’s mods, and the row has none to draw when it has no other', () => {
    const rows = [
      { ...row('A', ['HD', 'DT']), rateMods: ['DT'] },
      { ...row('B', ['DT']), rateMods: ['DT'] },
      row('C', ['DT']),
    ];
    const mods = leaderboardRowMods(rows, BOTH);
    expect(acronyms(mods)).toEqual(['HD', 'DT', 'DT', 'DT']);
    expect(mods.map((mod) => 'icon' in mod)).toEqual([true, false, false, true]);
    const items = leaderboardRowItems(rows, null, 'lazer', undefined, null, BOTH);
    expect(items.map((item) => item.hasModIcons)).toEqual([true, false, true]);
  });

  it('keeps it where the speed is written beside the mods', () => {
    const sources = {
      client: 'lazer',
      mods: [{ acronym: 'DT', settings: { speed_change: 1.3 } }],
    } as unknown as WidgetSources;
    const listed = modItems(sources, BOTH, true) as readonly Item[];
    expect(listed.map((mod) => 'icon' in mod)).toEqual([true]);
    // A row whose speed is not known has no speed to write beside its icon.
    const rows = [
      { ...row('A', ['DT']), rateMods: ['DT'], rate: 1.3 },
      { ...row('B', ['DT']), rateMods: ['DT'] },
    ];
    expect(leaderboardRowMods(rows, BOTH, true).map((mod) => 'icon' in mod)).toEqual([true, false]);
    const items = leaderboardRowItems(rows, null, 'lazer', undefined, null, BOTH, true);
    expect(items.map((item) => item.hasModIcons)).toEqual([true, false]);
  });
});
