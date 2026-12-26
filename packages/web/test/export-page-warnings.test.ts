/**
 * The warnings an export ends with: the elements and cards it is without come first, so that a
 * list too long to keep loses the others.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { MAX_EXPORT_WARNINGS } from '@ord/core';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { until } from '../../../test-support/timing.ts';

const made = vi.hoisted(() => ({
  loaded: [] as string[],
  audio: [] as string[],
  drawn: [] as string[],
  leftOut: [] as string[],
}));
vi.mock('../src/export/export-load.ts', () => ({
  loadExport: async () => ({
    frameCount: 1,
    firstFrame: 0,
    warnings: made.loaded,
    releasePictures: () => {},
    plays: { first: { play: { play: { data: { storyboard: null } } } } },
  }),
}));
vi.mock('../src/export/encode/video-encoder.ts', () => ({
  createExportEncoder: async () => ({
    addAudio: async () => {},
    endAudio: async () => {},
    addFrame: async () => {},
    finish: async () => {},
    cancel: () => {},
  }),
}));
vi.mock('../src/export/export-audio.ts', () => ({
  exportAudio: async (
    _loaded: unknown,
    _send: unknown,
    options: { onWarning(message: string): void },
  ) => {
    for (const message of made.audio) options.onWarning(message);
  },
}));
vi.mock('../src/export/frame-renderer.ts', () => ({
  createFrameRenderer: async () => ({
    adapter: null,
    canvas: {},
    warnings: made.drawn,
    leftOut: made.leftOut,
    render: async () => {},
    dispose: () => {},
  }),
}));
vi.mock('../src/export/test-hook.ts', () => ({
  AudioRecorder: class {
    add(): void {}
    finish(): void {}
  },
  exposeExportHook: () => {},
  recordAudioHash: () => {},
  recordFrameHash: () => {},
  recordMixPlan: () => {},
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The warnings the export page hands over for one job. */
async function finished(): Promise<string[]> {
  vi.resetModules();
  vi.stubGlobal('__ORD_TEST_HOOKS__', false);
  vi.spyOn(console, 'info').mockImplementation(() => {});
  const work = [{ id: 'a', job: sampleExportJob(), fileName: 'a.mp4' }];
  let handed: string[] | null = null;
  vi.stubGlobal('window', {
    addEventListener: () => {},
    ord: {
      on: () => () => {},
      invoke: async (channel: string, args: { warnings?: string[] }) => {
        if (channel === 'exportWorker.finish') handed = args.warnings!;
        const answers: Record<string, unknown> = {
          'exportWorker.next': work.shift() ?? null,
          'exportWorker.progress': { cancelled: false },
          'settings.read': { portable: null, machine: null, notices: [] },
        };
        return { ok: true, value: answers[channel] ?? null };
      },
    },
  });
  const { startExportPage } = await import('../src/export/export-page.ts');
  await startExportPage();
  await until(() => handed !== null, { what: 'the end of the export' });
  return handed!;
}

it('hands over what was not drawn before the other warnings', async () => {
  Object.assign(made, {
    loaded: ['A file is missing.'],
    audio: ['A sound is missing.'],
    drawn: ['A style is not installed.'],
    leftOut: ['Combo is not drawn.'],
  });
  expect(await finished()).toEqual([
    'Combo is not drawn.',
    'A file is missing.',
    'A sound is missing.',
    'A style is not installed.',
  ]);
});

it('ends a list too long to keep with how many it leaves out', async () => {
  const lines = (name: string, count: number) =>
    Array.from({ length: count }, (_, k) => `${name} ${k + 1}.`);
  Object.assign(made, {
    loaded: lines('File', 15),
    audio: [],
    drawn: [],
    leftOut: lines('Element', 8),
  });
  const handed = await finished();
  expect(handed).toHaveLength(MAX_EXPORT_WARNINGS);
  expect(handed.slice(0, 8)).toEqual(lines('Element', 8));
  expect(handed.at(-1)).toBe('and 4 more');
});
