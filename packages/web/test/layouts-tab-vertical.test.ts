/**
 * Applying and saving layout presets in a vertical (9:16) project: a horizontal one is made smaller
 * and put in the middle, as one step and with nothing of it "Modified"; a vertical one is applied
 * as it is, and not to a horizontal project.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  builtinSceneLooks,
  defaultSkinIni,
  layoutPresetOfShape,
} from '@ord/core';
import type { FrameShape, LayoutPreset, LayoutPresetParts, StoredLayoutPreset } from '@ord/core';
import { elementClipsOf, playfieldClipsOf, timelineRefusal } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import {
  layoutPresetKey,
  LayoutPresetLibrary,
} from '../src/layout-presets/layout-preset-library.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import type { LoadSkinPictures } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
  setFollowsAppliedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import type { StudioProject } from '../src/project/project.ts';
import { styleDefaultBox } from '../src/render/hud/hud-styles.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import type { ToastOptions } from '../src/ui/toast.ts';
import type { FakeElement } from './fake-dom.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

fakeTextMeasuring();

const toasts = vi.hoisted(() => ({
  show: vi.fn<(message: string, kind?: string, options?: ToastOptions) => void>(),
}));
vi.mock('../src/ui/toast.ts', async (original) => ({
  ...(await original<object>()),
  showToast: toasts.show,
}));
vi.mock('../src/layout-presets-ui/save-look.ts', () => ({
  chooseLookToSave: async (input: { now: unknown }) => ({
    name: 'Brand new',
    parts: input.now,
    files: [],
  }),
}));

const TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
  destroy: () => {},
} as unknown as SkinTextures;

/** A box of 800 × 300 near the right edge, which 0.5625 makes 450 × 168.75. */
const BOX = { x: 1100, y: 40, width: 800, height: 300 };

const boxed = (id: string, name = 'Boxed'): StoredLayoutPreset => {
  const tracks = structuredClone(DEFAULT_PRESET_TRACKS);
  for (const track of tracks.video) {
    if ('clips' in track) for (const clip of track.clips) clip.transform.rect = { ...BOX };
  }
  return stored(id, name, { tracks });
};

const stored = (
  id: string,
  name: string,
  parts: LayoutPresetParts,
  shape: FrameShape = 'horizontal',
): StoredLayoutPreset => ({
  id,
  modifiedAt: 0,
  layoutPreset: layoutPresetOfShape(newLayoutPreset(name, parts, '1.0.0', null), shape),
});

function projectOfShape(shape: FrameShape): StudioProject {
  const project = loadProject('replay:1', builtinSceneLooks(), projectMemory());
  return shape === 'horizontal'
    ? project
    : { ...project, timeline: { shape, ...project.timeline } };
}

interface Tab {
  applyBuiltin(id: string, name: string): void;
  applyLayoutPreset(preset: StoredLayoutPreset): Promise<void>;
  revertBuiltin(id: string, name: string): void;
  revertLayoutPreset(preset: StoredLayoutPreset): Promise<void>;
  saveTo(preset: StoredLayoutPreset): Promise<void>;
  saveAsNew(): Promise<void>;
  render(): FakeElement[];
  status(): { name: string | null; modified: boolean };
}

