// End-to-end check that a style profile carries a video's look from one installation to
// another: in a first installation (its own empty folders) a profile of every part is saved and
// written as an .ordprofile file, and a synthetic replay is exported in its look; a second,
// fresh installation imports the same beatmap and replay, imports the file, and exports the
// replay in the imported profile's look. Every frame drawn must be the same in both.
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BUILTIN_STYLES, PROFILE_PARTS, applyProfileToJob, skinByName } from '@ord/core';
import type { ExportJob, Profile } from '@ord/core';
import { afterEach, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { editTimelineOf, longPlayFacts } from '../test-support/edit-timeline.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { sampleProfile } from '../test-support/profiles.ts';
import { difficultyKey, drawnFrameHashes, runExport, watchRenderWindow } from './export-run.ts';
import { fakeOnlineAnswers, fakeOnlineOf } from './fake-online.ts';
import { answerImportDialog, dropProfileFile, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { DEFAULT_PROGRAM_SETTINGS, DEFAULT_TRANSITION } from '../test-support/program-settings.ts';

const OSU_TEXT = syntheticOsuFile('click.wav');
const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

const opened: LaunchedApp[] = [];
/** A folder outside both installations, where the profile's file is passed between them. */
let shared: string | null = null;

afterEach(async () => {
  for (const app of opened.splice(0)) await app.close();
  if (shared !== null) await rm(shared, { recursive: true, force: true });
});

/** The frame rate of the profile the test saves. */
const PROFILE_FPS = 30;

/** A fresh installation with the synthetic beatmap set and replay imported. */
async function installation(): Promise<{ launched: LaunchedApp; base: ExportJob }> {
  const launched = await launchApp();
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
  job.source = { kind: 'replay', replayId: played.id, beatmap, utcOffset: null };
  // The profile's frame rate: the time line is cut at the job's frames, and a profile is only
  // applied to a job of the same rate.
  job.video = { ...job.video, fps: PROFILE_FPS };
  job.timeline = editTimelineOf(
    {
      ...DEFAULT_PROGRAM_SETTINGS,
      segments: [{ start: 1600, end: 2600, transition: { ...DEFAULT_TRANSITION } }],
    },
    job,
    longPlayFacts(1),
  );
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

/** A profile of every part, in a look of its own (short cards, a moved element, an accent). */
function channelProfile(): Profile {
  const profile = sampleProfile('Channel look');
  const parts = profile.parts;
  parts.skin!.name = 'Clean';
  parts.timeline!.intro.playerCard = { enabled: true, duration: 2000 };
  parts.timeline!.intro.beatmapCard = { enabled: true, duration: 2000 };
  parts.timeline!.outro.results = { enabled: true, duration: 2000 };
  const element = parts.layout!.elements.find((entry) => entry.type === 'pp')!;
  element.rect = { x: 100, y: 700, width: 260, height: 90 };
  parts.export!.video = {
    ...parts.export!.video,
    width: 1280,
    height: 720,
    fps: PROFILE_FPS,
    encoder: { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 192_000 },
  };
  parts.export!.fileNameTemplate = 'channel';
  return profile;
}

describeWithFfmpeg('A style profile imported into another installation', () => {
  it('gives the same video, frame for frame', async () => {
    // The first installation: the profile is saved, written as a file, and used.
    const first = await installation();
    const saved = await invoke(first.launched.page, 'profiles.save', {
      id: null,
      profile: channelProfile(),
    });
    const file = path.join(first.launched.tempDir, 'Channel look.ordprofile');
    await first.launched.app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = (async () => ({
        canceled: false,
        filePath: target,
      })) as unknown as typeof dialog.showSaveDialog;
    }, file);
    const written = await invoke(first.launched.page, 'profiles.exportFile', {
      id: saved.id,
      parts: [...PROFILE_PARTS],
      author: 'Tester',
    });
    expect(written).toBe('Channel look.ordprofile');
    const firstJob = applyProfileToJob(first.base, saved.profile, 'builtin:clean');
    const one = await runExport(first.launched.page, firstJob);
    expect(one.error).toBeNull();
    expect(one.warnings).toEqual([]);
    const drawn = await drawnFrameHashes(first.launched.page, one);
    expect(drawn.length).toBe(one.progress?.frames);
    expect(drawn.length).toBeGreaterThan(150);
    // The file leaves the first installation's folders, which go with it.
    shared = await mkdtemp(path.join(os.tmpdir(), 'ord-profile-'));
    const copy = path.join(shared, 'Channel look.ordprofile');
    await copyFile(file, copy);
    await first.launched.close();
    opened.splice(0);

    // The second installation: nothing but the same beatmap and replay, and the file.
    const second = await installation();
    const { page } = second.launched;
    expect(await invoke(page, 'profiles.list', {})).toEqual([]);
    // As a file dropped on the page: the main process gives a token for its path.
    const token = await dropProfileFile(page, copy);
    const preview = await invoke(page, 'profiles.previewImport', { token });
    expect(preview.missingSkin).toBeNull();
    expect(preview.unknownStyles.filter((id) => BUILTIN_STYLES.get(id) === undefined)).toEqual([]);
    const { stored } = await invoke(page, 'profiles.import', {
      token,
      sha256: preview.sha256,
      parts: [...PROFILE_PARTS],
      name: 'Channel look',
    });
    expect(stored!.profile.parts).toEqual(saved.profile.parts);
    const skin = skinByName(
      await invoke(page, 'library.listSkins', {}),
      stored!.profile.parts.skin!.name,
    );
    const secondJob = applyProfileToJob(second.base, stored!.profile, skin!.id);
    expect(secondJob.look).toEqual(firstJob.look);
    const two = await runExport(page, secondJob);
    expect(two.error).toBeNull();
    expect(await drawnFrameHashes(page, two)).toEqual(drawn);
  });
});
