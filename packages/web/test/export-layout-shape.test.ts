/** The command line's job of a layout preset made for the other shape than the replay's project. */
import { afterEach, expect, it, vi } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, builtinSceneLooks } from '@ord/core';
import type { FrameShape } from '@ord/core';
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

/** The job of a replay whose project is of `shape`, with the built-in preset `id` asked for. */
async function jobOf(shape: FrameShape, id: string): Promise<unknown> {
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
    layoutPreset: BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === id) as never,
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
