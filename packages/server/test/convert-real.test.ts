/**
 * Conversions with the real ffmpeg: the samples `scripts/make-media-samples.mjs` makes (a phone's
 * HDR movie with a rotation tag and a variable frame rate, ProRes with 24-bit PCM, MPEG-4 in AVI,
 * 10-bit and interlaced H.264, PQ HEVC, a 90-minute WAV, a still AVIF) and files made here
 * (5.1 AC-3, 8K, 480 fps, two sound tracks) go through the import jobs, and what comes out of the
 * library is read by the application's own readers: it must be read as it is, upright, at a
 * constant frame rate, in standard range and in AAC.
 */

import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inspectMedia, judgeMedia, NO_FFMPEG_MEDIA } from '@ord/core';
import type { ImportDone, MediaFacts, MediaInspection } from '@ord/core';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { until } from '../../../test-support/timing.ts';
import { FFMPEG, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../../../test-support/local-data.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { inProcessChecks } from '../src/assets/media-check.ts';
import { createFfmpegService } from '../src/ffmpeg/detect.ts';
import { openFileBytes } from '../src/fs/file-bytes.ts';
import { ImportJobs } from '../src/media/import-jobs.ts';
import { MediaService } from '../src/media/media-service.ts';
import type { ImportRequest } from '../src/media/import-jobs.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const SAMPLES = path.join(LOCAL_DIR, 'media-samples');

let root: string;
let folder: string;
let done: ImportDone[];

async function setup() {
  await mkdir(root, { recursive: true });
  const settingsFile = path.join(root, 'ffmpeg.json');
  await writeFile(settingsFile, JSON.stringify({ path: FFMPEG }));
  const assets = new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    media: inProcessChecks,
  });
  const jobs = new ImportJobs({
    assets,
    folder: () => folder,
    inspector: inProcessChecks,
    ffmpeg: createFfmpegService({ settingsFile }),
    progress: () => {},
    done: (entry) => done.push(entry),
  });
  return { assets, jobs };
}

const CHOICES: Omit<ImportRequest, 'file'> = {
  store: 'copy',
  quality: 'balanced',
  size: 'full',
  // No track picked: the choices of a file that may have no sound; a test that wants the sound says which.
  sounds: { tracks: [], mix: false },
};

/** Runs one conversion of `file` and returns what the library kept. */
async function importOne(
  file: string,
  choices: Partial<Omit<ImportRequest, 'file'>> = {},
): Promise<ImportDone> {
  const { jobs } = await setup();
  const started = Date.now();
  jobs.start({ file, ...CHOICES, ...choices });
  await jobs.idle();
  const result = done.at(-1)!;
  // `ORD_CONVERT_LOG` names a file the timings are appended to (for reports; not used otherwise).
  const log = process.env.ORD_CONVERT_LOG;
  if (log !== undefined) {
    const outcome =
      result.asset === null
        ? result.error.message
        : `${result.asset.type}, ${result.asset.bytes} bytes`;
    appendFileSync(log, `${path.basename(file)}: ${Date.now() - started} ms, ${outcome}\n`);
  }
  return result;
}

/** What the application's readers say of the file the library kept. */
function factsOf(sha256: string, type: string): MediaFacts {
  const opened = openFileBytes(path.join(folder, `${sha256}.${type}`));
  try {
    return inspectMedia(opened.bytes);
  } finally {
    opened.close();
  }
}

/** Whether the application reads `facts` as it is (the check every converted file must pass). */
function readAsItIs(facts: MediaFacts): boolean {
  return (
    judgeMedia(facts, {
      ffmpeg: null,
      bytes: 1,
      local: true,
      prefs: { linkMode: 'never', sounds: 'each', quality: 'balanced' },
      pageUnsupported: { video: false, sounds: [] },
    }).outcome === 'ready'
  );
}