function open(shape: FrameShape, presets: StoredLayoutPreset[] = []) {
  const saves: { id: string | null; layoutPreset: LayoutPreset }[] = [];
  const ord = {
    invoke: async (channel: string, request: (typeof saves)[number]) => {
      if (channel !== 'layoutPresets.save') return { ok: true, value: [] };
      saves.push(request);
      return { ok: true, value: { ...request, id: request.id ?? '99', modifiedAt: 0 } };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
  const state = newState(projectOfShape(shape));
  const layoutPresets = new LayoutPresetLibrary();
  layoutPresets.layoutPresets = presets;
  layoutPresets.loaded = true;
  layoutPresets.refresh = async () => {};
  const loads = vi.fn<LoadSkinPictures>(async () => ({
    textures: TEXTURES,
    ini: defaultSkinIni(),
  }));
  const toast = vi.fn();
  const statusChanged = vi.fn();
  const tab = new LayoutsTab({
    state,
    bins: { isOpen: () => true, setOpen: () => {} },
    layoutPresets,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast,
    changed: () => {},
    skinPictures: loads,
    statusChanged: statusChanged,
  }) as unknown as Tab;
  return { state, tab, toast, loads, saves, statusChanged };
}

const elementOf = (timeline: EditTimeline, type: string): ElementClip =>
  elementClipsOf(timeline).find((clip) => clip.type === type)!;

beforeEach(() => {
  toasts.show.mockReset();
  forgetLayoutPreset();
  forgetLayoutPreset('vertical');
  setFollowsAppliedLayoutPreset(true);
});
afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('a horizontal layout preset in a vertical project', () => {
  it('puts every element at 56 % in the middle, in one step that Undo takes back', async () => {
    const preset = boxed('1');
    const file = JSON.stringify(preset);
    const { state, tab } = open('vertical', [preset]);
    const before = state.committed;
    await tab.applyLayoutPreset(preset);
    const { timeline } = state.committed;
    expect(timeline.shape).toBe('vertical');
    expect(timelineRefusal(timeline)).toBeNull();
    for (const track of DEFAULT_PRESET_TRACKS.video) {
      if (!('clips' in track)) continue;
      for (const clip of timeline.video.find(({ id }) => id === track.id)!.clips) {
        if (clip.kind !== 'element') throw new Error(clip.kind);
        expect(clip.transform.rect, clip.type).toEqual({
          x: 1100 * 0.5625,
          y: 40 * 0.5625 + 656.25,
          width: 450,
          height: 168.75,
        });
        expect(clip.anchor).toBe('center');
      }
    }
    // The horizontal playfield, 1152 × 864 at 384, 126.
    expect(playfieldClipsOf(timeline)[0]!.transform.rect).toEqual({
      x: 216,
      y: 727.125,
      width: 648,
      height: 486,
    });
    expect(timeline.video[0]!.name).toBe('Blurred background');
    state.undo();
    expect(state.committed).toEqual(before);
    expect(JSON.stringify(preset)).toBe(file);
  });

  it('says so with an Undo, and is not modified until something is changed', async () => {
    const preset = boxed('1');
    const { state, tab } = open('vertical', [preset]);
    const before = state.committed;
    await tab.applyLayoutPreset(preset);
    const [message, , options] = toasts.show.mock.calls.at(-1)!;
    expect(message).toMatch(/^“Boxed” applied, scaled down to 56% and centred/);
    expect(tab.status()).toEqual({ name: 'Boxed', modified: false });
    const clip = elementOf(state.committed.timeline, 'score').id;
    await state.edit({ op: 'setProperty', clip, property: 'position', at: null, value: [5, 5] });
    expect(tab.status().modified).toBe(true);
    state.undo();
    options!.action!.run();
    expect(state.committed).toEqual(before);
  });

  it('asks the skin where it puts the elements that have no box, once', async () => {
    const preset = stored('1', 'Skinned', { tracks: DEFAULT_PRESET_TRACKS });
    const { state, tab, loads } = open('vertical', [preset]);
    await tab.applyLayoutPreset(preset);
    expect(elementOf(state.committed.timeline, 'score').transform.rect).not.toBeNull();
    const asked = loads.mock.calls.length;
    expect(asked).toBeGreaterThan(0);
    await tab.applyLayoutPreset(preset);
    expect(loads).toHaveBeenCalledTimes(asked);
    expect(tab.status().modified).toBe(false);
    // A project opened with it applied has not asked yet: nothing is called modified until then.
    const later = open('vertical', [preset]);
    later.state.reset(state.committed);
    expect(later.tab.status()).toEqual({ name: 'Skinned', modified: false });
    await vi.waitFor(() => expect(later.statusChanged).toHaveBeenCalled());
    expect(later.loads).toHaveBeenCalled();
    expect(later.tab.status().modified).toBe(false);
  });

  it('tells the elements a skin that cannot be read would have placed', async () => {
    const { state } = open('vertical');
    const { styles } = state.editContext();
    const fitter = new PresetFitter(
      new SkinBoxes(async () => {
        throw new Error('gone');
      }),
      () => styles,
    );
    const look = { parts: { tracks: DEFAULT_PRESET_TRACKS } };
    const { timeline } = state.committed;
    await fitter.prepare(look, timeline, []);
    const { unplaced } = fitter.partsFor(look, timeline, [])!;
    const clips = DEFAULT_PRESET_TRACKS.video.flatMap((track) =>
      'clips' in track ? track.clips : [],
    );
    expect(unplaced).toContain(clips.find(({ type }) => type === 'score')!.id);
  });

  it('says which skin could not be read, and asks for it again the next time', async () => {
    const preset = stored('1', 'Skinned', { tracks: DEFAULT_PRESET_TRACKS });
    const { state, tab, loads, statusChanged } = open('vertical', [preset]);
    const told = () => toasts.show.mock.calls.at(-1)!.slice(0, 2);
    loads.mockRejectedValue(new Error('gone'));
    await tab.applyLayoutPreset(preset);
    expect(elementOf(state.committed.timeline, 'score').transform.rect).toBeNull();
    expect(told()).toEqual([expect.stringMatching(/ skin .* could not be read/), 'warning']);
    statusChanged.mockClear();
    expect(tab.status().modified).toBe(false);
    await vi.waitFor(() => expect(statusChanged).toHaveBeenCalled());
    const asked = loads.mock.calls.length;
    for (let redraw = 0; redraw < 3; redraw++) expect(tab.status().modified).toBe(false);
    expect(loads).toHaveBeenCalledTimes(asked);
    loads.mockResolvedValue({ textures: TEXTURES, ini: defaultSkinIni() });
    await tab.applyLayoutPreset(preset);
    expect(elementOf(state.committed.timeline, 'score').transform.rect).not.toBeNull();
    expect(told()[1]).toBe('success');
  });

  it('asks for the skin again when it is a built-in one too', async () => {
    const { id, name } = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.name === 'Stable+')!;
    const { state, tab, loads } = open('vertical');
    loads.mockRejectedValue(new Error('gone'));
    tab.applyBuiltin(id, name);
    await vi.waitFor(() => expect(toasts.show).toHaveBeenCalledOnce());
    expect(toasts.show.mock.calls[0]![1]).toBe('warning');
    const unplaced = () =>
      elementClipsOf(state.committed.timeline).filter((clip) => clip.transform.rect === null);
    const before = unplaced().length;
    loads.mockResolvedValue({ textures: TEXTURES, ini: defaultSkinIni() });
    tab.applyBuiltin(id, name);
    await vi.waitFor(() => expect(toasts.show).toHaveBeenCalledTimes(2));
    expect(toasts.show.mock.calls[1]![1]).toBe('success');
    expect(unplaced().length).toBeLessThan(before);
  });

  it('is compared with the project also after the skin of another one could not be drawn', async () => {
    const [first, second] = ['1', '2'].map((id) =>
      stored(id, `Skinned ${id}`, { tracks: structuredClone(DEFAULT_PRESET_TRACKS) }),
    );
    const made = open('vertical', [first!, second!]);
    await made.tab.applyLayoutPreset(second!);
    const opened = open('vertical', [first!, second!]);
    const { state, tab, loads, statusChanged } = opened;
    loads.mockResolvedValueOnce({ textures: null as never, ini: defaultSkinIni() });
    state.reset({ ...made.state.committed, layoutPresetId: layoutPresetKey('1') });
    expect(tab.status().modified).toBe(false);
    await vi.waitFor(() => expect(statusChanged).toHaveBeenCalled());
    const clip = elementOf(made.state.committed.timeline, 'score').id;
    await made.state.edit({ op: 'setProperty', clip, property: 'opacity', at: null, value: 0.5 });
    state.reset(made.state.committed);
    tab.status();
    await vi.waitFor(() => expect(tab.status()).toEqual({ name: 'Skinned 2', modified: true }));
  });

  it('applied again changes nothing more', async () => {
    const preset = boxed('1');
    const { state, tab } = open('vertical', [preset]);
    await tab.applyLayoutPreset(preset);
    const once = structuredClone(state.committed.timeline);
    await tab.applyLayoutPreset(preset);
    expect(state.committed.timeline).toEqual(once);
  });

  it('is applied when it is a built-in one too', async () => {
    const { id, name } = BUILTIN_LAYOUT_PRESETS[0]!;
    const { state, tab } = open('vertical');
    tab.applyBuiltin(id, name);
    await vi.waitFor(() => expect(state.committed.layoutPresetId).toBe(id));
    expect(tab.status()).toEqual({ name, modified: false });
  });

  it.each(BUILTIN_LAYOUT_PRESETS.map((preset) => [preset.name, preset] as const))(
    'looks the same after %s as in a project that had none',
    async (_name, before) => {
      const apply = async (
        { state, tab }: ReturnType<typeof open>,
        { id, name }: typeof before,
      ) => {
        tab.applyBuiltin(id, name);
        await vi.waitFor(() => expect(state.committed.layoutPresetId).toBe(id));
      };
      for (const after of BUILTIN_LAYOUT_PRESETS) {
        const [fresh, used] = [open('vertical'), open('vertical')];
        await apply(fresh, after);
        await apply(used, before);
        await apply(used, after);
        const { timeline } = used.state.committed;
        expect(timeline.video, after.name).toEqual(fresh.state.committed.timeline.video);
        expect(timeline.links, after.name).toEqual(fresh.state.committed.timeline.links);
        expect(used.tab.status(), after.name).toEqual({ name: after.name, modified: false });
      }
    },
  );

  it('adds its text clear of the elements in a vertical style, which have no box of their own', async () => {
    const { id, name } = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.name === 'Arc')!;
    const { state, tab } = open('vertical');
    tab.applyBuiltin(id, name);
    await vi.waitFor(() => expect(state.committed.layoutPresetId).toBe(id));
    const clips = elementClipsOf(state.committed.timeline);
    const text = clips.find(({ type }) => type === 'text')!.transform.rect!;
    const own = clips.filter((clip) => clip.styleId.endsWith('-vertical'));
    expect(own.length).toBeGreaterThan(0);
    for (const clip of own) {
      expect(clip.transform.rect, clip.type).toBeNull();
      const box = styleDefaultBox(clip, 'vertical')!;
      const apart = box.y + box.height <= text.y || text.y + text.height <= box.y;
      expect(apart, clip.type).toBe(true);
    }
  });

  it('keeps an added text that the user wrote other words in', async () => {
    const [arc, plain] = ['Arc', 'Stable+'].map((name) =>
      BUILTIN_LAYOUT_PRESETS.find((preset) => preset.name === name)!,
    );
    const { state, tab } = open('vertical');
    tab.applyBuiltin(plain!.id, plain!.name);
    await vi.waitFor(() => expect(state.committed.layoutPresetId).toBe(plain!.id));
    const { timeline } = state.committed;
    const video = timeline.video.map((track) => ({
      ...track,
      clips: track.clips.map((clip) =>
        clip.id === 'vertical-player-text' && clip.kind === 'element'
          ? { ...clip, options: { ...clip.options, text: 'Mine' } }
          : clip,
      ),
    }));
    state.commit({ timeline: { ...timeline, video } }, 'Mine');
    tab.applyBuiltin(arc!.id, arc!.name);
    await vi.waitFor(() => expect(state.committed.layoutPresetId).toBe(arc!.id));
    const kept = state.committed.timeline.video.find(({ id }) => id === 'vertical-player');
    expect(kept?.clips).toMatchObject([{ options: { text: 'Mine' } }]);
  });

  it('is not saved over: the look is saved as a new, vertical one', async () => {
    const preset = boxed('1');
    const { tab, saves } = open('vertical', [preset]);
    await tab.applyLayoutPreset(preset);
    await tab.saveTo(preset);
    expect(saves).toHaveLength(1);
    expect(saves[0]!.id).toBeNull();
    expect(saves[0]!.layoutPreset.shape).toBe('vertical');
    expect(saves[0]!.layoutPreset.manifest.name).toBe('Brand new');
  });
});

