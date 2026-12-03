// End-to-end check of the sound tracks of a video as clips of their own: a recording with two
// sound tracks (`scripts/make-media-samples.mjs`: a stereo 440 Hz track and a mono 880 Hz one in
// a Matroska file) is played from the timeline by clips that name the track (`stream`) or mix
// both (`streams`). Each track reaches the mixer as its own sound, the mix plan has a cue for
// each, and each track has a waveform of its own.
import { DEFAULT_PRESET_TRACKS } from '../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '@ord/core';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AssetInfo, ExportJob } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline } from '@ord/core/edit';
import type { MediaAudioClip, TimelineRules } from '@ord/core/edit';
import { PEAKS_PER_WINDOW } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { difficultyKey, runExport, renderWindowOf, watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let base: ExportJob;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: syntheticOsuFile('click.wav') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  base = sampleExportJob();
  if (base.source.kind !== 'auto') throw new Error('The sample job plays Auto');
  base.source = { ...base.source, beatmap: await difficultyKey(page, DIFFICULTY), mods: [] };
  base.look.skinId = 'builtin:clean';
  base.video = { ...base.video, width: 1280, height: 720, fps: 30 };
  const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  rules.intro.playerCard = { enabled: false, duration: 1500 };
  rules.intro.beatmapCard = { enabled: false, duration: 1500 };
  rules.outro.results = { enabled: false, duration: 1500 };
  base.timeline = buildEditTimeline({
    cards: builtinSceneChoices(),
    rules,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: {
      play: { start: 500, end: 3500, failTime: null, clockRate: 1 },
      previewTime: -1,
      songLength: 8000,
      appears: {},
    },
  });
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

/** A clip of the recording that plays `stream` (and `streams`, mixed) for a second from `start`. */
function clip(
  id: string,
  start: number,
  stream: number,
  info: AssetInfo,
  streams?: number[],
): MediaAudioClip {
  return {
    id,
    kind: 'media',
    start,
    disabled: false,
    name: null,
    gainDb: 0,
    fadeInMs: 0,
    fadeOutMs: 0,
    volume: [],
    source: { kind: 'asset', asset: { sha256: info.sha256, type: info.type, name: info.name } },
    inPoint: 0,
    duration: 1000,
    stream,
    ...(streams === undefined ? {} : { streams }),
    loop: false,
    speed: 1,
    keepPitch: true,
  };
}

/** The peaks of a response as numbers. */
const floats = (base64: string): Float32Array => {
  const bytes = Buffer.from(base64, 'base64');
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
};

describeWithLocalData('a video with two sound tracks', [LOCAL_FILES.mediaSampleManifest], () => {
  it('plays each track as a clip of its own, mixed in the export, with a waveform each', async () => {
    await answerImportDialog(launched.app, [path.join(LOCAL_DIR, 'media-samples', 'obs-mkv.mkv')]);
    const info = await invoke(page, 'dialog.pickAsset', { types: ['mp4', 'webm', 'mkv'] });
    if (info === null) throw new Error('The dialog was cancelled');

    const job = structuredClone(base);
    job.look.assets = [{ sha256: info.sha256, type: info.type, name: info.name }];
    job.output = {
      ...job.output,
      folder: path.join(launched.tempDir, 'out'),
      fileNameTemplate: 'tracks',
    };
    job.timeline.audio.push({
      id: 'recording',
      kind: 'audio',
      name: '',
      group: null,
      locked: false,
      muted: false,
      volumeDb: 0,
      clips: [
        clip('first', 0, 0, info),
        clip('second', 1000, 1, info),
        clip('both', 2000, 0, info, [0, 1]),
      ],
    });
    await page.evaluate(() => localStorage.setItem('ordTestKeepMixPlan', '1'));
    const item = await runExport(page, job);
    await page.evaluate(() => localStorage.removeItem('ordTestKeepMixPlan'));
    expect(item.error).toBeNull();

    const seen = await renderWindowOf(page).evaluate((id) => {
      const found = window.__ordTestExports?.exports[id];
      return { audio: found?.audio ?? {}, plan: found?.mixPlan };
    }, item.id);
    // Track 0 is stereo, track 1 mono; each reaches the mixer as a sound of its own.
    const first = seen.audio[`media:${info.sha256}`];
    const second = seen.audio[`media:${info.sha256}:1`];
    expect(first, 'the first track').toBeDefined();
    expect(second, 'the second track').toBeDefined();
    expect(first!.channels).toBe(2);
    expect(second!.channels).toBe(1);
    expect(first!.hash).not.toBe(second!.hash);
    // The plan: a cue for the first track (twice), one for the second (twice), each at the start of its clip.
    const cues = (seen.plan as { media: { at: number; sample: string }[] }).media.map((cue) => [
      cue.at,
      cue.sample.endsWith('#1') ? 1 : 0,
    ]);
    expect(cues.sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!)).toEqual([
      [0, 0],
      [1000, 1],
      [2000, 0],
      [2000, 1],
    ]);

    // Each track has a waveform of its own: the stereo 440 Hz and the mono 880 Hz tracks differ in length of window and level.
    const peaksOf = async (stream: number): Promise<Float32Array> => {
      const found = await page.evaluate(
        ([hash, track]) =>
          window.__ordTestPeaks!.containerPeaks(hash as string, {
            stream: track as number,
            inPoint: 0,
            duration: 2000,
            loop: false,
          }),
        [info.sha256, stream] as const,
      );
      expect(found, `waveform of track ${stream}`).not.toBeNull();
      return floats(found!.peaks).subarray(0, PEAKS_PER_WINDOW);
    };
    const zero = await peaksOf(0);
    const one = await peaksOf(1);
    expect(Math.max(...zero)).toBeGreaterThan(0);
    expect(Math.max(...one)).toBeGreaterThan(0);
    expect(Array.from(zero)).not.toEqual(Array.from(one));
    expect(render.errors).toEqual([]);
    expect(launched.consoleErrors).toEqual([]);
  }, 300_000);
});
