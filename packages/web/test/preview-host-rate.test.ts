/**
 * The preview draws at the display's rate up to 60, whatever the export's is: the picture and
 * the transport use that, the mix (a loop's end, about the output) the export's.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PreviewHostConfig } from '../src/studio/preview/preview-host.ts';

const made = vi.hoisted(() => ({ inputs: [] as { fps: number }[], display: 144 }));
vi.mock('../src/studio/preview/display-rate.ts', async (original) => ({
  ...(await original<typeof import('../src/studio/preview/display-rate.ts')>()),
  currentDisplayRate: () => made.display,
}));
vi.mock('../src/studio/preview/preview-screen.ts', () => ({
  PreviewScreen: {
    create: async (input: { fps: number }) => {
      made.inputs.push(input);
      return {
        dispose: () => {},
        canvas: document.createElement('canvas'),
        sync: () => {},
        draw: async () => undefined,
        waiting: false,
        lost: false,
        sessions: 0,
      };
    },
  },
}));
vi.mock('../src/studio/preview/preview-audio.ts', () => ({
  PreviewAudio: {
    create: async () => {
      throw new Error('no audio output');
    },
  },
}));
vi.mock('../src/prefs/gameplay-look.ts', () => ({ gameplayLook: () => ({}) }));

const { PreviewHost } = await import('../src/studio/preview/preview-host.ts');

interface Inside {
  transport: { config: { frameMs(): number } };
  mixProject(): { frameMs: number };
  lookOf(): unknown;
}

async function started(exportFps: number) {
  made.inputs.length = 0;
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: () => {}, append: () => {}, remove: () => {} }),
  });
  const playback = {
    parts: {},
    session: { widgetFeed: null, widgetSources: {} },
    songUrl: null,
  };
  const config = {
    stage: {
      append: () => {},
      toggleAttribute: () => {},
      removeAttribute: () => {},
      getBoundingClientRect: () => ({ width: 0, height: 0 }),
    },
    state: {
      timeline: { video: [], audio: [], groups: [], clockRate: 1 },
      project: { gameplay: {} },
    },
    facts: {},
    playback: () => playback,
    prefs: () => ({
      export: {
        video: { width: 1280, height: 720, fps: exportFps, motionBlur: { enabled: false } },
      },
    }),
    listenGain: () => 1,
    solo: () => new Set(),
    loop: () => null,
    loudness: { set: () => {} },
    scenes: async () => null,
    toast: () => {},
    changed: () => {},
  } as unknown as PreviewHostConfig;
  const host = new PreviewHost(config);
  vi.spyOn(host as unknown as { projectOf(): unknown }, 'projectOf').mockReturnValue({
    timeline: { video: [{ clips: [] }] },
  });
  vi.spyOn(host as unknown as Inside, 'lookOf').mockReturnValue({
    timeline: { master: {} },
    absent: [],
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  host.setVisible(true);
  await vi.waitFor(() => expect(host.ready).toBe(true));
  return host as unknown as Inside & { stale(): boolean };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  made.display = 144;
});

describe('the rate of the preview', () => {
  it.each([240, 144])('is 60 on a %i Hz display, for the picture and the transport', async (hz) => {
    made.display = hz;
    const host = await started(30);
    expect(made.inputs).toHaveLength(1);
    expect(made.inputs[0]!.fps).toBe(60);
    expect(host.transport.config.frameMs()).toBeCloseTo(1000 / 60, 9);
  });

  it('is 60 on a 60 Hz display', async () => {
    made.display = 60;
    await started(60);
    expect(made.inputs[0]!.fps).toBe(60);
  });

  it('does not follow the export rate: a 30 fps export still previews at 60, and mixes at 30', async () => {
    const host = await started(30);
    expect(made.inputs[0]!.fps).toBe(60);
    expect(host.mixProject().frameMs).toBeCloseTo(1000 / 30, 9);
  });

  it('is not made again when a faster display is found, only when the rate changes', async () => {
    made.display = 60;
    const host = await started(30);
    expect(host.stale()).toBe(false);
    made.display = 144;
    expect(host.stale()).toBe(false);
  });
});
