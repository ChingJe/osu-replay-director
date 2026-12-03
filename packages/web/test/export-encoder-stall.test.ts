import type { ExportJob, VideoSettings } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { readMp4Tracks } from '../../../test-support/mp4.ts';
import { untilTurns } from '../../../test-support/timing.ts';
import { writeAudio } from './audio-blocks.ts';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import type { Acceleration } from '../src/export/encode/codecs.ts';
import { ENCODER_STALL_MS, EncoderStalledError } from '../src/export/encode/encoder-watch.ts';
import { encodeWithFallback } from '../src/export/encode/hardware-fallback.ts';
import type { ExportSink } from '../src/export/encode/video-encoder.ts';
import { createWebCodecsEncoder } from '../src/export/encode/webcodecs-encoder.ts';
import {
  FakeAudioEncoder,
  FakeEncodedAudioChunk,
  FakeEncodedVideoChunk,
  FakeVideoEncoder,
  fakeWebCodecs,
} from './fake-webcodecs.ts';

const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 30;
/** More than the encoder's queue (4), so that a stalled encoder blocks the export. */
const FRAMES = 12;

function job(video: Partial<VideoSettings> = {}): ExportJob {
  const sample = sampleExportJob();
  return {
    ...sample,
    video: { ...sample.video, width: WIDTH, height: HEIGHT, fps: FPS, ...video },
  };
}

/** A sink that puts the file together and counts the restarts. */
function memorySink() {
  let file = new Uint8Array(0);
  const events: string[] = [];
  const sink: ExportSink = {
    async writeFile(position, data) {
      events.push('write');
      if (position + data.byteLength > file.byteLength) {
        const grown = new Uint8Array(position + data.byteLength);
        grown.set(file);
        file = grown;
      }
      file.set(new Uint8Array(data), position);
    },
    async restartFile() {
      events.push('restart');
      file = new Uint8Array(0);
    },
    async writeAudio() {},
    async startFfmpeg() {},
    async writeFrames(data) {
      return data;
    },
  };
  return { sink, events, file: () => file };
}

const silence = (seconds: number): Pcm => {
  const length = Math.round(seconds * 48_000);
  return { sampleRate: 48_000, channels: [new Float32Array(length), new Float32Array(length)] };
};
const canvas = () => ({ width: WIDTH, height: HEIGHT }) as HTMLCanvasElement;

/** What a promise settled with, once it has. */
function track<T>(promise: Promise<T>) {
  const state: { settled: boolean; value?: T; error?: unknown } = { settled: false };
  promise.then(
    (value) => Object.assign(state, { settled: true, value }),
    (error: unknown) => Object.assign(state, { settled: true, error }),
  );
  return state;
}

/** Advances the faked clock, a second at a time, until `state` settles (at most `seconds`). */
async function advanceUntil(state: { settled: boolean }, seconds = 60): Promise<void> {
  for (let second = 0; second < seconds && !state.settled; second++) {
    await vi.advanceTimersByTimeAsync(1000);
    await untilTurns(() => true, { turns: 3 });
  }
}

/** The hardware encoders of a bad driver stall; the software ones work. */
const hardwareStalls = (config: VideoEncoderConfig) =>
  config.hardwareAcceleration !== 'prefer-software';

