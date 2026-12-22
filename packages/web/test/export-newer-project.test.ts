/** The command line's job of a replay whose project a newer version saved last. */
import { afterEach, expect, it, vi } from 'vitest';
import { startExportPage } from '../src/export/export-page.ts';

const HASH = 'ab'.repeat(16);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('is refused with why, not made in the default look', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const project = {
    id: 'aaaaaaaaaaaa',
    meta: null,
    modifiedAt: 1,
    bytes: 1,
    damaged: true,
    newer: { plays: [{ kind: 'replay', hash: HASH }] },
  };
  const answers: Record<string, unknown> = {
    'projects.list': [project],
    'settings.read': { portable: null, machine: null, notices: [] },
  };
  vi.stubGlobal('window', {
    addEventListener: () => {},
    ord: {
      on: () => () => {},
      invoke: async (channel: string) => ({ ok: true, value: answers[channel] ?? null }),
    },
  });
  await startExportPage();
  const made = await window.ordExportPage!.replayJob({
    replayId: `imported:${HASH}`,
    beatmap: { setId: 'imported:set', md5: 'cd'.repeat(16) },
  });
  expect(made).toEqual({
    error:
      'This project was made by a newer version of osu-replay-director. Update the app to open it.',
  });
});
