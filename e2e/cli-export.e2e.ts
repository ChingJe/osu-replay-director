// End-to-end check of the command line's export: the app is started once to import a synthetic
// beatmap set and to save export settings of the user's own (as the settings screen would),
// then `--export` is run on a replay of it. The replay's job must have the user's settings (its
// file name template, its program), with the command line's options over them, and the video
// must be a real MP4. The replay was never opened in the studio, so its job starts from a new
// project, which has the beatmap's storyboard as the studio's new project would.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import type { LayoutPreset } from '../packages/core/src/index.ts';
import { DEFAULT_TIMELINE_RULES } from '../packages/core/src/edit/rules.ts';
import {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
} from '../packages/core/src/layout-presets/layout-preset.ts';
import { layoutPresetArchive } from '../test-support/layout-preset-archives.ts';
import { greyFrame, probe, regionDifference } from './export-run.ts';
import { solidPng } from '../test-support/images.ts';
import { osuDbFile } from '../test-support/osu-db.ts';
import { displaySwitches } from '../test-support/e2e-display.ts';
import { answerImportDialog, appEnvironment, appLaunch, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { makeVideo } from './test-videos.ts';

/** A layout preset that has only a time line part: the rules of a new project, with no cards. */
function layoutPresetWithoutCards(): LayoutPreset {
  const rules = structuredClone(DEFAULT_TIMELINE_RULES);
  return {
    format: LAYOUT_PRESET_FORMAT,
    version: LAYOUT_PRESET_FORMAT_VERSION,
    manifest: {
      name: 'No cards',
      author: 'Someone',
      createdAt: '2026-10-29T12:00:00.000Z',
      appVersion: '0.1.0',
      description: null,
      baseLayoutPreset: null,
    },
    parts: {
      timeline: {
        ...rules,
        intro: {
          ...rules.intro,
          playerCard: { enabled: false, duration: 5000 },
          beatmapCard: { enabled: false, duration: 5000 },
        },
        outro: { ...rules.outro, results: { enabled: false, duration: 9000 } },
      },
    },
    assets: [],
    stylePacks: [],
  };
}

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

/** A storyboard that covers the 4:3 area in white for the whole song. */
const OSB = [
  '[Events]',
  '//Storyboard Layer 0 (Background)',
  'Sprite,Background,TopLeft,"white.png",0,0',
  ' S,0,0,60000,10',
  ' F,0,0,60000,1',
  '',
].join('\n');

/**
 * The beatmaps of a set in a fake osu! folder, which holds a small video made at test time (an
 * imported set has none): one whose video event names it, one whose event names a file the set
 * lacks.
 */
const VIDEO_FOLDER = '1 Synthetic Artist - Video Song';
const VIDEO_DIFFICULTIES = {
  video: { version: 'Video', event: 'Video,500,"video.mp4"' },
  gone: { version: 'Gone', event: 'Video,0,"gone.mp4"' },
} as const;
type VideoWhich = keyof typeof VIDEO_DIFFICULTIES;

/** The `.osu` file of a difficulty of the video set: the synthetic map with a video event. */
function videoOsuFile(which: VideoWhich): string {
  const { version, event } = VIDEO_DIFFICULTIES[which];
  return syntheticOsuFile('click.wav', version).replace('2,3600,4400', `${event}\n2,3600,4400`);
}

let launched: LaunchedApp;
let replay: string;
let noCards: string;
let stableRoot: string;
let videoReplays: Record<VideoWhich, string>;

beforeAll(async () => {
  launched = await launchApp(
    async ({ tempDir }) => {
      stableRoot = path.join(tempDir, 'osu!');
      const folder = path.join(stableRoot, 'Songs', VIDEO_FOLDER);
      await mkdir(folder, { recursive: true });
      makeVideo(
        path.join(folder, 'video.mp4'),
        ['-c:v', 'libx264', '-bf', '2', '-pix_fmt', 'yuv420p'],
        ['-c:a', 'aac'],
      );
      // A file changed a moment ago is taken as still being written and cannot be linked.
      const old = new Date('2020-01-01');
      await utimes(path.join(folder, 'video.mp4'), old, old);
      await writeFile(path.join(folder, 'click.wav'), clickTrackWav(8000));
      const entries = [];
      for (const which of Object.keys(VIDEO_DIFFICULTIES) as VideoWhich[]) {
        const text = videoOsuFile(which);
        const osuFileName = `${which}.osu`;
        await writeFile(path.join(folder, osuFileName), text);
        entries.push({
          folder: VIDEO_FOLDER,
          osuFile: osuFileName,
          md5: createHash('md5').update(text).digest('hex'),
          artist: 'Synthetic Artist',
          title: 'Synthetic Song',
          creator: 'Test Mapper',
          version: VIDEO_DIFFICULTIES[which].version,
          audio: 'click.wav',
          objects: [3, 1, 1] as const,
          difficulty: [8, 4, 4, 6] as const,
          totalTimeMs: 6500,
        });
      }
      await writeFile(path.join(stableRoot, 'osu!.db'), osuDbFile({ entries }));
    },
    () => ({ ORD_STABLE_PATH: stableRoot }),
  );
  const { page } = launched;
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const archive = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  const osu = syntheticOsuFile('click.wav');
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: osu },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      { name: 'Synthetic Artist - Synthetic Song (Test Mapper).osb', data: OSB },
      { name: 'white.png', data: solidPng(64, 64, [255, 255, 255, 255]) },
    ]),
  );
  replay = path.join(picked, 'play.osr');
  await writeFile(replay, syntheticReplayFile(osu));
  // The settings cannot switch the cards off (a new project's rules are the program's), so the
  // video without them is asked for with a layout preset whose time line part has none.
  noCards = path.join(picked, 'no-cards.ordlayout');
  await writeFile(noCards, layoutPresetArchive(layoutPresetWithoutCards(), new Map()));
  videoReplays = {
    video: path.join(picked, 'video.osr'),
    gone: path.join(picked, 'gone.osr'),
  };
  for (const which of Object.keys(videoReplays) as VideoWhich[]) {
    await writeFile(videoReplays[which], syntheticReplayFile(videoOsuFile(which)));
  }
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"][data-count="1"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  // The video set of the osu! folder is in the list from the start: the imported one makes two.
  await page.waitForSelector('#beatmap-sets[data-count="2"]');
  // The user's export settings: a file name of their own.
  await invoke(page, 'settings.writePortable', {
    settings: {
      export: {
        output: { fileNameTemplate: 'mine {player}' },
      },
    },
  });
  // Closed so that the command line has the library to itself; the folders stay.
  await launched.app.close();
});

