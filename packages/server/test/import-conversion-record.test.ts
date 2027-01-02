/**
 * What the registry says of a converted file: the sound the stored file really holds, in its own
 * numbering, not the tracks that were picked in the original; and that a conversion cancelled
 * before it is added leaves no file. A program stands for ffmpeg.
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FfmpegInfo, ImportDone, MediaFacts, SoundChoice } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeMp4 } from '../../../test-support/videos.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { inProcessChecks } from '../src/assets/media-check.ts';
import type { RunProgram } from '../src/ffmpeg/detect.ts';
import { ImportJobs } from '../src/media/import-jobs.ts';
import { Lane } from '../src/media/lane.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let folder: string;
let done: ImportDone[];
let warnings: string[];
let ratios: (number | null)[];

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

/** The movie with a frame rate that changes, which a copy makes constant. */
function changingRate(): MediaFacts {
  const facts = movie();
  const frameRate = { average: 25, min: 12, max: 50, variable: true };
  return { ...facts, video: { ...facts.video!, frameRate } };
}

/** An MP3 file whose sound is not read as it is. */
function sound(): MediaFacts {
  const [track] = movie().sounds;
  return {
    ...movie(),
    kind: 'audio',
    container: 'mp3',
    video: null,
    sounds: [{ ...track!, direct: false }],
  };
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  done = [];
  warnings = [];
  ratios = [];
});

afterEach(async () => {
  vi.restoreAllMocks();
  await removeTempRoot(root);
});

/** The jobs of a library whose files are all movies to convert, once `inspected` lets a file through. */
async function setup(
  amix = true,
  inspected: (file: string) => Promise<void> = async () => {},
  facts: MediaFacts = movie(),
  firstTime = -0.021,
  read?: RunProgram,
) {
  const original = path.join(root, 'movie.mov');
  await writeFile(original, new Uint8Array(64));
  const fixture = path.join(root, 'converted.mp4');
  await writeFile(fixture, makeMp4({ samples: [{ size: 20, duration: 40, key: true }] }));
  const script = path.join(root, 'fake-ffmpeg.mjs');
  await writeFile(
    script,
    `import { appendFileSync, copyFileSync } from 'node:fs';
const [, , fixture, ...args] = process.argv;
appendFileSync(fixture + '.runs', 'x');
process.stdout.write('out_time_us=500000\\nprogress=continue\\n');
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
    inspector: {
      inspect: async (file) => {
        await inspected(file);
        return { facts, bytes: 64 };
      },
    },
    ffmpeg: { status: async () => info, testEncoders: async () => info },
    progress: (entry) => {
      if (entry.stage === 'converting') ratios.push(entry.ratio);
    },
    done: (entry) => done.push(entry),
    warn: (message) => warnings.push(message),
    runner: { executable: process.execPath, args: [script, fixture] },
    // ffmpeg reading the original: the earliest time it prints.
    run:
      read ??
      (async () => ({
        code: 1,
        stdout: '',
        stderr: `Input #0, mov, from 'movie.mov':\n  Duration: 00:00:01.00, start: ${firstTime.toFixed(6)}, bitrate: 8 kb/s\n`,
      })),
  });
  const start = (sounds: SoundChoice, file = original): string =>
    jobs.start({ file, store: 'copy', quality: 'balanced', size: 'full', sounds });
  const runs = async (): Promise<number> =>
    (await readFile(`${fixture}.runs`, 'utf8').catch(() => '')).length;
  return { assets, jobs, start, runs };
}