beforeEach(() => {
  vi.stubGlobal('EncodedVideoChunk', FakeEncodedVideoChunk);
  vi.stubGlobal('EncodedAudioChunk', FakeEncodedAudioChunk);
  // Only the timers the watch and the fakes use; `untilTurns` needs the real `setImmediate`.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** One whole attempt as the export page makes it: the encoder, the mix, every frame, the end. */
function attemptWith(api: ReturnType<typeof fakeWebCodecs>, sink: ExportSink, notes: string[]) {
  return async (acceleration: Acceleration): Promise<void> => {
    const encoder = await createWebCodecsEncoder(job(), sink, api, {
      acceleration,
      note: (message) => notes.push(message),
    });
    try {
      await writeAudio(encoder, silence(1));
      for (let k = 0; k < FRAMES; k++) await encoder.addFrame(canvas(), k);
      await encoder.finish();
    } catch (error) {
      encoder.cancel();
      await encoder.settled?.();
      throw error;
    }
  };
}

describe('a built-in encoder that stops answering', () => {
  it('fails the wait for room in its queue after 10 seconds, saying it was the hardware one', async () => {
    const api = fakeWebCodecs();
    FakeVideoEncoder.stallPolicy = hardwareStalls;
    const notes: string[] = [];
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, api, {
      note: (message) => notes.push(message),
    });
    const audio = track(writeAudio(encoder, silence(1)));
    await advanceUntil(audio, 5);
    expect(audio.error).toBeUndefined();
    const frames = track(
      (async () => {
        for (let k = 0; k < FRAMES; k++) await encoder.addFrame(canvas(), k);
      })(),
    );
    // The fourth frame fills the queue, and its call waits, and waits.
    await vi.advanceTimersByTimeAsync(ENCODER_STALL_MS - 1000);
    expect(frames.settled).toBe(false);
    await advanceUntil(frames, 3);
    expect(frames.error).toBeInstanceOf(EncoderStalledError);
    expect(frames.error).toMatchObject({ hardware: true, code: 'ENCODER_UNAVAILABLE' });
    expect(FakeVideoEncoder.instances[0]?.inputs).toHaveLength(4);
    expect(notes.at(-1)).toBe(
      'the hardware encoder gave no sign of life for 10 s after 4 frames were given',
    );
    // The encoder is failed: it throws the same on the next call and is closed.
    await expect(encoder.addFrame(canvas(), 4)).rejects.toBeInstanceOf(EncoderStalledError);
    expect(FakeVideoEncoder.instances[0]?.state).toBe('closed');
  });

  it('fails a flush that never answers, as a stall', async () => {
    const api = fakeWebCodecs();
    FakeVideoEncoder.stallPolicy = hardwareStalls;
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, api);
    await advanceUntil(track(writeAudio(encoder, silence(1))), 5);
    // Fewer frames than the queue holds: only the flush at the end waits.
    for (let k = 0; k < 3; k++) await encoder.addFrame(canvas(), k);
    const finish = track(encoder.finish());
    await advanceUntil(finish, 12);
    expect(finish.error).toBeInstanceOf(EncoderStalledError);
  });

  it('does not call a working encoder stalled when drawing takes a minute a frame', async () => {
    const api = fakeWebCodecs();
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, api);
    await advanceUntil(track(writeAudio(encoder, silence(1))), 5);
    for (let k = 0; k < 4; k++) {
      await encoder.addFrame(canvas(), k);
      // The renderer is slow: a minute passes before the next frame, the encoder's queue empty.
      await vi.advanceTimersByTimeAsync(60_000);
    }
    const finish = track(encoder.finish());
    await advanceUntil(finish, 5);
    expect(finish.error).toBeUndefined();
    expect(finish.settled).toBe(true);
  });

  it('finds an encoder that takes frames off its queue and never outputs, while drawing', async () => {
    const api = fakeWebCodecs();
    FakeVideoEncoder.swallowPolicy = hardwareStalls;
    const notes: string[] = [];
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, api, {
      note: (message) => notes.push(message),
    });
    await advanceUntil(track(writeAudio(encoder, silence(1))), 5);
    // Its queue never fills, so no call waits; 15 frames without output are not yet a backlog.
    for (let k = 0; k < 15; k++) {
      await encoder.addFrame(canvas(), k);
      await vi.advanceTimersByTimeAsync(1);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    await encoder.addFrame(canvas(), 15);
    // The sixteenth is: from then on the quiet time counts, and 10 seconds without output end it.
    await vi.advanceTimersByTimeAsync(ENCODER_STALL_MS - 1000);
    await encoder.addFrame(canvas(), 16);
    await vi.advanceTimersByTimeAsync(1000);
    const next = encoder.addFrame(canvas(), 17);
    await expect(next).rejects.toBeInstanceOf(EncoderStalledError);
    await expect(next).rejects.toMatchObject({ hardware: true });
    expect(notes.at(-1)).toBe(
      'the hardware encoder gave no sign of life for 10 s after 17 frames were given',
    );
  });

  it('tells the wait of a cancel at once, without waiting out the time', async () => {
    const api = fakeWebCodecs();
    FakeVideoEncoder.stallPolicy = hardwareStalls;
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, api);
    await advanceUntil(track(writeAudio(encoder, silence(1))), 5);
    const frames = track(
      (async () => {
        for (let k = 0; k < FRAMES; k++) await encoder.addFrame(canvas(), k);
      })(),
    );
    await vi.advanceTimersByTimeAsync(2000);
    expect(frames.settled).toBe(false);
    encoder.cancel();
    await untilTurns(() => frames.settled, { what: 'the wait to end at the cancel' });
    expect(frames.error).toMatchObject({ code: 'CANCELLED' });
  });

  it('calls onWait while it waits, so that the export can report and see a cancel', async () => {
    const api = fakeWebCodecs();
    FakeVideoEncoder.stallPolicy = hardwareStalls;
    const onWait = vi.fn();
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, api, { onWait });
    await advanceUntil(track(writeAudio(encoder, silence(1))), 5);
    const frames = track(
      (async () => {
        for (let k = 0; k < FRAMES; k++) await encoder.addFrame(canvas(), k);
      })(),
    );
    await vi.advanceTimersByTimeAsync(5500);
    expect(onWait).toHaveBeenCalledTimes(5);
    await advanceUntil(frames, 10);
  });

  it('blames the audio encoder, not the hardware, when the audio stalls', async () => {
    const api = fakeWebCodecs();
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, api);
    const stalled = FakeAudioEncoder.instances[0];
    if (!stalled) throw new Error('no audio encoder');
    stalled.stalled = true;
    const audio = track(writeAudio(encoder, silence(6)));
    await advanceUntil(audio, 15);
    expect(audio.error).toBeInstanceOf(EncoderStalledError);
    expect(audio.error).toMatchObject({ hardware: false });
  });

  it('names a computer with no software encoder, and what to do', async () => {
    const api = fakeWebCodecs();
    FakeVideoEncoder.supported = false;
    const refusal = createWebCodecsEncoder(job(), memorySink().sink, api, {
      acceleration: 'prefer-software',
    });
    await expect(refusal).rejects.toMatchObject({ code: 'ENCODER_UNAVAILABLE' });
    await expect(refusal).rejects.toThrow(
      'This computer has no software encoder for H.264 video at 1280×720, 30 fps in the built-in encoder. Choose FFmpeg in Settings → Video export',
    );
  });
});

