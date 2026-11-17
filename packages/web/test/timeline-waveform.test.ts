/**
 * The waveform of an audio clip: the reduction of a sound to peaks (fixed input, fixed output),
 * the columns under a clip's pixels with its fades, gain and volume line, and the store that
 * decodes each sound once, reduces it in a worker and answers "not yet" meanwhile.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  WAVE_BIN_MS,
  columnPeaks,
  peakBetween,
  reducePeaks,
} from '../src/studio/timeline/wave/peaks.ts';
import { waveColumns } from '../src/studio/timeline/wave/wave-draw.ts';
import { waveSourceOf } from '../src/studio/timeline/wave/wave-sources.ts';
import type { WaveEnvironment } from '../src/studio/timeline/wave/wave-sources.ts';
import { WaveformStore } from '../src/studio/timeline/wave/wave-store.ts';
import type { AudioClip } from '@ord/core/edit';
import type { WaveWorker } from '../src/studio/timeline/wave/wave-store.ts';
import type { WaveRequest, WaveResponse } from '../src/studio/timeline/wave/wave-worker.ts';
import { sleep } from '../../../test-support/timing.ts';

/** A sound at 1 kHz (so a 10 ms bin is 10 samples) whose sample `i` is `values(i)`. */
function sound(length: number, values: (i: number) => number): Float32Array {
  return Float32Array.from({ length }, (_, i) => values(i));
}

describe('reducing a sound to peaks', () => {
  it('takes the loudest absolute sample of each bin, over all channels', () => {
    const left = sound(30, (i) => (i === 3 ? 0.5 : i === 25 ? -0.8 : 0.1));
    const right = sound(30, (i) => (i === 4 ? -0.9 : 0));
    const peaks = reducePeaks([left, right], 1000, WAVE_BIN_MS);
    expect(Array.from(peaks).map((value) => Math.round(value * 100) / 100)).toEqual([
      0.9, 0.1, 0.8,
    ]);
  });

  it('gives a last bin for the samples left over, and none for no samples', () => {
    expect(reducePeaks([sound(25, () => 0.2)], 1000, 10)).toHaveLength(3);
    expect(reducePeaks([new Float32Array(0)], 1000, 10)).toHaveLength(0);
    expect(reducePeaks([], 1000, 10)).toHaveLength(0);
  });

  it('is the same every time, whatever the sample rate that makes the same bins', () => {
    const a = reducePeaks([sound(480, (i) => Math.sin(i / 7))], 48_000, 10);
    const b = reducePeaks([sound(480, (i) => Math.sin(i / 7))], 48_000, 10);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(a).toHaveLength(1);
    expect(a[0]).toBeCloseTo(
      Math.max(...Array.from({ length: 480 }, (_, i) => Math.abs(Math.sin(i / 7)))),
      6,
    );
  });
});

describe('the peaks under a span and under columns', () => {
  const peaks = Float32Array.from([0.1, 0.9, 0.2, 0.4]);

  it('take the loudest bin a span touches, and 0 outside the sound', () => {
    expect(peakBetween(peaks, 10, 0, 10)).toBeCloseTo(0.1);
    expect(peakBetween(peaks, 10, 5, 15)).toBeCloseTo(0.9);
    expect(peakBetween(peaks, 10, 20, 40)).toBeCloseTo(0.4);
    expect(peakBetween(peaks, 10, 100, 200)).toBe(0);
    expect(peakBetween(peaks, 10, -50, -10)).toBe(0);
    expect(peakBetween(peaks, 10, 40, 80)).toBe(0);
    // A span that starts before the sound takes the bins it touches.
    expect(peakBetween(peaks, 10, -50, 5)).toBeCloseTo(0.1);
  });

  it('map columns to source times, also backwards (a clip never plays backwards, but a map may)', () => {
    const columns = columnPeaks(peaks, 10, 4, (column) => column * 10);
    expect(Array.from(columns).map((v) => Math.round(v * 10) / 10)).toEqual([0.1, 0.9, 0.2, 0.4]);
    expect(columnPeaks(peaks, 10, 2, (column) => 40 - column * 20)[0]).toBeCloseTo(0.4);
  });
});

