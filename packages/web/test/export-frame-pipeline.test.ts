import type { ExportJob } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { nextTurn, quietFor, until } from '../../../test-support/timing.ts';
import { writeAudio } from './audio-blocks.ts';
import {
  DEFAULT_FRAMES_IN_FLIGHT,
  createRawFrameEncoder,
} from '../src/export/encode/raw-frame-encoder.ts';
import type { ExportSink } from '../src/export/encode/video-encoder.ts';
import type { FrameSource } from '../src/export/frame-source.ts';

const SIZE = { width: 16, height: 8 };
const FRAME_BYTES = SIZE.width * SIZE.height * 4;

function job(): ExportJob {
  const sample = sampleExportJob();
  return {
    ...sample,
    video: {
      ...sample.video,
      ...SIZE,
      fps: 60,
      encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 256_000 },
    },
  };
}

const canvas = { ...SIZE } as HTMLCanvasElement;
const silence = { sampleRate: 48_000, channels: [new Float32Array(48), new Float32Array(48)] };

/** What the fake GPU did: the frames started and finished, and the most reads on their way. */
/** Lets `count` turns of the event loop pass: how long a fake read or send "takes". */
async function turns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn++) await nextTurn();
}

function fakeSource(readAhead: number, readTurns = 0) {
  const state = { started: 0, finished: 0, maxPending: 0, order: [] as string[] };
  const queue: number[] = [];
  const source: FrameSource = {
    format: 'rgba',
    readAhead,
    start() {
      queue.push(state.started++);
      state.order.push(`start ${state.started - 1}`);
      state.maxPending = Math.max(state.maxPending, queue.length);
    },
    async finish(into) {
      await turns(readTurns);
      const frame = queue.shift();
      if (frame === undefined) throw new Error('nothing was started');
      // The frame's own bytes: if a buffer were reused too early, a later frame would show.
      into.fill(frame % 251);
      state.finished++;
      state.order.push(`finish ${frame}`);
    },
  };
  return { source, state };
}

/** A sink whose sends take `delayTurns` turns and which checks each frame's bytes when its send ends. */
function fakeSink(delayTurns: (index: number) => number) {
  const log = {
    arrived: [] as number[],
    answered: 0,
    inFlight: 0,
    maxInFlight: 0,
    corrupted: [] as number[],
    buffers: new Set<ArrayBuffer>(),
    format: null as string | null,
  };
  const release: Array<() => void> = [];
  let hold = false;
  const sink: ExportSink = {
    async writeFile() {},
    async restartFile() {},
    async writeAudio() {},
    async startFfmpeg(format) {
      log.format = format.pixelFormat;
    },
    async writeFrames(data) {
      const bytes = new Uint8Array(data);
      const index = log.arrived.length;
      const first = bytes[0]!;
      log.arrived.push(first);
      log.buffers.add(data);
      log.inFlight++;
      log.maxInFlight = Math.max(log.maxInFlight, log.inFlight);
      if (hold) await new Promise<void>((resolve) => release.push(resolve));
      else await turns(delayTurns(index));
      // Still the frame it was when it was sent, all of it.
      if (bytes.length !== FRAME_BYTES || bytes.some((value) => value !== first)) {
        log.corrupted.push(index);
      }
      log.inFlight--;
      log.answered++;
      return data;
    },
  };
  return {
    sink,
    log,
    hold: () => {
      hold = true;
    },
    releaseAll: () => {
      hold = false;
      for (const resolve of release.splice(0)) resolve();
    },
  };
}

describe.each([1, 2, 5, 12])('the ffmpeg encoder with %i frames allowed in flight', (limit) => {
  it('sends every frame once, in order and unchanged, with no more on their way than allowed', async () => {
    const { sink, log } = fakeSink((index) => 2 + ((index * 7) % 9));
    const { source } = fakeSource(2, 1);
    const encoder = createRawFrameEncoder(job(), sink, () => source, { framesInFlight: limit });
    await writeAudio(encoder, silence);
    for (let index = 0; index < 60; index++) await encoder.addFrame(canvas, index);
    await encoder.finish();
    expect(log.answered).toBe(60);
    expect(log.arrived).toEqual(Array.from({ length: 60 }, (_, index) => index % 251));
    expect(log.corrupted).toEqual([]);
    expect(log.maxInFlight).toBeLessThanOrEqual(limit);
    // The sends overlap where they may (that the limit itself is reached is the next test's).
    expect(log.maxInFlight).toBeGreaterThanOrEqual(Math.min(limit, 2));
    // A buffer of its own for every frame in flight, reused afterwards: memory is the limit's.
    expect(log.buffers.size).toBeLessThanOrEqual(limit + 1);
  });

  it('holds the drawing back at the limit while the main process does not answer', async () => {
    const { sink, log, hold, releaseAll } = fakeSink(() => 0);
    const { source } = fakeSource(1);
    const encoder = createRawFrameEncoder(job(), sink, () => source, { framesInFlight: limit });
    await writeAudio(encoder, silence);
    hold();
    let added = 0;
    const adding = (async () => {
      for (let index = 0; index < limit + 8; index++) {
        await encoder.addFrame(canvas, index);
        added = index + 1;
      }
    })();
    await until(() => log.inFlight === limit, { what: 'the sends to reach the limit' });
    // The drawing must stay held back from here on.
    await quietFor(30);
    expect(log.inFlight).toBe(limit);
    expect(added).toBeLessThanOrEqual(limit + 2);
    releaseAll();
    await adding;
    await encoder.finish();
    expect(log.answered).toBe(limit + 8);
  });
});