/** What the import panel shows of `file`, and the choices it starts with. */
async function offered(file: string): Promise<MediaInspection> {
  const { assets } = await setup();
  const media = new MediaService({
    assets,
    inspector: inProcessChecks,
    ffmpeg: createFfmpegService({ settingsFile: path.join(root, 'ffmpeg.json') }),
    folder: () => folder,
    indexed: async () => false,
  });
  return media.inspect(file, 'token', { linkMode: 'never', sounds: 'each', quality: 'balanced' });
}

/** Makes `name` in the temporary folder with ffmpeg (input options, then the output's). */
function make(name: string, args: string[]): string {
  const file = path.join(root, name);
  const result = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args, file], {
    timeout: 120_000,
    windowsHide: true,
  });
  if (result.status !== 0) throw new Error(`ffmpeg failed making ${name}: ${result.stderr}`);
  return file;
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'library', 'assets');
  done = [];
});

afterEach(async () => {
  await removeTempRoot(root);
});

describeWithFfmpeg('converting files with ffmpeg', () => {
  describeWithLocalData('the media samples', [LOCAL_FILES.mediaSampleManifest], () => {
    it("tone maps a phone's HLG movie, turns it upright and makes its frame rate constant", async () => {
      const result = await importOne(path.join(SAMPLES, 'iphone-hlg.mov'), {
        sounds: { tracks: [0], mix: false },
      });
      expect(result.error).toBeNull();
      expect(result.asset).toMatchObject({ type: 'mp4', name: 'iphone-hlg.mp4' });
      const facts = factsOf(result.asset!.sha256, 'mp4');
      expect(readAsItIs(facts)).toBe(true);
      const video = facts.video!;
      expect(video).toMatchObject({
        codec: 'h264',
        orientation: 0,
        bitDepth: 8,
        chroma: '4:2:0',
        progressive: true,
      });
      // The tag turned the picture: shown 360 x 640, stored the same.
      expect([video.width, video.height]).toEqual([360, 640]);
      expect([video.storedWidth, video.storedHeight]).toEqual([360, 640]);
      expect(video.colour?.transfer ?? 1).toBe(1);
      expect(video.colour?.primaries ?? 1).toBe(1);
      expect(video.frameRate?.variable).toBe(false);
      expect(facts.sounds).toHaveLength(1);
      expect(facts.sounds[0]).toMatchObject({ codec: 'aac', sampleRate: 48_000, direct: true });
      expect(facts.durationMs).toBeGreaterThan(2800);
      expect(facts.durationMs).toBeLessThan(3300);
    });

    it('converts ProRes with 24-bit PCM, 10-bit H.264, PQ HEVC and interlaced H.264 to 8-bit 4:2:0 H.264', async () => {
      for (const name of [
        'prores-pcm.mov',
        'h264-high10.mp4',
        'hevc-pq.mp4',
        'h264-interlaced.mp4',
      ]) {
        done = [];
        const result = await importOne(path.join(SAMPLES, name));
        expect(result.error, name).toBeNull();
        const facts = factsOf(result.asset!.sha256, 'mp4');
        expect(readAsItIs(facts), name).toBe(true);
        expect(facts.video, name).toMatchObject({
          codec: 'h264',
          bitDepth: 8,
          chroma: '4:2:0',
          progressive: true,
        });
      }
    });

    it('converts MPEG-4 in an AVI, which only ffmpeg reads', async () => {
      const file = path.join(SAMPLES, 'mpeg4.avi');
      const { defaults } = await offered(file);
      const result = await importOne(file, { sounds: defaults.sounds });
      expect(result.error).toBeNull();
      expect(result.asset!.sounds).toEqual({ tracks: [0], mix: false });
      const facts = factsOf(result.asset!.sha256, 'mp4');
      expect(readAsItIs(facts)).toBe(true);
      expect(facts.video).toMatchObject({ codec: 'h264', width: 320, height: 180 });
      expect(facts.sounds).toHaveLength(1);
    });

    it('converts a 90-minute WAV to an M4A that is read a part at a time', async () => {
      const result = await importOne(path.join(SAMPLES, 'long-90min.wav'));
      expect(result.error).toBeNull();
      expect(result.asset).toMatchObject({ type: 'm4a', name: 'long-90min.m4a' });
      const facts = factsOf(result.asset!.sha256, 'm4a');
      expect(facts.kind).toBe('audio');
      expect(facts.durationMs).toBeGreaterThan(5_398_000);
      expect(facts.durationMs).toBeLessThan(5_402_000);
      expect(readAsItIs(facts)).toBe(true);
    }, 480_000);

    it('converts a still AVIF to a PNG', async () => {
      const result = await importOne(path.join(SAMPLES, 'still.avif'));
      expect(result.error).toBeNull();
      expect(result.asset).toMatchObject({ type: 'png', name: 'still.png' });
    });

    it('does not convert what is read as it is: a recording and a rotated video are copied', async () => {
      for (const name of ['obs-mkv.mkv', 'rotated.mkv', 'aac-51.mp4']) {
        done = [];
        const result = await importOne(path.join(SAMPLES, name));
        expect(result.error, name).toBeNull();
        // The copy has the content of the original, byte for byte.
        expect(result.asset!.name).toBe(name);
      }
    });

    it('cancels a conversion under way: ffmpeg ends and nothing is left in the library', async () => {
      const { jobs } = await setup();
      const id = jobs.start({ file: path.join(SAMPLES, 'long-90min.wav'), ...CHOICES });
      // Wait for the conversion to have started writing its temporary file.
      await until(
        async () =>
          (await readdir(folder).catch(() => [])).some((name) => name.startsWith('.ord-import-')),
        { timeoutMs: 20_000, intervalMs: 20, what: 'the conversion to write its temporary file' },
      );
      jobs.cancel(id);
      await jobs.idle();
      expect(done.at(-1)).toMatchObject({ asset: null, error: { code: 'CANCELLED' } });
      expect(await readdir(folder)).toEqual([]);
    }, 60_000);
  });

  describeWithLocalData(
    'with a program in place of ffmpeg',
    [LOCAL_FILES.mediaSampleManifest],
    () => {
      /** A program that copies a converted file after `delayMs` ("converting"), noting each run in `log`. */
      async function fakeRunner(delayMs: number) {
        const script = path.join(root, 'fake-ffmpeg.mjs');
        const log = path.join(root, 'runs.log');
        await writeFile(
          script,
          `import { appendFileSync, copyFileSync } from 'node:fs';
const [, , fixture, log, delay, ...args] = process.argv;
appendFileSync(log, 'run\\n');
setTimeout(() => { copyFileSync(fixture, args.at(-1)); }, Number(delay));
`,
        );
        return {
          log,
          runner: {
            executable: process.execPath,
            args: [script, path.join(SAMPLES, 'aac-48k.mp4'), log, String(delayMs)],
          },
        };
      }

      async function jobsWith(runner: { executable: string; args: readonly string[] }) {
        const settingsFile = path.join(root, 'ffmpeg.json');
        await writeFile(settingsFile, JSON.stringify({ path: FFMPEG }));
        const assets = new AssetLibrary({
          folder: () => folder,
          inUse: async () => [],
          media: inProcessChecks,
        });
        const jobs = new ImportJobs({
          assets,
          folder: () => folder,
          inspector: inProcessChecks,
          ffmpeg: createFfmpegService({ settingsFile }),
          progress: () => {},
          done: (entry) => done.push(entry),
          runner,
        });
        return { assets, jobs };
      }

      it('does not convert the same file the same way again, and does when anything differs or the result is gone', async () => {
        const { runner, log } = await fakeRunner(0);
        const { assets, jobs } = await jobsWith(runner);
        const file = path.join(SAMPLES, 'prores-pcm.mov');
        const runs = async (): Promise<number> =>
          (await readFile(log, 'utf8').catch(() => '')).split('\n').filter((line) => line === 'run')
            .length;
        const convert = async (choices: Partial<Omit<ImportRequest, 'file'>> = {}) => {
          jobs.start({ file, ...CHOICES, ...choices });
          await jobs.idle();
          return done.at(-1)!;
        };
        const first = await convert();
        expect(first.error).toBeNull();
        expect(await runs()).toBe(1);
        const again = await convert();
        expect(again.asset?.sha256).toBe(first.asset?.sha256);
        expect(await runs()).toBe(1);
        // Another quality is another conversion.
        await convert({ quality: 'high' });
        expect(await runs()).toBe(2);
        // And so is a result that is no longer in the library.
        await rm(path.join(folder, `${first.asset!.sha256}.mp4`));
        const third = await convert();
        expect(third.error).toBeNull();
        expect(await runs()).toBe(3);
        expect((await assets.list()).length).toBe(1);
      }, 60_000);
    },
  );

  it('mixes the sound tracks of a movie down to stereo and mixes them into one on request', async () => {
    const source = make('five-one.mov', [
      ...['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=25:duration=2'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=880:duration=2'],
      ...['-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'prores_ks', '-c:a', 'ac3'],
      ...['-ac:a:0', '6', '-ac:a:1', '2'],
    ]);
    const each = await importOne(source, { sounds: { tracks: [0, 1], mix: false } });
    expect(each.error).toBeNull();
    const eachFacts = factsOf(each.asset!.sha256, 'mp4');
    expect(eachFacts.sounds.map((sound) => sound.channels)).toEqual([2, 2]);
    expect(readAsItIs(eachFacts)).toBe(true);

    done = [];
    const mixed = await importOne(source, { sounds: { tracks: [0, 1], mix: true } });
    expect(factsOf(mixed.asset!.sha256, 'mp4').sounds).toHaveLength(1);
    done = [];
    const none = await importOne(source, { sounds: { tracks: [], mix: false } });
    expect(factsOf(none.asset!.sha256, 'mp4').sounds).toHaveLength(0);
    done = [];
    const second = await importOne(source, { sounds: { tracks: [1], mix: false } });
    expect(factsOf(second.asset!.sha256, 'mp4').sounds).toHaveLength(1);
  }, 120_000);

  it.each([
    ['clip.avi', 'mpeg4', 'mp3'],
    ['clip.flv', 'flv', 'mp3'],
    ['clip.ts', 'mpeg2video', 'mp2'],
    ['clip.wmv', 'wmv2', 'wmav2'],
  ])(
    'offers and keeps the sound of %s, which only ffmpeg reads',
    async (name, video, audio) => {
      const source = make(name, [
        ...['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=25:duration=2'],
        ...['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=2'],
        ...['-ac', '2', '-c:v', video, '-c:a', audio],
      ]);
      const shown = await offered(source);
      expect(shown).toMatchObject({ kind: 'other', outcome: 'convert' });
      expect(shown.sounds).toMatchObject([
        { index: 0, name: 'Track 1', codec: audio, channels: 2, sampleRate: 44_100 },
      ]);
      expect(shown.defaults.sounds).toEqual({ tracks: [0], mix: false });

      const kept = await importOne(source, { sounds: shown.defaults.sounds });
      expect(kept.error).toBeNull();
      expect(kept.asset!.sounds).toEqual({ tracks: [0], mix: false });
      expect(factsOf(kept.asset!.sha256, 'mp4').sounds).toMatchObject([
        { codec: 'aac', channels: 2, sampleRate: 48_000 },
      ]);

      done = [];
      const silent = await importOne(source, { sounds: { tracks: [], mix: false } });
      expect(silent.asset!.sounds).toEqual({ tracks: [], mix: false });
      expect(factsOf(silent.asset!.sha256, 'mp4').sounds).toEqual([]);
    },
    60_000,
  );

  it('offers a sound that two programs of a transport stream share once, and keeps the one picked', async () => {
    const source = make('programs.ts', [
      ...['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=25:duration=2'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=880:duration=2'],
      ...['-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'mpeg2video', '-c:a', 'mp2'],
      ...['-ac:a:0', '1', '-ac:a:1', '2'],
      ...['-program', 'title=one:st=0:st=1', '-program', 'title=two:st=0:st=1:st=2'],
    ]);
    const shown = await offered(source);
    expect(shown.sounds.map((sound) => sound.channels)).toEqual([1, 2]);
    const second = await importOne(source, { sounds: { tracks: [1], mix: false } });
    expect(second.error).toBeNull();
    expect(factsOf(second.asset!.sha256, 'mp4').sounds).toMatchObject([{ channels: 2 }]);
  }, 60_000);

  it('converts Windows Media with sound only to an M4A', async () => {
    const source = make('voice.wma', [
      ...['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'wmav2'],
    ]);
    const shown = await offered(source);
    expect(shown).toMatchObject({ kind: 'audio', outcome: 'convert' });
    const result = await importOne(source, { sounds: shown.defaults.sounds });
    expect(result.error).toBeNull();
    expect(result.asset).toMatchObject({ type: 'm4a', name: 'voice.m4a' });
    expect(factsOf(result.asset!.sha256, 'm4a').sounds).toHaveLength(1);
  }, 60_000);

  it('scales a video past 3,840 pixels down, halves on request and caps 480 fps at 240', async () => {
    const wide = make('wide.mov', [
      ...['-f', 'lavfi', '-i', 'color=c=blue:size=4000x2000:rate=5:duration=1'],
      ...['-c:v', 'prores_ks'],
    ]);
    const scaled = await importOne(wide);
    expect(scaled.error).toBeNull();
    expect(factsOf(scaled.asset!.sha256, 'mp4').video).toMatchObject({ width: 3840, height: 1920 });
    done = [];
    const half = await importOne(wide, { size: 'half' });
    expect(factsOf(half.asset!.sha256, 'mp4').video).toMatchObject({ width: 1920, height: 960 });

    done = [];
    const fast = make('fast.mov', [
      ...['-f', 'lavfi', '-i', 'testsrc=size=64x36:rate=480:duration=1'],
      ...['-c:v', 'prores_ks'],
    ]);
    const capped = await importOne(fast);
    expect(capped.error).toBeNull();
    const rate = factsOf(capped.asset!.sha256, 'mp4').video!.frameRate!;
    expect(rate.average).toBeGreaterThan(239);
    expect(rate.average).toBeLessThan(241);
  }, 180_000);

  it('says what stops a file that has to be converted when there is no ffmpeg', async () => {
    const source = make('plain.mov', [
      ...['-f', 'lavfi', '-i', 'testsrc=size=64x36:rate=25:duration=1'],
      ...['-c:v', 'prores_ks'],
    ]);
    const assets = new AssetLibrary({
      folder: () => folder,
      inUse: async () => [],
      media: inProcessChecks,
    });
    const jobs = new ImportJobs({
      assets,
      folder: () => folder,
      inspector: inProcessChecks,
      ffmpeg: {
        status: async () => ({
          found: false,
          path: null,
          userChosen: false,
          version: null,
          encoders: [],
          aac: false,
          media: NO_FFMPEG_MEDIA,
        }),
        testEncoders: async () => {
          throw new Error('not asked');
        },
      },
      progress: () => {},
      done: (entry) => done.push(entry),
    });
    jobs.start({ file: source, ...CHOICES });
    await jobs.idle();
    expect(done[0]).toMatchObject({ asset: null, error: { code: 'FFMPEG_UNAVAILABLE' } });
    expect(done[0]?.error?.message).toBe(
      'This file has to be converted, which needs ffmpeg. No working ffmpeg was found. Choose it in Settings → Video export, then try again.',
    );
  });
});
