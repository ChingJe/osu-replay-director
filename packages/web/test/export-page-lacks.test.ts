/** What the command line's job of a replay is told to lack of the osu! website. */
import { afterEach, expect, it, vi } from 'vitest';
import { NO_ONLINE } from '../src/playback/online-play.ts';
import { FACTS } from './project-fixtures.ts';
import { exportPlay } from './website-play.ts';

const LACKS = ['One is missing.', 'So is another.'];
vi.mock('../src/export/play-online.ts', () => ({
  replayOnline: async () => ({
    ...{ online: NO_ONLINE, local: null, drawsPlace: undefined },
    lacks: LACKS,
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