describe('the export started again in software', () => {
  it('writes a whole file, with the audio once, after the hardware encoder stalled', async () => {
    const api = fakeWebCodecs();
    FakeVideoEncoder.stallPolicy = hardwareStalls;
    const { sink, events, file } = memorySink();
    const notes: string[] = [];
    const retries: string[] = [];
    const result = track(
      encodeWithFallback({
        choice: 'auto',
        attempt: attemptWith(api, sink, notes),
        beforeRetry: async () => {
          retries.push('retry');
          await sink.restartFile();
        },
      }),
    );
    await advanceUntil(result);
    expect(result.error).toBeUndefined();
    expect(result.settled).toBe(true);
    // The first encoder was the graphics card's, the second the CPU's.
    expect(FakeVideoEncoder.accelerations).toEqual(['no-preference', 'prefer-software']);
    expect(retries).toEqual(['retry']);
    expect(events.filter((event) => event === 'restart')).toHaveLength(1);
    // Nothing of the first attempt was written after the file was emptied.
    expect(events.slice(events.indexOf('restart') + 1)).not.toContain('restart');
    const [video, audio] = readMp4Tracks(file());
    expect(video?.sampleTimes).toHaveLength(FRAMES);
    // One second of sound in blocks of a second: not twice.
    expect(audio?.sampleTimes).toHaveLength(1);
    expect(notes.some((note) => note.includes('hardware encoder gave no sign of life'))).toBe(true);
    expect(notes.filter((note) => note.includes('built-in encoder configured'))).toEqual([
      expect.stringContaining('hardware acceleration no-preference'),
      expect.stringContaining('hardware acceleration prefer-software'),
    ]);
  });

  it('fails with the advice when software stalls too', async () => {
    const api = fakeWebCodecs();
    FakeVideoEncoder.stallPolicy = () => true;
    const { sink } = memorySink();
    const result = track(
      encodeWithFallback({
        choice: 'auto',
        attempt: attemptWith(api, sink, []),
        beforeRetry: () => sink.restartFile(),
      }),
    );
    await advanceUntil(result, 120);
    expect(result.error).toBeInstanceOf(EncoderStalledError);
    expect(result.error).toMatchObject({ hardware: false });
    expect((result.error as Error).message).toContain('Choose FFmpeg in Settings → Video export');
    expect(FakeVideoEncoder.accelerations).toEqual(['no-preference', 'prefer-software']);
  });

  it('starts in software and never restarts when the user chose software only', async () => {
    const api = fakeWebCodecs();
    FakeVideoEncoder.stallPolicy = hardwareStalls;
    const { sink, events, file } = memorySink();
    const result = track(
      encodeWithFallback({
        choice: 'software',
        attempt: attemptWith(api, sink, []),
        beforeRetry: () => sink.restartFile(),
      }),
    );
    await advanceUntil(result);
    expect(result.error).toBeUndefined();
    expect(FakeVideoEncoder.accelerations).toEqual(['prefer-software']);
    expect(events).not.toContain('restart');
    expect(readMp4Tracks(file())[0]?.sampleTimes).toHaveLength(FRAMES);
  });

  it('does not retry an encoder that failed with an error', async () => {
    const api = fakeWebCodecs();
    const { sink } = memorySink();
    const attempt = attemptWith(api, sink, []);
    const result = track(
      encodeWithFallback({
        choice: 'auto',
        attempt: async (acceleration) => {
          const running = attempt(acceleration);
          await untilTurns(() => FakeVideoEncoder.instances.length > 0);
          FakeVideoEncoder.instances[0]?.break('out of memory');
          await running;
        },
        beforeRetry: () => sink.restartFile(),
      }),
    );
    await advanceUntil(result, 5);
    expect(result.error).toMatchObject({ code: 'ENCODER_UNAVAILABLE' });
    expect(FakeVideoEncoder.accelerations).toEqual(['no-preference']);
  });
});