describe('a vertical layout preset', () => {
  const vertical = (): StoredLayoutPreset => ({
    ...boxed('2', 'Tall'),
    layoutPreset: layoutPresetOfShape(boxed('2', 'Tall').layoutPreset, 'vertical'),
  });

  it('is applied to a vertical project as it is, taking away what a horizontal one put in', async () => {
    const tall = vertical();
    const { state, tab, toast } = open('vertical', [boxed('1'), tall]);
    const names = (): string[] => state.committed.timeline.video.map((track) => track.name);
    const before = names();
    await tab.applyLayoutPreset(boxed('1'));
    expect(names()).toContain('Blurred background');
    await tab.applyLayoutPreset(tall);
    expect(names()).toEqual(before);
    expect(elementOf(state.committed.timeline, 'score').transform.rect).toEqual(BOX);
    const pictures = state.committed.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'background');
    expect(pictures.every((clip) => clip.transform.rect === null)).toBe(true);
    expect(toast).toHaveBeenLastCalledWith('Applied Tall', 'success');
    expect(tab.status()).toEqual({ name: 'Tall', modified: false });
  });

  it('saved from a project with a horizontal picture gives another project the same one', async () => {
    const wide = boxed('1');
    const first = open('vertical', [wide]);
    await first.tab.applyLayoutPreset(wide);
    await first.tab.saveAsNew();
    const { layoutPreset } = first.saves[0]!;
    const kept: StoredLayoutPreset = { id: '3', modifiedAt: 0, layoutPreset };
    const second = open('vertical', [kept]);
    await second.tab.applyLayoutPreset(kept);
    expect(second.state.committed.timeline).toEqual(first.state.committed.timeline);
    expect(second.tab.status()).toEqual({ name: 'Brand new', modified: false });
  });

  it.each([
    ['larger', 'scale', 1.2],
    ['lower', 'position', [0, 100]],
    ['cut by the user', 'crop', [0.1, 0.4, 0.1, 0.4]],
  ] as const)(
    'gives the same picture when the play in it was made %s',
    async (_, property, value) => {
      const wide = boxed('1');
      const first = open('vertical', [wide]);
      await first.tab.applyLayoutPreset(wide);
      const clip = playfieldClipsOf(first.state.committed.timeline)[0]!.id;
      await first.state.edit({ op: 'setProperty', clip, property, at: null, value } as never);
      await first.tab.saveAsNew();
      const { layoutPreset } = first.saves[0]!;
      const kept: StoredLayoutPreset = { id: '3', modifiedAt: 0, layoutPreset };
      const second = open('vertical', [kept]);
      await second.tab.applyLayoutPreset(kept);
      expect(second.state.committed.timeline).toEqual(first.state.committed.timeline);
      const { timeline } = first.state.committed;
      await first.tab.applyLayoutPreset(kept);
      expect(first.state.committed.timeline).toEqual(timeline);
    },
  );

  it('takes away what a horizontal one put in also where that was cut', async () => {
    const wide = boxed('1');
    const { state, tab } = open('vertical', [wide]);
    const plain = state.committed.timeline.video.map((track) => track.id);
    await tab.applyLayoutPreset(wide);
    const added = () =>
      state.committed.timeline.video.filter((track) => track.id.startsWith('vertical-'));
    const clips = added().map((track) => track.clips[0]!.id);
    const at = elementClipsOf(state.committed.timeline).find(({ id }) => clips.includes(id))!.start;
    const split = { op: 'split', clips, at: at + 1000, alone: false } as const;
    expect(await state.edit(split)).toMatchObject({ ok: true });
    expect(added().map((track) => track.clips.length)).toEqual([2, 2, 2]);
    const cut = structuredClone(state.committed.timeline);
    await tab.applyLayoutPreset(wide);
    expect(state.committed.timeline).toEqual(cut);
    await tab.applyLayoutPreset(vertical());
    expect(state.committed.timeline.video.map((track) => track.id)).toEqual(plain);
  });

  it('changes nothing of a horizontal project, and says why', async () => {
    const tall = vertical();
    const { state, tab, toast } = open('horizontal', [tall]);
    const before = state.committed;
    await tab.applyLayoutPreset(tall);
    expect(state.committed).toBe(before);
    expect(toast.mock.calls).toEqual([[expect.stringMatching(/vertical \(9:16\)/), 'error']]);
  });

  /** What projects of the two shapes start from. */
  const chosen = () => [selectedLayoutPreset()?.id, selectedLayoutPreset('vertical')?.id];

  it('is made the one vertical versions start from, and only that', async () => {
    const { tab } = open('vertical', [vertical()]);
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    await tab.applyLayoutPreset(vertical());
    expect(chosen()).toEqual(['builtin:showcase', layoutPresetKey('2')]);
    expect(selectedLayoutPreset('vertical')!.name).toBe('Tall');
    tab.applyBuiltin('builtin:riso-vertical', 'Riso Vertical');
    expect(chosen()).toEqual(['builtin:showcase', 'builtin:riso-vertical']);
  });

  it('leaves both choices when it is saved, reverted to, or applied with the switch off', async () => {
    const { tab, state } = open('vertical', [vertical()]);
    rememberLayoutPreset({ id: 'builtin:arc-vertical', name: 'Arc Vertical' }, 'vertical');
    const kept = [undefined, 'builtin:arc-vertical'];
    await tab.saveAsNew();
    await tab.saveTo(vertical());
    await tab.revertLayoutPreset(vertical());
    tab.revertBuiltin('builtin:riso-vertical', 'Riso Vertical');
    expect(chosen()).toEqual(kept);
    setFollowsAppliedLayoutPreset(false);
    await tab.applyLayoutPreset(vertical());
    expect(state.committed.layoutPresetId).toBe(layoutPresetKey('2'));
    expect(chosen()).toEqual(kept);
  });

  it('leaves both choices alone when a horizontal one is made smaller', async () => {
    const { tab } = open('vertical');
    rememberLayoutPreset({ id: 'builtin:showcase', name: 'Showcase' });
    rememberLayoutPreset({ id: 'builtin:arc-vertical', name: 'Arc Vertical' }, 'vertical');
    await tab.applyLayoutPreset(boxed('1'));
    await tab.applyLayoutPreset(stored('3', 'Cards', { scenes: builtinSceneLooks() }));
    expect(chosen()).toEqual(['builtin:showcase', 'builtin:arc-vertical']);
  });

  it('has the mark on its row when vertical versions start from it', () => {
    installFakeDom();
    const marks = (tab: Tab) =>
      tab
        .render()
        .flatMap((node) => allOf(node, '[data-layout-preset]'))
        .flatMap((row) =>
          allOf(row, '.studio-layout-preset__start').map((mark) => [
            row.getAttribute('data-layout-preset'),
            mark.getAttribute('data-tip'),
            mark.getAttribute('aria-label'),
          ]),
        );
    const tip =
      'New vertical versions start from this layout preset. Change it in Settings › Playback.';
    const { tab } = open('vertical', [boxed('1'), vertical()]);
    expect(marks(tab)).toEqual([]);
    tab.applyBuiltin('builtin:block-vertical', 'Block Vertical');
    expect(marks(tab)).toEqual([['builtin:block-vertical', tip, tip]]);
    rememberLayoutPreset({ id: layoutPresetKey('2'), name: 'Tall' }, 'vertical');
    expect(marks(tab)).toEqual([[layoutPresetKey('2'), tip, tip]]);
    // One that is horizontal by now has no mark, and a horizontal project marks no vertical one.
    rememberLayoutPreset({ id: layoutPresetKey('1'), name: 'Boxed' }, 'vertical');
    expect(marks(tab)).toEqual([]);
    expect(marks(open('horizontal', [boxed('1'), vertical()]).tab)).toEqual([]);
  });

  it('is what saving a vertical project makes, and saved over with its shape', async () => {
    const tall = vertical();
    const { tab, saves } = open('vertical', [tall]);
    await tab.saveAsNew();
    await tab.applyLayoutPreset(tall);
    await tab.saveTo(tall);
    expect(saves.map(({ id, layoutPreset }) => [id, layoutPreset.shape])).toEqual([
      [null, 'vertical'],
      ['2', 'vertical'],
    ]);
  });
});

