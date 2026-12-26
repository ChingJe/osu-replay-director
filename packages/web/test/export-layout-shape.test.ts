/** The command line's job of a layout preset that does not fit the replay's project (its shape, its skins). */
import { afterEach, expect, it, vi } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, DEFAULT_SKIN_ID, builtinSceneLooks } from '@ord/core';
import type { FrameShape, LayoutPreset, SkinInfo } from '@ord/core';
import { elementClipsOf, layoutPresetTracksOf } from '@ord/core/edit';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { NO_ONLINE } from '../src/playback/online-play.ts';
import { FACTS, loadProject, projectMemory, saveProject } from './project-fixtures.ts';
import { exportPlay } from './website-play.ts';

vi.mock('../src/export/play-online.ts', () => ({
  replayOnline: async () => ({
    ...{ online: NO_ONLINE, local: null, drawsPlace: undefined },
    lacks: [],
  }),
}));
vi.mock('../src/export/export-play.ts', () => ({
  loadExportPlay: async () => exportPlay(),
  exportPlayFacts: () => FACTS,
}));

const { startExportPage } = await import('../src/export/export-page.ts');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The job of a replay whose project is of `shape`, with `preset` (a built-in one's id) asked for. */
async function jobOf(
  shape: FrameShape,
  preset: string | LayoutPreset,
  skins: readonly SkinInfo[] = [],
): Promise<unknown> {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const store = projectMemory();
  const hash = 'ab'.repeat(16);
  const project = loadProject('k', builtinSceneLooks(), store);
  const timeline = shape === 'vertical' ? { shape, ...project.timeline } : project.timeline;
  saveProject('k', { ...project, timeline }, store);
  const summary = {
    id: 'aaaaaaaaaaaa',
    meta: { plays: [{ kind: 'replay', hash }] },
    modifiedAt: 1,
    bytes: 1,
    damaged: false,
  };
  const answers: Record<string, unknown> = {
    'projects.list': [summary],
    'projects.get': { status: 'ok', project: store.get('k'), version: 2 },
    'settings.read': { portable: null, machine: null, notices: [] },
    'library.listSkins': skins,
  };
  vi.stubGlobal('window', {
    addEventListener: () => {},
    ord: {
      on: () => () => {},
      invoke: async (channel: string) => ({
        ok: true,
        value: channel === 'exportWorker.next' ? null : (answers[channel] ?? []),
      }),
    },
  });
  await startExportPage();
  return window.ordExportPage!.replayJob({
    replayId: `imported:${hash}`,
    beatmap: { setId: 'imported:set', md5: 'cd'.repeat(16) },
    layoutPreset: (typeof preset === 'string'
      ? BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === preset)
      : preset) as never,
  });
}

it.each<[FrameShape, string, string]>([
  [
    'vertical',
    'builtin:arc',
    'This layout preset is for horizontal (16:9) videos, and this project is vertical.',
  ],
  [
    'horizontal',
    'builtin:arc-vertical',
    'This layout preset is for vertical (9:16) videos, and this project is horizontal.',
  ],
])('is refused for a %s project with %s', async (shape, id, error) => {
  expect(await jobOf(shape, id)).toEqual({ error });
});

it.each<[FrameShape, string]>([
  ['vertical', 'builtin:arc-vertical'],
  ['horizontal', 'builtin:arc'],
])('is made for a %s project with %s', async (shape, id) => {
  expect(await jobOf(shape, id)).toMatchObject({ job: { source: { kind: 'replay' } } });
});

it('is refused, saying why, when the tracks of the layout preset bring too many skins', async () => {
  const skins: SkinInfo[] = ['One', 'Two', 'Three', 'Four'].map((name) => ({
    id: `imported:${name.toLowerCase()}`,
    name,
    author: '',
    builtin: false,
  }));
  const { timeline } = loadProject('t', builtinSceneLooks(), projectMemory());
  const drawn = elementClipsOf(timeline).filter((clip) => clip.skinId !== undefined);
  drawn.forEach((clip, index) => {
    clip.skinId = skins[index % skins.length]!.id;
  });
  expect(drawn.some((clip) => clip.skinId === DEFAULT_SKIN_ID)).toBe(false);
  const nameOf = (id: string): string | null => skins.find((skin) => skin.id === id)?.name ?? null;
  const tracks = layoutPresetTracksOf(timeline, 1000 / 60, nameOf);
  const preset = newLayoutPreset('Many skins', { tracks }, '1.0.0', null);
  expect(await jobOf('horizontal', preset, skins)).toEqual({
    error:
      'The layout preset could not be applied. A time line can use at most 4 different skins (counting the ignore-beatmap switches).',
  });
});
