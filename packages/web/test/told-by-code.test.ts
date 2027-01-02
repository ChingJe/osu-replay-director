/** Failures that reach the page as part of an answer are told by their code, as those of a call are. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { startExportPage } from '../src/export/export-page.ts';
import { IpcCallError } from '../src/ipc.ts';
import { importSummary } from '../src/messages.ts';
import { problemOfFailedWrite } from '../src/save-problems.ts';
import { startImports } from '../src/studio/media/import/add-files.ts';
import { copyIntoLibrary } from '../src/studio/media/media-links.ts';

const RAW = 'EIO: /home/me/Library/x';
const TOLD = 'Something went wrong in the application.';
const error = { code: 'INTERNAL', message: RAW } as const;

vi.mock('../src/assets/import-jobs.ts', async (original) => ({
  ...(await original<typeof import('../src/assets/import-jobs.ts')>()),
  trackImport: (job: object, ended: (end: object) => void) => ended({ job, asset: null, error }),
}));
vi.mock('../src/assets/asset-catalogue.ts', async (original) => ({
  ...(await original<typeof import('../src/assets/asset-catalogue.ts')>()),
  refreshAssets: async () => new Map(),
}));
vi.mock('../src/export/export-load.ts', () => ({
  loadExport: () => Promise.reject(new IpcCallError(error.code, error.message)),
}));

function answering(answers: Record<string, () => unknown>): Array<[string, unknown]> {
  const asked: Array<[string, unknown]> = [];
  vi.stubGlobal('window', {
    ord: {
      on: () => () => {},
      invoke: async (channel: string, request: unknown) => {
        asked.push([channel, request]);
        return { ok: true, value: answers[channel]?.() ?? null };
      },
    },
  });
  return asked;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a failure the page is not to show', () => {
  it('is general for an import into the library', () => {
    expect(importSummary([{ path: '/a/x.osz', ok: false, error }])).toEqual([
      { text: `x.osz: ${TOLD}`, kind: 'error' },
    ]);
  });

  it('is general for a media file that could not be imported or copied', async () => {
    answering({
      'media.import': () => ({ jobs: [{ token: 't', jobId: 'j' }] }),
      'media.copyLinked': () => ({ jobId: 'j' }),
    });
    const toast = vi.fn();
    const host = { toast } as unknown as Parameters<typeof startImports>[0];
    await copyIntoLibrary(host, 'a'.repeat(64), 'a.mp4');
    expect(toast).toHaveBeenLastCalledWith(`a.mp4 could not be copied. ${TOLD}`, 'error');
    await startImports(host, [{ name: 'b.mp4', token: 't' }] as never, []);
    await vi.waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith(`b.mp4 could not be imported. ${TOLD}`, 'error'),
    );
  });

  it('is general for an export', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const work = [{ id: 'a', job: sampleExportJob(), fileName: 'a.mp4' }];
    const asked = answering({
      'exportWorker.next': () => work.shift(),
      'exportWorker.progress': () => ({ cancelled: false }),
    });
    await startExportPage();
    await vi.waitFor(() =>
      expect(asked).toContainEqual(['exportWorker.fail', { id: 'a', message: TOLD }]),
    );
  });

  it('is general for changes that could not be saved', () => {
    expect(problemOfFailedWrite('The project', new IpcCallError(error.code, RAW)).detail).toBe(
      'The project could not be saved (Something went wrong in the application). The changes are kept until you close the app; they are written when the problem is gone.',
    );
  });
});

it('changes to a file of a newer version are not said to be written later', () => {
  const sentence =
    'This project was made by a newer version of osu-replay-director. Update the app to open it.';
  expect(problemOfFailedWrite('The project', new IpcCallError('NEWER_VERSION', sentence))).toEqual({
    short: 'Not saved — a newer version of the app made the file.',
    detail: `${sentence} The file is not written over, so the changes are lost when you close the app.`,
  });
});

it('changes refused over a file changed elsewhere are not said to be written later', () => {
  const sentence =
    'The settings file can be read now, perhaps because it has finished syncing. Restart the app to use it; until then it is not written over.';
  expect(
    problemOfFailedWrite('The settings', new IpcCallError('CHANGED_ELSEWHERE', sentence)),
  ).toEqual({
    short: 'Not saved — the file was changed elsewhere.',
    detail: `${sentence} The changes made here are not written, so they are lost when you close the app.`,
  });
});
