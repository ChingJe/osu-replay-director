/** A skin of the video that cannot be loaded: the export names it, and carries why to the log. */
import { PerPlay } from '@ord/core/edit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { exportAudio } from '../src/export/export-audio.ts';
import { startExportPage } from '../src/export/export-page.ts';
import { createFrameRenderer } from '../src/export/frame-renderer.ts';
import type { LoadedExport } from '../src/export/export-load.ts';

const WHY = new Error('404 ord://files/skin/cursor.png');

vi.mock('../src/export/audio/audio-plan.ts', () => ({
  mixPlanOf: () => null,
  playSounds: () => ({
    ensureSkins: async (_ids: unknown, _load: unknown, onProblem: (...told: unknown[]) => void) =>
      onProblem('imported:abc', WHY),
  }),
}));
vi.mock('../src/export/plan-renderer.ts', () => ({ createPlanGame: async () => ({}) }));
vi.mock('../src/export/play-games.ts', () => ({
  PlayGames: class {
    readonly host = { destroy() {} };
    private readonly input: { onProblem(...told: unknown[]): void };
    constructor(_host: unknown, _look: unknown, input: { onProblem(...told: unknown[]): void }) {
      this.input = input;
    }
    async ensure(): Promise<void> {
      this.input.onProblem('drawn in another skin', 'imported:abc', WHY);
    }
    dispose(): void {}
  },
}));
vi.mock('../src/export/export-load.ts', () => ({
  loadExport: () => Promise.reject(new Error('The video could not be loaded', { cause: WHY })),
}));

const loaded = {
  job: sampleExportJob(),
  plays: new PerPlay({
    play: { play: { data: {} } },
    widgets: { skinNames: new Map([['imported:abc', 'Blue circles']]) },
    told: (message: string) => message,
  }),
} as unknown as LoadedExport;

beforeEach(() => {
  const element = () => ({ style: {}, append() {}, remove() {} });
  vi.stubGlobal('document', { createElement: element, body: element() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  ['heard', () => exportAudio(loaded, async () => {})],
  ['drawn', () => createFrameRenderer(loaded)],
])('is named as in the library when it would be %s, with why it failed', async (_how, make) => {
  await expect(make()).rejects.toMatchObject({
    message: expect.stringMatching(/^The skin “Blue circles” could not be loaded/),
    cause: WHY,
  });
});

it('is told to the log with its cause when the export ends', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const work = [{ id: 'a', job: sampleExportJob(), fileName: 'a.mp4' }];
  const logged: { message: string; detail: string }[] = [];
  vi.stubGlobal('window', {
    ord: {
      on: () => () => {},
      invoke: async (channel: string, request: never) => {
        if (channel === 'app.log') logged.push(request);
        const answers: Record<string, () => unknown> = {
          'exportWorker.next': () => work.shift(),
          'exportWorker.progress': () => ({ cancelled: false }),
        };
        return { ok: true, value: answers[channel]?.() ?? null };
      },
    },
  });
  await startExportPage();
  await vi.waitFor(() => expect(logged).toHaveLength(1));
  expect(logged[0]!.message).toBe('The export failed.');
  expect(logged[0]!.detail).toContain('Caused by: Error: 404 ord://files/skin/cursor.png');
});
