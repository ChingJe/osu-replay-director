import { describe, expect, it } from 'vitest';
import type { BeatmapSetInfo, DifficultyInfo, IpcEvents, OrdBridge, SkinInfo } from '@ord/core';
import { IpcCallError, onLibraryChanged } from '../src/ipc.ts';
import { NATURAL_PRESETS, NATURAL_TUNING_DEFAULTS } from '@ord/core';
import { DEFAULT_EXPORT_PREFS, DEFAULT_PLAYBACK_PREFS } from '../src/prefs/export-prefs.ts';
import { DEFAULT_PREFS, parsePrefs, withNaturalPart } from '../src/prefs/prefs.ts';
import { joinPrefs, splitPrefs } from '../src/prefs/prefs-split.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { DEFAULT_MEDIA_PREFS } from '../src/prefs/media-prefs.ts';
import { DEFAULT_PERFORMANCE_PREFS } from '../src/prefs/performance-prefs.ts';
import { DEFAULT_STUDIO_LAYOUT, parseStudioLayout } from '../src/prefs/studio-layout-prefs.ts';
import { EMPTY_FILTER } from '../src/library/filter.ts';
import { DEFAULT_APPEARANCE } from '../src/prefs/appearance-prefs.ts';
import { formatLength, pickSkin } from '../src/shell/screen/library-model.ts';
import { baseName, describeError, importSummary } from '../src/messages.ts';

function _difficulty(overrides: Partial<DifficultyInfo>): DifficultyInfo {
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
    starRating: null,
    bpm: null,
    ...overrides,
  };
}

function _set(id: string, artist: string, title: string): BeatmapSetInfo {
  return { id, artist, title, creator: 'Mapper', difficulties: [], dateAdded: null };
}

