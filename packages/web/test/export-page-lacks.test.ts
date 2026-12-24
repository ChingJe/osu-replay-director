/**
 * The osu! website in the command line's job of a replay: what it is told to lack, and the data
 * its project keeps.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { builtinSceneLooks } from '@ord/core';
import { NO_ONLINE } from '../src/playback/online-play.ts';
import { FACTS, loadProject, projectMemory, saveProject } from './project-fixtures.ts';
import { exportPlay } from './website-play.ts';

const LACKS = ['One is missing.', 'So is another.'];
const replayOnline = vi.fn(async () => ({
  ...{ online: NO_ONLINE, local: null, drawsPlace: undefined },
  lacks: LACKS,
}));
vi.mock('../src/export/play-online.ts', () => ({ replayOnline }));
vi.mock('../src/export/export-play.ts', () => ({
  loadExportPlay: async () => exportPlay(),
  exportPlayFacts: () => FACTS,
}));

const { startExportPage } = await import('../src/export/export-page.ts');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('is made all the same, with each of them in its notes', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const answers: Record<string, unknown> = {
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
  const made = await window.ordExportPage!.replayJob({
    replayId: `imported:${'ab'.repeat(16)}`,
    beatmap: { setId: 'imported:set', md5: 'cd'.repeat(16) },
  });
  expect(made).toMatchObject({ job: { source: { kind: 'replay' } } });
  expect((made as { notes: string[] }).notes).toEqual(expect.arrayContaining(LACKS));
});

it('reads the data its project keeps', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const website = JSON.parse(
    readFileSync(new URL('../../core/test/fixtures/kept-website-1.json', import.meta.url), 'utf-8'),
  ) as unknown;
  const store = projectMemory();
  const replay = `imported:${'ab'.repeat(16)}`;
  saveProject('k', { ...loadProject('k', builtinSceneLooks(), store), website } as never, store);
  const summary = {
    id: 'aaaaaaaaaaaa',
    meta: { plays: [{ kind: 'replay', hash: 'ab'.repeat(16) }] },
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
  await window.ordExportPage!.replayJob({
    replayId: replay,
    beatmap: { setId: 'imported:set', md5: 'cd'.repeat(16) },
  });
  expect(replayOnline).toHaveBeenLastCalledWith(
    replay,
    expect.anything(),
    expect.anything(),
    expect.anything(),
    website,
  );
});
