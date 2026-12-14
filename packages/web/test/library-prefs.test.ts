import { describe, expect, it } from 'vitest';
import { EMPTY_FILTER } from '../src/library/filter.ts';
import { DEFAULT_LIBRARY_PREFS, parseLibraryPrefs } from '../src/prefs/library-prefs.ts';
import { normalizeAutoMods } from '../src/library/auto-mods.ts';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import { changedHalves, joinPrefs } from '../src/prefs/prefs-split.ts';
import { DEFAULT_APPEARANCE, parseAppearance } from '../src/prefs/appearance-prefs.ts';

const MD5 = '0123456789abcdef'.repeat(2);

describe('prefs saved before the library, appearance and Auto mods existed', () => {
  it('load with the defaults for the new parts and keep the old ones', () => {
    const old = {
      skinId: 'builtin:neon',
      auto: { cursor: { style: 'lazer' }, naturalPreset: 'loose' },
      showHit300: true,
      volume: { master: 10, music: 20, effects: 30 },
    };
    const prefs = parsePrefs(old);
    expect(prefs.skinId).toBe('builtin:neon');
    expect(prefs.auto.cursor.style).toBe('lazer');
    expect(prefs.auto.mods).toEqual([]);
    expect(prefs.volume).toEqual({ master: 10, music: 20, effects: 30, listen: 80 });
    expect(prefs.library).toEqual(DEFAULT_LIBRARY_PREFS);
    expect(prefs.appearance).toEqual(DEFAULT_APPEARANCE);
  });

  it('start on the beatmaps tab, by title and newest replays first, theme C in banners', () => {
    expect(DEFAULT_PREFS.library).toEqual({
      tab: 'beatmaps',
      filter: EMPTY_FILTER,
      beatmapSort: { key: 'title', direction: 'asc' },
      replaySort: { key: 'date', direction: 'desc' },
      selection: null,
      confirmDelete: true,
      importBeatmapVideos: false,
      askBeatmapVideos: true,
    });
    expect(DEFAULT_PREFS.appearance).toMatchObject({
      theme: 'c',
      listStyle: 'banners',
      detailSide: 'left',
      arc: true,
    });
  });
});

describe('library prefs', () => {
  it('keep valid fields, drop the free text, and default the rest', () => {
    const parsed = parseLibraryPrefs({
      tab: 'replays',
      filter: {
        text: 'remembered text is not kept',
        ranges: {
          stars: { min: { value: 5.5, inclusive: true }, max: { value: 7, inclusive: false } },
          ar: { min: { value: 'x', inclusive: true }, max: { value: 9 } },
          bogus: { min: { value: 1, inclusive: true } },
        },
        difficultyName: '  insane ',
        sources: ['lazer', 'builtin', 'stable', 'lazer'],
        client: 'lazer',
        date: 'd30',
        onlyWithReplays: true,
        mods: ['HD', 'XX', 'NM'],
        player: '  someone ',
      },
      beatmapSort: { key: 'stars', direction: 'desc' },
      replaySort: { key: 'pp', direction: 'sideways' },
      selection: { setId: 'stable:12', md5: MD5 },
      confirmDelete: false,
      importBeatmapVideos: true,
      askBeatmapVideos: false,
    });
    expect(parsed).toEqual({
      tab: 'replays',
      filter: {
        ...EMPTY_FILTER,
        ranges: {
          ...EMPTY_FILTER.ranges,
          stars: { min: { value: 5.5, inclusive: true }, max: { value: 7, inclusive: false } },
        },
        difficultyName: 'insane',
        sources: ['stable', 'lazer'],
        client: 'lazer',
        date: 'd30',
        onlyWithReplays: true,
        mods: ['NM', 'HD'],
        player: 'someone',
      },
      beatmapSort: { key: 'stars', direction: 'desc' },
      replaySort: { key: 'date', direction: 'desc' },
      selection: { setId: 'stable:12', md5: MD5 },
      confirmDelete: false,
      importBeatmapVideos: true,
      askBeatmapVideos: false,
    });
    expect(parseLibraryPrefs({ confirmDelete: 'no' }).confirmDelete).toBe(true);
    const odd = parseLibraryPrefs({ importBeatmapVideos: 1, askBeatmapVideos: 'no' });
    expect(odd.importBeatmapVideos).toBe(false);
    expect(odd.askBeatmapVideos).toBe(true);
  });

  it('fall back entirely for anything that is not an object', () => {
    for (const value of [undefined, null, 3, 'replays', [], [{ tab: 'replays' }]]) {
      expect(parseLibraryPrefs(value)).toEqual(DEFAULT_LIBRARY_PREFS);
    }
  });

  it('drop selections and names that are not valid', () => {
    for (const selection of [
      { setId: 'nope', md5: MD5 },
      { setId: 'stable:1', md5: MD5.toUpperCase() },
      { setId: 'stable:1' },
      'stable:1',
    ]) {
      expect(parseLibraryPrefs({ selection }).selection).toBeNull();
    }
    const filter = parseLibraryPrefs({
      filter: { difficultyName: 'x'.repeat(201), player: '   ', client: 'osu', date: 'd1' },
    }).filter;
    expect(filter).toEqual(EMPTY_FILTER);
  });
});

