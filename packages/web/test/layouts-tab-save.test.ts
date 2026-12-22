/**
 * Saving and applying from the Layouts tab: a name a layout preset of the user's has replaces it
 * (it keeps its id), saving to one is one click and saves the whole time line as it is, and
 * applying one to a project whose clips were cut keeps their times.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, builtinSceneLooks } from '@ord/core';
import type { LayoutPreset, LayoutPresetParts, StoredLayoutPreset } from '@ord/core';
import { skinClipsOf } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { takeAbsentSkins } from '../src/skin/absent-skins.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';
import { quietFor } from '../../../test-support/timing.ts';

const asks = vi.hoisted(() => ({
  apply: vi.fn<(stored: StoredLayoutPreset, run: (parts: string[]) => void) => void>(),
  save: vi.fn<
    (input: { replaces(name: string): boolean; now: LayoutPresetParts }) => Promise<unknown>
  >(),
}));

vi.mock('../src/layout-presets-ui/layout-preset-dialogs.ts', async (original) => ({
  ...(await original<object>()),
  openApplyDialog: asks.apply,
}));
vi.mock('../src/layout-presets-ui/save-look.ts', () => ({ chooseLookToSave: asks.save }));

const SCENES = builtinSceneLooks();

interface Saved {
  id: string | null;
  layoutPreset: LayoutPreset;
}

/** The main process: keeps what `layoutPresets.save` is asked, and answers the other calls with nothing. */
function page(saved: Saved[], skins: unknown[] = []): void {
  const ord = {
    invoke: async (channel: string, request: Saved) => {
      if (channel === 'layoutPresets.save') {
        saved.push(request);
        return {
          ok: true,
          value: { id: request.id ?? 'new-1', modifiedAt: 0, layoutPreset: request.layoutPreset },
        };
      }
      if (channel === 'app.info') return { ok: true, value: { version: '1.2.3' } };
      if (channel === 'assets.list') return { ok: true, value: [] };
      if (channel === 'library.listSkins') return { ok: true, value: skins };
      return { ok: true, value: [] };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
}

function stored(id: string, name: string, parts: LayoutPreset['parts']): StoredLayoutPreset {
  const layoutPreset = newLayoutPreset(name, parts, '1.0.0', null);
  layoutPreset.manifest.author = 'Ann';
  layoutPreset.manifest.description = 'Mine';
  return { id, modifiedAt: 0, layoutPreset };
}

function setup(presets: StoredLayoutPreset[], skins: unknown[] = []) {
  const saved: Saved[] = [];
  page(saved, skins);
  const toast = vi.fn();
  const layoutPresets = new LayoutPresetLibrary();
  layoutPresets.layoutPresets = presets;
  layoutPresets.refresh = async () => {};
  const state = newState(loadProject('replay:1', SCENES, projectMemory()));
  const tab = new LayoutsTab({
    state,
    bins: { isOpen: () => true, setOpen: () => {} },
    skinPictures: () => Promise.reject(new Error('no skins in this test')),
    statusChanged: () => {},
    layoutPresets,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast,
    changed: () => {},
  }) as unknown as {
    readonly skinsRead: Promise<void>;
    readonly look: { changesOf(preset: Pick<LayoutPreset, 'parts'>): string[] };
    saveAsNew(): Promise<void>;
    saveTo(stored: StoredLayoutPreset): Promise<void>;
    applyLayoutPreset(stored: StoredLayoutPreset): Promise<void>;
    applyDialog(stored: StoredLayoutPreset): void;
  };
  return { tab, saved, toast, state };
}

beforeEach(() => {
  asks.save.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('saving the look as a new layout preset', () => {
  it('replaces the layout preset that has the name (case and spaces do not count), keeping its id', async () => {
    const mine = stored('7', 'Channel look', { tracks: DEFAULT_PRESET_TRACKS });
    const { tab, saved, toast, state } = setup([mine, stored('8', 'Other', {})]);
    let asked: ((name: string) => boolean) | null = null;
    asks.save.mockImplementation(async (input) => {
      asked = input.replaces;
      return { name: 'channel LOOK', parts: { tracks: DEFAULT_PRESET_TRACKS }, files: [] };
    });
    await tab.saveAsNew();
    // The dialog is told which names replace: the user's, not the built-in ones.
    expect(asked!('CHANNEL look ')).toBe(true);
    expect(asked!('Other')).toBe(true);
    expect(asked!('Showcase')).toBe(false);
    expect(asked!('')).toBe(false);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.id).toBe('7');
    expect(saved[0]!.layoutPreset.manifest.name).toBe('channel LOOK');
    expect(saved[0]!.layoutPreset.manifest.author).toBe('Ann');
    expect(saved[0]!.layoutPreset.manifest.description).toBe('Mine');
    expect(toast.mock.calls[0]![0]).toBe('Replaced layout preset channel LOOK');
    expect(state.project.layoutPresetId).toBe('layoutPreset:7');
  });

  it('makes a new layout preset for a name nobody has, also when a built-in one has it', async () => {
    const { tab, saved, toast } = setup([stored('7', 'Channel look', {})]);
    asks.save.mockResolvedValue({
      name: BUILTIN_LAYOUT_PRESETS[0]!.name,
      parts: { tracks: DEFAULT_PRESET_TRACKS },
      files: [],
    });
    await tab.saveAsNew();
    expect(saved[0]!.id).toBeNull();
    expect(toast.mock.calls[0]![0]).toBe(`Saved layout preset ${BUILTIN_LAYOUT_PRESETS[0]!.name}`);
  });
});

describe('saving to a layout preset', () => {
  it('is one click: no dialog, the whole time line, and only the parts it had', async () => {
    const mine = stored('7', 'Channel look', { tracks: DEFAULT_PRESET_TRACKS });
    const { tab, saved, state } = setup([mine]);
    // The user cut a HUD clip in two and turned a track's eye off.
    const track = state.project.timeline.video.find((entry) =>
      entry.clips.some((clip) => clip.kind === 'element' && clip.type === 'pp'),
    )!;
    const timeline = structuredClone(state.project.timeline);
    const edited = timeline.video.find((entry) => entry.id === track.id)!;
    const first = edited.clips[0] as ElementClip;
    const second = structuredClone(first);
    second.id = 'pp-cut';
    first.duration = 4000;
    second.start = first.start + 5000;
    second.duration = 3000;
    edited.clips.push(second);
    edited.disabled = true;
    state.commit({ timeline }, 'cut');
    await tab.saveTo(mine);
    expect(asks.save).not.toHaveBeenCalled();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.id).toBe('7');
    expect(Object.keys(saved[0]!.layoutPreset.parts)).toEqual(['tracks']);
    const out = saved[0]!.layoutPreset.parts.tracks!.video.find(
      (entry) => 'id' in entry && entry.id === track.id,
    )!;
    expect(out).toMatchObject({ disabled: true });
    expect('clips' in out ? out.clips.map((clip) => clip.id) : []).toEqual(['pp-1', 'pp-cut']);
  });
});

describe('saving while the project’s skin cannot be read and its name is not known', () => {
  const LOST = 'stable:Lost';
  const ICONS = 'lazer:icons';

  /** The tab on a project whose clips, cards and thumbnail are in such skins, and a preset of it as it was. */
  async function lost() {
    const listed = [
      { id: LOST, name: 'Lost', author: '', builtin: false },
      { id: ICONS, name: 'Icons', author: '', builtin: false },
    ];
    const { state, tab: before, saved: first } = setup([], listed);
    const timeline = structuredClone(state.project.timeline);
    for (const clip of skinClipsOf(timeline)) {
      if (clip.kind === 'playfield') clip.look.skinId = LOST;
      else if (clip.kind === 'element') clip.skinId = LOST;
    }
    const scenes = structuredClone(state.project.scenes);
    scenes.results[0] = { ...scenes.results[0]!, skinId: ICONS };
    for (const clip of timeline.video.flatMap((track) => track.clips)) {
      if (clip.kind === 'scene' && clip.scene === 'results') clip.skinId = ICONS;
    }
    const thumbnail = { ...state.project.thumbnail, skinId: ICONS };
    state.commit({ timeline, scenes, thumbnail }, 'Skin');
    await before.skinsRead;
    asks.save.mockImplementation(async (input) => ({ name: 'Mine', parts: input.now, files: [] }));
    await before.saveAsNew();
    const mine: StoredLayoutPreset = {
      id: '7',
      modifiedAt: 0,
      layoutPreset: structuredClone(first[0]!.layoutPreset),
    };
    takeAbsentSkins(
      new Map(
        [LOST, ICONS].map((id) => [id, { state: 'away', name: null, reason: 'off' }] as const),
      ),
    );
    const now = setup([mine]);
    const { timeline: own, scenes: cards, thumbnail: thumb } = state.project;
    now.state.commit({ timeline: own, scenes: cards, thumbnail: thumb }, 'Skin');
    await now.tab.skinsRead;
    return { ...now, mine };
  }

  afterEach(() => {
    takeAbsentSkins(new Map([LOST, ICONS].map((id) => [id, { state: 'here', name: id }] as const)));
  });

  it('keeps every name the preset has, and every skin the project has', async () => {
    const { tab, state, saved, mine } = await lost();
    const before = structuredClone(state.project);
    expect(JSON.stringify(mine.layoutPreset.parts)).toMatch(/"Lost".*"Icons"/s);
    expect(tab.look.changesOf(mine.layoutPreset)).toEqual([]);
    await tab.saveTo(mine);
    expect(saved[0]!.layoutPreset.parts).toEqual(mine.layoutPreset.parts);
    const { timeline, scenes, thumbnail } = state.project;
    expect({ timeline, scenes, thumbnail }).toEqual({
      timeline: before.timeline,
      scenes: before.scenes,
      thumbnail: before.thumbnail,
    });
  });

  it('keeps them also when a new layout preset replaces it by its name', async () => {
    const { tab, saved, mine } = await lost();
    await tab.saveAsNew();
    expect(saved[0]!.id).toBe('7');
    expect(saved[0]!.layoutPreset.parts).toEqual(mine.layoutPreset.parts);
  });

  it('writes none in a new layout preset, and the project keeps its skins', async () => {
    const { tab, state, saved } = await lost();
    const before = structuredClone(state.project);
    asks.save.mockImplementation(async (input) => ({ name: 'New', parts: input.now, files: [] }));
    await tab.saveAsNew();
    const { parts } = saved[0]!.layoutPreset;
    expect(saved[0]!.id).toBeNull();
    expect(parts.skin).toBeUndefined();
    expect(JSON.stringify(parts)).not.toMatch(/Lost|Icons|\\u0000/);
    expect(state.project.scenes).toEqual(before.scenes);
    expect(state.project.timeline).toEqual(before.timeline);
    expect(state.project.thumbnail).toEqual(before.thumbnail);
  });
});

describe('applying a layout preset to a project', () => {
  it('keeps the times of the clips the user cut and says what it did', async () => {
    const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:showcase')!;
    const mine = stored('7', 'Showcase copy', { tracks: preset.parts.tracks });
    const { tab, state, toast } = setup([mine]);
    const timeline = structuredClone(state.project.timeline);
    const pp = timeline.video.find((entry) => entry.id === 'pp')!;
    const clip = pp.clips[0] as ElementClip;
    clip.start += 1000;
    clip.duration = 3000;
    state.commit({ timeline }, 'trim');
    const before = state.project.timeline.video.find((entry) => entry.id === 'pp')!.clips;
    await tab.applyLayoutPreset(mine);
    const after = state.project.timeline.video.find((entry) => entry.id === 'pp')!.clips;
    expect(after.map((c) => [c.id, c.start])).toEqual(before.map((c) => [c.id, c.start]));
    expect((after[0] as ElementClip).duration).toBe(3000);
    expect(String(toast.mock.calls[0]![0])).toMatch(/^Applied Showcase copy/);
  });

  it('makes the project one of the layout preset when the dialog applies every part, so Save to goes there', async () => {
    const a = stored('1', 'A', { tracks: DEFAULT_PRESET_TRACKS });
    const b = stored('2', 'B', { tracks: BUILTIN_LAYOUT_PRESETS[1]!.parts.tracks });
    const { tab, state, saved } = setup([a, b]);
    state.commit({ layoutPresetId: 'layoutPreset:1' }, 'start');
    asks.apply.mockImplementation((entry, run) => run(Object.keys(entry.layoutPreset.parts)));
    tab.applyDialog(b);
    await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:2'));
    await tab.saveTo(b);
    expect(saved.map((entry) => entry.id)).toEqual(['2']);
  });

  it('keeps the project’s layout preset when the dialog applies only some parts', async () => {
    const a = stored('1', 'A', { tracks: DEFAULT_PRESET_TRACKS });
    const b = stored('2', 'B', {
      tracks: BUILTIN_LAYOUT_PRESETS[1]!.parts.tracks,
      scenes: BUILTIN_LAYOUT_PRESETS[1]!.parts.scenes,
    });
    const { tab, state } = setup([a, b]);
    state.commit({ layoutPresetId: 'layoutPreset:1' }, 'start');
    asks.apply.mockImplementation((_entry, run) => run(['tracks']));
    tab.applyDialog(b);
    await vi.waitFor(() => expect(state.project.timeline).not.toBe(undefined));
    // The applied preset must not go on to replace the project's own preset id.
    await quietFor(20);
    expect(state.project.layoutPresetId).toBe('layoutPreset:1');
  });
});

describe('saving before the library’s skins are read', () => {
  const MINE = { id: 'imported:mine', name: 'My Skin', author: '', builtin: false };

  it('keeps the name of the skin of a clip’s mod icons, as the list is waited for', async () => {
    const { tab, saved, state } = setup([stored('7', 'Channel look', {})], [MINE]);
    const board = state.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.type === 'leaderboard')!;
    state.edit({ op: 'setLook', clips: [board.id], styleId: 'builtin:leaderboard.arc' });
    state.edit({ op: 'setModIcons', clips: [board.id], skinId: MINE.id });
    // Saved at once, before the tab has had the list.
    asks.save.mockImplementation(async (input) => {
      const now = (input as unknown as { now: { tracks: unknown } }).now;
      return { name: 'Skin look', parts: { tracks: now.tracks }, files: [] };
    });
    await tab.saveAsNew();
    expect(JSON.stringify(saved[0]!.layoutPreset.parts.tracks)).toContain('"skinName":"My Skin"');
  });
});
