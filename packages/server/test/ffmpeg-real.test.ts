import { execFile, spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { RawFrameFormat } from '@ord/core';
import { rawFrameBytes } from '@ord/core';
import type { FfmpegVideoEncoder } from '@ord/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FFMPEG, FFPROBE, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { testCard } from '../../../test-support/frame-card.ts';
import { rgbaToYuv } from '../../../test-support/yuv-reference.ts';
import { FfmpegEncoder } from '../src/ffmpeg/encoder.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const FRAME: RawFrameFormat = { width: 64, height: 36, fps: 30, pixelFormat: 'rgba' };
const FRAMES = 15;

interface ProbedStream {
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  color_space?: string;
  color_range?: string;
  nb_frames?: string;
  sample_rate?: string;
  channels?: number;
}

describeWithFfmpeg('ffmpeg export arguments with the real ffmpeg', () => {
  let root: string;
  beforeEach(async () => {
    root = await makeTempRoot();
  });
  afterEach(async () => {
    await removeTempRoot(root);
  });

  it('encodes raw frames and float audio with libx264 into an MP4', async () => {
    const audioFile = path.join(root, 'audio.f32');
    const outputFile = path.join(root, 'video.mp4.part');
    // Half a second of 48 kHz stereo silence, 32-bit float.
    await writeFile(audioFile, new Uint8Array(24_000 * 2 * 4));
    const encoder = await FfmpegEncoder.start({
      executable: FFMPEG,
      encoder: 'libx264',
      quality: 'draft',
      frame: FRAME,
      audioFile,
      audioBitrate: 192_000,
      outputFile,
    });
    const frameBytes = rawFrameBytes(FRAME);
    for (let k = 0; k < FRAMES; k++) {
      const frame = new Uint8Array(frameBytes);
      for (let p = 0; p < frameBytes; p += 4) {
        frame[p] = (k * 16) % 256;
        frame[p + 1] = (p / 4) % 256;
        frame[p + 2] = 128;
        frame[p + 3] = 255;
      }
      await encoder.write(frame);
    }
    await encoder.finish();

    const { stdout } = await promisify(execFile)(
      FFPROBE,
      [
        ...['-v', 'error', '-count_frames', '-show_streams', '-show_format'],
        ...['-of', 'json', outputFile],
      ],
      { windowsHide: true },
    );
    const probed = JSON.parse(stdout) as {
      streams: ProbedStream[];
      format: { format_name: string };
    };
    expect(probed.format.format_name).toContain('mp4');
    const video = probed.streams.find((stream) => stream.codec_type === 'video');
    const audio = probed.streams.find((stream) => stream.codec_type === 'audio');
    expect(video).toMatchObject({
      codec_name: 'h264',
      width: 64,
      height: 36,
      pix_fmt: 'yuv420p',
      color_space: 'bt709',
      nb_frames: String(FRAMES),
    });
    expect(audio).toMatchObject({ codec_name: 'aac', sample_rate: '48000', channels: 2 });
  });

  /** Encodes `frames` (in `format`) and a second of silence with `encoder`; the file and its seconds taken. */
  async function encodeFrames(
    format: RawFrameFormat,
    frames: readonly Uint8Array[],
    encoder: FfmpegVideoEncoder = 'libx264',
  ): Promise<{ file: string; ms: number }> {
    const audioFile = path.join(root, `audio-${frames.length}.f32`);
    const file = path.join(
      root,
      `video-${format.pixelFormat}-${Math.random().toString(36).slice(2)}.mp4`,
    );
    await writeFile(audioFile, new Uint8Array(24_000 * 2 * 4));
    const started = performance.now();
    const process = await FfmpegEncoder.start({
      executable: FFMPEG,
      encoder,
      quality: 'draft',
      frame: format,
      audioFile,
      audioBitrate: 192_000,
      outputFile: file,
    });
    for (const frame of frames) await process.write(frame);
    await process.finish();
    return { file, ms: performance.now() - started };
  }

  /** The first frame of `file` decoded as raw `format`. */
  function firstFrame(
    file: string,
    size: { width: number; height: number },
    format: 'rgba' | 'yuv420p' = 'rgba',
  ): Uint8Array {
    const result = spawnSync(
      FFMPEG,
      ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', format, 'pipe:1'],
      { maxBuffer: 1 << 28, windowsHide: true },
    );
    expect(result.status).toBe(0);
    expect(result.stdout.length).toBe(rawFrameBytes({ ...size, pixelFormat: format }));
    return new Uint8Array(result.stdout);
  }

  async function probe(file: string): Promise<ProbedStream> {
    const { stdout } = await promisify(execFile)(
      FFPROBE,
      [...['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', file]],
      { windowsHide: true },
    );
    return (JSON.parse(stdout) as { streams: ProbedStream[] }).streams[0]!;
  }

  const SMALL = { width: 128, height: 64 };

  it('gives the same picture from frames packed as YUV as from rgba frames', async () => {
    for (const rgb of [
      [51, 102, 153],
      [200, 30, 60],
      [128, 128, 128],
      [250, 250, 20],
    ]) {
      const rgba = new Uint8Array(SMALL.width * SMALL.height * 4);
      for (let i = 0; i < rgba.length; i += 4) rgba.set([rgb[0]!, rgb[1]!, rgb[2]!, 255], i);
      const reference = await encodeFrames(
        { ...SMALL, fps: 30, pixelFormat: 'rgba' },
        Array(8).fill(rgba),
      );
      const expected = firstFrame(reference.file, SMALL, 'yuv420p');
      for (const layout of ['yuv420p', 'nv12'] as const) {
        const packed = rgbaToYuv(rgba, SMALL.width, SMALL.height, layout);
        const { file } = await encodeFrames(
          { ...SMALL, fps: 30, pixelFormat: layout },
          Array(8).fill(packed),
        );
        const decoded = firstFrame(file, SMALL, 'yuv420p');
        let worst = 0;
        for (let i = 0; i < decoded.length; i++)
          worst = Math.max(worst, Math.abs(decoded[i]! - expected[i]!));
        // Decoded back to YUV, so that a level of chroma is not read as two levels of colour.
        expect(worst, `${rgb} as ${layout}`).toBeLessThanOrEqual(1);
        // The tags of the file do not depend on the route.
        expect(await probe(file)).toMatchObject({
          pix_fmt: 'yuv420p',
          color_space: 'bt709',
          color_range: 'tv',
        });
      }
    }
  });

  it('gives the same picture on the test card (PSNR) and the same file tags', async () => {
    const card = testCard(SMALL.width, SMALL.height);
    const viaRgba = await encodeFrames(
      { ...SMALL, fps: 30, pixelFormat: 'rgba' },
      Array(8).fill(card.rgba),
    );
    const packed = rgbaToYuv(card.rgba, SMALL.width, SMALL.height, 'yuv420p');
    const viaYuv = await encodeFrames(
      { ...SMALL, fps: 30, pixelFormat: 'yuv420p' },
      Array(8).fill(packed),
    );
    const a = firstFrame(viaRgba.file, SMALL);
    const b = firstFrame(viaYuv.file, SMALL);
    let squares = 0;
    for (let i = 0; i < a.length; i++) squares += (a[i]! - b[i]!) ** 2;
    const psnr = 10 * Math.log10((255 * 255) / Math.max(squares / a.length, 1e-9));
    console.info(`test card through x264: rgba route vs yuv420p route ${psnr.toFixed(1)} dB`);
    expect(psnr).toBeGreaterThan(35);
    // The two files hold slightly different pictures, so the average bit rate (a size of the
    // encoded content) can differ by a few bytes. Every other field is a tag and must match.
    const withoutBitRate = (stream: ProbedStream) =>
      Object.fromEntries(Object.entries(stream).filter(([key]) => key !== 'bit_rate'));
    expect(withoutBitRate(await probe(viaYuv.file))).toEqual(
      withoutBitRate(await probe(viaRgba.file)),
    );
  });

  it('makes the same video from 3/8 of the bytes with YUV frames', async () => {
    const size = { width: 1280, height: 720 };
    const card = testCard(size.width, size.height);
    const count = 30;
    const frames = {
      rgba: Array<Uint8Array>(count).fill(card.rgba),
      yuv420p: Array<Uint8Array>(count).fill(
        rgbaToYuv(card.rgba, size.width, size.height, 'yuv420p'),
      ),
    };
    const written = { rgba: 0, yuv420p: 0 };
    for (const pixelFormat of ['rgba', 'yuv420p'] as const) {
      for (const frame of frames[pixelFormat]) {
        expect(frame.length).toBe(rawFrameBytes({ ...size, pixelFormat }));
      }
      const { file, ms } = await encodeFrames(
        { ...size, fps: 60, pixelFormat },
        frames[pixelFormat],
      );
      const probed = JSON.parse(
        (
          await promisify(execFile)(
            FFPROBE,
            [
              ...['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_streams'],
              ...['-of', 'json', file],
            ],
            { windowsHide: true },
          )
        ).stdout,
      ) as { streams: ProbedStream[] };
      written[pixelFormat] = Number(probed.streams[0]?.nb_frames);
      // The time is for the log only: it depends on the machine and x264 dominates it.
      console.info(`${count} frames of 1280×720 as ${pixelFormat}: ${ms.toFixed(0)} ms`);
    }
    // ffmpeg makes whole frames of what it is given: the frames it made, times the size of a frame
    // in its input format, is what went through the pipe (it would be more if it read more).
    expect(written).toEqual({ rgba: count, yuv420p: count });
    const piped = (pixelFormat: 'rgba' | 'yuv420p') =>
      written[pixelFormat] * rawFrameBytes({ ...size, pixelFormat });
    expect(piped('yuv420p') * 8).toBe(piped('rgba') * 3);
  });
});