describe('the ffmpeg encoder’s limit of frames in flight', () => {
  it('is a whole number of at least one', () => {
    const { sink } = fakeSink(() => 0);
    for (const bad of [0, -1, 2.5, Number.NaN]) {
      expect(() =>
        createRawFrameEncoder(job(), sink, () => fakeSource(1).source, { framesInFlight: bad }),
      ).toThrow('At least one frame');
    }
  });
});

describe('the encoder threads handed to ffmpeg', () => {
  async function startedWith(threads?: number): Promise<number[]> {
    const started: number[] = [];
    const sink: ExportSink = {
      async writeFile() {},
      async restartFile() {},
      async writeAudio() {},
      async startFfmpeg(_format, count) {
        started.push(count);
      },
      async writeFrames(data) {
        return data;
      },
    };
    const encoder = createRawFrameEncoder(
      job(),
      sink,
      () => fakeSource(1).source,
      threads === undefined ? {} : { threads },
    );
    await writeAudio(encoder, silence);
    await encoder.finish();
    return started;
  }

  it('are 0 (ffmpeg chooses) unless a count is given, and the count is passed on', async () => {
    expect(await startedWith()).toEqual([0]);
    expect(await startedWith(4)).toEqual([4]);
  });
});

describe('the ffmpeg encoder’s frame pipeline', () => {
  it('sends every frame once, in order and unchanged, with at most 3 on their way', async () => {
    const { sink, log } = fakeSink((index) => 2 + ((index * 7) % 9));
    const { source, state } = fakeSource(2, 1);
    const encoder = createRawFrameEncoder(job(), sink, () => source);
    await writeAudio(encoder, silence);
    for (let index = 0; index < 40; index++) await encoder.addFrame(canvas, index);
    await encoder.finish();
    // `finish` returns after the last answer.
    expect(log.answered).toBe(40);
    expect(log.arrived).toEqual(Array.from({ length: 40 }, (_, index) => index % 251));
    expect(log.corrupted).toEqual([]);
    expect(log.maxInFlight).toBeLessThanOrEqual(DEFAULT_FRAMES_IN_FLIGHT);
    // The sends do overlap (the point of sending several at once).
    expect(log.maxInFlight).toBeGreaterThanOrEqual(2);
    // And the reads: never more than the source's read-ahead and the one just started.
    expect(state.maxPending).toBeLessThanOrEqual(3);
    expect(state.finished).toBe(40);
    // A buffer of its own for every frame in flight, reused afterwards.
    expect(log.buffers.size).toBeLessThanOrEqual(DEFAULT_FRAMES_IN_FLIGHT + 1);
  });

  it('holds the drawing back when the main process is slow, and goes on when it answers', async () => {
    const { sink, log, hold, releaseAll } = fakeSink(() => 0);
    const { source } = fakeSource(1);
    const encoder = createRawFrameEncoder(job(), sink, () => source);
    await writeAudio(encoder, silence);
    hold();
    let added = 0;
    const adding = (async () => {
      for (let index = 0; index < 12; index++) {
        await encoder.addFrame(canvas, index);
        added = index + 1;
      }
    })();
    await until(() => log.inFlight === DEFAULT_FRAMES_IN_FLIGHT, {
      what: 'the sends to reach the default limit',
    });
    await quietFor(30);
    // 3 sent and unanswered, and the next frame's read is done and waits for a place.
    expect(log.inFlight).toBe(DEFAULT_FRAMES_IN_FLIGHT);
    expect(added).toBeLessThanOrEqual(DEFAULT_FRAMES_IN_FLIGHT + 2);
    expect(added).toBeLessThan(12);
    releaseAll();
    // The rest is answered as it is sent.
    await adding;
    await encoder.finish();
    expect(log.answered).toBe(12);
    expect(log.corrupted).toEqual([]);
  });

  it('keeps the order of the frames when their reads take different times', async () => {
    const { sink, log } = fakeSink(() => 1);
    const { source, state } = fakeSource(2, 3);
    const encoder = createRawFrameEncoder(job(), sink, () => source);
    await writeAudio(encoder, silence);
    for (let index = 0; index < 9; index++) await encoder.addFrame(canvas, index);
    await encoder.finish();
    expect(log.arrived).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    // Reads are finished in the order they were started.
    const finishes = state.order.filter((entry) => entry.startsWith('finish'));
    expect(finishes).toEqual(Array.from({ length: 9 }, (_, index) => `finish ${index}`));
  });

  it('reports a failed send on a later call, and sends nothing more', async () => {
    const { sink, log } = fakeSink(() => 0);
    let calls = 0;
    const writeFrames = sink.writeFrames;
    sink.writeFrames = async (data) => {
      calls++;
      if (calls === 2) throw new Error('ffmpeg stopped unexpectedly.');
      return writeFrames(data);
    };
    const { source } = fakeSource(2);
    const encoder = createRawFrameEncoder(job(), sink, () => source);
    await writeAudio(encoder, silence);
    let failed: unknown = null;
    try {
      for (let index = 0; index < 20; index++) await encoder.addFrame(canvas, index);
      await encoder.finish();
    } catch (error) {
      failed = error;
    }
    expect(failed).toMatchObject({ message: 'ffmpeg stopped unexpectedly.' });
    // Frames already on their way when it failed may follow; not a flood after.
    expect(calls).toBeLessThanOrEqual(2 + DEFAULT_FRAMES_IN_FLIGHT + 2);
    await expect(encoder.finish()).rejects.toThrow('ffmpeg stopped unexpectedly.');
    expect(log.corrupted).toEqual([]);
  });

  it('stops at once when cancelled, with frames on their way', async () => {
    const { sink, hold, releaseAll } = fakeSink(() => 0);
    hold();
    const { source } = fakeSource(1);
    const encoder = createRawFrameEncoder(job(), sink, () => source);
    await writeAudio(encoder, silence);
    for (let index = 0; index < 3; index++) await encoder.addFrame(canvas, index);
    encoder.cancel();
    await expect(encoder.addFrame(canvas, 3)).rejects.toMatchObject({ code: 'CANCELLED' });
    await expect(encoder.finish()).rejects.toMatchObject({ code: 'CANCELLED' });
    releaseAll();
  });
});

