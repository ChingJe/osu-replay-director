/**
 * The preview host and the shared loudness reading: a host that was replaced before its sound
 * came up (or failed to) must not write over the reading of the host that replaced it, nor tell
 * of a measure that failed after it was given up. The picture, the sound, the mix, the transport
 * and the project are fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewHostConfig } from '../src/studio/preview/preview-host.ts';
import { LoudnessStatus } from '../src/studio/preview/loudness-status.ts';
import { quietFor, until } from '../../../test-support/timing.ts';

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
      return { dispose: () => {}, setVolume: () => {} };
    },
  },
}));
vi.mock('../src/prefs/gameplay-look.ts', () => ({ gameplayLook: () => ({}) }));
const mixing = vi.hoisted(() => ({
  /** The mix the host made last; null before it made one. */
  made: null as { dispose(): void } | null,
  /** What a measure of the mix settles with. */
  measure: null as Promise<void> | null,
}));
vi.mock('../src/studio/preview/preview-mix.ts', () => ({
  PreviewMix: class {
    readonly gain = 1;
    readonly gainKnown = true;
    constructor() {
      mixing.made = this;
    }
    analyze = () => mixing.measure!;
    refreshLoudness = () => mixing.measure!;
    targetChanged(): void {}
    dispose(): void {}
  },
}));
vi.mock('../src/studio/preview/preview-transport.ts', () => ({
  PreviewTransport: class {
    readonly playing = false;
    readonly waitingForGain = false;
    invalidate(): void {}
    pause(): void {}
    dispose(): void {}
  },
}));

const { PreviewHost } = await import('../src/studio/preview/preview-host.ts');
const { PreviewSource } = await import('../src/studio/preview/preview-source.ts');
const { UndrawnLog } = await import('../src/render/pack/undrawn.ts');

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
    undrawn: new UndrawnLog(),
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
      others: [],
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
  vi.spyOn(PreviewSource.prototype, 'project').mockReturnValue({} as never);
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
  /** A host shown until it has made its mix, whose measures settle with `measuring`. */
  async function measuringHost() {
    sound.gate = gate();
    sound.asked = () => {};
    mixing.made = null;
    const measuring = gate();
    mixing.measure = measuring.promise;
    const made = setUp();
    made.host.setVisible(true);
    sound.gate.resolve();
    await until(() => mixing.made !== null, { what: 'the host made its mix' });
    return { ...made, measuring };
  }

  it('says nothing of a measure that fails because its files were closed', async () => {
    const { host, measuring } = await measuringHost();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    host.analyzeLoudness();
    host.dispose();
    measuring.reject(new Error('The file was closed.'));
    await quietFor(20);
    expect(logged).not.toHaveBeenCalled();
  });

  it('still says that a measure failed when the host is not given up', async () => {
    const { host, measuring } = await measuringHost();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    host.analyzeLoudness();
    measuring.reject(new Error('The file was closed.'));
    await until(() => logged.mock.calls.length > 0, { what: 'the failure was told' });
    expect(logged).toHaveBeenCalledTimes(1);
    host.dispose();
  });
});
