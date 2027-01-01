/**
 * What a project host reports of a new project before it has started (`startLookOf`): the seed,
 * the intro skip and the thumbnail the project then starts with (`startNewProject`), from the same
 * settings, chosen layout preset, layout presets and skins.
 */
import { sampleLayoutPreset, samplePairPreset } from '../../../test-support/layout-presets.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  CLASSIC_THEME,
  builtinSceneLooks,
  classicThemeWithAccent,
  newThumbnailDesign,
  layoutPresetOfShape,
} from '@ord/core';
import type {
  IpcChannel,
  IpcResult,
  LayoutPresetParts,
  OrdBridge,
  SkinInfo,
  StoredLayoutPreset,
} from '@ord/core';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { startNewProject, startStudioProject } from '../src/layout-presets/project-start.ts';
import { startLookOf } from '../src/layout-presets/start-seed.ts';
import { StartSeedSource } from '../src/layout-presets/start-seed-source.ts';
import type { StartLook } from '../src/layout-presets/start-seed.ts';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { forgetLayoutPreset, rememberLayoutPreset } from '../src/prefs/prefs-store.ts';
import type { SelectedLayoutPreset } from '../src/prefs/prefs-store.ts';
import { openProject } from '../src/project/project.ts';

const SCENES = builtinSceneLooks();

/** Settings that are not the defaults where a start look reads them. */
const PREFS = {
  ...DEFAULT_PREFS,
  skinId: 'imported:settings',
  playback: { ...DEFAULT_PREFS.playback, skipIntro: !DEFAULT_PREFS.playback.skipIntro },
  export: { ...DEFAULT_PREFS.export, accent: '#00ff00' },
};

const SKINS = [
  { id: 'imported:some', name: 'Some Skin', builtin: false, readOnly: false },
] as unknown as SkinInfo[];

function stored(id: string, name: string, parts: LayoutPresetParts): StoredLayoutPreset {
  return { id, modifiedAt: 0, layoutPreset: newLayoutPreset(name, parts, '1.0.0', null) };
}

/** Every part, with a skin part the library has and a thumbnail of its own. */
const SAMPLE: StoredLayoutPreset = { id: '1', modifiedAt: 0, layoutPreset: sampleLayoutPreset() };
/** Tracks alone: the default thumbnail and the settings' skin. */
const PLAIN = stored('2', 'Plain', { tracks: DEFAULT_PRESET_TRACKS });
/** A skin part of a skin the library lacks. */
const MISSING_SKIN = stored('3', 'Missing skin', {
  tracks: DEFAULT_PRESET_TRACKS,
  skin: { ...sampleLayoutPreset().parts.skin!, name: 'Not there' },
});
/** A layout preset of an older version that has only a theme, which the thumbnail is given. */
const THEME_ONLY: StoredLayoutPreset = {
  id: '4',
  modifiedAt: 0,
  layoutPreset: newLayoutPreset(
    'Colours',
    { theme: { ...CLASSIC_THEME, accent: '#12ab34', baseId: 'director' } },
    '0.2.2',
    null,
  ),
};
/** A thumbnail of its own in the classic theme, which follows the settings' accent. */
const CLASSIC_THUMBNAIL = stored('5', 'Classic thumbnail', {
  tracks: DEFAULT_PRESET_TRACKS,
  thumb: { ...newThumbnailDesign(), theme: structuredClone(CLASSIC_THEME) },
});
/** For vertical videos, with a skin part and a thumbnail: a new project starts from the default look. */
const VERTICAL: StoredLayoutPreset = {
  id: '6',
  modifiedAt: 0,
  layoutPreset: layoutPresetOfShape(sampleLayoutPreset(), 'vertical'),
};
/** For videos of two plays, which a new project is not. */
const PAIR: StoredLayoutPreset = { id: '7', modifiedAt: 0, layoutPreset: samplePairPreset() };
const PAIR_BUILTIN = { id: 'builtin:block-of-two', name: 'Block' };
const PRESETS = [SAMPLE, PLAIN, MISSING_SKIN, THEME_ONLY, CLASSIC_THUMBNAIL, VERTICAL, PAIR];

const choiceOf = (preset: StoredLayoutPreset): SelectedLayoutPreset => ({
  id: `layoutPreset:${preset.id}`,
  name: preset.layoutPreset.manifest.name,
});