describe('saving a look as a name that is taken', () => {
  const named = (id: string, shape: FrameShape): StoredLayoutPreset =>
    stored(id, ' brand NEW', { tracks: DEFAULT_PRESET_TRACKS }, shape);

  it.each([
    ['vertical', 'horizontal'],
    ['horizontal', 'vertical'],
  ] as const)('by one of the other shape saves nothing in a %s project', async (shape, other) => {
    const { tab, toast, saves } = open(shape, [named('1', other)]);
    await tab.saveAsNew();
    expect(saves).toEqual([]);
    expect(toast.mock.calls).toEqual([[expect.stringMatching(`a ${other} layout`), 'error']]);
  });

  it('replaces the one of its own shape', async () => {
    const { tab, saves } = open('vertical', [named('1', 'horizontal'), named('2', 'vertical')]);
    await tab.saveAsNew();
    expect(saves.map(({ id, layoutPreset }) => [id, layoutPreset.shape])).toEqual([
      ['2', 'vertical'],
    ]);
  });
});

describe('a horizontal project', () => {
  it('takes a horizontal layout preset as it did, reading no skin', async () => {
    const preset = boxed('1');
    const { state, tab, toast, loads, saves } = open('horizontal', [preset]);
    await tab.applyLayoutPreset(preset);
    expect(elementOf(state.committed.timeline, 'score').transform.rect).toEqual(BOX);
    expect(toast).toHaveBeenLastCalledWith('Applied Boxed', 'success');
    expect(toasts.show).not.toHaveBeenCalled();
    await tab.saveAsNew();
    expect(saves[0]!.layoutPreset).not.toHaveProperty('shape');
    expect(loads).not.toHaveBeenCalled();
  });
});