afterAll(async () => {
  await rm(launched.tempDir, { recursive: true, force: true });
});

/** Runs the app's command line; resolves to its exit code and output. */
function runCli(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      appLaunch.executablePath,
      [...displaySwitches(), ...AUDIO_SWITCHES, appLaunch.appDir, ...args],
      {
        cwd: appLaunch.cwd,
        env: appEnvironment(launched.tempDir, { ORD_STABLE_PATH: stableRoot }),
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

/**
 * Sets `Use the beatmap's video` in the library's settings file (the app is closed): the other portable
 * settings stay as they are.
 */
async function useBeatmapVideo(on: boolean): Promise<void> {
  const file = path.join(launched.tempDir, 'library', 'settings.json');
  const stored = JSON.parse(await readFile(file, 'utf8')) as {
    settings: { playback?: Record<string, unknown> };
  };
  stored.settings.playback = { ...stored.settings.playback, beatmapVideo: on };
  await writeFile(file, JSON.stringify(stored));
}

describeWithFfmpeg('Exporting from the command line', () => {
  it('exports a replay with the user’s settings and the options over them', async () => {
    // The pp of the whole library are the app's background work; the command line computes
    // only what its video shows, so the cache of the library's pp stays as it was (the
    // replay it imports is not added).
    const ppCache = path.join(launched.tempDir, 'cache', 'performance', 'values.json');
    const cachedBefore = await readFile(ppCache, 'utf8').catch(() => null);
    const out = path.join(launched.tempDir, 'cli-out');
    const result = await runCli([
      '--export',
      '--out',
      out,
      '--resolution',
      '1280x720',
      '--fps',
      '30',
      '--layout-preset',
      noCards,
      replay,
    ]);
    expect(result.stderr).not.toContain('could not');
    // The start lines are in the log file only.
    expect(result.stdout + result.stderr).not.toContain('Startup +');
    expect(result.code).toBe(0);
    expect(await readdir(out)).toEqual(['mine Synthetic Player.mp4']);
    const file = path.join(out, 'mine Synthetic Player.mp4');
    expect(result.stdout.trim().split('\n').at(-1)).toBe(file);
    const probed = probe(file);
    expect(probed.video).toMatchObject({ width: 1280, height: 720 });
    expect(probed.audio).toMatchObject({ channels: 2, sampleRate: 48_000 });
    // No intro cards and no results (the layout preset's): about the play's length (under 10 s), not 20 s more.
    expect(probed.durationSeconds).toBeGreaterThan(3);
    expect(probed.durationSeconds).toBeLessThan(12);
    // The storyboard's white, dimmed, fills the left of the 4:3 area, where the background alone
    // (the beatmap has no picture) is black.
    const strip = { x: 180, y: 200, width: 80, height: 320 };
    const black = Buffer.alloc(1280 * 720);
    expect(regionDifference(greyFrame(file, 2), black, 1280, strip)).toBeGreaterThan(40);
    expect(cachedBefore).not.toBeNull();
    expect(await readFile(ppCache, 'utf8').catch(() => null)).toBe(cachedBefore);
  }, 320_000);

  it('exports in the look of a built-in layout preset named on the command line', async () => {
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
      'arc',
      replay,
    ]);
    expect(result.stderr).not.toContain('There is no layout preset');
    expect(result.stderr).not.toContain('could not');
    expect(result.code).toBe(0);
    // The user's file name and settings stay: a built-in layout preset has only a look.
    const file = path.join(out, 'mine Synthetic Player.mp4');
    expect(await readdir(out)).toEqual(['mine Synthetic Player.mp4']);
    expect(probe(file).video).toMatchObject({ width: 1280, height: 720 });
    const missing = await runCli(['--export', '--layout-preset', 'No such look', replay]);
    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain('There is no layout preset called "No such look"');
  }, 320_000);
});