describe('the library list', () => {
  it('writes lengths as m:ss', () => {
    expect(formatLength(95_000)).toBe('1:35');
    expect(formatLength(4_400)).toBe('0:04');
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
    expect(describeError(new IpcCallError('IN_USE', 'This file is still being written.'))).toBe(
      'This file is still being written.',
    );
    expect(
      describeError(
        new IpcCallError('NO_SPACE', 'The drive ran out of space; nothing was imported.'),
      ),
    ).toBe('The drive ran out of space; nothing was imported.');
    expect(
      describeError(
        new IpcCallError(
          'WRITE_FAILED',
          'A file could not be read or written (permission denied); nothing was imported.',
        ),
      ),
    ).toBe('A file could not be read or written (permission denied); nothing was imported.');
    expect(describeError(new IpcCallError('NO_SPACE', ''))).toBe(
      'There is not enough free space at the destination.',
    );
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
      volume: { master: 50, music: 80, effects: 80, listen: 80 },
      library: {
        tab: 'beatmaps',
        filter: EMPTY_FILTER,
        beatmapSort: { key: 'title', direction: 'asc' },
        replaySort: { key: 'date', direction: 'desc' },
        selection: null,
        confirmDelete: true,
        importBeatmapVideos: false,
        askBeatmapVideos: true,
      },
      songSelect: { musicPreview: true, autoLoadLeaderboard: false },
      appearance: {
        theme: 'c',
        mode: 'dark',
        listStyle: 'banners',
        detailSide: 'left',
        arc: true,
        backdrop: { a: { blur: 20, dim: 25 }, b: { blur: 36, dim: 45 }, c: { blur: 28, dim: 62 } },
      },
      playback: DEFAULT_PLAYBACK_PREFS,
      export: DEFAULT_EXPORT_PREFS,
      shortcuts: {},
      keymap: 'premiere',
      media: DEFAULT_MEDIA_PREFS,
      studio: DEFAULT_STUDIO_LAYOUT,
      performance: DEFAULT_PERFORMANCE_PREFS,
      updateCheck: true,
      apiRefreshMs: 3600_000,
      exportNotices: { taskbarProgress: true, flashWhenFinished: true, keepAwake: true },
    });
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('not json')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs([1, 2])).toEqual(DEFAULT_PREFS);
  });

  // Auto's settings are kept as one value, `auto`.
  const nested = (cursor: Record<string, unknown>, naturalPreset?: unknown) => ({
    auto: { cursor, naturalPreset },
  });

  it('keep each valid field and default the rest', () => {
    const auto = nested;
    expect(
      parsePrefs({
        skinId: 'imported:mine',
        ...auto({ style: 'dancer', keys: 'single' }),
        showHit300: 1,
      }),
    ).toEqual({
      ...DEFAULT_PREFS,
      skinId: 'imported:mine',
      auto: {
        ...DEFAULT_PREFS.auto,
        cursor: { ...DEFAULT_PREFS.auto.cursor, style: 'dancer', keys: 'single' },
      },
      showHit300: false,
    });
    expect(parsePrefs({ skinId: '', ...auto({ style: 'no-such-style', keys: 'both' }) })).toEqual(
      DEFAULT_PREFS,
    );
  });

  it("keep the natural cursor's seed, preset and options, clamped", () => {
    const auto = nested;
    const parsed = parsePrefs(
      auto({ seed: 3.4, tuning: { scatter: 99, jumpArc: 'x', kindBias: [2] } }, 'snappy'),
    ).auto;
    expect(parsed.cursor.seed).toBe(3);
    expect(parsed.naturalPreset).toBe('snappy');
    expect(parsed.cursor.tuning).toEqual({
      ...NATURAL_TUNING_DEFAULTS,
      scatter: 1.8,
      kindBias: [2, 1, 1, 1],
    });
    const fallback = parsePrefs(auto({ seed: -5, tuning: 4 }, 'fast')).auto;
    expect(fallback.cursor.seed).toBe(1);
    expect(fallback.naturalPreset).toBe('conservative');
    expect(fallback.cursor.tuning).toEqual(NATURAL_TUNING_DEFAULTS);
  });

  it('default Auto when `auto` is missing or not an object, whatever else is stored', () => {
    for (const auto of [undefined, null, 'natural', 3, ['lazer']]) {
      const parsed = parsePrefs({ auto, autoCursorStyle: 'dancer' });
      expect(parsed.auto).toEqual(DEFAULT_PREFS.auto);
    }
  });

  it('keep a skin id of any source, and default anything that is not a library id', () => {
    const skinOf = (skinId: unknown): string => parsePrefs({ skinId }).skinId;
    expect(skinOf('builtin:neon')).toBe('builtin:neon');
    expect(skinOf('imported:My Skin [v2]')).toBe('imported:My Skin [v2]');
    expect(skinOf('lazer:abc')).toBe('lazer:abc');
    // A bare folder name is not a library id either.
    for (const value of ['My Skin', 'unknown:x', 'builtin:', ':x', '', 42, null]) {
      expect(skinOf(value)).toBe(DEFAULT_PREFS.skinId);
    }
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

  it('come back from their two halves in the same form', () => {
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
      volume: { master: 30, music: 100, effects: 0, listen: 80 },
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
        importBeatmapVideos: true,
        askBeatmapVideos: false,
      },
      songSelect: { musicPreview: false, autoLoadLeaderboard: true },
      appearance: {
        ...DEFAULT_APPEARANCE,
        theme: 'b',
        listStyle: 'grid',
        detailSide: 'right',
        backdrop: { ...DEFAULT_APPEARANCE.backdrop, b: { blur: 10, dim: 80 } },
      },
      playback: {
        backgroundDim: 55,
        cursorSize: 1.25,
        automaticCursorSize: true,
        audioOffsetMs: -12,
        ignoreBeatmapHitsounds: true,
        ignoreBeatmapColours: true,
        ignoreBeatmapSkin: true,
        skipIntro: false,
        beatmapVideo: true,
        beatmapStoryboard: true,
      },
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
      keymap: 'resolve',
      media: {
        linkMode: { above: 2 * 1024 ** 3 },
        askOnDrop: false,
        sounds: 'mixed',
        quality: 'high',
        pictureSeconds: 12,
      },
      studio: {
        library: 0.2,
        inspector: 0.15,
        timeline: 0.4,
        compact: true,
        mixer: false,
        closedBins: ['media-imported'],
        styleFolds: { 'style:hp': false, 'packs:hp': true },
        markerKinds: ['miss', 'hit100'],
      },
      performance: {
        studioMemoryMb: 768,
        libraryPictureCacheMb: 64,
        ffmpegFramesInFlight: 8,
        ffmpegThreads: 0,
        previewRate: 60,
      },
      updateCheck: false,
      apiRefreshMs: 15 * 60_000,
      exportNotices: { taskbarProgress: false, flashWhenFinished: true, keepAwake: false },
    };
    const { portable, machine } = splitPrefs(prefs);
    // Through the files: JSON text.
    const read = (half: object): unknown => JSON.parse(JSON.stringify(half));
    expect(parsePrefs(joinPrefs(read(portable), read(machine)))).toEqual(prefs);
    // Either half alone is read as far as it goes: the other fields take their defaults.
    expect(parsePrefs(joinPrefs(read(portable), null)).skinId).toBe('imported:mine');
    expect(parsePrefs(joinPrefs(read(portable), null)).volume).toEqual(DEFAULT_PREFS.volume);
    expect(parsePrefs(joinPrefs(null, read(machine))).volume).toEqual(prefs.volume);
    expect(parsePrefs(joinPrefs(null, null))).toEqual(DEFAULT_PREFS);
  });
});

