import type { ExportJob, RawFrameFormat, VideoSettings } from '@ord/core';
import { frameTimestampUs } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { findBox, readBoxes, readMp4Tracks } from '../../../test-support/mp4.ts';
import { writeAudio } from './audio-blocks.ts';
import type { Pcm } from '../src/export/audio/mix-types.ts';
import { IpcCallError } from '../src/ipc.ts';
import { hashBytes } from '../src/render/media/hash-bytes.ts';
import { createRawFrameEncoder } from '../src/export/encode/raw-frame-encoder.ts';
import type { ExportSink } from '../src/export/encode/video-encoder.ts';
import { createExportEncoder } from '../src/export/encode/video-encoder.ts';
import { createProfiler } from '../src/export/export-profile.ts';
import type { FrameSourceFactory } from '../src/export/frame-source.ts';
import { createWebCodecsEncoder } from '../src/export/encode/webcodecs-encoder.ts';
import type { FakeAudioData } from './fake-webcodecs.ts';
import {
  FakeAudioEncoder,
  FakeEncodedAudioChunk,
  FakeEncodedVideoChunk,
  FakeVideoEncoder,
  fakeWebCodecs,
} from './fake-webcodecs.ts';
import { quietFor, until } from '../../../test-support/timing.ts';

const WIDTH = 1280;
const HEIGHT = 720;

function job(video: Partial<VideoSettings> = {}): ExportJob {
  const sample = sampleExportJob();
  return { ...sample, video: { ...sample.video, width: WIDTH, height: HEIGHT, fps: 30, ...video } };
}

/** A sink that keeps everything it is sent; `file` is the output file put together. */
function memorySink() {
  const calls: string[] = [];
  let file = new Uint8Array(0);
  const audio: ArrayBuffer[] = [];
  const frames: ArrayBuffer[] = [];
  const sink: ExportSink = {
    async writeFile(position, data) {
      calls.push(`file ${position} ${data.byteLength}`);
      if (position + data.byteLength > file.byteLength) {
        const grown = new Uint8Array(position + data.byteLength);
        grown.set(file);
        file = grown;
      }
      file.set(new Uint8Array(data), position);
    },
    async restartFile() {
      calls.push('restart');
      file = new Uint8Array(0);
    },
    async writeAudio(position, data) {
      calls.push(`audio ${position} ${data.byteLength}`);
      audio.push(data);
    },
    async startFfmpeg(format) {
      calls.push(`start ${JSON.stringify(format)}`);
    },
    async writeFrames(data) {
      calls.push(`frames ${data.byteLength}`);
      // The encoder reuses its buffers once a frame is answered: keep what it was.
      frames.push(data.slice(0));
      return data;
    },
  };
  return { sink, calls, audio, frames, file: () => file };
}

function silence(seconds: number): Pcm {
  const length = Math.round(seconds * 48_000);
  return { sampleRate: 48_000, channels: [new Float32Array(length), new Float32Array(length)] };
}

const canvas = (width = WIDTH, height = HEIGHT) => ({ width, height }) as HTMLCanvasElement;

/** A source that gives `rgba` frames read by `read` (at the start; the frame is kept for `finish`). */
const rgbaFrames =
  (read: () => ArrayBuffer): FrameSourceFactory =>
  () => {
    const started: ArrayBuffer[] = [];
    return {
      format: 'rgba',
      readAhead: 0,
      start: () => {
        started.push(read());
      },
      finish: async (into) => {
        into.set(new Uint8Array(started.shift() as ArrayBuffer));
      },
    };
  };

