// The page script of the encoders' end-to-end test (bundled by the test, run in the app's
// page): draws synthetic frames on a WebGL canvas, as the renderer does, and runs them with a
// synthetic mix through the encoders, with a stand-in for the main process.

import type { ExportJob, VideoSettings, WebCodecsCodec } from '@ord/core';
import { createExportEncoder } from '../packages/web/src/export/encode/video-encoder.ts';
import { canvasFrameSource } from './canvas-frame-source.ts';
import { sampleExportJob } from '../test-support/export-job.ts';

/** What the ffmpeg encoder sent for one frame and a short mix. */
export interface RawFrameResult {
  calls: string[];
  /** RGBA of the frame's top-left and bottom-left pixels. */
  topLeft: number[];
  bottomLeft: number[];
  /** The first interleaved samples of the mix. */
  samples: number[];
}

export interface EncodeTestOptions {
  codec: WebCodecsCodec;
  width: number;
  height: number;
  fps: VideoSettings['fps'];
  frames: number;
  audioSeconds: number;
}

export interface EncodeTestResult {
  /** The file, base64. */
  file: string;
  /** How many writes the main process would have received. */
  writes: number;
}

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(text);
}

/** Encodes synthetic frames and a tone with the built-in encoder; the file it wrote. */
async function encodeSyntheticVideo(options: EncodeTestOptions): Promise<EncodeTestResult> {
  const { width, height, fps } = options;
  const sample = sampleExportJob();
  const job: ExportJob = {
    ...sample,
    video: {
      ...sample.video,
      width,
      height,
      fps,
      encoder: { kind: 'webcodecs', codec: options.codec },
    },
  };

  let file = new Uint8Array(0);
  let writes = 0;
  const encoder = await createExportEncoder(job, {
    async writeFile(position, data) {
      writes++;
      if (position + data.byteLength > file.byteLength) {
        const grown = new Uint8Array(position + data.byteLength);
        grown.set(file);
        file = grown;
      }
      file.set(new Uint8Array(data), position);
    },
    restartFile: () => Promise.reject(new Error('this page starts no second attempt')),
    writeAudio: () => Promise.reject(new Error('not the ffmpeg encoder')),
    startFfmpeg: () => Promise.reject(new Error('not the ffmpeg encoder')),
    writeFrames: () => Promise.reject(new Error('not the ffmpeg encoder')),
  });

  const length = Math.round(options.audioSeconds * 48_000);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let k = 0; k < length; k++) {
    left[k] = 0.25 * Math.sin((2 * Math.PI * 440 * k) / 48_000);
    right[k] = 0.25 * Math.sin((2 * Math.PI * 660 * k) / 48_000);
  }
  await encoder.addAudio({ sampleRate: 48_000, channels: [left, right] });
  await encoder.endAudio();

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: false });
  if (!gl) throw new Error('WebGL 2 is not available.');
  gl.enable(gl.SCISSOR_TEST);
  for (let k = 0; k < options.frames; k++) {
    const t = k / Math.max(1, options.frames - 1);
    gl.scissor(0, 0, width, height);
    gl.clearColor(t, 0.4, 1 - t, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // A square that moves across the frame.
    gl.scissor(Math.round(t * (width - height / 4)), height / 2, height / 4, height / 4);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    await encoder.addFrame(canvas, k);
  }
  await encoder.finish();
  return { file: base64(file), writes };
}

/**
 * Draws one WebGL frame (a blue-grey background with a white square in the bottom-left corner)
 * and runs it through the ffmpeg encoder with a stand-in for the main process.
 */
async function readBackSyntheticFrame(): Promise<RawFrameResult> {
  const width = 1280;
  const height = 720;
  const sample = sampleExportJob();
  const job: ExportJob = {
    ...sample,
    video: {
      ...sample.video,
      width,
      height,
      fps: 60,
      encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
    },
  };
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: false });
  if (!gl) throw new Error('WebGL 2 is not available.');
  const calls: string[] = [];
  let frame = new Uint8Array(0);
  let audio = new Float32Array(0);
  const encoder = await createExportEncoder(
    job,
    {
      writeFile: () => Promise.reject(new Error('not the built-in encoder')),
      restartFile: () => Promise.reject(new Error('not the built-in encoder')),
      async writeAudio(position, data) {
        calls.push(`audio ${position} ${data.byteLength}`);
        if (position === 0) audio = new Float32Array(data.slice(0, 32));
      },
      async startFfmpeg(format) {
        calls.push(`start ${JSON.stringify(format)}`);
      },
      async writeFrames(data) {
        calls.push(`frames ${data.byteLength}`);
        frame = new Uint8Array(data);
        return data;
      },
    },
    () => canvasFrameSource(canvas),
  );
  await encoder.addAudio({
    sampleRate: 48_000,
    channels: [new Float32Array(480).fill(0.5), new Float32Array(480).fill(-0.25)],
  });
  await encoder.endAudio();
  gl.clearColor(0.2, 0.4, 0.6, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.SCISSOR_TEST);
  // WebGL counts rows from the bottom.
  gl.scissor(0, 0, 64, 64);
  gl.clearColor(1, 1, 1, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  await encoder.addFrame(canvas, 0);
  await encoder.finish();
  const pixel = (x: number, y: number) => [
    ...frame.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
  ];
  return {
    calls,
    topLeft: pixel(0, 0),
    bottomLeft: pixel(0, height - 1),
    samples: [...audio],
  };
}

/** The entry points the test calls through `page.evaluate`. */
export interface EncodeTestHooks {
  ordEncodeTest(options: EncodeTestOptions): Promise<EncodeTestResult>;
  ordRawFrameTest(): Promise<RawFrameResult>;
}

const hooks: EncodeTestHooks = {
  ordEncodeTest: encodeSyntheticVideo,
  ordRawFrameTest: readBackSyntheticFrame,
};
Object.assign(window, hooks);