describe('the columns of a clip’s waveform', () => {
  const wave = {
    binMs: 10,
    peaks: Float32Array.from({ length: 100 }, () => 0.5),
    durationMs: 1000,
  };
  const base = {
    wave,
    fromPx: 0,
    columns: 100,
    pxPerMs: 0.1,
    length: 1000,
    sourceAt: (rel: number) => rel,
    gainDb: 0,
    fadeIn: 0,
    fadeOut: 0,
    points: [],
    relOf: (at: number) => at,
  };

  it('repeat the same peaks for each pass of a loop, and are empty past the sound without one', () => {
    // A sound 1 s long whose peaks rise from 0.01 to 1; a clip 3 s long shows it from the start.
    const rising = {
      binMs: 10,
      peaks: Float32Array.from({ length: 100 }, (_, bin) => (bin + 1) / 100),
      durationMs: 1000,
    };
    const long = { ...base, wave: rising, columns: 300, length: 3000 };
    const once = waveColumns(long);
    // Without a loop the part past the sound's end is silent: nothing is drawn there.
    expect(once[50]!).toBeGreaterThan(0.4);
    for (let column = 100; column < 300; column++) expect(once[column]).toBe(0);
    // With one, each pass is the same shape as the first.
    const looped = waveColumns({ ...long, period: 1000 });
    for (let column = 0; column < 100; column++) {
      expect(looped[column + 100]).toBeCloseTo(looped[column]!, 6);
      expect(looped[column + 200]).toBeCloseTo(looped[column]!, 6);
    }
    expect(looped[150]!).toBeGreaterThan(0.4);
  });

  it('take the end and the start of the sound in a column that spans the turn of a loop', () => {
    // Louder at the start than at the end, so that dropping either half of the column shows.
    const falling = Float32Array.from({ length: 100 }, (_, bin) => (100 - bin) / 100);
    // One column from 950 ms to 1050 ms of a 1 s sound: the last bins, and the first ones.
    const [only] = columnPeaks(falling, 10, 1, (column) => 950 + column * 100, 1000);
    expect(only).toBeCloseTo(1, 6);
  });

  it('are the peaks at 0 dB without fades', () => {
    const heights = waveColumns(base);
    expect(heights).toHaveLength(100);
    for (const height of heights) expect(height).toBeCloseTo(0.5, 5);
  });

  it('shape the start and the end with the fades, and scale with the gain', () => {
    const faded = waveColumns({ ...base, fadeIn: 500, fadeOut: 500 });
    expect(faded[0]!).toBeLessThan(0.02);
    expect(faded[25]!).toBeCloseTo(0.25, 1);
    expect(faded[50]!).toBeGreaterThan(0.45);
    expect(faded[99]!).toBeLessThan(0.02);
    const quieter = waveColumns({ ...base, gainDb: -6.0206 });
    expect(quieter[10]!).toBeCloseTo(0.25, 3);
    // Louder than the file: held at the edge of the strip.
    expect(waveColumns({ ...base, gainDb: 24 })[10]!).toBe(1);
  });

  it('follow the volume line, in dB between its points', () => {
    const heights = waveColumns({
      ...base,
      points: [
        { id: 'a', at: 0, db: 0 },
        { id: 'b', at: 1000, db: -20 },
      ],
    });
    expect(heights[0]!).toBeCloseTo(0.5, 1);
    // Halfway down the line: −10 dB.
    expect(heights[50]!).toBeCloseTo(0.5 * 10 ** (-10 / 20), 2);
    expect(heights[99]!).toBeLessThan(heights[50]!);
  });

  it('draw only the columns asked for, from where the first begins', () => {
    const whole = waveColumns({ ...base, fadeIn: 1000 });
    const part = waveColumns({ ...base, fadeIn: 1000, fromPx: 40, columns: 20 });
    for (let c = 0; c < 20; c++) expect(part[c]!).toBeCloseTo(whole[40 + c]!, 6);
  });
});

/**
 * A worker that answers like the real one, one turn of the event loop later; `silent` never
 * answers, and `fail()` fires an `error` event as a worker that crashed or was not found does.
 */
function fakeWorker(silent = false): {
  worker: WaveWorker;
  jobs: WaveRequest[];
  fail: () => void;
  terminated: () => boolean;
} {
  const jobs: WaveRequest[] = [];
  const listeners: ((event: MessageEvent<WaveResponse>) => void)[] = [];
  const failures: ((event: ErrorEvent) => void)[] = [];
  let ended = false;
  const worker: WaveWorker = {
    postMessage(request) {
      jobs.push(request);
      if (silent) return;
      const peaks = reducePeaks(request.channels, request.sampleRate, request.binMs);
      setTimeout(() => {
        for (const listener of listeners) {
          listener({ data: { id: request.id, peaks } } as MessageEvent<WaveResponse>);
        }
      }, 0);
    },
    addEventListener(type: string, listener: unknown) {
      if (type === 'message') listeners.push(listener as (typeof listeners)[number]);
      else failures.push(listener as (typeof failures)[number]);
    },
    terminate: () => {
      ended = true;
    },
  };
  return {
    worker,
    jobs,
    fail: () => {
      for (const listener of failures) listener({ message: 'crashed' } as ErrorEvent);
    },
    terminated: () => ended,
  };
}