describe('the list of layout presets', () => {
  const tall = (id: string, name: string): StoredLayoutPreset => ({
    ...boxed(id, name),
    layoutPreset: layoutPresetOfShape(boxed(id, name).layoutPreset, 'vertical'),
  });

  /** The sections by title: the names of their rows, each with what it says at its right. */
  function sections(tab: Tab): Record<string, string[]> {
    const nodes = tab.render();
    const titles = nodes.filter((node) => node.getAttribute('data-bin') !== null);
    return Object.fromEntries(
      titles.map((head) => {
        const body = nodes.find(
          (node) => node.getAttribute('data-bin-body') === head.getAttribute('data-bin'),
        )!;
        const rows = allOf(body, '[data-layout-preset]').map((row) => {
          const name = allOf(row, '.studio-layout-preset__name')[0]!.textContent;
          const fit = allOf(row, '.studio-layout-preset__desc')
            .map((node) => node.textContent)
            .filter((text) => !text.startsWith('Saved'));
          return [name, ...fit].join(' | ');
        });
        return [allOf(head, '.studio-bin__name')[0]!.textContent, rows];
      }),
    );
  }
  const note = (tab: Tab): string[] =>
    tab
      .render()
      .filter((node) => node.getAttribute('data-studio') === 'vertical-layouts')
      .map((node) => node.textContent);
  const verticals = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === 'vertical').map(
    ({ name }) => name,
  );
  const builtins = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === undefined).map(
    ({ name }) => name,
  );

  beforeEach(() => installFakeDom());
  afterEach(() => vi.unstubAllGlobals());

  it('has the vertical ones first in a vertical project, and says the others shrink', () => {
    const { tab } = open('vertical', [boxed('1', 'Wide'), tall('2', 'Tall')]);
    expect(sections(tab)).toEqual({
      Vertical: [...verticals, 'Tall'],
      Horizontal: [...builtins, 'Wide'].map((name) => `${name} | Shrinks to 56%`),
    });
    expect(note(tab)).toEqual([]);
  });

  it('leaves the vertical ones out in a horizontal project, and counts them', () => {
    const wide = boxed('1', 'Wide');
    const { tab } = open('horizontal', [wide, tall('2', 'Tall'), tall('3', 'Taller')]);
    expect(sections(tab)).toEqual({ 'Built-in': builtins, Mine: ['Wide'] });
    expect(note(tab)).toEqual([`${verticals.length + 2} vertical layouts are in 9:16 projects`]);
    expect(tab.render().at(-1)!.getAttribute('data-studio')).toBe('vertical-layouts');
    expect(note(open('horizontal', [wide]).tab)).toEqual([
      `${verticals.length} vertical layouts are in 9:16 projects`,
    ]);
  });
});
