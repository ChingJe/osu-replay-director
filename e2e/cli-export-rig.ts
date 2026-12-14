// What the end-to-end checks of a command line export of a project drawn in the style of a
// watched folder have in common: the command line, the replay the studio is opened on, and the
// comparison of the slab the folder's style draws.
import { spawn } from 'node:child_process';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from 'vitest';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, appEnvironment, appLaunch } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { regionDifference } from './export-run.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';

/** The style the folder is edited to: a white slab in the middle of the picture, in place of the combo counter. */
export const SLAB = {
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

/** Runs the app's command line; resolves to its exit code and output. */
export function runCli(
  tempDir: string,
  args: string[],
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      appLaunch.executablePath,
      [...displaySwitches(), ...AUDIO_SWITCHES, appLaunch.appDir, ...args],
      {
        cwd: appLaunch.cwd,
        env: appEnvironment(tempDir, {}),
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
export async function onlyVideo(folder: string): Promise<string> {
  const names = (await readdir(folder)).filter((name) => name.endsWith('.mp4'));
  expect(names).toHaveLength(1);
  return path.join(folder, names[0]!);
}

/**
 * Imports the synthetic map and a replay of it, plays the replay for a moment, pauses it and opens
 * the studio on it; resolves to the replay's file.
 */
export async function openReplayInStudio(app: LaunchedApp): Promise<string> {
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

export function expectSlab({ here, there }: { here: Buffer; there: Buffer }): void {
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
