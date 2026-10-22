import { describe, expect, it } from 'vitest';
import type { BeatmapSetInfo, DifficultyInfo, IpcEvents, OrdBridge, SkinInfo } from '@ord/core';
import { IpcCallError, onLibraryChanged } from '../src/library/ipc.ts';
import { NATURAL_PRESETS, NATURAL_TUNING_DEFAULTS } from '@ord/core';
import { DEFAULT_EXPORT_PREFS, DEFAULT_PLAYBACK_PREFS } from '../src/export-prefs.ts';
import { DEFAULT_PREFS, loadPrefs, parsePrefs, savePrefs, withNaturalPart } from '../src/prefs.ts';
import type { Prefs } from '../src/prefs.ts';
import { EMPTY_FILTER } from '../src/library/filter.ts';
import { DEFAULT_APPEARANCE } from '../src/ui/themes.ts';
import {
  difficultyLabel,
  formatLength,
  pickSkin,
  sortDifficulties,
  sortSets,
} from '../src/shell/library-model.ts';
import { baseName, describeError, importSummary } from '../src/shell/messages.ts';

function difficulty(overrides: Partial<DifficultyInfo>): DifficultyInfo {
  return {
    filename: 'a.osu',
    version: 'Normal',
    title: 'Song',
    artist: 'Artist',
    creator: 'Mapper',
    cs: 4,
    ar: 8,
    od: 7,
    hp: 5,
    lengthMs: 95_000,
    objectCount: 300,
    audio: 'audio.mp3',
    previewTime: -1,
    background: null,
    md5: '0123456789abcdef0123456789abcdef',
    ...overrides,
  };
}

function set(id: string, artist: string, title: string): BeatmapSetInfo {
  return { id, artist, title, creator: 'Mapper', difficulties: [] };
}

describe('the library list', () => {
  it('sorts sets by artist, then title, ignoring case', () => {
    const sets = [set('1', 'b', 'x'), set('2', 'A', 'z'), set('3', 'a', 'y')];
    expect(sortSets(sets).map((entry) => entry.id)).toEqual(['3', '2', '1']);
  });

  it('sorts difficulties from easy to hard by AR, OD and object count', () => {
    const list = [
      difficulty({ version: 'Insane', ar: 9 }),
      difficulty({ version: 'Hard B', ar: 8, od: 8 }),
      difficulty({ version: 'Hard A', ar: 8, od: 7, objectCount: 400 }),
      difficulty({ version: 'Normal', ar: 8, od: 7 }),
    ];
    expect(sortDifficulties(list).map((entry) => entry.version)).toEqual([
      'Normal',
      'Hard A',
      'Hard B',
      'Insane',
    ]);
  });

  it('labels a difficulty with its length and settings', () => {
    expect(formatLength(95_000)).toBe('1:35');
    expect(formatLength(4_400)).toBe('0:04');
    expect(difficultyLabel(difficulty({ ar: 9.3, cs: 4.2 }))).toBe(
      '1:35 · AR 9.3 · CS 4.2 · 300 objects',
    );
  });

  it('keeps the remembered skin, else the default, else a built-in one', () => {
    const skins: SkinInfo[] = [
      { id: 'mine', name: 'Mine', author: '', builtin: false },
      { id: 'builtin:flat', name: 'Flat', author: '', builtin: true },
      { id: 'builtin:clean', name: 'Clean', author: '', builtin: true },
    ];
    expect(pickSkin(skins, 'mine', 'builtin:clean')).toBe('mine');
    expect(pickSkin(skins, 'deleted', 'builtin:clean')).toBe('builtin:clean');
    expect(pickSkin(skins.slice(0, 2), 'deleted', 'builtin:clean')).toBe('builtin:flat');
    expect(pickSkin(skins.slice(0, 1), null, 'builtin:clean')).toBe('mine');
    expect(pickSkin([], null, 'builtin:clean')).toBeNull();
  });
});

