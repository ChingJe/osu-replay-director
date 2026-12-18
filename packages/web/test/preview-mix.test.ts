/**
 * What `PreviewMix` hands the sound: the song and the samples reach the worker even when a
 * mixing is given up while they are decoded, each of them once even when two mixings decode them
 * together, an edit near a loop's end keeps the loop, and the media sounds are read by windows.
 */
import { describe, expect, it, vi } from 'vitest';
import type { MeasureChunk } from '../src/studio/preview/audio-protocol.ts';
import { mediaMemory } from '../src/render/media/media-memory.ts';
import { SparsePcm } from '../src/render/media/sparse-pcm.ts';
import { decoding } from './preview-mix-mocks.ts';
import {
  decoded,
  deferred,
  flush,
  measureOnce,
  pcm,
  reset,
  setUp,
  untilMicrotasks,
} from './preview-mix-support.ts';
import { newTimeline } from './project-fixtures.ts';

vi.mock(
  '../src/export/audio/mix-key.ts',
  async () => (await import('./preview-mix-mocks.ts')).mixKeyModule,
);
vi.mock(
  '../src/export/export-audio.ts',
  async () => (await import('./preview-mix-mocks.ts')).exportAudioModule,
);
vi.mock(
  '../src/export/audio/audio-plan.ts',
  async () => (await import('./preview-mix-mocks.ts')).audioPlanModule,
);
vi.mock(
  '../src/export/audio/media-sources.ts',
  async () => (await import('./preview-mix-mocks.ts')).mediaSourcesModule,
);

