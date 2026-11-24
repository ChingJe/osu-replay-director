// End-to-end check that a video whose sound is longer than five minutes exports: six minutes of
// a 440 Hz tone from a media file play on the time line, the export mixes them a block at a time
// (twice, as it normalises and has no measure of the preview's), and the finished file has the
// tone at the end of the six minutes, normalised to the target loudness.
import { builtinSceneChoices } from '@ord/core';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_PRESET_TRACKS } from '@ord/core';
import type { ExportJob } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline } from '@ord/core/edit';
import type { MediaAudioClip, TimelineRules } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { jobTimelineProblem } from './edit-timeline.ts';
import { difficultyKey, runExport, watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { measureLoudness } from '../packages/web/src/export/audio/loudness.ts';
import { decodeAudio, makeLongVideo } from './test-videos.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
const SECONDS = 6 * 60;
const TARGET_LUFS = -14;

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
  // The smallest size a job takes: six minutes of picture are 10,800 frames.
  base.video = { ...base.video, width: 1280, height: 720, fps: 30 };
  base.output = {
    folder: path.join(launched.tempDir, 'out'),
    fileNameTemplate: 'six-minutes',
    range: null,
  };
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

/** The size of the component of `samples` (48 kHz) at 440 Hz, as the amplitude of a sine (Goertzel). */
function toneAt440(samples: Float32Array): number {
  const coefficient = 2 * Math.cos((2 * Math.PI * 440) / 48_000);
  let previous = 0;
  let before = 0;
  for (const sample of samples) {
    const next = sample + coefficient * previous - before;
    before = previous;
    previous = next;
  }
  const power = previous * previous + before * before - coefficient * previous * before;
  return (2 * Math.sqrt(Math.max(0, power))) / samples.length;
}

describeWithFfmpeg('a sound of six minutes from a media file', () => {
  it('is exported, all of it, at the loudness of the master bus', async () => {
    const file = path.join(launched.tempDir, 'long', 'six-minutes.mp4');
    await mkdir(path.dirname(file), { recursive: true });
    makeLongVideo(file, SECONDS);
    await answerImportDialog(launched.app, [file]);
    const info = await invoke(page, 'dialog.pickAsset', { types: ['mp4', 'webm', 'mov', 'mkv'] });
    if (info === null) throw new Error('The dialog was cancelled');

    const job = structuredClone(base);
    const asset = { sha256: info.sha256, type: info.type, name: info.name };
    job.look.assets = [asset];
    job.timeline.master = { ...job.timeline.master, normalize: true, targetLufs: TARGET_LUFS };
    const clip: MediaAudioClip = {
      id: 'six-minutes',
      kind: 'media',
      start: 0,
      disabled: false,
      name: null,
      gainDb: 0,
      fadeInMs: 0,
      fadeOutMs: 0,
      volume: [],
      source: { kind: 'asset', asset },
      inPoint: 0,
      duration: SECONDS * 1000,
      stream: 0,
      loop: false,
      speed: 1,
      keepPitch: true,
    };
    job.timeline.audio.push({
      id: 'recording',
      kind: 'audio',
      name: '',
      group: null,
      locked: false,
      muted: false,
      volumeDb: 0,
      stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
      clips: [clip],
    });
    expect(jobTimelineProblem(job)).toBeNull();

    const item = await runExport(page, job);
    expect(item.error).toBeNull();
    expect(item.warnings ?? []).toEqual([]);
    if (item.fileName === null) throw new Error('The export made no file');
    const sound = decodeAudio(path.join(launched.tempDir, 'out', item.fileName));
    // Six minutes of sound, the tone as late as the last half minute of it.
    expect(sound.length).toBeGreaterThanOrEqual(48_000 * (SECONDS - 1));
    const late = sound.subarray(48_000 * (SECONDS - 40), 48_000 * (SECONDS - 10));
    expect(toneAt440(late)).toBeGreaterThan(0.01);
    // Normalised: the whole file, measured as the export measures it, is at the target (the
    // lossy encoder moves it a little).
    const measured = measureLoudness({ sampleRate: 48_000, channels: [sound, sound] });
    expect(Math.abs(measured.integratedLufs - TARGET_LUFS)).toBeLessThan(1);
    expect(render.errors).toEqual([]);
  }, 900_000);
});
