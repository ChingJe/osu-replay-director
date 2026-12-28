/**
 * The preview draws at the rate the setting chooses (a fixed 30 or 60, the display's or the
 * export's): the picture and the transport use that, the mix (a loop's end, about the output)
 * always the export's.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PreviewHostConfig } from '../src/studio/preview/preview-host.ts';

const made = vi.hoisted(() => ({
  inputs: [] as { fps: number }[],
  display: 144,
  choice: 60 as 30 | 60 | 'export' | 'display',
  exportFps: 30,
}));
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
const { PreviewSource } = await import('../src/studio/preview/preview-source.ts');
const { UndrawnLog } = await import('../src/render/pack/undrawn.ts');

interface Inside {
  transport: { config: { frameMs(): number } };
  source: InstanceType<typeof PreviewSource>;
  config: PreviewHostConfig;
}

const mixRate = ({ source, config }: Inside): number =>
  source.mix(config.playback() as never).frameMs;

async function started(exportFps: number, choice: typeof made.choice = 60) {
  made.choice = choice;
  made.exportFps = exportFps;
  made.inputs.length = 0;
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: () => {}, append: () => {}, remove: () => {} }),
  });
  const playback = {
    parts: { data: { storyboard: null } },
    session: { widgetFeed: null, widgetSources: {} },
    songUrl: null,
    others: [],
  };
  const config = {
    undrawn: new UndrawnLog(),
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
        video: {
          width: 1280,
          height: 720,
          fps: made.exportFps,
          motionBlur: { enabled: false },
        },
      },
      performance: { previewRate: made.choice },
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
  vi.spyOn(PreviewSource.prototype, 'project').mockReturnValue({
    timeline: { video: [{ clips: [] }] },
  } as never);
  vi.spyOn(PreviewSource.prototype as unknown as { look(): unknown }, 'look').mockReturnValue({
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
  it.each([240, 144, 60])(
    'is 60 by default on a %i Hz display, for the picture and the transport',
    async (hz) => {
      made.display = hz;
      const host = await started(30);
      expect(made.inputs).toHaveLength(1);
      expect(made.inputs[0]!.fps).toBe(60);
      expect(host.transport.config.frameMs()).toBeCloseTo(1000 / 60, 9);
    },
  );

  it('is 30 when chosen, on any display', async () => {
    made.display = 240;
    const host = await started(60, 30);
    expect(made.inputs[0]!.fps).toBe(30);
    expect(host.transport.config.frameMs()).toBeCloseTo(1000 / 30, 9);
  });

  it.each([60, 144, 240])('follows a %i Hz display when chosen', async (hz) => {
    made.display = hz;
    const host = await started(30, 'display');
    expect(made.inputs[0]!.fps).toBe(hz);
    expect(host.transport.config.frameMs()).toBeCloseTo(1000 / hz, 9);
  });

  it.each([30, 60])('follows a %i fps export when chosen', async (fps) => {
    made.display = 144;
    await started(fps, 'export');
    expect(made.inputs[0]!.fps).toBe(fps);
  });

  it('does not follow the export otherwise: a 30 fps export still previews at 60, and mixes at 30', async () => {
    const host = await started(30);
    expect(made.inputs[0]!.fps).toBe(60);
    expect(mixRate(host)).toBeCloseTo(1000 / 30, 9);
  });

  it('mixes at the export rate even when the preview follows the display', async () => {
    made.display = 144;
    const host = await started(30, 'display');
    expect(mixRate(host)).toBeCloseTo(1000 / 30, 9);
  });

  it('is made again when the choice, the export rate or (for the display) the display changes', async () => {
    made.display = 60;
    const host = await started(30);
    expect(host.stale()).toBe(false);
    made.choice = 30;
    expect(host.stale()).toBe(true);
    made.choice = 60;
    expect(host.stale()).toBe(false);
    made.choice = 'export';
    expect(host.stale()).toBe(true);
    made.choice = 60;
    made.display = 144;
    // A faster display changes nothing for a fixed rate.
    expect(host.stale()).toBe(false);
  });

  it('follows a display found later only when it is the display that is followed', async () => {
    made.display = 60;
    const host = await started(30, 'display');
    expect(host.stale()).toBe(false);
    made.display = 144;
    expect(host.stale()).toBe(true);
  });

  it('follows a change of the export rate only when it is the export that is followed', async () => {
    const host = await started(30, 'export');
    expect(host.stale()).toBe(false);
    made.exportFps = 60;
    expect(host.stale()).toBe(true);
  });

  it('does not follow a change of the export rate when the rate is fixed', async () => {
    const host = await started(30, 60);
    made.exportFps = 120;
    expect(host.stale()).toBe(false);
  });
});