describe('messages', () => {
  it('summarises an import and lists each failure by file name', () => {
    expect(
      importSummary([
        { path: '/a/x.osz', ok: true, type: 'beatmapset', id: 'x', change: 'added' },
        { path: '/a/y.osz', ok: true, type: 'beatmapset', id: 'y', change: 'added' },
        { path: 'C:\\b\\s.osk', ok: true, type: 'skin', id: 's', change: 'added' },
        {
          path: 'C:\\b\\broken.osz',
          ok: false,
          error: { code: 'INVALID_ARCHIVE', message: 'The archive is corrupt.' },
        },
      ]),
    ).toEqual([
      { text: 'Imported 2 beatmap sets and 1 skin.', kind: 'success' },
      { text: 'broken.osz: The archive is corrupt.', kind: 'error' },
    ]);
    expect(importSummary([])).toEqual([]);
    expect(baseName('/x/y/z.osz')).toBe('z.osz');
  });

  it('tells what was added, what was updated and what was already in the library', () => {
    expect(
      importSummary([
        { path: '/a/x.osz', ok: true, type: 'beatmapset', id: 'x', change: 'unchanged' },
        { path: '/a/y.osz', ok: true, type: 'beatmapset', id: 'y', change: 'updated' },
        { path: '/a/z.osz', ok: true, type: 'beatmapset', id: 'z', change: 'added' },
        { path: '/a/r.osr', ok: true, type: 'replay', id: 'r', change: 'unchanged' },
      ]),
    ).toEqual([
      { text: 'Imported 1 beatmap set.', kind: 'success' },
      { text: 'Updated 1 beatmap set.', kind: 'success' },
      { text: 'Already in the library: 1 beatmap set and 1 replay.', kind: 'info' },
    ]);
    expect(
      importSummary([
        { path: '/a/x.osz', ok: true, type: 'beatmapset', id: 'x', change: 'unchanged' },
      ]),
    ).toEqual([{ text: 'Already in the library: 1 beatmap set.', kind: 'info' }]);
  });

  it('describes failures for the user', () => {
    expect(describeError(new IpcCallError('NOT_FOUND', 'Beatmap set not found.'))).toBe(
      'Not found.',
    );
    expect(describeError(new IpcCallError(null, 'bridge missing'))).toBe('bridge missing');
    expect(describeError('?')).toBe('Something unexpected went wrong.');
  });
});