describe('appearance prefs', () => {
  it('keep valid choices and clamp the backdrop per theme', () => {
    expect(
      parseAppearance({
        theme: 'a',
        listStyle: 'banners',
        detailSide: 'left',
        arc: false,
        backdrop: { a: { blur: 70.4, dim: -5 }, b: { blur: 12.6 }, c: 'dark' },
      }),
    ).toEqual({
      theme: 'a',
      mode: 'dark',
      listStyle: 'banners',
      detailSide: 'left',
      arc: false,
      backdrop: {
        a: { blur: 60, dim: 0 },
        b: { blur: 13, dim: 45 },
        c: { blur: 28, dim: 62 },
      },
    });
  });

  it('keep the light and system modes, and read a file without one as dark', () => {
    expect(parseAppearance({ mode: 'light' }).mode).toBe('light');
    expect(parseAppearance({ mode: 'system' }).mode).toBe('system');
    expect(parseAppearance({ theme: 'b' }).mode).toBe('dark');
    expect(parsePrefs({ appearance: { theme: 'a', listStyle: 'rows' } }).appearance.mode).toBe(
      'dark',
    );
  });

  it('store the mode with the portable half, and only once it is changed', () => {
    expect(changedHalves(DEFAULT_PREFS).portable).not.toHaveProperty('appearance');
    const light = {
      ...DEFAULT_PREFS,
      appearance: { ...DEFAULT_PREFS.appearance, mode: 'light' as const },
    };
    const { portable, machine } = changedHalves(light);
    expect(portable).toEqual({ appearance: { mode: 'light' } });
    expect(machine).not.toHaveProperty('appearance');
    expect(parsePrefs(joinPrefs(portable, machine)).appearance.mode).toBe('light');
  });

  it('keep a saved choice that differs from the defaults', () => {
    expect(
      parseAppearance({ theme: 'b', listStyle: 'rows', detailSide: 'right', arc: true }),
    ).toEqual({ ...DEFAULT_APPEARANCE, theme: 'b', listStyle: 'rows', detailSide: 'right' });
  });

  it('default unknown or malformed values', () => {
    expect(
      parseAppearance({
        theme: 'base',
        mode: 'dim',
        listStyle: 'list',
        detailSide: 'top',
        arc: 'yes',
      }),
    ).toEqual(DEFAULT_APPEARANCE);
    for (const value of [undefined, null, 'c', 1, []]) {
      expect(parseAppearance(value)).toEqual(DEFAULT_APPEARANCE);
    }
  });
});

describe("Auto's mods", () => {
  it('keep only the offered mods, once each, in canonical order', () => {
    expect(
      normalizeAutoMods([
        { acronym: 'HD' },
        { acronym: 'SD' },
        { acronym: 'hr' },
        { acronym: 'FL' },
        { acronym: 'HD' },
        { acronym: 'NF' },
        'DT',
        null,
      ]),
    ).toEqual([{ acronym: 'NF' }, { acronym: 'HD' }, { acronym: 'FL' }]);
  });

  it('keep the first of conflicting mods', () => {
    expect(normalizeAutoMods([{ acronym: 'HR' }, { acronym: 'EZ' }])).toEqual([{ acronym: 'HR' }]);
    expect(
      normalizeAutoMods([
        { acronym: 'NC' },
        { acronym: 'DT' },
        { acronym: 'HT' },
        { acronym: 'EZ' },
      ]),
    ).toEqual([{ acronym: 'EZ' }, { acronym: 'NC' }]);
  });

  it("keep a speed mod's custom speed within its range, and only that setting", () => {
    expect(
      normalizeAutoMods([{ acronym: 'DT', settings: { speed_change: 1.234, adjust_pitch: true } }]),
    ).toEqual([{ acronym: 'DT', settings: { speed_change: 1.23 } }]);
    expect(normalizeAutoMods([{ acronym: 'NC', settings: { speed_change: 3 } }])).toEqual([
      { acronym: 'NC', settings: { speed_change: 2 } },
    ]);
    expect(normalizeAutoMods([{ acronym: 'HT', settings: { speed_change: 0.1 } }])).toEqual([
      { acronym: 'HT', settings: { speed_change: 0.5 } },
    ]);
    // The default speed, and anything that is not a number, leave the setting out.
    for (const speed of [1.5, '1.3', Number.NaN, null]) {
      expect(normalizeAutoMods([{ acronym: 'DT', settings: { speed_change: speed } }])).toEqual([
        { acronym: 'DT' },
      ]);
    }
    expect(normalizeAutoMods([{ acronym: 'HD', settings: { speed_change: 1.2 } }])).toEqual([
      { acronym: 'HD' },
    ]);
  });

  it('come back from storage in the same form', () => {
    const prefs = parsePrefs({
      auto: { mods: [{ acronym: 'DT', settings: { speed_change: 1.3 } }, { acronym: 'HD' }] },
    });
    expect(prefs.auto.mods).toEqual([
      { acronym: 'HD' },
      { acronym: 'DT', settings: { speed_change: 1.3 } },
    ]);
    expect(parsePrefs({ auto: { mods: 'HDDT' } }).auto.mods).toEqual([]);
  });
});
