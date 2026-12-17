/**
 * The preview host and the shared loudness reading: a host that was replaced before its sound
 * came up (or failed to) must not write over the reading of the host that replaced it. The
 * picture, the sound and the project are fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewHostConfig } from '../src/studio/preview/preview-host.ts';
import { LoudnessStatus } from '../src/studio/preview/loudness-status.ts';
import { quietFor } from '../../../test-support/timing.ts';

const sound = vi.hoisted(() => ({
  /** Settles the sound the host asks for: a rejection is a computer with no audio output. */
  /** Called when the host asks for the sound. */
  asked: () => {},
  /** The listening volume the host asked the sound to be made at. */
  madeAt: null as number | null,
  gate: null as {
    resolve: () => void;
    reject: (error: Error) => void;
    promise: Promise<void>;
  } | null,
}));

// The display is not measured here: its animation frames do not come on the tests' clock.
vi.mock('../src/studio/preview/display-rate.ts', async (original) => ({
  ...(await original<typeof import('../src/studio/preview/display-rate.ts')>()),
  currentDisplayRate: () => 60,
}));
vi.mock('../src/studio/preview/preview-screen.ts', () => ({
  PreviewScreen: {
    create: async () => ({ dispose: () => {}, canvas: document.createElement('canvas') }),
  },
}));
vi.mock('../src/studio/preview/preview-audio.ts', () => ({
  PreviewAudio: {
    create: async (volume: number) => {
      sound.madeAt = volume;
      sound.asked();
      await sound.gate!.promise;
      return { dispose: () => {} };
    },
  },
}));
vi.mock('../src/prefs/gameplay-look.ts', () => ({ gameplayLook: () => ({}) }));

const { PreviewHost } = await import('../src/studio/preview/preview-host.ts');

function gate(): NonNullable<typeof sound.gate> {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { resolve, reject, promise };
}

function setUp() {
  const loudness = new LoudnessStatus();
  const config = {
    stage: {
      append: () => {},
      toggleAttribute: () => {},
      removeAttribute: () => {},
      getBoundingClientRect: () => ({ width: 0, height: 0 }),
    },
    state: { timeline: { video: [] }, project: { gameplay: {} } },
    facts: {},
    playback: () => ({
      parts: { data: { storyboard: null } },
      session: { widgetFeed: null, widgetSources: {} },
      songUrl: null,
    }),
    prefs: () => ({
      export: { video: { width: 1280, height: 720, fps: 60, motionBlur: { enabled: false } } },
      performance: { previewRate: 60 },
    }),
    loudness,
    listenGain: () => 0.2,
    toast: () => {},
    changed: () => {},
  } as unknown as PreviewHostConfig;
  const host = new PreviewHost(config);
  // The project is not what these tests are about.
  vi.spyOn(host as unknown as { projectOf(): unknown }, 'projectOf').mockReturnValue({});
  return { host, loudness };
}

beforeEach(() => {
  // The host makes one element to hold the picture; nothing here needs a page.
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: () => {}, append: () => {}, remove: () => {} }),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a preview host that makes its sound', () => {
  it('has it made at the listening volume, so that it is not heard at full level at first', async () => {
    sound.gate = gate();
    sound.madeAt = null;
    const { host } = setUp();
    const asked = new Promise<void>((done) => {
      sound.asked = done;
    });
    host.setVisible(true);
    await asked;
    expect(sound.madeAt).toBe(0.2);
    sound.gate.resolve();
    host.dispose();
  });
});

describe('a preview host that has no sound', () => {
  it('says nothing can be measured', async () => {
    sound.gate = gate();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host, loudness } = setUp();
    const asked = new Promise<void>((done) => {
      sound.asked = done;
    });
    host.setVisible(true);
    await asked;
    sound.gate.reject(new Error('no audio output'));
    await vi.waitFor(() => expect(loudness.reading).toEqual({ state: 'unavailable' }));
  });

  it('leaves the reading alone when it was replaced before its sound failed', async () => {
    sound.gate = gate();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host, loudness } = setUp();
    const asked = new Promise<void>((done) => {
      sound.asked = done;
    });
    host.setVisible(true);
    await asked;
    // The video's size changed: this host is disposed, and the new one starts the reading over.
    host.dispose();
    loudness.set({ state: 'measuring', progress: null });
    sound.gate.reject(new Error('no audio output'));
    // The rejection of the disposed host's reading must not touch the new host's loudness.
    await quietFor(20);
    expect(loudness.reading).toEqual({ state: 'measuring', progress: null });
  });
});

describe('a preview host that was given up while it measured', () => {
  it('says nothing of a measure that fails because its files were closed', async () => {
    sound.gate = gate();
    const { host } = setUp();
    const measuring = gate();
    const fake = {
      analyze: () => measuring.promise,
      refreshLoudness: () => measuring.promise,
      dispose: () => {},
    };
    (host as unknown as { mix: unknown }).mix = fake;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    host.analyzeLoudness();
    host.dispose();
    measuring.reject(new Error('The file was closed.'));
    await quietFor(20);
    expect(logged).not.toHaveBeenCalled();
  });

  it('still says that a measure failed when the host is not given up', async () => {
    sound.gate = gate();
    const { host } = setUp();
    const measuring = gate();
    (host as unknown as { mix: unknown }).mix = {
      analyze: () => measuring.promise,
      refreshLoudness: () => measuring.promise,
      dispose: () => {},
    };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    host.analyzeLoudness();
    measuring.reject(new Error('The file was closed.'));
    await quietFor(20);
    expect(logged).toHaveBeenCalledTimes(1);
    host.dispose();
  });
});