describe('the buffers of the ffmpeg encoder', () => {
  /** A sink that logs each buffer it is given and answers with `answerFor(index, data)`. */
  function loggingSink(answerFor: (index: number, data: ArrayBuffer) => Promise<ArrayBuffer>) {
    const given: ArrayBuffer[] = [];
    const sink: ExportSink = {
      async writeFile() {},
      async restartFile() {},
      async writeAudio() {},
      async startFfmpeg() {},
      writeFrames: (data) => {
        given.push(data);
        return answerFor(given.length - 1, data);
      },
    };
    return { sink, given };
  }

  it('uses the buffer a send answers with for a later frame, the sink handing back another', async () => {
    const handed = new ArrayBuffer(FRAME_BYTES);
    const { sink, given } = loggingSink(async (index, data) => (index === 0 ? handed : data));
    const { source } = fakeSource(1);
    const encoder = createRawFrameEncoder(job(), sink, () => source, { framesInFlight: 1 });
    await writeAudio(encoder, silence);
    for (let index = 0; index < 4; index++) await encoder.addFrame(canvas, index);
    await encoder.finish();
    expect(given).toHaveLength(4);
    expect(given.slice(1)).toContain(handed);
  });

  it('does not use the buffer of a send that failed again', async () => {
    const { sink, given } = loggingSink(async (index, data) => {
      if (index === 0) throw new Error('ffmpeg stopped unexpectedly.');
      return data;
    });
    const { source } = fakeSource(1);
    const encoder = createRawFrameEncoder(job(), sink, () => source, { framesInFlight: 1 });
    await writeAudio(encoder, silence);
    await expect(
      (async () => {
        for (let index = 0; index < 6; index++) await encoder.addFrame(canvas, index);
        await encoder.finish();
      })(),
    ).rejects.toThrow('ffmpeg stopped unexpectedly.');
    expect(given.slice(1)).not.toContain(given[0]);
  });
});
