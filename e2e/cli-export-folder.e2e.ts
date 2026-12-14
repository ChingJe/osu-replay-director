// End-to-end check that an export started from the command line draws the style of a watched
// folder, as an export started in the interface does. A folder is made from a combo style, its
// style is changed to a large white slab, and the combo of a replay's project is drawn in it; the
// project is exported in the interface and, with the app closed, from the command line, and a
// frame of the two videos is compared where the slab is. The same is done again after the folder
// was deleted and the program started again: the project keeps drawing the version it was made in.
import { spawn } from 'node:child_process';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { answerSaveDialog } from './save-dialog.ts';
import { answerImportDialog, appEnvironment, appLaunch, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { greyFrame, regionDifference, runExport } from './export-run.ts';
import { playStart } from './preview-rig.ts';
import {
  openReplayStudio,
  playerJob,
  quickJob,
  savedClipIdsOfType,
  savedElementClip,
  selectClip,
} from './studio-elements.ts';
import { chooseStyleMenuItem } from './style-menu.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { makeZip } from '../test-support/archives.ts';
import { savedProject } from './saved.ts';

/** The style the folder is edited to: a white slab in the middle of the picture, in place of the combo counter. */
const SLAB = {
  format: 'osu-replay-director/style',
  formatVersion: 1,
  id: 'example:combo.slab',
  type: 'combo',
  name: 'Slab',
  version: '1.0.0',
  author: 'example',
  license: 'CC0-1.0',
  box: { width: 600, height: 300, resize: 'scale' },
  place: { x: 660, y: 390 },
  root: [{ type: 'rect', id: 'slab', width: 600, height: 300, fill: '#ffffff' }],
};

/** Where the slab is in a 1280×720 video, a strip inside it (the playfield's objects are small). */
const SLAB_STRIP = { x: 470, y: 280, width: 340, height: 140 };
/** The width of the videos. */
const WIDTH = 1280;

let launched: LaunchedApp;
let replayFile: string;
let slabFrameSeconds: number;
let interfaceVideo: string;
let folder: string;
let draftId: string;

/** Runs the app's command line; resolves to its exit code and output. */
function runCli(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      appLaunch.executablePath,
      [...displaySwitches(), ...AUDIO_SWITCHES, appLaunch.appDir, ...args],
      {
        cwd: appLaunch.cwd,
        env: appEnvironment(launched.tempDir, {}),
        windowsHide: true,
      },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    const timer = setTimeout(() => child.kill(), 300_000);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

/** The only video in `folder`. */
async function onlyVideo(folder: string): Promise<string> {
  const names = (await readdir(folder)).filter((name) => name.endsWith('.mp4'));
  expect(names).toHaveLength(1);
  return path.join(folder, names[0]!);
}

/**
 * Imports the synthetic map and a replay of it, plays the replay for a moment, pauses it and opens
 * the studio on it; resolves to the replay's file.
 */
async function openReplayInStudio(app: LaunchedApp): Promise<string> {
  const { page } = app;
  const osu = syntheticOsuFile('click.wav');
  const picked = path.join(app.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
  await writeFile(
    set,
    makeZip([
      { name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu', data: osu },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await writeFile(replay, syntheticReplayFile(osu));
  await answerImportDialog(app.app, [set, replay]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.waitForSelector('#detail [data-replay]');
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  return replay;
}

beforeAll(async () => {
  launched = await launchApp();
  const { page } = launched;
  replayFile = await openReplayInStudio(launched);
  // The combo element is drawn in a style of a folder made from a combo style, which is then
  // saved as the slab: by the interface, as a person does it.
  const [combo] = await savedClipIdsOfType(page, 'combo');
  const refused = await page.evaluate(
    ([id, styleId]) =>
      window.__ordTestEdit!({ op: 'setLook', clips: [id as string], styleId: styleId as string }),
    [combo, 'builtin:combo.small'],
  );
  expect(refused).toBeNull();
  await selectClip(page, combo!);
  folder = path.join(launched.tempDir, 'slab-folder');
  await answerSaveDialog(launched.app, folder);
  await chooseStyleMenuItem(page, 'new-style-folder');
  await page.waitForSelector('dialog[data-dialog="new-style-folder"][open]');
  await page.click('dialog[data-dialog="new-style-folder"] [data-action="create"]');
  await page.waitForSelector('[data-studio="style-folder"]');
  const file = path.join(folder, 'style.json');
  const manifest = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  delete manifest.params;
  delete manifest.vars;
  await writeFile(
    file,
    JSON.stringify({ ...manifest, box: SLAB.box, place: SLAB.place, root: SLAB.root }, null, 2),
  );
  await page.waitForSelector('[data-studio="folder-version"] >> text=Version 2 of 2');
  draftId = (await savedElementClip(page, combo!)).styleId;
  expect(draftId).toMatch(/^draft-/);
  await page.evaluate(() => window.__ordTestFlush?.());
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  const [replay] = await invoke(page, 'library.listReplays', {});
  const sets = await invoke(page, 'library.listBeatmapSets', {});
  await openReplayStudio(page, {
    beatmap: { setId: sets[0]!.id, md5: replay!.beatmapMd5! },
    replay: replay!,
  });
  const saved = await savedProject(page);
  slabFrameSeconds = (playStart(saved.project.timeline) + 1500) / 1000;
  // The export of the interface: the whole video at the size and rate the command line is given.
  const job = quickJob(await playerJob(page), path.join(launched.tempDir, 'interface-out'), 'v');
  expect(job.look.stylePacks.map((pack) => pack.manifest.id)).toEqual([draftId]);
  const item = await runExport(page, job);
  expect(item.state).toBe('done');
  interfaceVideo = await onlyVideo(path.join(launched.tempDir, 'interface-out'));
  // Closed so that the command line has the library to itself; the folders stay.
  await launched.app.close();
}, 600_000);

afterAll(async () => {
  await rm(launched.tempDir, { recursive: true, force: true });
});

/** The command line's export of the replay into `out`, and what it drew where the slab is. */
async function exportedSlab(out: string): Promise<{ here: Buffer; there: Buffer }> {
  const result = await runCli([
    '--export',
    '--out',
    out,
    '--resolution',
    '1280x720',
    '--fps',
    '30',
    replayFile,
  ]);
  expect(result.stderr).not.toContain('could not');
  expect(result.code).toBe(0);
  return {
    here: greyFrame(await onlyVideo(out), slabFrameSeconds),
    there: greyFrame(interfaceVideo, slabFrameSeconds),
  };
}

function expectSlab({ here, there }: { here: Buffer; there: Buffer }): void {
  // The slab: white, in the strip, in both.
  expect(regionDifference(there, Buffer.alloc(WIDTH * 720, 255), WIDTH, SLAB_STRIP)).toBeLessThan(
    8,
  );
  expect(regionDifference(here, there, WIDTH, SLAB_STRIP)).toBeLessThan(4);
  // The whole picture is the interface's too.
  expect(
    regionDifference(here, there, WIDTH, { x: 0, y: 0, width: WIDTH, height: 720 }),
  ).toBeLessThan(2);
}

describeWithFfmpeg('a command line export of a project drawn in the style of a folder', () => {
  it('draws the folder’s style as the export of the interface does', async () => {
    expectSlab(await exportedSlab(path.join(launched.tempDir, 'cli-out')));
  }, 320_000);

  it('draws it again after the folder was deleted and the program started again', async () => {
    await rm(folder, { recursive: true, force: true });
    expectSlab(await exportedSlab(path.join(launched.tempDir, 'cli-out-deleted')));
  }, 320_000);
});