/** The largest mean difference of two exports' frames in a strip along the top edge, where only the video and the background show. */
function topEdgeDifference(a: string, b: string): number {
  const strip = { x: 400, y: 20, width: 480, height: 40 };
  const times = [0, 0.5, 1, 1.5, 2, 2.5, 3];
  return Math.max(
    ...times.map((seconds) =>
      regionDifference(greyFrame(a, seconds), greyFrame(b, seconds), 1280, strip),
    ),
  );
}

describeWithFfmpeg('the beatmap video of a replay exported from the command line', () => {
  const exportOf = async (which: VideoWhich, folder: string) => {
    const out = path.join(launched.tempDir, folder);
    const result = await runCli([
      '--export',
      '--out',
      out,
      '--resolution',
      '1280x720',
      '--fps',
      '30',
      '--layout-preset',
      noCards,
      videoReplays[which],
    ]);
    return { result, file: path.join(out, 'mine Synthetic Player.mp4') };
  };

  it('is in the frames with the setting on, and not with it off', async () => {
    await useBeatmapVideo(false);
    const off = await exportOf('video', 'video-off');
    expect(off.result.code).toBe(0);
    // Nothing is told: the video is not looked at.
    expect(off.result.stderr).not.toContain('beatmap’s video');
    await useBeatmapVideo(true);
    const on = await exportOf('video', 'video-on');
    expect(on.result.code).toBe(0);
    expect(on.result.stderr).not.toContain('could not');
    // The video's colours, dimmed, show where the background alone is black.
    expect(topEdgeDifference(on.file, off.file)).toBeGreaterThan(5);
    // The clip lies within the play: the length of the export is the same.
    expect(probe(on.file).durationSeconds - probe(off.file).durationSeconds).toBeCloseTo(0, 1);
  }, 640_000);

  it('goes on without it, saying why, when the set lacks the file', async () => {
    await useBeatmapVideo(true);
    const gone = await exportOf('gone', 'video-gone');
    expect(gone.result.code).toBe(0);
    expect(gone.result.stderr).toContain(
      'The beatmap’s video (gone.mp4) is missing, so it has no video clip.',
    );
    expect(probe(gone.file).video).toMatchObject({ width: 1280, height: 720 });
    const json = await runCli([
      '--export',
      '--json',
      '--out',
      path.join(launched.tempDir, 'video-gone-json'),
      '--layout-preset',
      noCards,
      videoReplays.gone,
    ]);
    expect(json.code).toBe(0);
    expect(
      json.stdout
        .trim()
        .split('\n')
        .filter((line) => line.startsWith('{'))
        .map((line) => JSON.parse(line) as Record<string, unknown>),
    ).toContainEqual(
      expect.objectContaining({ type: 'warning', message: expect.stringContaining('gone.mp4') }),
    );
  }, 640_000);
});
