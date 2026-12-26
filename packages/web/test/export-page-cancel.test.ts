/**
 * An export cancelled while it loads ends at once, and what it was loading is let go of before
 * the next job is taken.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import type { LoadedExport } from '../src/export/export-load.ts';

const load = vi.hoisted(() => ({
  finish: (_: unknown): void => {},
}));

vi.mock('../src/export/export-load.ts', () => ({
  loadExport: () =>
    new Promise((resolve) => {
      load.finish = resolve;
    }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('a cancel is seen while the job loads', async () => {
  const work = [{ id: 'a', job: sampleExportJob(), fileName: 'a.mp4' }];
  const asked: string[] = [];
  let cancelled = false;
  const answers: Record<string, () => unknown> = {
    'exportWorker.next': () => work.shift() ?? null,
    'exportWorker.progress': () => ({ cancelled }),
  };
  vi.stubGlobal('window', {
    ord: {
      on: () => () => {},
      invoke: async (channel: string) => {
        asked.push(channel);
        return { ok: true, value: answers[channel]?.() ?? null };
      },
    },
  });
  const count = (channel: string): number => asked.filter((name) => name === channel).length;
  const { startExportPage } = await import('../src/export/export-page.ts');
  await startExportPage();
  await vi.waitFor(() => expect(count('exportWorker.progress')).toBeGreaterThan(0));
  cancelled = true;
  await vi.waitFor(() => expect(count('exportWorker.fail')).toBe(1), { timeout: 5000 });
  // The load is still under way: no other job starts, and what comes of it is let go of.
  expect(count('exportWorker.next')).toBe(1);
  const releasePictures = vi.fn();
  load.finish({
    releasePictures,
    plays: { first: { play: { play: { data: { storyboard: null } } } } },
  } as unknown as LoadedExport);
  await vi.waitFor(() => expect(count('exportWorker.next')).toBe(2));
  expect(releasePictures).toHaveBeenCalledOnce();
  expect(count('exportWorker.finish')).toBe(0);
});
