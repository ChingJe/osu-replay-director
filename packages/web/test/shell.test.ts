import { describe, expect, it } from 'vitest';
import type { BeatmapSetInfo, DifficultyInfo, IpcEvents, OrdBridge, SkinInfo } from '@ord/core';
import { IpcCallError, onLibraryChanged } from '../src/library/ipc.ts';
import { NATURAL_PRESETS, NATURAL_TUNING_DEFAULTS } from '@ord/core';
import { DEFAULT_PREFS, loadPrefs, parsePrefs, savePrefs } from '../src/prefs.ts';
import type { Prefs } from '../src/prefs.ts';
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
        { path: '/a/x.osz', ok: true, type: 'beatmapset', id: 'x' },
        { path: '/a/y.osz', ok: true, type: 'beatmapset', id: 'y' },
        { path: 'C:\\b\\s.osk', ok: true, type: 'skin', id: 's' },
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

  it('describes failures for the user', () => {
    expect(describeError(new IpcCallError('NOT_FOUND', 'Beatmap set not found.'))).toBe(
      'Not found.',
    );
    expect(describeError(new IpcCallError(null, 'bridge missing'))).toBe('bridge missing');
    expect(describeError('?')).toBe('Something unexpected went wrong.');
  });
});

describe('remembered choices', () => {
  it('default to the Clean skin, the conservative natural cursor and hidden 300s', () => {
    expect(DEFAULT_PREFS).toEqual({
      skinId: 'builtin:clean',
      autoCursorStyle: 'natural',
      autoKeys: 'hybrid',
      autoSeed: 1,
      naturalPreset: 'conservative',
      naturalTuning: NATURAL_TUNING_DEFAULTS,
      showHit300: false,
    });
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('not json')).toEqual(DEFAULT_PREFS);
  });

  it('keep each valid field and default the rest', () => {
    expect(
      parsePrefs(
        JSON.stringify({
          skinId: 'imported:mine',
          autoCursorStyle: 'dancer',
          autoKeys: 'single',
          showHit300: 1,
        }),
      ),
    ).toEqual({
      ...DEFAULT_PREFS,
      skinId: 'imported:mine',
      autoCursorStyle: 'dancer',
      autoKeys: 'single',
      showHit300: false,
    });
    expect(
      parsePrefs(JSON.stringify({ skinId: '', autoCursorStyle: 'danser', autoKeys: 'both' })),
    ).toEqual(DEFAULT_PREFS);
  });

  it("keep the natural cursor's seed, preset and options, clamped", () => {
    const parsed = parsePrefs(
      JSON.stringify({
        autoSeed: 3.4,
        naturalPreset: 'snappy',
        naturalTuning: { scatter: 99, jumpArc: 'x', kindBias: [2] },
      }),
    );
    expect(parsed.autoSeed).toBe(3);
    expect(parsed.naturalPreset).toBe('snappy');
    expect(parsed.naturalTuning).toEqual({
      ...NATURAL_TUNING_DEFAULTS,
      scatter: 1.8,
      kindBias: [2, 1, 1, 1],
    });
    const fallback = parsePrefs(
      JSON.stringify({ autoSeed: -5, naturalPreset: 'fast', naturalTuning: 4 }),
    );
    expect(fallback.autoSeed).toBe(1);
    expect(fallback.naturalPreset).toBe('conservative');
    expect(fallback.naturalTuning).toEqual(NATURAL_TUNING_DEFAULTS);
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

  it('round-trip through storage, and survive storage that fails', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, value: string) => void store.set(name, value),
    };
    const prefs: Prefs = {
      skinId: 'imported:mine',
      autoCursorStyle: 'lazer',
      autoKeys: 'alternate',
      autoSeed: 42,
      naturalPreset: 'loose',
      naturalTuning: { ...NATURAL_PRESETS.loose, jumpArc: 0.5 },
      showHit300: true,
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
