// End-to-end check that an export started from the command line draws the style packs the user
// has installed, as an export started in the interface does. A pack that fills a large slab in
// white is installed and the combo of a replay's project is put in it; the project is exported
// in the interface and, with the app closed, from the command line, and a frame of the two
// videos is compared where the slab is. The command line must also draw the slab when it makes the
// job from a layout preset, and must draw the combo in its default style, without failing, when the
// pack's files are damaged (the interface lists no such pack either).
import { spawn } from 'node:child_process';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { elementClipsOf } from '@ord/core/edit';
import type { LayoutPreset } from '../packages/core/src/index.ts';
import { DEFAULT_TIMELINE_RULES } from '../packages/core/src/edit/rules.ts';
import {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
} from '../packages/core/src/layout-presets/layout-preset.ts';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { layoutPresetArchive } from '../test-support/layout-preset-archives.ts';
import { stylePackZip } from '../test-support/style-packs.ts';
import { answerImportDialog, appEnvironment, appLaunch, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { greyFrame, regionDifference, runExport } from './export-run.ts';
import { playStart } from './preview-rig.ts';
import { openReplayStudio, playerJob, quickJob } from './studio-elements.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { makeZip } from '../test-support/archives.ts';
import { patchSavedProject, savedProject } from './saved.ts';

/** The pack: a white slab in the middle of the picture, in place of the combo counter. */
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

/** A layout preset that keeps the project's own look: only a time line part, as a new project's. */
function timelineOnlyPreset(): LayoutPreset {
  return {
    format: LAYOUT_PRESET_FORMAT,
    version: LAYOUT_PRESET_FORMAT_VERSION,
    manifest: {
      name: 'Timeline only',
      author: 'Someone',
      createdAt: '2026-10-29T12:00:00.000Z',
      appVersion: '0.1.0',
      description: null,
      baseLayoutPreset: null,
    },
    parts: { timeline: structuredClone(DEFAULT_TIMELINE_RULES) },
    assets: [],
    stylePacks: [],
  };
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
  const file = path.join(launched.tempDir, 'slab.ordstyle');
  await writeFile(file, stylePackZip(SLAB));
  await answerImportDialog(launched.app, [file]);
  const token = await invoke(page, 'stylePacks.pickFile', {});
  const preview = await invoke(page, 'stylePacks.previewInstall', { token: token! });
  if (!preview.ok) throw new Error(`The pack was refused: ${preview.errors.join('; ')}`);
  await invoke(page, 'stylePacks.install', {
    token: token!,
    sha256: preview.sha256,
    replace: false,
  });
  // The project of the replay puts its combo in the pack; the studio opens it again.
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await patchSavedProject(page, (project) => {
    for (const clip of elementClipsOf(project.timeline).filter((entry) => entry.type === 'combo')) {
      clip.styleId = SLAB.id;
      clip.options = {} as never;
      clip.transform.rect = { x: 660, y: 390, width: 600, height: 300 };
      clip.disabled = false;
    }
  });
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
  expect(job.look.stylePacks.map((pack) => pack.manifest.id)).toEqual([SLAB.id]);
  const item = await runExport(page, job);
  expect(item.state).toBe('done');
  interfaceVideo = await onlyVideo(path.join(launched.tempDir, 'interface-out'));
  // Closed so that the command line has the library to itself; the folders stay.
  await launched.app.close();
}, 600_000);

afterAll(async () => {
  await rm(launched.tempDir, { recursive: true, force: true });
});

describeWithFfmpeg('a command line export of a project that uses an installed pack', () => {
  it('draws the pack as the export of the interface does', async () => {
    const out = path.join(launched.tempDir, 'cli-out');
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
    const video = await onlyVideo(out);
    const here = greyFrame(video, slabFrameSeconds);
    const there = greyFrame(interfaceVideo, slabFrameSeconds);
    // The slab: white, in the strip, in both.
    expect(regionDifference(there, Buffer.alloc(WIDTH * 720, 255), WIDTH, SLAB_STRIP)).toBeLessThan(
      8,
    );
    expect(regionDifference(here, there, WIDTH, SLAB_STRIP)).toBeLessThan(4);
    // The whole picture is the interface's too.
    expect(
      regionDifference(here, there, WIDTH, { x: 0, y: 0, width: WIDTH, height: 720 }),
    ).toBeLessThan(2);
  }, 320_000);

  it('draws the pack when the job is made in a layout preset', async () => {
    const preset = path.join(launched.tempDir, 'timeline-only.ordlayout');
    await writeFile(preset, layoutPresetArchive(timelineOnlyPreset(), new Map()));
    const out = path.join(launched.tempDir, 'cli-out-preset');
    const result = await runCli([
      '--export',
      '--out',
      out,
      '--resolution',
      '1280x720',
      '--fps',
      '30',
      '--layout-preset',
      preset,
      replayFile,
    ]);
    expect(result.code).toBe(0);
    const here = greyFrame(await onlyVideo(out), slabFrameSeconds);
    expect(regionDifference(here, Buffer.alloc(WIDTH * 720, 255), WIDTH, SLAB_STRIP)).toBeLessThan(
      8,
    );
  }, 320_000);

  it('draws the default style, without failing, when the pack’s files are damaged', async () => {
    const found: string[] = [];
    const walk = async (folder: string): Promise<void> => {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (
          entry.name === 'style.json' &&
          path.basename(path.dirname(path.dirname(full))) === 'styles'
        )
          found.push(full);
      }
    };
    await walk(path.join(launched.tempDir, 'user-data'));
    await walk(path.join(launched.tempDir, 'library'));
    expect(found).toHaveLength(1);
    expect(JSON.parse(await readFile(found[0]!, 'utf8')).id).toBe(SLAB.id);
    await writeFile(found[0]!, '{ not json');
    const out = path.join(launched.tempDir, 'cli-out-damaged');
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
    expect(result.code).toBe(0);
    const here = greyFrame(await onlyVideo(out), slabFrameSeconds);
    expect(
      regionDifference(here, Buffer.alloc(WIDTH * 720, 255), WIDTH, SLAB_STRIP),
    ).toBeGreaterThan(100);
  }, 320_000);
});