describe('the studio layout prefs, the folded sections', () => {
  const closed = (closedBins: unknown): readonly string[] =>
    parseStudioLayout({ closedBins }).closedBins;

  it('keep each id once, in order, and drop what is not a string', () => {
    expect(closed(['a', 'b', 'a', 7, null, {}, 'c'])).toEqual(['a', 'b', 'c']);
    expect(closed('media-project')).toEqual([]);
    expect(closed(undefined)).toEqual([]);
  });

  it('keep at most 40 ids, each at most 40 characters long', () => {
    const many = Array.from({ length: 60 }, (_, index) => `bin-${index}`);
    expect(closed(many)).toEqual(many.slice(0, 40));
    expect(closed(['x'.repeat(40), 'x'.repeat(41)])).toEqual(['x'.repeat(40)]);
  });
});

describe('the studio layout prefs, the style picker folds', () => {
  const folds = (styleFolds: unknown): Readonly<Record<string, boolean>> =>
    parseStudioLayout({ styleFolds }).styleFolds;

  it('keep the keys with a true or false and drop the rest', () => {
    expect(folds({ 'style:hp': false, 'packs:hp': true, bad: 1, worse: 'yes' })).toEqual({
      'style:hp': false,
      'packs:hp': true,
    });
    expect(folds('style:hp')).toEqual({});
    expect(folds([true])).toEqual({});
    expect(folds(undefined)).toEqual({});
  });

  it('keep at most 40 keys, each at most 40 characters long', () => {
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`k${index}`, true]));
    expect(Object.keys(folds(many))).toHaveLength(40);
    expect(Object.keys(folds({ ['x'.repeat(41)]: true }))).toEqual([]);
  });
});

describe('the studio layout prefs, the marker kinds shown', () => {
  const shown = (markerKinds: unknown): readonly string[] =>
    parseStudioLayout({ markerKinds }).markerKinds;

  it('keep the known kinds once each, in the filter order', () => {
    expect(shown(['hit50', 'miss', 'miss', 'bogus', 7])).toEqual(['miss', 'hit50']);
    expect(shown([])).toEqual([]);
  });

  it('are all the kinds when not a list', () => {
    const all = ['miss', 'sliderBreak', 'hit100', 'hit50'];
    expect(shown(undefined)).toEqual(all);
    expect(shown('miss')).toEqual(all);
  });
});

describe('the studio layout prefs', () => {
  it('keep valid shares and the compact flag, and default what is not valid', () => {
    expect(
      parseStudioLayout({
        library: 0.2,
        inspector: 0.3,
        timeline: 0.45,
        compact: true,
        mixer: true,
        closedBins: ['media-project', 'media-project', 7, 'elements-own'],
        styleFolds: { 'style:hp': false, 'packs:hp': 'yes' },
        markerKinds: ['hit50', 'miss', 'miss', 'x'],
      }),
    ).toEqual({
      library: 0.2,
      inspector: 0.3,
      timeline: 0.45,
      compact: true,
      mixer: true,
      // Each id once, and what is no id is dropped.
      closedBins: ['media-project', 'elements-own'],
      styleFolds: { 'style:hp': false },
      markerKinds: ['miss', 'hit50'],
    });
    expect(
      parseStudioLayout({
        library: 5,
        inspector: 'wide',
        timeline: -1,
        compact: 1,
        mixer: 'yes',
        closedBins: 'media-project',
        markerKinds: 'miss',
      }),
    ).toEqual(DEFAULT_STUDIO_LAYOUT);
    expect(parseStudioLayout(null)).toEqual(DEFAULT_STUDIO_LAYOUT);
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