/** What a new project made now starts with, with `selected` chosen and the library's skins `skins`. */
async function started(
  selected: SelectedLayoutPreset | null,
  skins: readonly SkinInfo[],
): Promise<StartLook> {
  if (selected === null) forgetLayoutPreset();
  else rememberLayoutPreset(selected);
  const made = await startNewProject(
    openProject(SCENES),
    { scenes: SCENES, autoPlay: false, prefs: PREFS },
    {
      source: async (id) => PRESETS.find((preset) => preset.id === id)?.layoutPreset ?? null,
      skins: async () => skins,
    },
  );
  return { seed: made.seed, skipIntro: made.look.skipIntro, thumbnail: made.look.thumbnail };
}

beforeEach(() => {
  forgetLayoutPreset();
});

describe('the look a new project starts with, before it has started', () => {
  it('is what the project starts with, for every choice', async () => {
    const choices: (SelectedLayoutPreset | null)[] = [
      null,
      ...BUILTIN_LAYOUT_PRESETS.map((preset) => ({ id: preset.id, name: preset.name })),
      ...PRESETS.map(choiceOf),
      PAIR_BUILTIN,
    ];
    for (const selected of choices) {
      const made = await started(selected, SKINS);
      expect(startLookOf(PREFS, selected, PRESETS, SKINS), selected?.name ?? 'none').toEqual(made);
    }
  });

  it('is the default look where the one chosen is for videos of two plays', async () => {
    const plain = startLookOf(PREFS, null, PRESETS, SKINS);
    for (const pair of [choiceOf(PAIR), PAIR_BUILTIN]) {
      expect(startLookOf(PREFS, pair, PRESETS, SKINS), pair.id).toEqual(plain);
      expect(await started(pair, SKINS), pair.id).toEqual(plain);
    }
  });

  it('has the intro skip and the thumbnail of the layout preset chosen, not the settings’', async () => {
    const look = startLookOf(PREFS, choiceOf(SAMPLE), PRESETS, SKINS);
    expect(look.seed.look.skinId).toBe('imported:some');
    expect(look.skipIntro).toBe(SAMPLE.layoutPreset.parts.skin!.gameplay.skipIntro);
    expect(look.skipIntro).not.toBe(PREFS.playback.skipIntro);
    expect(look.thumbnail.layers).toEqual(SAMPLE.layoutPreset.parts.thumb!.layers);
  });

  it('has a thumbnail of the classic theme in the settings’ accent', () => {
    const look = startLookOf(PREFS, choiceOf(CLASSIC_THUMBNAIL), PRESETS, SKINS);
    expect(look.thumbnail.theme).toEqual(classicThemeWithAccent(PREFS.export.accent));
  });

  it('is the settings’ with the default thumbnail until the layout presets are read', async () => {
    const look = startLookOf(PREFS, choiceOf(SAMPLE), null, SKINS);
    expect(look).toEqual(await started(null, SKINS));
    expect(look.seed).toEqual(playfieldSeed(PREFS));
    expect(look.skipIntro).toBe(PREFS.playback.skipIntro);
  });

  it('has the settings’ skin and the thumbnail without skins of its mod icons until the skins are read', async () => {
    const look = startLookOf(PREFS, choiceOf(SAMPLE), PRESETS, null);
    expect(look.seed).toEqual(playfieldSeed(PREFS));
    expect(look.skipIntro).toBe(PREFS.playback.skipIntro);
    expect(look.thumbnail).toEqual((await started(choiceOf(SAMPLE), [])).thumbnail);
  });
});

