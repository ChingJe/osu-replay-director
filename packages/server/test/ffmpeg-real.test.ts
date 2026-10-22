import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { RawFrameFormat } from '@ord/core';
import { rawFrameBytes } from '@ord/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FFMPEG, FFPROBE, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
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

    const { stdout } = await promisify(execFile)(FFPROBE, [
      ...['-v', 'error', '-count_frames', '-show_streams', '-show_format'],
      ...['-of', 'json', outputFile],
    ]);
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
});