const pcm = () => ({ sampleRate: 1000, channels: [sound(100, () => 0.3)] });

/** Resolves when `ready` has been called `count` times. */
function readyAfter(count: number): { ready: () => void; done: Promise<void> } {
  let calls = 0;
  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  return {
    ready: () => {
      if (++calls >= count) finish();
    },
    done,
  };
}

describe('the waveform store', () => {
  it('answers “not yet”, reduces in the worker, calls back once, and then keeps the peaks', async () => {
    const { worker, jobs } = fakeWorker();
    const store = new WaveformStore(() => worker);
    const load = vi.fn(async () => pcm());
    const { ready, done } = readyAfter(1);
    expect(store.get({ key: 'a', load }, ready)).toBeNull();
    // Asked again while it is made: still not yet, and not made twice.
    expect(store.get({ key: 'a', load }, ready)).toBeNull();
    await done;
    expect(load).toHaveBeenCalledTimes(1);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.binMs).toBe(WAVE_BIN_MS);
    const answer = store.get({ key: 'a', load }, ready);
    expect(answer).not.toBeNull();
    expect(answer).not.toBe('failed');
    expect(Array.from((answer as { peaks: Float32Array }).peaks)).toHaveLength(10);
    expect(store.stats).toEqual({ computed: 1, hits: 1, workerJobs: 1 });
    // Another key is another sound.
    const next = readyAfter(1);
    expect(store.get({ key: 'b', load }, next.ready)).toBeNull();
    await next.done;
    expect(store.stats.computed).toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('gives the worker copies, so the decoder’s samples stay', async () => {
    const { worker, jobs } = fakeWorker();
    const store = new WaveformStore(() => worker);
    const source = pcm();
    const { ready, done } = readyAfter(1);
    store.get({ key: 'a', load: async () => source }, ready);
    await done;
    expect(jobs[0]!.channels[0]).not.toBe(source.channels[0]);
    expect(source.channels[0]!.length).toBe(100);
  });

  it('falls back to the page when no worker can be made, and says failed for a sound that cannot be read', async () => {
    const store = new WaveformStore(() => {
      throw new Error('no workers');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { ready, done } = readyAfter(2);
    store.get({ key: 'a', load: async () => pcm() }, ready);
    store.get({ key: 'bad', load: async () => null }, ready);
    await done;
    expect(
      (store.get({ key: 'a', load: async () => pcm() }, ready) as { peaks: Float32Array }).peaks,
    ).toHaveLength(10);
    expect(store.get({ key: 'bad', load: async () => null }, ready)).toBe('failed');
    expect(store.stats.workerJobs).toBe(0);
    const thrown = readyAfter(1);
    store.get(
      {
        key: 'throws',
        load: async () => {
          throw new Error('cannot decode');
        },
      },
      thrown.ready,
    );
    await thrown.done;
    expect(store.get({ key: 'throws', load: async () => null }, thrown.ready)).toBe('failed');
    warn.mockRestore();
  });
});

describe('where a clip’s sound comes from', () => {
  const asset = { sha256: 'a'.repeat(64), type: 'wav', name: 'voice.wav' } as const;
  const video = { sha256: 'b'.repeat(64), type: 'mp4', name: 'cam.mp4' } as const;
  const env: WaveEnvironment = {
    songUrl: 'osu://set/song.mp3',
    elements: new Map([
      ['cam', { type: 'video', asset: video }],
      ['plain', { type: 'video', asset: null }],
    ]),
  };
  const common = {
    id: 'c',
    start: 0,
    disabled: false,
    name: null,
    gainDb: 0,
    fadeInMs: 0,
    fadeOutMs: 0,
    volume: [],
  };

  it('is the song for the game sound and the song clips, and a hash for a file', () => {
    const play = {
      ...common,
      kind: 'gameplayAudio',
      part: 'play',
      inPoint: 0,
      outPoint: 1000,
    } as unknown as AudioClip;
    const song = {
      ...common,
      kind: 'song',
      inPoint: 0,
      duration: 1000,
      speed: 'normal',
    } as unknown as AudioClip;
    expect(waveSourceOf(play, env)!.key).toBe(waveSourceOf(song, env)!.key);
    expect(waveSourceOf(play, env)!.key).toContain('song:osu://set/song.mp3');
    const file = {
      ...common,
      kind: 'media',
      source: { kind: 'asset', asset },
      inPoint: 0,
      duration: 1000,
      stream: 0,
      loop: false,
      speed: 1,
      keepPitch: true,
    } as unknown as AudioClip;
    expect(waveSourceOf(file, env)!.key).toContain(asset.sha256);
  });

  it('is the video file of a video element for its sound, and nothing where there is no file', () => {
    const element = (elementId: string) =>
      ({
        ...common,
        kind: 'media',
        source: { kind: 'element', elementId },
        inPoint: 0,
        duration: 1000,
        stream: 0,
        loop: false,
        speed: 1,
        keepPitch: true,
      }) as unknown as AudioClip;
    expect(waveSourceOf(element('cam'), env)!.key).toContain(video.sha256);
    expect(waveSourceOf(element('plain'), env)).toBeNull();
    expect(waveSourceOf(element('gone'), env)).toBeNull();
    const fail = {
      ...common,
      kind: 'gameplayAudio',
      part: 'fail',
      duration: 1000,
    } as unknown as AudioClip;
    expect(waveSourceOf(fail, env)).toBeNull();
    const none = { ...env, songUrl: null };
    const song = {
      ...common,
      kind: 'song',
      inPoint: 0,
      duration: 1000,
      speed: 'normal',
    } as unknown as AudioClip;
    expect(waveSourceOf(song, none)).toBeNull();
  });

  it('keys a sound by its file and what is measured, so another measure is another entry', () => {
    const key = waveSourceOf(
      {
        ...common,
        kind: 'media',
        source: { kind: 'asset', asset },
        inPoint: 0,
        duration: 1,
        stream: 0,
        loop: false,
        speed: 1,
        keepPitch: true,
      } as unknown as AudioClip,
      env,
    )!.key;
    expect(key).toMatch(/@10ms@16000Hz$/);
  });
});

describe('the waveform store when the worker fails or the timeline goes', () => {
  it('makes what waits for a worker that fails, and everything after, on the page', async () => {
    const { worker, jobs, fail, terminated } = fakeWorker(true);
    const store = new WaveformStore(() => worker);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const first = readyAfter(1);
    expect(store.get({ key: 'a', load: async () => pcm() }, first.ready)).toBeNull();
    // The job is with the worker, which never answers.
    await vi.waitFor(() => expect(jobs).toHaveLength(1));
    fail();
    await first.done;
    expect(terminated()).toBe(true);
    const made = store.get({ key: 'a', load: async () => pcm() }, first.ready);
    expect((made as { peaks: Float32Array }).peaks).toHaveLength(10);
    // The next sound does not go to the dropped worker.
    const second = readyAfter(1);
    store.get({ key: 'b', load: async () => pcm() }, second.ready);
    await second.done;
    expect(jobs).toHaveLength(1);
    expect(store.stats.computed).toBe(2);
    warn.mockRestore();
  });

  it('stops a worker that takes too long, makes that sound and the next ones on the page', async () => {
    const { worker, jobs, terminated } = fakeWorker(true);
    const store = new WaveformStore(() => worker, 20);
    const { ready, done } = readyAfter(1);
    store.get({ key: 'a', load: async () => pcm() }, ready);
    await done;
    expect(jobs).toHaveLength(1);
    expect(terminated()).toBe(true);
    expect(
      (store.get({ key: 'a', load: async () => pcm() }, ready) as { peaks: Float32Array }).peaks,
    ).toHaveLength(10);
    // Not given to the stopped worker, so not waiting out the time again.
    const second = readyAfter(1);
    store.get({ key: 'b', load: async () => pcm() }, second.ready);
    await second.done;
    expect(jobs).toHaveLength(1);
    expect(store.stats.computed).toBe(2);
  });

  it('says nothing and starts no worker when it is disposed while a sound is being read', async () => {
    const spawn = vi.fn(() => fakeWorker().worker);
    const store = new WaveformStore(spawn);
    const ready = vi.fn();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    store.get(
      {
        key: 'a',
        load: async () => {
          await gate;
          return pcm();
        },
      },
      ready,
    );
    store.dispose();
    release();
    await sleep(20);
    expect(spawn).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
  });
});