describe('the look a new project starts with when its layout preset is listed', () => {
  /** How the library answers a read of the layout preset: as it lists it, not there, or failing. */
  type Read = 'readable' | 'gone' | 'failing';

  /** A bridge whose library lists the skins and answers a read of `SAMPLE` as `read` says. */
  function bridgeOf(read: Read) {
    const calls: IpcChannel[] = [];
    const ord: Pick<OrdBridge, 'invoke'> = {
      invoke: async (channel) => {
        calls.push(channel);
        if (channel === 'library.listSkins') return { ok: true, value: SKINS } as IpcResult<never>;
        if (channel === 'library.unlistedSkins') return { ok: true, value: [] } as IpcResult<never>;
        if (channel === 'layoutPresets.get' && read === 'readable') {
          return { ok: true, value: SAMPLE } as IpcResult<never>;
        }
        const code = read === 'gone' ? 'NOT_FOUND' : 'INTERNAL';
        return { ok: false, error: { code, message: 'cannot be read' } } as IpcResult<never>;
      },
    };
    return { ord, calls };
  }

  /** What a project host reports before the project starts, once the source has loaded. */
  async function before(): Promise<StartLook> {
    // The library lists every preset: the one chosen is among them whatever its file holds now.
    const source = new StartSeedSource({ loaded: true, layoutPresets: PRESETS }, () => PREFS);
    await source.load();
    const look = source.look();
    return { seed: look.seed, skipIntro: look.skipIntro, thumbnail: look.thumbnail };
  }

  /** What the project the studio makes starts with. */
  async function after(): Promise<StartLook> {
    const made = await startStudioProject(openProject(SCENES), {
      scenes: SCENES,
      autoPlay: false,
      prefs: PREFS,
    });
    return { seed: made.seed, skipIntro: made.look.skipIntro, thumbnail: made.look.thumbnail };
  }

  afterEach(() => vi.unstubAllGlobals());

  it.each<Read>(['failing', 'gone'])(
    'is the same before and after it starts when the file cannot be read (%s)',
    async (read) => {
      vi.stubGlobal('window', { ord: bridgeOf(read).ord });
      rememberLayoutPreset(choiceOf(SAMPLE));
      const reported = await before();
      const made = await after();
      expect(reported).toEqual(made);
      // Both are the default look's: the layout preset gives nothing it could not be read for.
      expect(made).toEqual(await started(null, SKINS));
      expect(reported.thumbnail).not.toEqual(
        startLookOf(PREFS, choiceOf(SAMPLE), PRESETS, SKINS).thumbnail,
      );
    },
  );

  it('is read once for what is reported and for the start that shares the read', async () => {
    const { ord, calls } = bridgeOf('readable');
    vi.stubGlobal('window', { ord });
    rememberLayoutPreset(choiceOf(SAMPLE));
    const source = new StartSeedSource({ loaded: true, layoutPresets: PRESETS }, () => PREFS);
    await source.load();
    const reported = source.look().thumbnail;
    const made = await startStudioProject(
      openProject(SCENES),
      { scenes: SCENES, autoPlay: false, prefs: PREFS },
      (id) => source.read(id),
    );
    expect(made.look.thumbnail).toEqual(reported);
    expect(calls.filter((channel) => channel === 'layoutPresets.get')).toHaveLength(1);
  });

  it('is read again by the start after a read that failed', async () => {
    const { ord, calls } = bridgeOf('failing');
    vi.stubGlobal('window', { ord });
    rememberLayoutPreset(choiceOf(SAMPLE));
    const source = new StartSeedSource({ loaded: true, layoutPresets: PRESETS }, () => PREFS);
    // While the read is under way, what the list has; once it has failed, the default look.
    expect(source.look().thumbnail).toEqual(
      startLookOf(PREFS, choiceOf(SAMPLE), PRESETS, null).thumbnail,
    );
    await source.load();
    const reported = source.look().thumbnail;
    // The default look's (what `started(null, …)` gives; that forgets the choice).
    expect(reported).toEqual(startLookOf(PREFS, null, PRESETS, SKINS).thumbnail);
    // What is reported does not ask again for it, edit after edit.
    source.look();
    expect(calls.filter((channel) => channel === 'layoutPresets.get')).toHaveLength(1);
    // The start does: a failure may have passed. This one fails again, as reported.
    const made = await startStudioProject(
      openProject(SCENES),
      { scenes: SCENES, autoPlay: false, prefs: PREFS },
      (id) => source.read(id),
    );
    expect(made.look.thumbnail).toEqual(reported);
    expect(made.notice).toMatch(/could not be read/);
    expect(calls.filter((channel) => channel === 'layoutPresets.get')).toHaveLength(2);
  });

  it('reads a file that keeps failing only at a load, however often the start look is asked for', async () => {
    const { ord, calls } = bridgeOf('failing');
    vi.stubGlobal('window', { ord });
    rememberLayoutPreset(choiceOf(SAMPLE));
    const source = new StartSeedSource({ loaded: true, layoutPresets: PRESETS }, () => PREFS);
    const reads = () => calls.filter((channel) => channel === 'layoutPresets.get').length;
    await source.load();
    expect(reads()).toBe(1);
    // The studio asks on every update: none of those reads the file again.
    for (let ask = 0; ask < 50; ask++) {
      source.look();
      source.seed();
    }
    await Promise.resolve();
    expect(reads()).toBe(1);
    // A load does: a failure may have passed.
    await source.load();
    expect(reads()).toBe(2);
  });

  /** A read of the layout preset that settles when the test says. */
  function pendingRead() {
    let settle: (
      layoutPreset: Promise<StoredLayoutPreset['layoutPreset'] | null>,
    ) => void = () => {};
    const read = new Promise<StoredLayoutPreset['layoutPreset'] | null>((resolve) => {
      settle = resolve;
    });
    return { read, settle };
  }

  it('keeps what the last read gave while the layout preset is read again for a changed list', async () => {
    rememberLayoutPreset(choiceOf(SAMPLE));
    const reads = [pendingRead(), pendingRead()];
    let asked = 0;
    const library = { loaded: true, layoutPresets: PRESETS };
    const source = new StartSeedSource(
      library,
      () => PREFS,
      () => reads[asked++]!.read,
    );
    // Asked for, it is read; the read fails.
    source.look();
    reads[0]!.settle(Promise.reject(new Error('cannot be read')));
    await reads[0]!.read.catch(() => null);
    const failed = source.look();
    expect(failed.thumbnail).toEqual(startLookOf(PREFS, null, PRESETS, null).thumbnail);
    // Another layout preset is saved: the list is another, and the chosen one is read again.
    library.layoutPresets = [...PRESETS];
    expect(source.look()).toEqual(failed);
    expect(source.seed()).toEqual(failed.seed);
    expect(asked).toBe(2);
    // Read now, it gives what it holds.
    reads[1]!.settle(Promise.resolve(SAMPLE.layoutPreset));
    await reads[1]!.read;
    expect(source.look().thumbnail).toEqual(
      startLookOf(PREFS, choiceOf(SAMPLE), PRESETS, null).thumbnail,
    );
  });

  it('tells of the skins when they are read while the layout preset is still being read', async () => {
    vi.stubGlobal('window', { ord: bridgeOf('readable').ord });
    rememberLayoutPreset(choiceOf(SAMPLE));
    const source = new StartSeedSource(
      { loaded: true, layoutPresets: PRESETS },
      () => PREFS,
      () => new Promise(() => {}),
    );
    // The skins are listed: what a new project starts with is told again, without the read.
    await new Promise<void>((resolve) => void source.load(resolve));
    expect(source.seed()).toEqual(startLookOf(PREFS, choiceOf(SAMPLE), PRESETS, SKINS).seed);
  }, 5_000);

  /**
   * A source of the listed layout presets whose reads settle when the test says, once the skins are
   * listed: what it gives changes after that only by a read of the layout preset chosen.
   */
  async function listedSource(library: { loaded: boolean; layoutPresets: StoredLayoutPreset[] }) {
    vi.stubGlobal('window', { ord: bridgeOf('readable').ord });
    rememberLayoutPreset(choiceOf(SAMPLE));
    const reads = [pendingRead(), pendingRead()];
    let asked = 0;
    const source = new StartSeedSource(
      library,
      () => PREFS,
      () => reads[asked++]!.read,
    );
    // The first call is for the skins: the read of the layout preset is still under way.
    await new Promise<void>((resolve) => void source.load(resolve));
    const told = vi.fn();
    const stop = source.subscribe(told);
    return { source, reads, told, stop };
  }

  /** What the list says of `SAMPLE`: its skin, before any read of it has settled. */
  const LISTED = startLookOf(PREFS, choiceOf(SAMPLE), PRESETS, SKINS);

  it.each([
    ['gone', null],
    ['of another skin', PLAIN.layoutPreset],
  ])(
    'tells once when the read gives other than the list (%s), and gives the read',
    async (_name, layoutPreset) => {
      const { source, reads, told } = await listedSource({ loaded: true, layoutPresets: PRESETS });
      expect(source.look()).toEqual(LISTED);
      reads[0]!.settle(Promise.resolve(layoutPreset));
      await reads[0]!.read;
      expect(told).toHaveBeenCalledTimes(1);
      const read = layoutPreset === null ? [] : [{ id: SAMPLE.id, modifiedAt: 0, layoutPreset }];
      expect(source.look()).toEqual(startLookOf(PREFS, choiceOf(SAMPLE), read, SKINS));
      expect(source.look().seed).not.toEqual(LISTED.seed);
    },
  );

  it('tells nobody when the read gives what the list said', async () => {
    const { source, reads, told } = await listedSource({ loaded: true, layoutPresets: PRESETS });
    // A copy, as the library sends it: the same layout preset, not the same object.
    reads[0]!.settle(Promise.resolve(structuredClone(SAMPLE.layoutPreset)));
    await reads[0]!.read;
    expect(told).not.toHaveBeenCalled();
    expect(source.look()).toEqual(LISTED);
  });

  it('tells nobody of a read that settles after a newer one', async () => {
    const library = { loaded: true, layoutPresets: PRESETS };
    const { source, reads, told } = await listedSource(library);
    // Another layout preset is saved: the chosen one is read again for the new list.
    library.layoutPresets = [...PRESETS];
    source.look();
    reads[1]!.settle(Promise.resolve(null));
    await reads[1]!.read;
    expect(told).toHaveBeenCalledTimes(1);
    const gone = source.look();
    // The older read settles last, with another layout preset: it is not kept, and not told.
    reads[0]!.settle(Promise.resolve(PLAIN.layoutPreset));
    await reads[0]!.read;
    expect(told).toHaveBeenCalledTimes(1);
    expect(source.look()).toEqual(gone);
  });

  it('tells nobody who has stopped listening', async () => {
    const { reads, told, stop } = await listedSource({ loaded: true, layoutPresets: PRESETS });
    stop();
    reads[0]!.settle(Promise.resolve(null));
    await reads[0]!.read;
    expect(told).not.toHaveBeenCalled();
  });

  it('tells again when a newer read gives back what the list said', async () => {
    const library = { loaded: true, layoutPresets: PRESETS };
    const { source, reads, told } = await listedSource(library);
    reads[0]!.settle(Promise.resolve(null));
    await reads[0]!.read;
    expect(told).toHaveBeenCalledTimes(1);
    // The list changes and the layout preset reads again: what was shown (gone) is another.
    library.layoutPresets = [...PRESETS];
    source.look();
    reads[1]!.settle(Promise.resolve(structuredClone(SAMPLE.layoutPreset)));
    await reads[1]!.read;
    expect(told).toHaveBeenCalledTimes(2);
    expect(source.look()).toEqual(LISTED);
  });

  it('tells when a newer read fails after one that could be read', async () => {
    const library = { loaded: true, layoutPresets: PRESETS };
    const { source, reads, told } = await listedSource(library);
    reads[0]!.settle(Promise.resolve(structuredClone(SAMPLE.layoutPreset)));
    await reads[0]!.read;
    expect(told).not.toHaveBeenCalled();
    library.layoutPresets = [...PRESETS];
    source.look();
    reads[1]!.settle(Promise.reject(new Error('unreadable')));
    await reads[1]!.read.catch(() => undefined);
    await Promise.resolve();
    expect(told).toHaveBeenCalledTimes(1);
    expect(source.look()).toEqual(startLookOf(PREFS, choiceOf(SAMPLE), [], SKINS));
  });

  it('tells every listener when one of them throws', async () => {
    const { reads, told, source } = await listedSource({ loaded: true, layoutPresets: PRESETS });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = vi.fn(() => {
      throw new Error('broken');
    });
    const after = vi.fn();
    source.subscribe(broken);
    source.subscribe(after);
    reads[0]!.settle(Promise.resolve(null));
    await reads[0]!.read;
    expect(told).toHaveBeenCalledTimes(1);
    expect(broken).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it('is the layout preset’s before and after it starts when its file can be read', async () => {
    vi.stubGlobal('window', { ord: bridgeOf('readable').ord });
    rememberLayoutPreset(choiceOf(SAMPLE));
    const reported = await before();
    expect(reported).toEqual(await after());
    expect(reported).toEqual(startLookOf(PREFS, choiceOf(SAMPLE), PRESETS, SKINS));
  });
});
