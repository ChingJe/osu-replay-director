// End-to-end check that a layout preset carries a video's look from one installation to
// another: in a first installation (its own empty folders) a layout preset of every part is saved and
// written as an .ordlayout file, and a synthetic replay is exported in its look; a second,
// fresh installation imports the same beatmap and replay, imports the file, and exports the
// replay in the imported layout preset's look. Every frame drawn must be the same in both.
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BUILTIN_STYLES, LAYOUT_PRESET_PARTS, applyLayoutPresetToJob, skinByName } from '@ord/core';
import type { ExportJob, LayoutPreset } from '@ord/core';
import { afterEach, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { editTimelineOf, longPlayFacts } from './edit-timeline.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { sampleLayoutPreset } from '../test-support/layout-presets.ts';
import {
  difficultyKey,
  drawnFrameHashes,
  hashDrawnFrames,
  runExport,
  watchRenderWindow,
} from './export-run.ts';
import { fakeOnlineAnswers, fakeOnlineOf } from './fake-online.ts';
import { answerImportDialog, dropLayoutPresetFile, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { TEST_PLAN } from '../test-support/timeline-plan.ts';

const OSU_TEXT = syntheticOsuFile('click.wav');
const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

const opened: LaunchedApp[] = [];
/** A folder outside both installations, where the layout preset's file is passed between them. */
let shared: string | null = null;

afterEach(async () => {
  for (const app of opened.splice(0)) await app.close();
  if (shared !== null) await rm(shared, { recursive: true, force: true });
});

/** The kept part of the play every job shows. */
const PROGRAM = { ...TEST_PLAN, keep: [{ start: 1600, end: 2600 }] };

/**
 * `base` as the layout preset makes it: its parts applied to the job and its tracks laid on the
 * time line (the page that makes a job lays them as it opens the studio).
 */
function inLayoutPreset(base: ExportJob, layoutPreset: LayoutPreset, skinId: string): ExportJob {
  const job = applyLayoutPresetToJob(base, layoutPreset, skinId);
  job.timeline = editTimelineOf(PROGRAM, job, longPlayFacts(1), layoutPreset.parts.tracks);
  return job;
}

/** The frame rate of the layout preset the test saves. */
const LAYOUT_PRESET_FPS = 30;

/** A fresh installation with the synthetic beatmap set and replay imported. */
async function installation(): Promise<{ launched: LaunchedApp; base: ExportJob }> {
  const launched = await launchApp();
  await hashDrawnFrames(launched.page);
  opened.push(launched);
  watchRenderWindow(launched);
  await fakeOnlineAnswers(launched);
  const { page } = launched;
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
  await writeFile(
    set,
    makeZip([
      { name: DIFFICULTY, data: OSU_TEXT },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await writeFile(replay, syntheticReplayFile(OSU_TEXT));
  await answerImportDialog(launched.app, [set, replay]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  const [played] = await invoke(page, 'library.listReplays', {});
  if (!played) throw new Error('The replay was not imported');
  const job = sampleExportJob();
  const beatmap = await difficultyKey(page, DIFFICULTY);
  job.source = {
    kind: 'replay',
    replayId: played.id,
    beatmap,
    utcOffset: null,
    skipIntro: job.source.skipIntro,
  };
  // The layout preset's frame rate: the time line is cut at the job's frames, and a layout preset is only
  // applied to a job of the same rate.
  job.video = { ...job.video, fps: LAYOUT_PRESET_FPS };
  job.timeline = editTimelineOf(PROGRAM, job, longPlayFacts(1));
  job.online = await fakeOnlineOf(page, {
    md5: beatmap.md5,
    playerName: played.playerName ?? 'Synthetic Player',
    topPlays: true,
  });
  job.output = {
    folder: path.join(launched.tempDir, 'out'),
    fileNameTemplate: 'video',
    range: null,
  };
  return { launched, base: job };
}

/** A layout preset of every part, in a look of its own (short cards, a moved element, an accent). */
function channelLayoutPreset(): LayoutPreset {
  const layoutPreset = sampleLayoutPreset('Channel look');
  const parts = layoutPreset.parts;
  parts.skin!.name = 'Clean';
  parts.timeline!.intro.playerCard = { enabled: true, duration: 2000 };
  parts.timeline!.intro.beatmapCard = { enabled: true, duration: 2000 };
  parts.timeline!.outro.results = { enabled: true, duration: 2000 };
  const element = parts
    .tracks!.video.flatMap((track) => ('clips' in track ? track.clips : []))
    .find((clip) => clip.type === 'pp')!;
  element.transform.rect = { x: 100, y: 700, width: 260, height: 90 };
  parts.export!.video = {
    ...parts.export!.video,
    width: 1280,
    height: 720,
    fps: LAYOUT_PRESET_FPS,
    encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
  };
  parts.export!.fileNameTemplate = 'channel';
  return layoutPreset;
}

describeWithFfmpeg('A layout preset imported into another installation', () => {
  it('gives the same video, frame for frame', async () => {
    // The first installation: the layout preset is saved, written as a file, and used.
    const first = await installation();
    const saved = await invoke(first.launched.page, 'layoutPresets.save', {
      id: null,
      layoutPreset: channelLayoutPreset(),
    });
    const file = path.join(first.launched.tempDir, 'Channel look.ordlayout');
    await first.launched.app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = (async () => ({
        canceled: false,
        filePath: target,
      })) as unknown as typeof dialog.showSaveDialog;
    }, file);
    const written = await invoke(first.launched.page, 'layoutPresets.exportFile', {
      id: saved.id,
      parts: [...LAYOUT_PRESET_PARTS],
      author: 'Tester',
    });
    expect(written).toBe('Channel look.ordlayout');
    const firstJob = inLayoutPreset(first.base, saved.layoutPreset, 'builtin:clean');
    const one = await runExport(first.launched.page, firstJob);
    expect(one.error).toBeNull();
    expect(one.warnings).toEqual([]);
    const drawn = await drawnFrameHashes(first.launched.page, one);
    expect(drawn.length).toBe(one.progress?.frames);
    expect(drawn.length).toBeGreaterThan(150);
    // The file leaves the first installation's folders, which go with it.
    shared = await mkdtemp(path.join(os.tmpdir(), 'ord-layout-preset-'));
    const copy = path.join(shared, 'Channel look.ordlayout');
    await copyFile(file, copy);
    await first.launched.close();
    opened.splice(0);

    // The second installation: nothing but the same beatmap and replay, and the file.
    const second = await installation();
    const { page } = second.launched;
    expect(await invoke(page, 'layoutPresets.list', {})).toEqual([]);
    // As a file dropped on the page: the main process gives a token for its path.
    const token = await dropLayoutPresetFile(page, copy);
    const preview = await invoke(page, 'layoutPresets.previewImport', { token });
    expect(preview.missingSkins).toEqual([]);
    expect(preview.unknownStyles.filter((id) => BUILTIN_STYLES.get(id) === undefined)).toEqual([]);
    const { stored } = await invoke(page, 'layoutPresets.import', {
      token,
      sha256: preview.sha256,
      parts: [...LAYOUT_PRESET_PARTS],
      name: 'Channel look',
      stylePacks: {},
    });
    expect(stored!.layoutPreset.parts).toEqual(saved.layoutPreset.parts);
    const skin = skinByName(
      await invoke(page, 'library.listSkins', {}),
      stored!.layoutPreset.parts.skin!.name,
    );
    const secondJob = inLayoutPreset(second.base, stored!.layoutPreset, skin!.id);
    expect(secondJob.look).toEqual(firstJob.look);
    const two = await runExport(page, secondJob);
    expect(two.error).toBeNull();
    expect(await drawnFrameHashes(page, two)).toEqual(drawn);
  });
});