describe('remembered choices', () => {
  it('default to the Clean skin, the conservative natural cursor, hidden 300s and half volume', () => {
    expect(DEFAULT_PREFS).toEqual({
      skinId: 'builtin:clean',
      auto: {
        cursor: { style: 'natural', keys: 'hybrid', seed: 1, tuning: NATURAL_TUNING_DEFAULTS },
        naturalPreset: 'conservative',
        mods: [],
      },
      showHit300: false,
      volume: { master: 50, music: 80, effects: 80 },
      library: {
        tab: 'beatmaps',
        filter: EMPTY_FILTER,
        beatmapSort: { key: 'title', direction: 'asc' },
        replaySort: { key: 'date', direction: 'desc' },
        selection: null,
        confirmDelete: true,
      },
      appearance: {
        theme: 'b',
        listStyle: 'rows',
        detailSide: 'right',
        arc: true,
        backdrop: { a: { blur: 20, dim: 25 }, b: { blur: 36, dim: 45 }, c: { blur: 28, dim: 62 } },
      },
      playback: DEFAULT_PLAYBACK_PREFS,
      export: DEFAULT_EXPORT_PREFS,
      shortcuts: {},
    });
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('not json')).toEqual(DEFAULT_PREFS);
  });

  // Auto's settings are kept as one value, `auto`; prefs saved before that had flat fields
  // (autoCursorStyle, autoKeys, autoSeed, naturalPreset, naturalTuning), which are migrated.
  // Both forms are parsed alike, so each case below is checked in both.
  const flat = (cursor: Record<string, unknown>, naturalPreset?: unknown) => ({
    autoCursorStyle: cursor.style,
    autoKeys: cursor.keys,
    autoSeed: cursor.seed,
    naturalTuning: cursor.tuning,
    naturalPreset,
  });
  const nested = (cursor: Record<string, unknown>, naturalPreset?: unknown) => ({
    auto: { cursor, naturalPreset },
  });

  it.each([
    ['flat', flat],
    ['nested', nested],
  ])('keep each valid field and default the rest (%s)', (_form, auto) => {
    expect(
      parsePrefs(
        JSON.stringify({
          skinId: 'imported:mine',
          ...auto({ style: 'dancer', keys: 'single' }),
          showHit300: 1,
        }),
      ),
    ).toEqual({
      ...DEFAULT_PREFS,
      skinId: 'imported:mine',
      auto: {
        ...DEFAULT_PREFS.auto,
        cursor: { ...DEFAULT_PREFS.auto.cursor, style: 'dancer', keys: 'single' },
      },
      showHit300: false,
    });
    expect(
      parsePrefs(JSON.stringify({ skinId: '', ...auto({ style: 'danser', keys: 'both' }) })),
    ).toEqual(DEFAULT_PREFS);
  });

  it.each([
    ['flat', flat],
    ['nested', nested],
  ])("keep the natural cursor's seed, preset and options, clamped (%s)", (_form, auto) => {
    const parsed = parsePrefs(
      JSON.stringify(
        auto({ seed: 3.4, tuning: { scatter: 99, jumpArc: 'x', kindBias: [2] } }, 'snappy'),
      ),
    ).auto;
    expect(parsed.cursor.seed).toBe(3);
    expect(parsed.naturalPreset).toBe('snappy');
    expect(parsed.cursor.tuning).toEqual({
      ...NATURAL_TUNING_DEFAULTS,
      scatter: 1.8,
      kindBias: [2, 1, 1, 1],
    });
    const fallback = parsePrefs(JSON.stringify(auto({ seed: -5, tuning: 4 }, 'fast'))).auto;
    expect(fallback.cursor.seed).toBe(1);
    expect(fallback.naturalPreset).toBe('conservative');
    expect(fallback.cursor.tuning).toEqual(NATURAL_TUNING_DEFAULTS);
  });

  it("migrate Auto's flat fields to one value, saved without the old fields", () => {
    const store = new Map<string, string>([
      [
        'ord.prefs',
        JSON.stringify({
          skinId: 'builtin:neon',
          autoCursorStyle: 'lazer',
          autoKeys: 'alternate',
          autoSeed: 42,
          naturalPreset: 'loose',
          naturalTuning: { ...NATURAL_PRESETS.loose, jumpArc: 0.5 },
          showHit300: true,
        }),
      ],
    ]);
    const storage = {
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, value: string) => void store.set(name, value),
    };
    const migrated = loadPrefs(storage);
    expect(migrated).toEqual({
      skinId: 'builtin:neon',
      auto: {
        cursor: {
          style: 'lazer',
          keys: 'alternate',
          seed: 42,
          tuning: { ...NATURAL_PRESETS.loose, jumpArc: 0.5 },
        },
        naturalPreset: 'loose',
        mods: [],
      },
      showHit300: true,
      volume: DEFAULT_PREFS.volume,
      library: DEFAULT_PREFS.library,
      appearance: DEFAULT_PREFS.appearance,
      playback: DEFAULT_PREFS.playback,
      export: DEFAULT_PREFS.export,
      shortcuts: DEFAULT_PREFS.shortcuts,
    });
    savePrefs(migrated, storage);
    expect(Object.keys(JSON.parse(store.get('ord.prefs')!)).sort()).toEqual([
      'appearance',
      'auto',
      'export',
      'library',
      'playback',
      'shortcuts',
      'showHit300',
      'skinId',
      'volume',
    ]);
    expect(loadPrefs(storage)).toEqual(migrated);
    // An `auto` that is not an object is passed over for the flat fields.
    for (const auto of [null, 'natural', 3, ['lazer']]) {
      expect(
        parsePrefs(JSON.stringify({ auto, autoCursorStyle: 'dancer' })).auto.cursor.style,
      ).toBe('dancer');
    }
    // Once `auto` is stored, flat fields left beside it are ignored.
    expect(
      parsePrefs(JSON.stringify({ ...nested({ style: 'dancer' }), autoCursorStyle: 'lazer' })).auto
        .cursor.style,
    ).toBe('dancer');
  });

  it('migrate skin ids saved before ids had a source', () => {
    const skinOf = (skinId: unknown): string => parsePrefs(JSON.stringify({ skinId })).skinId;
    // An imported skin was saved by its bare folder name.
    expect(skinOf('My Skin [v2]')).toBe('imported:My Skin [v2]');
    // Built-in ids already had their current form; ids of every source stay.
    expect(skinOf('builtin:neon')).toBe('builtin:neon');
    expect(skinOf('lazer:abc')).toBe('lazer:abc');
    // Anything else that is not a library id goes back to the default.
    for (const value of ['unknown:x', 'builtin:', ':x', 42, null]) {
      expect(skinOf(value)).toBe(DEFAULT_PREFS.skinId);
    }
    // Through storage as well.
    const storage = {
      getItem: () => JSON.stringify({ skinId: 'old', autoCursorStyle: 'lazer' }),
      setItem: () => {},
    };
    expect(loadPrefs(storage).skinId).toBe('imported:old');
  });

  it("take the natural panel's part without its style", () => {
    // The style may have changed since the panel was made; the current one is kept.
    const current = {
      ...DEFAULT_PREFS.auto,
      cursor: { ...DEFAULT_PREFS.auto.cursor, style: 'dancer' as const },
    };
    const part = {
      keys: 'alternate' as const,
      seed: 7,
      tuning: NATURAL_PRESETS.loose,
      naturalPreset: 'loose' as const,
    };
    expect(withNaturalPart(current, part)).toEqual({
      cursor: { style: 'dancer', keys: 'alternate', seed: 7, tuning: NATURAL_PRESETS.loose },
      naturalPreset: 'loose',
      mods: [],
    });
  });

  it('round-trip through storage, and survive storage that fails', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, value: string) => void store.set(name, value),
    };
    const prefs: Prefs = {
      skinId: 'imported:mine',
      auto: {
        cursor: {
          style: 'lazer',
          keys: 'alternate',
          seed: 42,
          tuning: { ...NATURAL_PRESETS.loose, jumpArc: 0.5 },
        },
        naturalPreset: 'loose',
        mods: [{ acronym: 'HD' }, { acronym: 'DT', settings: { speed_change: 1.3 } }],
      },
      showHit300: true,
      volume: { master: 30, music: 100, effects: 0 },
      library: {
        tab: 'replays',
        filter: {
          ...EMPTY_FILTER,
          ranges: {
            ...EMPTY_FILTER.ranges,
            ar: { min: { value: 9, inclusive: false }, max: null },
          },
          difficultyName: 'insane',
          sources: ['lazer'],
          mods: ['HD'],
          player: 'someone',
        },
        beatmapSort: { key: 'stars', direction: 'desc' },
        replaySort: { key: 'pp', direction: 'asc' },
        selection: { setId: 'stable:1', md5: 'a'.repeat(32) },
        confirmDelete: false,
      },
      appearance: {
        ...DEFAULT_APPEARANCE,
        theme: 'c',
        listStyle: 'grid',
        backdrop: { ...DEFAULT_APPEARANCE.backdrop, c: { blur: 10, dim: 80 } },
      },
      playback: { backgroundDim: 55, cursorSize: 1.25, audioOffsetMs: -12 },
      export: {
        ...DEFAULT_EXPORT_PREFS,
        video: {
          ...DEFAULT_EXPORT_PREFS.video,
          fps: 120,
          encoder: { kind: 'ffmpeg', encoder: 'hevc_nvenc', audioBitrate: 320_000 },
        },
        output: { folder: '/videos', fileNameTemplate: '{title} {acc}' },
      },
      shortcuts: { 'player.toggleHud': { code: 'KeyJ', shift: false } },
    };
    savePrefs(prefs, storage);
    expect(loadPrefs(storage)).toEqual(prefs);
    const broken = {
      getItem: (): string | null => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(loadPrefs(broken)).toEqual(DEFAULT_PREFS);
    expect(() => savePrefs(prefs, broken)).not.toThrow();
    expect(loadPrefs(null)).toEqual(DEFAULT_PREFS);
  });
});

describe('following library.changed', () => {
  /** A bridge whose events the test sends. */
  function fakeBridge() {
    const listeners = new Set<(payload: IpcEvents['library.changed']) => void>();
    const ord = {
      on: (
        _event: 'library.changed',
        listener: (payload: IpcEvents['library.changed']) => void,
      ) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as Pick<OrdBridge, 'on'>;
    const send = (payload: IpcEvents['library.changed']): void => {
      for (const listener of [...listeners]) listener(payload);
    };
    return { ord, send, listeners };
  }

  it('reports every change until it stops listening', () => {
    const { ord, send, listeners } = fakeBridge();
    const changes: (readonly string[])[] = [];
    const stop = onLibraryChanged(ord, (kinds) => changes.push(kinds));
    send({ kinds: ['songs'] });
    send({ kinds: ['songs', 'skins'] });
    stop();
    send({ kinds: ['skins'] });
    expect(changes).toEqual([['songs'], ['songs', 'skins']]);
    expect(listeners.size).toBe(0);
  });

  it('does nothing without a bridge', () => {
    const stop = onLibraryChanged(undefined, () => {
      throw new Error('never called');
    });
    expect(stop).not.toThrow();
  });
});