async function convert(sounds: SoundChoice, amix = true) {
  const { assets, jobs, start } = await setup(amix);
  start(sounds);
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

describe('a file converted the same way before', () => {
  const sounds = { tracks: [0], mix: false };

  /** Imports the original once, and makes its record that of a copy made before the copies kept the times of the original. */
  async function convertedBefore(facts: MediaFacts, start: number) {
    const library = await setup(true, async () => {}, facts, start);
    library.start(sounds);
    await library.jobs.idle();
    expect(done.map((entry) => entry.error)).toEqual([null]);
    const registry = path.join(folder, 'media.json');
    const data = JSON.parse(await readFile(registry, 'utf8'));
    for (const record of Object.values<{ source: { options: string } | null }>(data.files)) {
      if (record.source !== null) record.source.options = `balanced|full|${JSON.stringify(sounds)}`;
    }
    await writeFile(registry, JSON.stringify(data));
    return library;
  }

  it.each([
    [
      'converted again from a movie that starts before 0, whose times a copy keeps now',
      movie(),
      -0.021,
      2,
    ],
    ['kept for a movie that starts at 0, whose copy is made as before', movie(), 0, 1],
    [
      'converted again from a movie that starts after 0, whose start a copy takes off now',
      movie(),
      600,
      2,
    ],
    ['kept for a sound file whose times a copy does not keep', sound(), -0.021, 1],
    [
      'converted again from a movie at a changing frame rate that starts at 0',
      changingRate(),
      0,
      2,
    ],
  ] as const)('is %s', async (_name, facts, start, runs) => {
    const library = await convertedBefore(facts as MediaFacts, start);
    library.start(sounds);
    await library.jobs.idle();
    expect(done.map((entry) => entry.error)).toEqual([null, null]);
    expect(await library.runs()).toBe(runs);
  });

  it.each([
    ['that starts before 0', movie(), -0.021],
    ['at a changing frame rate that starts at 0', changingRate(), 0],
  ] as const)(
    'is converted again once only when the new copy of a movie %s is the same file as the old one',
    async (_name, facts, start) => {
      const library = await convertedBefore(facts as MediaFacts, start);
      library.start(sounds);
      await library.jobs.idle();
      library.start(sounds);
      await library.jobs.idle();
      expect(done.map((entry) => entry.error)).toEqual([null, null, null]);
      // The fake ffmpeg writes the same file each time.
      expect(new Set(done.map((entry) => entry.asset?.sha256)).size).toBe(1);
      expect(await library.runs()).toBe(2);
    },
  );
});

describe('a conversion cancelled while ffmpeg reads the original', () => {
  it('stops at once, and converts nothing', async () => {
    let reads = 0;
    // An ffmpeg that answers only when it is stopped, as one held up by a slow disk would.
    const held: RunProgram = (_program, _args, { signal }) => {
      reads++;
      return new Promise((resolve) => {
        signal?.addEventListener('abort', () => resolve({ code: null, stdout: '', stderr: '' }));
      });
    };
    const { jobs, start, runs } = await setup(true, async () => {}, movie(), 0, held);
    const id = start({ tracks: [0], mix: false });
    await vi.waitFor(() => expect(reads).toBe(1), { timeout: 10_000 });
    jobs.cancel(id);
    await vi.waitFor(() => expect(done.map((entry) => entry.jobId)).toEqual([id]), {
      timeout: 5_000,
    });
    expect(done[0]!.error).toMatchObject({ code: 'CANCELLED' });
    await jobs.idle();
    expect(await runs()).toBe(0);
  });

  it('ends cancelled when a copy made before would be kept', async () => {
    let reads = 0;
    let hold = false;
    const read: RunProgram = (_program, _args, { signal }) => {
      reads++;
      if (!hold) {
        return Promise.resolve({
          code: 1,
          stdout: '',
          stderr: `Input #0, mov, from 'movie.mov':\n  Duration: 00:00:01.00, start: 0.000000, bitrate: 8 kb/s\n`,
        });
      }
      return new Promise((resolve) => {
        signal?.addEventListener('abort', () => resolve({ code: null, stdout: '', stderr: '' }));
      });
    };
    const { jobs, start, runs } = await setup(true, async () => {}, movie(), 0, read);
    start({ tracks: [0], mix: false });
    await jobs.idle();
    expect(done.map((entry) => entry.error)).toEqual([null]);
    hold = true;
    const id = start({ tracks: [0], mix: false });
    await vi.waitFor(() => expect(reads).toBe(2), { timeout: 10_000 });
    jobs.cancel(id);
    await jobs.idle();
    expect(done.map((entry) => entry.jobId)).toContain(id);
    expect(done.at(-1)).toMatchObject({ jobId: id, error: { code: 'CANCELLED' }, asset: null });
    expect(await runs()).toBe(1);
  });
});

describe('the progress of a conversion', () => {
  it.each([
    ['that starts at 0', 0, 1000],
    ['that starts long after 0, from its start', 600, 601_000],
    ['whose length is shorter than its start, as that length', 600, 1000],
  ])('is told of a movie %s', async (_name, firstTime, durationMs) => {
    const facts = { ...movie(), durationMs };
    const { jobs, start } = await setup(true, async () => {}, facts, firstTime);
    start({ tracks: [0], mix: false });
    await jobs.idle();
    expect(done.map((entry) => entry.error)).toEqual([null]);
    expect(ratios[0]).toBeCloseTo(0.5, 3);
  });

  it.each([
    ['ffmpeg, whose length counts from 0', 'ENCODER         : Lavf60.16.100', 1600],
    ['mkvmerge, whose length counts from its start', 'encoder         : libebml v1.4.5', 1000],
  ])('is told of a Matroska file written by %s', async (_name, encoder, durationMs) => {
    const facts = { ...movie(), container: 'matroska', durationMs } as MediaFacts;
    const length = `00:00:${(durationMs / 1000).toFixed(2).padStart(5, '0')}`;
    const read: RunProgram = async () => ({
      code: 1,
      stdout: '',
      stderr: `Input #0, matroska,webm, from 'movie.mkv':\n  Metadata:\n    ${encoder}\n  Duration: ${length}, start: 0.600000, bitrate: 8 kb/s\n`,
    });
    const { jobs, start } = await setup(true, async () => {}, facts, 0, read);
    start({ tracks: [0], mix: false });
    await jobs.idle();
    expect(done.map((entry) => entry.error)).toEqual([null]);
    expect(ratios[0]).toBeCloseTo(0.5, 3);
  });
});

describe('a start ffmpeg does not print', () => {
  it('is noted in the log, and the file converted', async () => {
    const quiet: RunProgram = async () => ({ code: null, stdout: '', stderr: '' });
    const { jobs, start, runs } = await setup(true, async () => {}, movie(), 0, quiet);
    start({ tracks: [0], mix: false });
    await jobs.idle();
    expect(done.map((entry) => entry.error)).toEqual([null]);
    expect(await runs()).toBe(1);
    expect(warnings).toEqual([expect.stringContaining('could not be read from ffmpeg')]);
  });

  it('is not noted when the copy made before is kept', async () => {
    const quiet: RunProgram = async () => ({ code: null, stdout: '', stderr: '' });
    const { jobs, start, runs } = await setup(true, async () => {}, movie(), 0, quiet);
    start({ tracks: [0], mix: false });
    await jobs.idle();
    start({ tracks: [0], mix: false });
    await jobs.idle();
    expect(done.map((entry) => entry.error)).toEqual([null, null]);
    expect(await runs()).toBe(1);
    expect(warnings).toHaveLength(1);
  });

  it.each(['avi', 'mpegts'])(
    'is not noted for a %s file, whose times a copy does not keep',
    async (container) => {
      const facts = { ...movie(), container };
      const { jobs, start, runs } = await setup(true, async () => {}, facts, 0);
      start({ tracks: [0], mix: false });
      await jobs.idle();
      expect(done.map((entry) => entry.error)).toEqual([null]);
      expect(await runs()).toBe(1);
      expect(warnings).toEqual([]);
    },
  );

  it('is not noted when ffmpeg prints one', async () => {
    const { jobs, start } = await setup(true, async () => {}, movie(), 0);
    start({ tracks: [0], mix: false });
    await jobs.idle();
    expect(done.map((entry) => entry.error)).toEqual([null]);
    expect(warnings).toEqual([]);
  });
});

describe('a conversion cancelled while it waits for the disk', () => {
  it('leaves no file', async () => {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const other = path.join(root, 'other.mov');
    await writeFile(other, new Uint8Array(65));
    const { jobs, start } = await setup(true, (file) =>
      file === other ? held : Promise.resolve(),
    );
    const turns = vi.spyOn(Lane.prototype, 'run');
    const id = start({ tracks: [0], mix: false });
    // The other file is looked at, which takes the disk, while the first one is converted.
    start({ tracks: [0], mix: false }, other);
    // The first file asks for the disk to be looked at, for the processor, and for the disk
    // again to be added; the other one once.
    await vi.waitFor(() => expect(turns).toHaveBeenCalledTimes(4), { timeout: 10_000 });
    const temporary = async (): Promise<string[]> =>
      (await readdir(folder)).filter((name) => name.startsWith('.ord-import-'));
    expect(await temporary()).toHaveLength(1);
    jobs.cancel(id);
    await vi.waitFor(() => expect(done.map((entry) => entry.jobId)).toEqual([id]));
    expect(done[0]!.error).toMatchObject({ code: 'CANCELLED' });
    expect(await temporary()).toEqual([]);
    release();
    await jobs.idle();
  });
});