describe('the built-in encoder (WebCodecs and mp4-muxer)', () => {
  beforeEach(() => {
    // The muxer checks its chunks against the browser's classes.
    vi.stubGlobal('EncodedVideoChunk', FakeEncodedVideoChunk);
    vi.stubGlobal('EncodedAudioChunk', FakeEncodedAudioChunk);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function encode(frames: number, video: Partial<VideoSettings> = {}, seconds = frames / 30) {
    const { sink, file } = memorySink();
    const encoder = await createWebCodecsEncoder(job(video), sink, fakeWebCodecs());
    await writeAudio(encoder, silence(seconds));
    for (let k = 0; k < frames; k++) await encoder.addFrame(canvas(), k);
    await encoder.finish();
    return file();
  }

  it('writes an MP4 with H.264 video and Opus audio, the index at the end', async () => {
    const file = await encode(90);
    expect(readBoxes(file).map((box) => box.type)).toEqual(['ftyp', 'mdat', 'moov']);
    const [video, audio] = readMp4Tracks(file);
    expect(video).toMatchObject({
      handler: 'vide',
      codec: 'avc1',
      codecBoxes: ['avcC'],
      width: WIDTH,
      height: HEIGHT,
      keyframes: [0, 60],
    });
    expect(video?.sampleTimes.length).toBe(90);
    video?.sampleTimes.forEach((time, k) => {
      expect(Math.abs(time / video.timescale - frameTimestampUs(k, 30) / 1e6)).toBeLessThan(
        1 / video.timescale,
      );
    });
    expect(audio).toMatchObject({ handler: 'soun', codec: 'Opus', codecBoxes: ['dOps'] });
    expect(audio?.channels).toBe(2);
    expect(audio?.sampleRate).toBe(48_000);
    expect(audio?.sampleTimes.length).toBe(3);
  });

  it('notes its configuration and the first chunk the video encoder produced, once', async () => {
    const notes: string[] = [];
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, fakeWebCodecs(), {
      note: (message) => notes.push(message),
    });
    expect(notes).toEqual([
      'built-in encoder configured: avc1.64001f 1280x720, 30 fps, 8800 kbit/s, hardware acceleration no-preference',
    ]);
    await writeAudio(encoder, silence(1));
    for (let k = 0; k < 6; k++) await encoder.addFrame(canvas(), k);
    await encoder.finish();
    expect(notes.slice(1)).toEqual([
      expect.stringMatching(
        /^the video encoder produced its first chunk, after \d+ frames were given$/,
      ),
    ]);
  });

  it('writes AV1 video', async () => {
    const [video] = readMp4Tracks(
      await encode(3, { encoder: { kind: 'webcodecs', codec: 'av1' } }),
    );
    expect(video?.codec).toBe('av01');
  });

  it('hands every frame to the encoder at its exact time, with a keyframe every 2 seconds', async () => {
    await encode(150);
    const [videoEncoder] = FakeVideoEncoder.instances;
    expect(videoEncoder?.config).toMatchObject({
      codec: 'avc1.64001f',
      width: WIDTH,
      height: HEIGHT,
    });
    const inputs = videoEncoder?.inputs ?? [];
    expect(inputs.length).toBe(150);
    inputs.forEach((input, k) => {
      expect(input.timestamp).toBe(frameTimestampUs(k, 30));
      expect(input.duration).toBe(frameTimestampUs(k + 1, 30) - frameTimestampUs(k, 30));
      expect(input.options).toEqual({ keyFrame: k % 60 === 0 });
    });
  });

  it('encodes the mix a second at a time, before the frames', async () => {
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, fakeWebCodecs());
    const pcm = silence(2.5);
    pcm.channels[0]?.fill(0.25);
    pcm.channels[1]?.fill(-0.5);
    const created: FakeAudioData[] = [];
    const original = FakeAudioEncoder.prototype.encode;
    vi.spyOn(FakeAudioEncoder.prototype, 'encode').mockImplementation(function (
      this: FakeAudioEncoder,
      data,
      options,
    ) {
      created.push(data);
      original.call(this, data, options);
    });
    await writeAudio(encoder, pcm);
    expect(created.map((data) => [data.timestamp, data.numberOfFrames])).toEqual([
      [0, 48_000],
      [1_000_000, 48_000],
      [2_000_000, 24_000],
    ]);
    const first = created[0]?.init;
    expect(first).toMatchObject({ format: 'f32-planar', sampleRate: 48_000, numberOfChannels: 2 });
    const planar = first?.data as Float32Array;
    expect(planar[0]).toBe(0.25);
    expect(planar[48_000]).toBe(-0.5);
    expect(created.every((data) => data.closed)).toBe(true);
    await expect(encoder.addAudio(pcm)).rejects.toThrow('ended already');
    await expect(encoder.endAudio()).rejects.toThrow('ended already');
    encoder.cancel();
  });

  it('numbers the mix by the frames given, whatever the blocks are', async () => {
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, fakeWebCodecs());
    const created: FakeAudioData[] = [];
    const original = FakeAudioEncoder.prototype.encode;
    vi.spyOn(FakeAudioEncoder.prototype, 'encode').mockImplementation(function (
      this: FakeAudioEncoder,
      data,
      options,
    ) {
      created.push(data);
      original.call(this, data, options);
    });
    // Blocks of 0.5 s, 1 s and 1.5 s, and one of 3,000 frames.
    for (const frames of [24_000, 48_000, 72_000, 3000])
      await encoder.addAudio(silence(frames / 48_000));
    await encoder.endAudio();
    expect(created.map((data) => [data.timestamp, data.numberOfFrames])).toEqual([
      [0, 24_000],
      [500_000, 48_000],
      [1_500_000, 48_000],
      [2_500_000, 24_000],
      [3_000_000, 3000],
    ]);
    encoder.cancel();
  });

  it('waits while the encoder holds 4 frames', async () => {
    const { sink } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, fakeWebCodecs());
    await writeAudio(encoder, silence(1));
    const [videoEncoder] = FakeVideoEncoder.instances;
    if (!videoEncoder) throw new Error('no encoder');
    videoEncoder.hold = true;
    for (let k = 0; k < 3; k++) await encoder.addFrame(canvas(), k);
    let done = false;
    const fourth = encoder.addFrame(canvas(), 3).then(() => {
      done = true;
    });
    // The fourth frame must stay held while the encoder keeps 4.
    await quietFor(20);
    expect(done).toBe(false);
    expect(videoEncoder.encodeQueueSize).toBe(4);
    videoEncoder.hold = false;
    videoEncoder.release();
    await fourth;
    await encoder.finish();
  });

  it('writes the whole mix first, then the frames', async () => {
    const { sink, file } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, fakeWebCodecs());
    await writeAudio(encoder, silence(2));
    for (let k = 0; k < 30; k++) await encoder.addFrame(canvas(), k);
    await encoder.finish();
    const mdat = findBox(file(), ['mdat']);
    const text = new TextDecoder().decode(file().subarray(mdat.body, mdat.end));
    expect(text.indexOf('audio@0')).toBeLessThan(text.indexOf('frame@0'));
    expect(text).toContain('frame@0frame@33333frame@66667');
  });

  it('refuses a configuration the computer cannot encode, before encoding anything', async () => {
    const api = fakeWebCodecs();
    FakeVideoEncoder.supported = false;
    const refusal = createWebCodecsEncoder(
      job({ width: 3840, height: 2160, fps: 240 }),
      memorySink().sink,
      api,
    );
    await expect(refusal).rejects.toMatchObject({ code: 'ENCODER_UNAVAILABLE' });
    await expect(refusal).rejects.toThrow('H.264 video at 3840×2160, 240 fps');
    expect(FakeVideoEncoder.instances).toEqual([]);

    FakeVideoEncoder.supported = true;
    FakeAudioEncoder.supported = false;
    await expect(createWebCodecsEncoder(job(), memorySink().sink, api)).rejects.toThrow('Opus');
  });

  it('checks the order of the calls and the frames', async () => {
    const encoder = await createWebCodecsEncoder(job(), memorySink().sink, fakeWebCodecs());
    await expect(encoder.addFrame(canvas(), 0)).rejects.toThrow('audio');
    await expect(encoder.addAudio({ sampleRate: 44_100, channels: [] })).rejects.toThrow('48 kHz');
    await writeAudio(encoder, silence(1));
    await expect(encoder.addFrame(canvas(), 1)).rejects.toThrow('frame 0 was due');
    await expect(encoder.addFrame(canvas(1920, 1080), 0)).rejects.toThrow('1920×1080');
    await encoder.addFrame(canvas(), 0);
    encoder.cancel();
  });

  it('fails the next call when the encoder breaks', async () => {
    const encoder = await createWebCodecsEncoder(job(), memorySink().sink, fakeWebCodecs());
    await writeAudio(encoder, silence(1));
    await encoder.addFrame(canvas(), 0);
    FakeVideoEncoder.instances[0]?.break('out of memory');
    const failure = encoder.addFrame(canvas(), 1);
    await expect(failure).rejects.toMatchObject({ code: 'ENCODER_UNAVAILABLE' });
    await expect(failure).rejects.toThrow('The video encoder failed: out of memory');
    await expect(encoder.finish()).rejects.toThrow('out of memory');
  });

  it('fails when the main process cannot write the file', async () => {
    const { sink } = memorySink();
    sink.writeFile = async () => {
      throw new IpcCallError('INTERNAL', 'The disk is full.');
    };
    const encoder = await createWebCodecsEncoder(job(), sink, fakeWebCodecs());
    await writeAudio(encoder, silence(1));
    for (let k = 0; k < 3; k++) await encoder.addFrame(canvas(), k);
    // The main process's error is kept as it is, not made an encoder failure.
    const failure = encoder.finish();
    await expect(failure).rejects.toMatchObject({ code: 'INTERNAL', message: 'The disk is full.' });
  });

  it('stops at once when cancelled', async () => {
    const { sink, calls } = memorySink();
    const encoder = await createWebCodecsEncoder(job(), sink, fakeWebCodecs());
    await writeAudio(encoder, silence(1));
    await encoder.addFrame(canvas(), 0);
    encoder.cancel();
    expect(FakeVideoEncoder.instances[0]?.state).toBe('closed');
    expect(FakeAudioEncoder.instances[0]?.state).toBe('closed');
    await expect(encoder.addFrame(canvas(), 1)).rejects.toMatchObject({ code: 'CANCELLED' });
    await expect(encoder.finish()).rejects.toMatchObject({ code: 'CANCELLED' });
    // Nothing may be written after the cancel.
    await quietFor(10);
    expect(calls).toEqual([]);
  });
});