describe('what the preview mix hands the sound', () => {
  it('hands over the song and samples a given-up mixing decoded, with the next mixing', async () => {
    reset();
    const { mix, added, begun } = setUp();
    const first = mix.begin(0, 'seek', null);
    await flush();
    // A second mixing starts while the files are decoded: the first is given up.
    const second = mix.begin(500, 'seek', null);
    await decoded('song', 'hit');
    await Promise.all([first, second]);
    expect(added).toHaveLength(1);
    expect(added[0]!.music).not.toBeUndefined();
    expect(added[0]!.music).not.toBeNull();
    expect(added[0]!.keys).toEqual(['hit']);
    expect(begun).toHaveLength(1);
    // Each file was decoded once, concurrently with the other.
    expect(decoding.asked.sort()).toEqual(['hit', 'song']);
  });

  it('keeps the loop when an edit is mixed again from past its end', async () => {
    reset();
    const { mix, begun } = setUp();
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await mix.begin(4100, 'splice', { in: 2000, out: 4000 });
    const start = begun.at(-1)!;
    expect(start.loop).not.toBeNull();
    expect(start.first.fromFrame).toBeLessThan((4000 * 48_000) / 1000);
  });

  it('hands each file over once when a mixing and a measure decode it together', async () => {
    reset();
    const { mix, added } = setUp({ normalize: -14 });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    decoding.plans.whole = ['hit', 'late'];
    const first = mix.begin(100, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    // The measure of the whole mix waits for 'late'; a mixing that needs it too starts meanwhile.
    await untilMicrotasks(() => decoding.asked.includes('late'));
    decoding.plans.range = ['hit', 'late'];
    const second = mix.begin(200, 'seek', null);
    await flush();
    decoding.waiting.get('late')!(pcm());
    await second;
    await flush();
    const keys = added.flatMap((entry) => entry.keys);
    expect(keys.sort()).toEqual(['hit', 'late']);
    expect(added.filter((entry) => entry.music !== undefined)).toHaveLength(1);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('the windows of media sounds', () => {
  it('reach the worker once each, as copies, and are told of before they are sent', async () => {
    reset();
    const { mix, windows, begun } = setUp();
    decoding.sparse = { key: 'ord://asset/x', needed: [0, 1] };
    const first = mix.begin(100, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    // The worker is told of the sound (empty), then given the windows needed.
    expect(windows[0]).toMatchObject({
      key: 'ord://asset/x',
      frames: 1_000_000,
      added: [],
      drop: [],
    });
    expect(windows.flatMap((entry) => entry.added)).toEqual([0, 1]);
    expect(begun).toHaveLength(1);
    // A mixing again needs the same windows: the worker has them.
    const count = windows.length;
    const second = mix.begin(300, 'seek', null);
    await flush();
    await second;
    expect(windows.slice(count).flatMap((entry) => entry.added)).toEqual([]);
  });
});

describe('a sound of a media file that cannot be played', () => {
  it('is told to the user once, and the rest of the preview plays', async () => {
    reset();
    const told: string[] = [];
    const { mix, begun } = setUp({ onProblem: (message) => told.push(message) });
    decoding.sparse = { key: 'ord://asset/x', needed: [0] };
    // The decoder says a file's sound cannot be played, and a window of another is read wrong.
    decoding.problems = ['This computer cannot decode the sound.'];
    decoding.readFails = 'The sound decodes to 1 channels at 24000 Hz, not 2 at 48000 Hz.';
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(told).toEqual([
      'This computer cannot decode the sound.',
      'The sound decodes to 1 channels at 24000 Hz, not 2 at 48000 Hz.',
    ]);
    // The mixing still began, and a second one does not tell the same again.
    expect(begun).toHaveLength(1);
    const second = mix.begin(500, 'seek', null);
    await flush();
    await second;
    expect(told).toHaveLength(2);
  });
});

describe('the media files of the mix', () => {
  it('are let go of when the mix is given up', () => {
    reset();
    const { mix } = setUp();
    mix.dispose();
    expect(decoding.closed).toBe(1);
  });
});

describe('the windows the worker holds of a long media sound', () => {
  /** What the worker holds of a sound once it has applied the messages it was sent, window by its first sample. */
  function worker(windows: { key: string; added: number[]; drop: number[] }[]): Set<number> {
    const held = new Set<number>();
    for (const message of windows) {
      for (const window of message.added) held.add(window);
      for (const window of message.drop) held.delete(window);
    }
    return held;
  }

  it('are as many as the page decides, and the ones a seek back needs are among them', async () => {
    reset();
    const { mix, windows } = setUp();
    const wanted = Array.from({ length: 60 }, (_, window) => window);
    decoding.sparse = { key: 'ord://asset/x', needed: wanted.slice(0, 50) };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    // The worker keeps what it is told to: the page names what goes, so that both agree.
    expect(worker(windows).size).toBeLessThanOrEqual(40);
    // Back at the start: the windows played from there are sent again if the worker let them go.
    decoding.sparse.needed = [0, 1, 2];
    const second = mix.begin(0, 'seek', null);
    await flush();
    await second;
    await flush();
    const held = worker(windows);
    expect([0, 1, 2].filter((window) => !held.has(window))).toEqual([]);
    expect(held.size).toBeLessThanOrEqual(40);
  });

  it('hold the same samples after a seek back as after a fresh play of the same stretch', async () => {
    /** The worker's sound after the messages: what it would mix from. */
    const model = (
      windows: { added: number[]; drop: number[]; data: [number, Float32Array[]][] }[],
    ): SparsePcm => {
      const sound = new SparsePcm(48_000, 1_000_000, 1);
      for (const message of windows) {
        for (const [window, channels] of message.data) sound.set(window, channels);
        for (const window of message.drop) sound.delete(window);
      }
      return sound;
    };
    const play = async (steps: number[][]): Promise<SparsePcm> => {
      reset();
      const { mix, windows } = setUp();
      decoding.sparse = { key: 'ord://asset/x', needed: steps[0]! };
      const first = mix.begin(0, 'seek', null);
      await decoded('song', 'hit');
      await first;
      await flush();
      for (const step of steps.slice(1)) {
        decoding.sparse.needed = step;
        const next = mix.begin(0, 'seek', null);
        await flush();
        await next;
        await flush();
      }
      return model(windows);
    };
    const seekBack = await play([Array.from({ length: 50 }, (_, window) => window), [0, 1, 2]]);
    const fresh = await play([[0, 1, 2]]);
    for (const window of [0, 1, 2]) {
      expect(seekBack.get(window)).toEqual(fresh.get(window));
      expect(fresh.get(window)?.[0]?.[0]).toBe(window + 1);
    }
  });

  it('are not sent when added and let go of by the cap in the same fill', async () => {
    reset();
    const { mix, windows } = setUp();
    decoding.sparse = { key: 'ord://asset/x', needed: Array.from({ length: 45 }, (_, i) => i) };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    const sent = windows.flatMap((entry) => entry.added);
    expect(sent).toEqual(Array.from({ length: 40 }, (_, i) => i + 5));
    expect(windows.flatMap((entry) => entry.drop)).toEqual([]);
  });

  it('let go of the least recently needed first, not the oldest sent', async () => {
    reset();
    const { mix, windows } = setUp();
    decoding.sparse = { key: 'ord://asset/x', needed: Array.from({ length: 40 }, (_, i) => i) };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    // Window 0 is needed again, then five new ones come: 1 to 5 go, not 0.
    decoding.sparse.needed = [0, 40, 41, 42, 43, 44];
    const second = mix.begin(0, 'seek', null);
    await flush();
    await second;
    await flush();
    expect(windows.flatMap((entry) => entry.drop).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  it('are let go of as the page lets them go, and sent again when needed', async () => {
    reset();
    const { mix, windows } = setUp();
    decoding.sparse = { key: 'ord://asset/x', needed: [0, 1, 2], drops: [1] };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(windows.flatMap((entry) => entry.drop)).toEqual([1]);
    decoding.sparse.drops = [];
    const second = mix.begin(0, 'seek', null);
    await flush();
    await second;
    await flush();
    // The worker was told to let 1 go, so the page sends it again.
    expect(windows.flatMap((entry) => entry.added)).toEqual([0, 1, 2, 1]);
  });

  it('are told of as far as the reading got when a window cannot be read', async () => {
    reset();
    const { mix, windows } = setUp({ onProblem: () => {} });
    decoding.sparse = { key: 'ord://asset/x', needed: [0, 1, 2, 3], failAfter: 2 };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(windows.flatMap((entry) => entry.added)).toEqual([0, 1]);
    // The next try reads again from the start: what was sent is not sent twice, the rest follows.
    delete decoding.sparse.failAfter;
    const second = mix.begin(0, 'seek', null);
    await flush();
    await second;
    await flush();
    expect(windows.flatMap((entry) => entry.added)).toEqual([0, 1, 2, 3]);
  });
});

describe('a mix that is given up while it reads', () => {
  it('ends a mixing without an error when its files are closed under the read of windows', async () => {
    const gate = deferred();
    reset();
    decoding.sparse = { key: 'ord://asset/x', needed: [0] };
    decoding.readGate = gate.promise;
    const { mix } = setUp();
    const begun = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await flush();
    mix.dispose();
    gate.reject(new Error('The file was closed.'));
    await expect(begun).resolves.toBeUndefined();
  });

  it('ends a mixing without an error when its media sounds cannot be opened any more', async () => {
    const slow = deferred();
    reset();
    decoding.mediaWaits.push(slow.promise);
    const { mix } = setUp();
    const begun = mix.begin(0, 'seek', null);
    await flush();
    mix.dispose();
    slow.reject(new Error('The file was closed.'));
    await expect(begun).resolves.toBeUndefined();
  });

  it('still fails a mixing whose read fails while the mix is not given up', async () => {
    const gate = deferred();
    reset();
    decoding.sparse = { key: 'ord://asset/x', needed: [0] };
    decoding.readGate = gate.promise;
    const { mix } = setUp();
    const begun = mix.begin(0, 'seek', null);
    const failed = expect(begun).rejects.toThrow('The file was closed.');
    await decoded('song', 'hit');
    await flush();
    gate.reject(new Error('The file was closed.'));
    await failed;
  });

  it('does not warn of a read ahead that fails because the mix was given up', async () => {
    reset();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const gate = deferred();
      const { mix } = setUp();
      decoding.sparse = { key: 'ord://asset/x', needed: [0] };
      const begun = mix.begin(0, 'seek', null);
      await decoded('song', 'hit');
      await begun;
      await flush();
      decoding.readGate = gate.promise;
      decoding.at = 1000;
      const readsBefore = decoding.readsBegun;
      vi.advanceTimersByTime(1000);
      await flush();
      // The read ahead is under way, waiting for its file.
      expect(decoding.readsBegun).toBe(readsBefore + 1);
      mix.dispose();
      gate.reject(new Error('The file was closed.'));
      await flush();
      expect(warned).not.toHaveBeenCalled();
    } finally {
      warned.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('the windows of media sounds while the sound plays', () => {
  it('are topped up for the lap a loop turns back to, and for the plan being played, together', async () => {
    reset();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const { mix } = setUp();
      decoding.sparse = { key: 'ord://asset/x', needed: [0] };
      // Playing from 4 s inside a loop from 1 s to 6 s.
      const begun = mix.begin(4000, 'seek', { in: 1000, out: 6000 });
      await decoded('song', 'hit');
      await begun;
      await flush();
      // The first fill asks for the plan played first and the lap, from their starts, in one request.
      expect(decoding.readyCalls[0]).toMatchObject({ starts: [4000, 1000], froms: [0, 0] });
      decoding.readyCalls.length = 0;
      // After the loop turned, the sound is at 2 s: the first plan is behind it, the lap is the one played.
      decoding.at = 2000;
      vi.advanceTimersByTime(1000);
      await flush();
      expect(decoding.readyCalls).toHaveLength(1);
      const call = decoding.readyCalls[0]!;
      expect(call.starts).toEqual([4000, 1000, 1000]);
      // The plan played first at -2 s, the lap at 1 s, and the lap's start (what the next turn needs).
      expect(call.froms).toEqual([-2000, 1000, 0]);
      expect(call.trim).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('are let go of by the playing sound as ever while the whole mix is measured, which reads windows of its own', async () => {
    reset();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const { mix, heard, chunks } = setUp({ normalize: -14 });
      decoding.sparse = { key: 'ord://asset/x', needed: [0, 1, 2, 3, 4, 5, 6, 7] };
      const begun = mix.begin(0, 'seek', null);
      await decoded('song', 'hit');
      await begun;
      await untilMicrotasks(() => chunks.length > 0);
      // The measure reads with its own request, which lets nothing go (the stretch does).
      expect(decoding.readyCalls.filter((call) => call.trim === false)).toHaveLength(1);
      decoding.readyCalls.length = 0;
      vi.advanceTimersByTime(1000);
      await flush();
      expect(decoding.readyCalls.map((call) => call.trim)).toEqual([true]);
      heard.report({ integratedLufs: -20, samplePeak: 0.1 });
      await flush();
      decoding.readyCalls.length = 0;
      vi.advanceTimersByTime(1000);
      await flush();
      expect(decoding.readyCalls.map((call) => call.trim)).toEqual([true]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the measure of a mix that reads many windows', () => {
  /** A media sound with a window a second of the video. */
  const windowPerSecond = (from: number, to: number): number[] =>
    Array.from(
      { length: Math.max(0, Math.ceil(to / 1000) - Math.floor(from / 1000)) },
      (_, k) => Math.floor(from / 1000) + k,
    );

  async function started(seconds: number) {
    reset();
    decoding.durationMs = seconds * 1000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const set = setUp({ normalize: -14 });
    const refreshed = measureOnce(set.mix);
    await refreshed;
    return set;
  }

  /** The numbers of the windows a stretch brings. */
  const windowsOf = (chunk: MeasureChunk): number[] =>
    chunk.sounds.flatMap((sound) => sound.windows.map(([window]) => window));

  it('measures it a stretch of about six windows at a time, each held until the worker has it', async () => {
    const gate = deferred();
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const { mix, chunks, gates, measured } = setUp({ normalize: -14 });
    gates.push(gate.promise.then(() => undefined));
    await measureOnce(mix);
    await flush();
    // One measure, whose first stretch is under way: the next is not given before it is mixed.
    expect(measured).toHaveLength(1);
    expect(chunks).toHaveLength(1);
    expect(windowsOf(chunks[0]!.chunk)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(chunks[0]!.chunk.until).toBe(6 * 48_000);
    // The worker has its copies of the first stretch's windows, so the page lets them go; it holds
    // those of the next stretch, which it read while the worker mixes this one.
    expect(decoding.sparse.sound!.held()).toEqual([6, 7, 8, 9, 10, 11]);
    gate.resolve();
    await untilMicrotasks(() => chunks.length === 4);
    expect(chunks.map((entry) => windowsOf(entry.chunk))).toEqual([
      [0, 1, 2, 3, 4, 5],
      [6, 7, 8, 9, 10, 11],
      [12, 13, 14, 15, 16, 17],
      [18, 19],
    ]);
    expect(chunks.map((entry) => entry.chunk.until)).toEqual([
      6 * 48_000,
      12 * 48_000,
      18 * 48_000,
      Number.POSITIVE_INFINITY,
    ]);
    expect(new Set(chunks.map((entry) => entry.id))).toEqual(new Set([1]));
    // Nothing but the last stretch is held when the worker has all: and that is let go of.
    await flush();
    expect(decoding.sparse.sound!.held()).toEqual([]);
  });

  it('says nothing of a stretch it could not read because the mix was given up and its files closed', async () => {
    const gate = deferred();
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    decoding.readGate = gate.promise;
    const told: string[] = [];
    const { mix } = setUp({ normalize: -14, onProblem: (message) => told.push(message) });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await measureOnce(mix);
      await flush();
      // The project is switched: the mix is given up and its files are closed under the read.
      mix.dispose();
      gate.reject(new Error('The file was closed.'));
      await flush();
      expect(logged).not.toHaveBeenCalled();
      expect(told).toEqual([]);
    } finally {
      logged.mockRestore();
    }
  });

  it('still says that a stretch could not be read when the mix is not given up', async () => {
    const gate = deferred();
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    decoding.readGate = gate.promise;
    const { mix } = setUp({ normalize: -14 });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await measureOnce(mix);
      await flush();
      gate.reject(new Error('The file is shorter than it was.'));
      await flush();
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0]![1]).toMatchObject({
        message: 'The file is shorter than it was.',
      });
    } finally {
      logged.mockRestore();
    }
  });

  it('says nothing of a stretch it could not read for a measure a newer one took the place of, and tells the newer one’s', async () => {
    const older = deferred();
    const newer = deferred();
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    decoding.readGate = older.promise;
    const { mix, measured, current, project, status } = setUp({ normalize: -14 });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await measureOnce(mix);
      await flush();
      expect(decoding.readsBegun).toBe(1);
      // The sound changes while the first measure reads its first stretch: a second one is sent.
      decoding.readGate = newer.promise;
      decoding.tag = 'b';
      current.project = { ...project, timeline: newTimeline() };
      await measureOnce(mix);
      expect(measured.filter((plan) => plan !== null)).toHaveLength(2);
      // The reads of both fail, one after the other: the first measure's is no longer wanted, the
      // second's is.
      older.reject(new Error('The older read failed.'));
      await untilMicrotasks(() => decoding.readsBegun === 2);
      newer.reject(new Error('The newer read failed.'));
      await untilMicrotasks(() => status.reading.state === 'failed');
      await flush();
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0]![1]).toMatchObject({ message: 'The newer read failed.' });
    } finally {
      logged.mockRestore();
    }
  });

  it('says nothing of the loudness it could not work out because the mix was given up meanwhile', async () => {
    const gate = deferred();
    reset();
    decoding.keyGate = gate.promise;
    const { mix } = setUp({ normalize: -14 });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const begun = mix.begin(0, 'seek', null);
      await decoded('song', 'hit');
      await begun;
      await flush();
      mix.dispose();
      gate.reject(new Error('The file was closed.'));
      await flush();
      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('still says that the loudness could not be worked out when the mix is not given up', async () => {
    const gate = deferred();
    reset();
    decoding.keyGate = gate.promise;
    const { mix } = setUp({ normalize: -14 });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const begun = mix.begin(0, 'seek', null);
      await decoded('song', 'hit');
      await begun;
      await flush();
      gate.reject(new Error('The file is shorter than it was.'));
      await flush();
      expect(logged).toHaveBeenCalledTimes(1);
    } finally {
      logged.mockRestore();
    }
  });

  it('reads the next stretch while the worker measures the one before', async () => {
    const gate = deferred();
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const { mix, chunks, gates } = setUp({ normalize: -14 });
    gates.push(gate.promise.then(() => undefined));
    await measureOnce(mix);
    await flush();
    // The worker is on the first stretch, and the windows of the second are read already.
    expect(chunks).toHaveLength(1);
    expect(decoding.readyCalls.map((call) => call.froms[0])).toEqual([0, 6000]);
    // Not the third: one stretch ahead at most.
    await flush();
    expect(decoding.readyCalls).toHaveLength(2);
    gate.resolve();
    await untilMicrotasks(() => chunks.length === 4);
  });

  it('begins the measure at the video time the worker says, and measures no windows before it', async () => {
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const set = setUp({ normalize: -14 });
    set.heard.startMs = 8000;
    await measureOnce(set.mix);
    await flush();
    expect(windowsOf(set.chunks[0]!.chunk)).toEqual([8, 9, 10, 11, 12, 13]);
    expect(decoding.readyCalls[0]!.froms[0]).toBe(8000);
  });

  it('lets go of the windows of the stretch before when it gives the next, keeping those the two share', async () => {
    const gate = deferred();
    reset();
    decoding.durationMs = 10_000;
    // Each second reads the window of the second before it too: stretches share a window.
    decoding.sparse = {
      key: 'ord://asset/x',
      needed: [],
      at: (from, to) => windowPerSecond(Math.max(0, from - 1000), to),
    };
    const { mix, chunks, gates } = setUp({ normalize: -14 });
    gates.push(
      Promise.resolve(undefined),
      gate.promise.then(() => undefined),
    );
    await measureOnce(mix);
    await untilMicrotasks(() => chunks.length === 2);
    const second = windowsOf(chunks[1]!.chunk);
    // The page holds just what the stretch under way reads.
    expect(decoding.sparse.sound!.held().sort((a, b) => a - b)).toEqual(
      [...second].sort((a, b) => a - b),
    );
    expect(second.length).toBeGreaterThan(0);
    gate.resolve();
  });

  it('gives every sound that is read by windows with each stretch, even one that reads none in it', async () => {
    const { chunks } = await (async () => {
      reset();
      decoding.durationMs = 20_000;
      decoding.sparse = {
        key: 'ord://asset/x',
        needed: [],
        at: (from) => (from < 10_000 ? [0] : []),
      };
      const set = setUp({ normalize: -14 });
      await measureOnce(set.mix);
      return set;
    })();
    await flush();
    expect(chunks.length).toBeGreaterThan(0);
    for (const { chunk } of chunks) {
      expect(chunk.sounds.map((sound) => sound.key)).toEqual(['ord://asset/x']);
      expect(chunk.sounds[0]).toMatchObject({
        sampleRate: 48_000,
        frames: 1_000_000,
        channelCount: 1,
      });
    }
  });

  it('stops giving stretches when the worker does not go on with the measure', async () => {
    reset();
    decoding.durationMs = 30_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const { mix, chunks, gates } = setUp({ normalize: -14 });
    // The measure was given up for a newer one: the worker says it does not go on.
    gates.push(Promise.resolve(false));
    await measureOnce(mix);
    await flush();
    expect(chunks).toHaveLength(1);
    // The windows of the stretch it did not go on with are let go of.
    expect(decoding.sparse.sound!.held()).toEqual([]);
  });

  it('gives a mix of many windows over a long video as many stretches, none of them over the limit', async () => {
    const set = await started(600);
    await flush();
    for (let turn = 0; turn < 200 && set.chunks.length < 100; turn++) await flush();
    await untilMicrotasks(() => set.chunks.length === 100);
    expect(
      Math.max(...set.chunks.map((entry) => windowsOf(entry.chunk).length)),
    ).toBeLessThanOrEqual(6);
  });

  it('fails the measure when a window cannot be read, and measures again with the next mixing', async () => {
    reset();
    decoding.durationMs = 20_000;
    decoding.sparse = { key: 'ord://asset/x', needed: [], at: windowPerSecond };
    const gate = deferred();
    const { mix, chunks, measured, status, gates } = setUp({ normalize: -14 });
    gates.push(gate.promise.then(() => true));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await measureOnce(mix);
      await untilMicrotasks(() => chunks.length === 1);
      // The next stretch cannot be read.
      decoding.readFails = 'A window could not be read.';
      gate.resolve();
      await untilMicrotasks(() => status.reading.state === 'failed');
      // The worker is told to give the measure up, and the page asks again the next time.
      expect(measured.at(-1)).toBeNull();
      decoding.readFails = null;
      await measureOnce(mix);
      expect(measured.filter((plan) => plan !== null)).toHaveLength(2);
    } finally {
      error.mockRestore();
    }
  });
});

describe('the worker’s copies of the windows of media sounds', () => {
  /** The windows the worker holds after the messages it was sent. */
  function held(windows: { key: string; added: number[]; drop: number[] }[]): number[] {
    const set = new Set<number>();
    for (const message of windows) {
      for (const window of message.added) set.add(window);
      for (const window of message.drop) set.delete(window);
    }
    return [...set].sort((a, b) => a - b);
  }

  /** A window the mock makes is four floats. */
  const WINDOW_BYTES = 16;

  /** Sets the media memory limit so that the worker's copies may hold `windows` windows; returns what puts it back. */
  function allowing(windows: number): () => void {
    const before = mediaMemory.limit;
    mediaMemory.setLimit(windows * WINDOW_BYTES * 16 + 1);
    return () => mediaMemory.setLimit(before);
  }

  it('are counted in the media memory: what the sound is not playing from goes when over it', async () => {
    reset();
    const restore = allowing(4);
    try {
      const { mix, windows } = setUp();
      decoding.sparse = { key: 'ord://asset/x', needed: Array.from({ length: 10 }, (_, i) => i) };
      const first = mix.begin(0, 'seek', null);
      await decoded('song', 'hit');
      await first;
      await flush();
      // Ten windows are what the sound plays from: they stay, though over the budget.
      expect(held(windows)).toHaveLength(10);
      // It plays from two of them now: the rest go, the least recently needed first, down to the budget.
      decoding.sparse.needed = [8, 9];
      const second = mix.begin(0, 'seek', null);
      await flush();
      await second;
      await flush();
      expect(held(windows)).toEqual([6, 7, 8, 9]);
      expect(windows.flatMap((entry) => entry.drop)).toEqual([0, 1, 2, 3, 4, 5]);
    } finally {
      restore();
    }
  });

  it('are let go of at once when the limit is lowered, but for those the sound plays from', async () => {
    reset();
    const { mix, windows } = setUp();
    decoding.sparse = { key: 'ord://asset/x', needed: Array.from({ length: 10 }, (_, i) => i) };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    decoding.sparse.needed = [8, 9];
    const second = mix.begin(0, 'seek', null);
    await flush();
    await second;
    await flush();
    expect(held(windows)).toHaveLength(10);
    const restore = allowing(3);
    try {
      await flush();
      expect(held(windows)).toEqual([7, 8, 9]);
      // Lowering it further changes nothing for the windows the sound plays from.
      mediaMemory.setLimit(WINDOW_BYTES * 16 + 1);
      await flush();
      expect(held(windows)).toEqual([8, 9]);
      // Raising it again does not bring any back by itself; they are sent when needed.
      mediaMemory.setLimit(1024 * 1024 * 1024);
      await flush();
      expect(held(windows)).toEqual([8, 9]);
    } finally {
      restore();
    }
  });

  it('are not counted for a mix that was given up', async () => {
    reset();
    const { mix } = setUp();
    mix.dispose();
    const before = mediaMemory.limit;
    // No one listens any more: a change of the limit must not reach a mix that is gone.
    expect(() => mediaMemory.setLimit(before - 1)).not.toThrow();
    mediaMemory.setLimit(before);
  });

  it('are forgotten, with the sound, when its media leaves the project, and sent again when it comes back', async () => {
    reset();
    const { mix, windows, forgotten } = setUp();
    decoding.sparse = { key: 'ord://asset/x', needed: [0, 1] };
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(forgotten).toEqual([]);
    // The clip is deleted: the next mixing has no such sound.
    decoding.sparse = null;
    const second = mix.begin(0, 'splice', null);
    await flush();
    await second;
    await flush();
    expect(forgotten).toEqual(['ord://asset/x']);
    // An undo brings it back: the worker has nothing of it, so it is announced and sent again.
    const sent = windows.flatMap((entry) => entry.added).length;
    decoding.sparse = { key: 'ord://asset/x', needed: [0] };
    const third = mix.begin(0, 'splice', null);
    await flush();
    await third;
    await flush();
    expect(windows.flatMap((entry) => entry.added).length).toBe(sent + 1);
    expect(forgotten).toEqual(['ord://asset/x']);
  });
});
