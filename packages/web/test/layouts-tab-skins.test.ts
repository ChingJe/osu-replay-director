import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SKIN_ID, builtinSceneLooks, gameplayOfSeed } from '@ord/core';
import type { LayoutPresetParts, SkinInfo, StoredLayoutPreset, UnlistedSkin } from '@ord/core';
import {
  elementClipsOf,
  layoutPresetTracksOf,
  playfieldClipsOf,
  timelineRefusal,
} from '@ord/core/edit';
import type { LayoutPresetTracks } from '@ord/core/edit';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { takeAbsentSkins } from '../src/skin/absent-skins.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const SKINS: SkinInfo[] = ['One', 'Two', 'Three', 'Four'].map((name) => ({
  id: `imported:${name.toLowerCase()}`,
  name,
  author: '',
  builtin: false,
}));

function projectWith(count: number) {
  const project = loadProject('replay:1', builtinSceneLooks(), projectMemory());
  const drawn = elementClipsOf(project.timeline).filter((clip) => clip.skinId !== undefined);
  SKINS.slice(0, count).forEach((skin, index) => {
    drawn[index]!.skinId = skin.id;
  });
  return project;
}

const skinPart = (name: string): NonNullable<LayoutPresetParts['skin']> => ({
  name,
  gameplay: gameplayOfSeed(playfieldSeed(DEFAULT_PREFS), false),
});

function tracksInEverySkin(): LayoutPresetTracks {
  const { timeline } = projectWith(SKINS.length);
  for (const clip of elementClipsOf(timeline)) {
    if (clip.skinId === DEFAULT_SKIN_ID) clip.skinId = SKINS[0]!.id;
  }
  const nameOf = (id: string): string | null => SKINS.find((skin) => skin.id === id)?.name ?? null;
  return layoutPresetTracksOf(timeline, 1000 / 60, nameOf);
}

function open(count: number, unlisted: readonly UnlistedSkin[] = []) {
  const ord = {
    invoke: async (channel: string) => ({
      ok: true,
      value:
        channel === 'library.listSkins'
          ? SKINS
          : channel === 'library.unlistedSkins'
            ? unlisted
            : [],
    }),
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
  const state = newState(projectWith(count));
  const toast = vi.fn();
  const applyPrefs = vi.fn();
  const layoutPresets = new LayoutPresetLibrary();
  layoutPresets.refresh = async () => {};
  const tab = new LayoutsTab({
    state,
    bins: { isOpen: () => true, setOpen: () => {} },
    skinPictures: () => Promise.reject(new Error('no skins in this test')),
    statusChanged: () => {},
    layoutPresets,
    prefs: () => DEFAULT_PREFS,
    applyPrefs,
    toast,
    changed: () => {},
  }) as unknown as {
    applyLayoutPreset(stored: StoredLayoutPreset): Promise<void>;
    readonly skinsRead: Promise<void>;
    readonly look: { nowParts(): LayoutPresetParts };
  };
  const apply = (parts: LayoutPresetParts) =>
    tab.applyLayoutPreset({
      id: '1',
      modifiedAt: 0,
      layoutPreset: newLayoutPreset('Mine', parts, '1.0.0', null),
    });
  return { state, toast, applyPrefs, apply, tab };
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('applying a layout preset’s skin to a project with many skins', () => {
  it('changes nothing and says why when the project would use too many', async () => {
    const { state, toast, applyPrefs, apply } = open(3);
    const before = state.committed;
    await apply({ skin: skinPart('Four') });
    expect(state.committed).toBe(before);
    expect(state.undoLabel).toBeNull();
    expect(toast.mock.calls).toEqual([
      [expect.stringMatching(/^A time line can use at most 4 different skins/), 'error'],
    ]);
    expect(applyPrefs).not.toHaveBeenCalled();
    await apply({ skin: skinPart('Three') });
    expect(state.undoLabel).toBe('Apply Mine');
    expect(timelineRefusal(state.committed.timeline)).toBeNull();
  });

  it('says the same when the tracks bring them', async () => {
    const { state, toast, apply } = open(0);
    await apply({ tracks: tracksInEverySkin() });
    expect(state.undoLabel).toBeNull();
    expect(toast.mock.calls).toEqual([
      [expect.stringMatching(/^A time line can use at most 4 different skins/), 'error'],
    ]);
  });

  it('counts the tracks with the skin that comes with them, not with the one it replaces', async () => {
    // The project's playfield is in the default skin, which would be a fifth beside the tracks'.
    const { state, toast, apply } = open(0);
    await apply({ tracks: tracksInEverySkin(), skin: skinPart('Four') });
    expect(toast.mock.calls.at(-1)![1]).not.toBe('error');
    expect(state.undoLabel).toBe('Apply Mine');
    expect(timelineRefusal(state.committed.timeline)).toBeNull();
  });
});

describe('applying a layout preset whose skin the project does not name yet', () => {
  const FAR = { id: 'stable:Far', name: 'Far' };
  const skinsOf = (state: ReturnType<typeof open>['state']) => [
    ...new Set(playfieldClipsOf(state.committed.timeline).map((clip) => clip.look.skinId)),
  ];

  it('keeps the choice when the skin is away', async () => {
    const { state, apply } = open(0, [{ ...FAR, state: 'away' }]);
    await apply({ skin: skinPart(FAR.name) });
    expect(skinsOf(state)).toEqual([FAR.id]);
  });

  it('takes the default skin in the same step when the skin is gone', async () => {
    const { state, apply } = open(0, [{ ...FAR, state: 'gone' }]);
    const before = state.committed;
    await apply({
      skin: { ...skinPart(FAR.name), gameplay: { ...skinPart('').gameplay, cursorSize: 1.5 } },
    });
    expect(skinsOf(state)).toEqual([DEFAULT_SKIN_ID]);
    expect(state.undoLabel).toBe('Apply Mine');
    state.undo();
    expect(state.committed.timeline).toEqual(before.timeline);
    expect(state.undoLabel).toBeNull();
  });
});

describe('saving a layout preset while the project’s skin cannot be read', () => {
  it('keeps the skin by the name it had, for the clips and the project', async () => {
    const far = { id: 'stable:Far', name: 'Far' };
    takeAbsentSkins(new Map([[far.id, { state: 'away', name: far.name, reason: 'off' }]]));
    const { state, tab } = open(0, [{ ...far, state: 'away' }]);
    const timeline = structuredClone(state.timeline);
    for (const clip of playfieldClipsOf(timeline)) clip.look.skinId = far.id;
    for (const clip of elementClipsOf(timeline))
      if (clip.skinId !== undefined) clip.skinId = far.id;
    state.commit({ timeline }, 'Skin');
    await tab.skinsRead;
    const parts = tab.look.nowParts();
    expect(parts.skin?.name).toBe('Far');
    expect(JSON.stringify(parts.tracks)).toContain('"Far"');
    takeAbsentSkins(new Map([[far.id, { state: 'here', name: far.name }]]));
  });
});
