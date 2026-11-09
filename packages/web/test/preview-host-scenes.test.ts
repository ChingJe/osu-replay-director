/**
 * The preview host asks for the scene data of a play soon after the project is shown, when its
 * clips have a card or a failure effect, and not before a frame shows one: the data and the
 * views made from it are then there when the playhead gets to a card. The picture, the sound and
 * the project are fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewHostConfig } from '../src/studio/preview/preview-host.ts';

vi.mock('../src/studio/preview/preview-screen.ts', () => ({
  PreviewScreen: {
    create: async () => ({
      dispose: () => {},
      canvas: null,
      sync: () => {},
      draw: async () => undefined,
      waiting: false,
      lost: false,
      sessions: 0,
    }),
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
const { needsSceneData } = await import('../src/studio/preview/scene-need.ts');

/** A time line with the clips of the given kinds on its main track. */
function timelineOf(...kinds: string[]): unknown {
  return { video: [{ clips: kinds.map((kind) => ({ kind })) }] };
}

async function started(kinds: string[]) {
  const scenes = vi.fn(async () => null);
  const config = {
    stage: { append: () => {}, toggleAttribute: () => {}, removeAttribute: () => {} },
    state: { timeline: { video: [], audio: [], groups: [], clockRate: 1 } },
    facts: {},
    playback: () => ({
      parts: {},
      session: { widgetFeed: null, widgetSources: {} },
      songUrl: null,
    }),
    prefs: () => ({
      export: { video: { width: 1280, height: 720, fps: 60, motionBlur: { enabled: false } } },
    }),
    listenGain: () => 1,
    hudHidden: () => false,
    solo: () => new Set(),
    loop: () => null,
    loudness: { set: () => {} },
    scenes,
    toast: () => {},
    changed: () => {},
  } as unknown as PreviewHostConfig;
  const host = new PreviewHost(config);
  vi.spyOn(host as unknown as { projectOf(): unknown }, 'projectOf').mockReturnValue({
    timeline: timelineOf(...kinds),
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  host.setVisible(true);
  await vi.waitFor(() => expect(host.ready).toBe(true));
  return { host, scenes };
}

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: () => {}, append: () => {}, remove: () => {} }),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the clips that need the scene data', () => {
  it('are a card or a failure effect on any track', () => {
    const need = (...kinds: string[]) => needsSceneData(timelineOf(...kinds) as never);
    expect(need('gameplay', 'scene')).toBe(true);
    expect(need('fail')).toBe(true);
    expect(need('gameplay', 'element')).toBe(false);
    expect(need()).toBe(false);
    expect(
      needsSceneData({ video: [{ clips: [] }, { clips: [{ kind: 'scene' }] }] } as never),
    ).toBe(true);
  });
});

describe('the scene data of the preview', () => {
  it('is asked for soon after the project is shown when its clips have a card, before a frame shows one', async () => {
    const { host, scenes } = await started(['gameplay', 'scene']);
    vi.useFakeTimers();
    host.tick();
    expect(scenes).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).toHaveBeenCalledTimes(1);
  });

  it('is asked for when the clips have a failure effect', async () => {
    const { host, scenes } = await started(['gameplay', 'fail']);
    vi.useFakeTimers();
    host.tick();
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).toHaveBeenCalledTimes(1);
  });

  it('is not asked for by a project with no card, which asks the website for nothing', async () => {
    const { host, scenes } = await started(['gameplay']);
    vi.useFakeTimers();
    host.tick();
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).not.toHaveBeenCalled();
  });

  it('is not asked for once the host is gone', async () => {
    const { host, scenes } = await started(['gameplay', 'scene']);
    vi.useFakeTimers();
    host.tick();
    host.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).not.toHaveBeenCalled();
  });
});
