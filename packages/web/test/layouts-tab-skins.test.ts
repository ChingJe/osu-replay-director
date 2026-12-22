/**
 * A layout preset's skin on a project that uses as many skins as a time line may: the skin is
 * counted together with the tracks the same preset gives, so what is refused, and only that, is
 * more skins in the end.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SKIN_ID, builtinSceneLooks, gameplayOfSeed } from '@ord/core';
import type { LayoutPresetParts, SkinInfo, StoredLayoutPreset } from '@ord/core';
import { elementClipsOf, layoutPresetTracksOf, timelineRefusal } from '@ord/core/edit';
import type { LayoutPresetTracks } from '@ord/core/edit';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const SKINS: SkinInfo[] = ['One', 'Two', 'Three', 'Four'].map((name) => ({
  id: `imported:${name.toLowerCase()}`,
  name,
  author: '',
  builtin: false,
}));

/** The default project, its first HUD elements in the first `count` skins and the rest as they are. */
function projectWith(count: number) {
  const project = loadProject('replay:1', builtinSceneLooks(), projectMemory());
  const drawn = elementClipsOf(project.timeline).filter((clip) => clip.skinId !== undefined);
  SKINS.slice(0, count).forEach((skin, index) => {
    drawn[index]!.skinId = skin.id;
  });
  return project;
}

/** The skin part of a layout preset with the skin `name`. */
const skinPart = (name: string): NonNullable<LayoutPresetParts['skin']> => ({
  name,
  gameplay: gameplayOfSeed(playfieldSeed(DEFAULT_PREFS), false),
});

/** The tracks of the default look, its skin elements in all of {@link SKINS}. */
function tracksInEverySkin(): LayoutPresetTracks {
  const { timeline } = projectWith(SKINS.length);
  for (const clip of elementClipsOf(timeline)) {
    if (clip.skinId === DEFAULT_SKIN_ID) clip.skinId = SKINS[0]!.id;
  }
  const nameOf = (id: string): string | null => SKINS.find((skin) => skin.id === id)?.name ?? null;
  return layoutPresetTracksOf(timeline, 1000 / 60, nameOf);
}

/** The Layouts tab over a project with `count` skins besides the default one; what it tells. */
function open(count: number) {
  const ord = {
    invoke: async (channel: string) => ({
      ok: true,
      value: channel === 'library.listSkins' ? SKINS : [],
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
    layoutPresets,
    prefs: () => DEFAULT_PREFS,
    applyPrefs,
    toast,
    changed: () => {},
  }) as unknown as { applyLayoutPreset(stored: StoredLayoutPreset): Promise<void> };
  const apply = (parts: LayoutPresetParts) =>
    tab.applyLayoutPreset({
      id: '1',
      modifiedAt: 0,
      layoutPreset: newLayoutPreset('Mine', parts, '1.0.0', null),
    });
  return { state, toast, applyPrefs, apply };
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
    // Within the limit it is one step.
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
