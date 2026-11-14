/**
 * What the registry says of a converted file: the sound the stored file really holds, in its own
 * numbering, not the tracks that were picked in the original. A program stands for ffmpeg.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FfmpegInfo, ImportDone, MediaFacts, SoundChoice } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeMp4 } from '../../../test-support/videos.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { inProcessChecks } from '../src/assets/media-check.ts';
import { ImportJobs } from '../src/media/import-jobs.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let folder: string;
let done: ImportDone[];

const FFMPEG: FfmpegInfo = {
  found: true,
  path: process.execPath,
  userChosen: false,
  version: '6.1',
  encoders: [],
  aac: true,
  media: {
    filters: { zscale: true, tonemap: true, bwdif: true, amix: true },
    encoders: { libx264: true, libopenh264: false, aac: true },
    heic: true,
    ffprobe: null,
  },
};

/** A three-track ProRes movie, which has to be converted. */
function movie(): MediaFacts {
  const track = (index: number) => ({
    index,
    codec: 'aac',
    codecId: 'mp4a',
    codecName: 'AAC LC',
    direct: true,
    channels: 2,
    sampleRate: 48_000,
    bitDepth: null,
    name: null,
    language: null,
    encrypted: false,
  });
  return {
    kind: 'video',
    container: 'mov',
    fragmented: false,
    durationMs: 1000,
    video: {
      codec: 'prores',
      codecId: 'apch',
      codecName: 'ProRes',
      profile: null,
      profileName: null,
      level: null,
      storedWidth: 160,
      storedHeight: 90,
      width: 160,
      height: 90,
      orientation: 0,
      unsupportedTurn: false,
      bitDepth: 10,
      chroma: '4:2:2',
      progressive: true,
      colour: null,
      dolbyVision: false,
      alpha: false,
      frameRate: { average: 25, min: 25, max: 25, variable: false },
      frames: 25,
      encrypted: false,
      packed: false,
    },
    sounds: [track(0), track(1), track(2)],
    image: null,
    problem: null,
  } as MediaFacts;
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  done = [];
});

afterEach(async () => {
  await removeTempRoot(root);
});

async function convert(sounds: SoundChoice, amix = true) {
  const original = path.join(root, 'movie.mov');
  await writeFile(original, new Uint8Array(64));
  const fixture = path.join(root, 'converted.mp4');
  await writeFile(fixture, makeMp4({ samples: [{ size: 20, duration: 40, key: true }] }));
  const script = path.join(root, 'fake-ffmpeg.mjs');
  await writeFile(
    script,
    `import { copyFileSync } from 'node:fs';
const [, , fixture, ...args] = process.argv;
copyFileSync(fixture, args.at(-1));
`,
  );
  const info: FfmpegInfo = {
    ...FFMPEG,
    media: { ...FFMPEG.media, filters: { ...FFMPEG.media.filters, amix } },
  };
  const assets = new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    media: inProcessChecks,
  });
  const jobs = new ImportJobs({
    assets,
    folder: () => folder,
    inspector: { inspect: async () => ({ facts: movie(), bytes: 64 }) },
    ffmpeg: { status: async () => info, testEncoders: async () => info },
    progress: () => {},
    done: (entry) => done.push(entry),
    runner: { executable: process.execPath, args: [script, fixture] },
  });
  jobs.start({ file: original, store: 'copy', quality: 'balanced', size: 'full', sounds });
  await jobs.idle();
  expect(done.at(-1)?.error).toBeNull();
  const record = await assets.links.fileRecord(done.at(-1)!.asset!.sha256);
  return record;
}

describe('the sound recorded for a converted file', () => {
  it('numbers a kept subset from 0', async () => {
    const record = await convert({ tracks: [1, 2], mix: false });
    expect(record?.converted).not.toBeNull();
    expect(record?.sounds).toEqual({ tracks: [0, 1], mix: false });
  });

  it('is one stream for a mix', async () => {
    expect((await convert({ tracks: [0, 2], mix: true }))?.sounds).toEqual({
      tracks: [0],
      mix: false,
    });
  });

  it('is what a build without amix makes: the tracks apart', async () => {
    expect((await convert({ tracks: [1, 2], mix: true }, false))?.sounds).toEqual({
      tracks: [0, 1],
      mix: false,
    });
  });
});