describe('the ffmpeg encoder (raw frames)', () => {
  const format: RawFrameFormat = { width: WIDTH, height: HEIGHT, fps: 30, pixelFormat: 'rgba' };
  const ffmpegJob = () =>
    job({ encoder: { kind: 'ffmpeg', encoder: 'h264_nvenc', audioBitrate: 256_000 } });

  it('sends the mix as interleaved little-endian floats, then starts ffmpeg', async () => {
    const { sink, calls, audio } = memorySink();
    const encoder = createRawFrameEncoder(
      ffmpegJob(),
      sink,
      rgbaFrames(() => new ArrayBuffer(0)),
    );
    const pcm = silence(25);
    pcm.channels[0]?.fill(0.5);
    pcm.channels[1]?.fill(-1);
    await writeAudio(encoder, pcm);
    const bytes = 25 * 48_000 * 8;
    const piece = 4 * 1024 * 1024;
    expect(calls).toEqual([
      `audio 0 ${piece}`,
      `audio ${piece} ${piece}`,
      `audio ${2 * piece} ${bytes - 2 * piece}`,
      `start ${JSON.stringify(format)}`,
    ]);
    const first = new DataView(audio[0] as ArrayBuffer);
    expect([
      first.getFloat32(0, true),
      first.getFloat32(4, true),
      first.getFloat32(8, true),
    ]).toEqual([0.5, -1, 0.5]);
    await expect(encoder.addAudio(pcm)).rejects.toThrow('ended already');
  });

  it('packs the blocks into the same pieces however they are cut', async () => {
    const pieces: string[][] = [];
    const bytes: string[] = [];
    for (const blockFrames of [48_000, 1, 777_777, 4801]) {
      const { sink, calls, audio } = memorySink();
      const encoder = createRawFrameEncoder(
        ffmpegJob(),
        sink,
        rgbaFrames(() => new ArrayBuffer(0)),
      );
      const pcm = silence(11);
      pcm.channels[0]?.forEach((_, k) => {
        pcm.channels[0]![k] = k;
        pcm.channels[1]![k] = -k;
      });
      await writeAudio(encoder, pcm, blockFrames);
      pieces.push(calls.filter((call) => call.startsWith('audio')));
      bytes.push(audio.map((piece) => hashBytes(new Uint8Array(piece))).join(''));
    }
    const piece = 4 * 1024 * 1024;
    expect(pieces[0]).toEqual([`audio 0 ${piece}`, `audio ${piece} ${11 * 48_000 * 8 - piece}`]);
    for (const other of pieces) expect(other).toEqual(pieces[0]);
    for (const other of bytes) expect(other).toBe(bytes[0]);
  });

  it('reads each frame back and sends it, three frames on their way at most', async () => {
    const { sink, calls, frames } = memorySink();
    const releases: Array<() => void> = [];
    const writes: string[] = [];
    sink.writeFrames = (data) => {
      writes.push(`frame ${new Uint8Array(data)[0]}`);
      return new Promise<ArrayBuffer>((resolve) => {
        releases.push(() => resolve(data));
      });
    };
    let read = 0;
    const encoder = createRawFrameEncoder(
      ffmpegJob(),
      sink,
      rgbaFrames(() => new Uint8Array(WIDTH * HEIGHT * 4).fill(read++).buffer),
    );
    await writeAudio(encoder, silence(0.1));
    for (let index = 0; index < 3; index++) await encoder.addFrame(canvas(), index);
    expect(writes).toEqual(['frame 0', 'frame 1', 'frame 2']);
    let fourth = false;
    const next = encoder.addFrame(canvas(), 3).then(() => {
      fourth = true;
    });
    await until(() => read === 4, { what: 'frame 3 to be read' });
    // Frame 3 is read at once but waits for one of the three to be taken.
    expect([read, fourth, writes.length]).toEqual([4, false, 3]);
    releases[0]?.();
    await next;
    expect(writes).toEqual(['frame 0', 'frame 1', 'frame 2', 'frame 3']);
    let finished = false;
    const finish = encoder.finish().then(() => {
      finished = true;
    });
    // The export must not finish while sends are unanswered.
    await quietFor(10);
    expect(finished).toBe(false);
    for (const release of releases) release();
    await finish;
    expect(calls.filter((call) => call.startsWith('frames'))).toEqual([]);
    expect(frames).toEqual([]);
  });

  it('counts what it sent in the measuring mode, and sends the same without it', async () => {
    const run = async (profiling: boolean) => {
      const { sink, frames } = memorySink();
      const profiler = createProfiler(profiling);
      let read = 0;
      const encoder = createRawFrameEncoder(
        ffmpegJob(),
        sink,
        rgbaFrames(() => new Uint8Array(16).fill(read++).buffer),
        { profiler },
      );
      await writeAudio(encoder, silence(0.1));
      for (let index = 0; index < 5; index++) {
        profiler.beginFrame(index);
        await encoder.addFrame(canvas(), index);
      }
      await encoder.finish();
      return {
        sent: frames.map((data) => [...new Uint8Array(data).subarray(0, 16)]),
        report: profiler.report(),
      };
    };
    const measured = await run(true);
    const plain = await run(false);
    expect(measured.sent).toEqual(plain.sent);
    expect(plain.report).toBeNull();
    expect(measured.report?.counters).toEqual({
      frames: 5,
      sends: 5,
      bytes: 5 * WIDTH * HEIGHT * 4,
      maxInFlight: 1,
    });
    expect(Object.keys(measured.report?.series ?? {}).sort()).toEqual([
      'frame',
      'handover',
      'read',
      'rtt',
      'start',
      'wait',
    ]);
    expect(measured.report?.series.rtt).toHaveLength(5);
  });

  it('starts ffmpeg in the format the source gives, asking it for the layout of the encoder', async () => {
    const asked: string[] = [];
    const start = async (
      encoder: 'h264_nvenc' | 'hevc_qsv',
      format: 'yuv420p' | 'nv12' | 'rgba',
    ) => {
      const { sink, calls } = memorySink();
      const made = createRawFrameEncoder(
        job({ encoder: { kind: 'ffmpeg', encoder, audioBitrate: 256_000 } }),
        sink,
        (layout) => {
          asked.push(layout);
          return {
            format,
            readAhead: 0,
            start: () => {},
            finish: async () => {},
          };
        },
      );
      await writeAudio(made, silence(0.01));
      return calls.find((call) => call.startsWith('start '));
    };
    const formatOf = (pixelFormat: string) =>
      `start ${JSON.stringify({ width: WIDTH, height: HEIGHT, fps: 30, pixelFormat })}`;
    expect(await start('h264_nvenc', 'yuv420p')).toBe(formatOf('yuv420p'));
    expect(await start('hevc_qsv', 'nv12')).toBe(formatOf('nv12'));
    // A source that could not pack the frames gives rgba: ffmpeg is told so.
    expect(await start('hevc_qsv', 'rgba')).toBe(formatOf('rgba'));
    expect(asked).toEqual(['yuv420p', 'nv12', 'nv12']);
  });

  it('puts each step of the profile under the frame it was done for, also those finished last', async () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { sink } = memorySink();
    const profiler = createProfiler(true);
    // Frame k takes 100 × (k + 1) ms to be read; three frames are read ahead.
    let issued = 0;
    const started: number[] = [];
    const encoder = createRawFrameEncoder(
      ffmpegJob(),
      sink,
      () => ({
        format: 'rgba',
        readAhead: 2,
        start: () => {
          started.push(issued++);
        },
        finish: async () => {
          now += 100 * ((started.shift() ?? 0) + 1);
        },
      }),
      { profiler },
    );
    await writeAudio(encoder, silence(0.1));
    for (let index = 0; index < 6; index++) {
      profiler.beginFrame(index);
      await encoder.addFrame(canvas(), index);
    }
    await encoder.finish();
    const report = profiler.report();
    clock.mockRestore();
    expect(report?.series.read).toEqual([100, 200, 300, 400, 500, 600]);
  });

  it('aborts the read that waits for the GPU when cancelled, and reports the cancel', async () => {
    const { sink } = memorySink();
    let signalSeen: AbortSignal | undefined;
    const encoder = createRawFrameEncoder(ffmpegJob(), sink, () => ({
      format: 'rgba',
      readAhead: 0,
      start: () => {},
      finish: (_into, signal) => {
        signalSeen = signal;
        return new Promise<void>((_resolve, reject) => {
          signal?.addEventListener('abort', () =>
            reject(new Error('The read-back was cancelled.')),
          );
        });
      },
    }));
    await writeAudio(encoder, silence(0.1));
    const adding = encoder.addFrame(canvas(), 0);
    await until(() => signalSeen !== undefined, { what: 'the read-back to start' });
    encoder.cancel();
    await expect(adding).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(signalSeen?.aborted).toBe(true);
  });

  it('has the source look once more at the end, and fails the export when it fails', async () => {
    const run = async (verify: () => Promise<void>) => {
      const { sink } = memorySink();
      const order: string[] = [];
      const encoder = createRawFrameEncoder(ffmpegJob(), sink, () => ({
        format: 'rgba',
        readAhead: 0,
        start: () => {
          order.push('start');
        },
        finish: async () => {
          order.push('finish');
        },
        verify: async () => {
          order.push('verify');
          await verify();
        },
      }));
      await writeAudio(encoder, silence(0.1));
      await encoder.addFrame(canvas(), 0);
      const finished = await encoder.finish().then(
        () => null,
        (error: unknown) => error,
      );
      return { order, finished };
    };
    const good = await run(async () => {});
    // After the last frame is read and sent.
    expect(good.order).toEqual(['start', 'finish', 'verify']);
    expect(good.finished).toBeNull();
    const bad = await run(async () => {
      throw new Error('The graphics card was lost while the frames were read back.');
    });
    expect(bad.finished).toMatchObject({ message: expect.stringContaining('graphics card') });
  });

  it('does not have the source look at the end after a failed send or a cancel', async () => {
    const make = (sink: ExportSink) => {
      const verified: Array<AbortSignal | undefined> = [];
      const encoder = createRawFrameEncoder(ffmpegJob(), sink, () => ({
        format: 'rgba',
        readAhead: 0,
        start: () => {},
        finish: async () => {},
        verify: async (signal) => {
          verified.push(signal);
        },
      }));
      return { encoder, verified };
    };
    const failing = memorySink().sink;
    failing.writeFrames = async () => {
      throw new Error('ffmpeg stopped unexpectedly.');
    };
    const sent = make(failing);
    await writeAudio(sent.encoder, silence(0.1));
    await sent.encoder.addFrame(canvas(), 0);
    await expect(sent.encoder.finish()).rejects.toThrow('ffmpeg stopped unexpectedly.');
    expect(sent.verified).toEqual([]);

    const cancelled = make(memorySink().sink);
    await writeAudio(cancelled.encoder, silence(0.1));
    await cancelled.encoder.addFrame(canvas(), 0);
    cancelled.encoder.cancel();
    await expect(cancelled.encoder.finish()).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(cancelled.verified).toEqual([]);
  });

  it('gives the look at the end the signal of the cancel, and reports a cancel during it as one', async () => {
    const { sink } = memorySink();
    let seen: AbortSignal | undefined;
    const encoder = createRawFrameEncoder(ffmpegJob(), sink, () => ({
      format: 'rgba',
      readAhead: 0,
      start: () => {},
      finish: async () => {},
      verify: (signal) => {
        seen = signal;
        return new Promise<void>((_resolve, reject) => {
          signal?.addEventListener('abort', () =>
            reject(new Error('The read-back was cancelled.')),
          );
        });
      },
    }));
    await writeAudio(encoder, silence(0.1));
    await encoder.addFrame(canvas(), 0);
    const finishing = encoder.finish();
    await until(() => seen !== undefined, { what: 'the final look to start' });
    encoder.cancel();
    await expect(finishing).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(seen?.aborted).toBe(true);
  });

  it('reports a failed send on the next call', async () => {
    const { sink } = memorySink();
    sink.writeFrames = async () => {
      throw new Error('ffmpeg stopped unexpectedly.');
    };
    const encoder = createRawFrameEncoder(
      ffmpegJob(),
      sink,
      rgbaFrames(() => new ArrayBuffer(4)),
    );
    await writeAudio(encoder, silence(0.1));
    await encoder.addFrame(canvas(), 0);
    await expect(encoder.addFrame(canvas(), 1)).rejects.toThrow('ffmpeg stopped unexpectedly.');
  });

  it('checks the order of the calls and stops when cancelled', async () => {
    const { sink, calls } = memorySink();
    const encoder = createRawFrameEncoder(
      ffmpegJob(),
      sink,
      rgbaFrames(() => new ArrayBuffer(4)),
    );
    await expect(encoder.addFrame(canvas(), 0)).rejects.toThrow('audio');
    await writeAudio(encoder, silence(0.01));
    await expect(encoder.addFrame(canvas(), 2)).rejects.toThrow('frame 0 was due');
    await expect(encoder.addFrame(canvas(640, 360), 0)).rejects.toThrow('640×360');
    encoder.cancel();
    await expect(encoder.addFrame(canvas(), 0)).rejects.toMatchObject({ code: 'CANCELLED' });
    await expect(encoder.finish()).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(calls.filter((call) => call.startsWith('frames'))).toEqual([]);
  });
});

describe('createExportEncoder', () => {
  it('needs a source of frames for ffmpeg', async () => {
    const { sink } = memorySink();
    await expect(
      createExportEncoder(
        job({ encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 } }),
        sink,
      ),
    ).rejects.toThrow('source of frames');
  });

  it('chooses the encoder of the job', async () => {
    const { sink, calls } = memorySink();
    const encoder = await createExportEncoder(
      job({ encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 } }),
      sink,
      rgbaFrames(() => new ArrayBuffer(0)),
    );
    await writeAudio(encoder, silence(0));
    expect(calls).toEqual([
      `start ${JSON.stringify({ width: WIDTH, height: HEIGHT, fps: 30, pixelFormat: 'rgba' })}`,
    ]);
  });
});
