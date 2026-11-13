import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NO_FFMPEG_MEDIA } from '@ord/core';
import type { FfmpegInfo } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { avcRecord, settingsBox } from '../../../test-support/codec-records.ts';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { makeMp4 } from '../../../test-support/videos.ts';
import {
  createMediaInspector,
  inspectionTimeoutMs,
  judgingFfmpeg,
} from '../src/media/inspector.ts';
import type { JudgeSettings, MediaInspector } from '../src/media/inspector.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

const FFMPEG: FfmpegInfo = {
  found: true,
  path: '/usr/bin/ffmpeg',
  userChosen: false,
  version: '7.1',
  encoders: [{ encoder: 'libx264', state: 'available' }],
  aac: true,
  media: {
    filters: { zscale: true, tonemap: true, bwdif: true, amix: true },
    encoders: { libx264: true, libopenh264: false, aac: true },
    heic: true,
    ffprobe: null,
  },
};

const SETTINGS: JudgeSettings = {
  ffmpeg: FFMPEG,
  local: true,
  prefs: { linkAboveBytes: 1024 ** 3, sounds: 'each', quality: 'balanced' },
  pageUnsupported: { video: false, sounds: [] },
  convertPixelsPerSecond: null,
};

const samples = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ size: 12, duration: 40, key: index % 4 === 0 }));

describe('media inspector', () => {
  let root: string;
  let inspector: MediaInspector;
  beforeEach(async () => {
    root = await makeTempRoot();
    inspector = createMediaInspector({ workerFile: mediaWorkers().mediaWorker });
  });
  afterEach(async () => {
    await inspector.close();
    await removeTempRoot(root);
  });

  async function write(name: string, bytes: Uint8Array): Promise<string> {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
    return file;
  }

  it('inspects a file in a worker thread: its facts and its size', async () => {
    const bytes = makeMp4({ samples: samples(25), record: settingsBox('avcC', avcRecord({})) });
    const file = await write('a.mp4', bytes);
    const found = await inspector.inspect(file);
    expect(found.bytes).toBe(bytes.length);
    expect(found.facts).toMatchObject({ kind: 'video', container: 'mp4', durationMs: 1000 });
    expect(found.facts.video).toMatchObject({ codec: 'h264', profileName: 'High', frames: 25 });
  });

  it('answers a request for each file, in order, however many are asked at once', async () => {
    const files = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        write(`f${i}.mp4`, makeMp4({ samples: samples(i + 2) })),
      ),
    );
    const found = await Promise.all(files.map((file) => inspector.inspect(file)));
    expect(found.map((item) => item.facts.video?.frames)).toEqual(
      Array.from({ length: 12 }, (_, i) => i + 2),
    );
  });

  it('gives facts with a problem for a file that is not media, and NOT_FOUND for one that is not there', async () => {
    const junk = await write(
      'junk.bin',
      Uint8Array.from({ length: 64 }, (_, i) => i),
    );
    expect((await inspector.inspect(junk)).facts).toMatchObject({
      kind: 'unknown',
      problem: expect.any(String),
    });
    await expect(inspector.inspect(path.join(root, 'missing.mp4'))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // The worker is still there for the next file.
    const file = await write('b.mp4', makeMp4({ samples: samples(3) }));
    expect((await inspector.inspect(file)).facts.video?.frames).toBe(3);
  });

  it('judges a file with the ffmpeg and the settings it is given', async () => {
    const file = await write(
      'c.mp4',
      makeMp4({ samples: samples(10), codec: 'hvc1', record: new Uint8Array(0) }),
    );
    const judged = await inspector.judge(file, SETTINGS);
    expect(judged).toMatchObject({ kind: 'video', outcome: 'convert', linkable: false });
    expect(judged.bytes).toBeGreaterThan(0);
    const without = await inspector.judge(file, {
      ...SETTINGS,
      ffmpeg: { ...FFMPEG, found: false, media: NO_FFMPEG_MEDIA },
    });
    expect(without).toMatchObject({ outcome: 'blocked', blockedBy: 'noFfmpeg' });
  });

  it('gives up on a file that takes too long, and on a worker that fails', async () => {
    const silent = createMediaInspector({
      workerFile: fixture('silent-worker.mjs'),
      timeoutMs: 150,
    });
    const file = await write('d.mp4', makeMp4({ samples: samples(2) }));
    const started = Date.now();
    await expect(silent.inspect(file)).rejects.toThrow(/took too long/);
    expect(Date.now() - started).toBeLessThan(3000);
    // Every request has its own time: the second also ends.
    await expect(silent.inspect(file)).rejects.toThrow(/took too long/);
    await silent.close();
    const crashing = createMediaInspector({ workerFile: fixture('crashing-worker.mjs') });
    await expect(crashing.inspect(file)).rejects.toMatchObject({ code: 'INTERNAL' });
    await crashing.close();
  });

  it('answers NOT_FOUND for a file that is not there, and CANCELLED once it is closed', async () => {
    const closing = createMediaInspector({ workerFile: mediaWorkers().mediaWorker });
    await closing.close();
    const file = await write('g.mp4', makeMp4({ samples: samples(2) }));
    await expect(closing.inspect(file)).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('ends the requests that wait when it is closed', async () => {
    const silent = createMediaInspector({
      workerFile: fixture('silent-worker.mjs'),
      timeoutMs: 10_000,
    });
    const file = await write('e.mp4', makeMp4({ samples: samples(2) }));
    const first = silent.inspect(file);
    const second = silent.inspect(file);
    const results = Promise.allSettled([first, second]);
    await silent.close();
    expect((await results).map((r) => r.status)).toEqual(['rejected', 'rejected']);
  });
});

describe('the time an inspection may take', () => {
  it('is a minute, and a second more for every 100 MB of the file', () => {
    expect(inspectionTimeoutMs(0)).toBe(60_000);
    expect(inspectionTimeoutMs(1)).toBe(61_000);
    expect(inspectionTimeoutMs(100 * 1024 * 1024)).toBe(61_000);
    expect(inspectionTimeoutMs(8 * 1024 ** 3)).toBe(60_000 + 82 * 1000);
  });
});

describe('judgingFfmpeg', () => {
  it('is nothing without ffmpeg, and counts a hardware H.264 encoder only once it was found to work', () => {
    expect(judgingFfmpeg({ ...FFMPEG, found: false })).toBeNull();
    expect(judgingFfmpeg(FFMPEG)?.hardwareH264).toBe(false);
    const withEncoder = (
      state: 'available' | 'untested' | 'failed' | 'missing',
      encoder: 'h264_nvenc' | 'hevc_nvenc' = 'h264_nvenc',
    ) => judgingFfmpeg({ ...FFMPEG, encoders: [{ encoder, state }] })?.hardwareH264;
    expect(withEncoder('available')).toBe(true);
    // Listed by the build, not tried: it does not count.
    expect(withEncoder('untested')).toBe(false);
    expect(withEncoder('failed')).toBe(false);
    expect(withEncoder('missing')).toBe(false);
    expect(withEncoder('available', 'hevc_nvenc')).toBe(false);
  });
});
