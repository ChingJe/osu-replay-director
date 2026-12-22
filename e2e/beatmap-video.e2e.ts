// End-to-end check of the beatmap's video, on a synthetic map in a fake osu! stable folder whose
// set holds a white background picture and two small videos made by ffmpeg at test time (colours of half a second each, with a
// tone: an MP4 the application reads as it is, and an AVI it has to convert):
// - the setting "Use the beatmap's video" is off by default and toggles in the Playback settings;
// - with it off a new project has no video clip and nothing is imported, but the Media tab's
//   Project section lists the video and Add puts it on a track of its own, "Beatmap video",
//   directly above the Background track, as one step the undo takes back;
// - with it on a new project gets the clip by itself, starting where the play maps the video's
//   first frame; the osu! folder is only read; an MP4 is linked where it is (no copy), listed in the
//   Media tab's Beatmap videos section under the beatmap's name, and "Media offline" when the file
//   goes; an AVI is converted into the library (never written beside the beatmap) and the
//   clip is the same;
// - the clip has no sound, the studio's monitor and the player draw its frames, and its dim darkens
//   the video itself: over the white background picture the video's red stays dark red;
// - a beatmap whose video file is missing gets no clip, a note, and opens as usual.
// Screenshots go to test-results/e2e.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, rename, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline, ElementClip, PlayfieldClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg, FFMPEG } from '../test-support/ffmpeg.ts';
import { makePng } from '../test-support/images.ts';
import { osuDbFile } from '../test-support/osu-db.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { snapshotTree } from '../test-support/stable-install.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { closeOpenDialogs, untilFileRead } from './media-panel.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import { previewPixels } from './preview-rig.ts';
import { effectivePrefs, flushSaves, savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { clickTrackWav } from './synthetic-map.ts';
import { ffmpeg, makeVideo, SEGMENT_MS, VIDEO_MS } from './test-videos.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';

const TRACK = 'Beatmap video';

/** The difficulties of the set: what their video event says, and the file it names. */
const DIFFICULTIES = {
  /** An MP4, read as it is; first frame at 500 ms. */
  mp4: { version: 'Mp4', event: 'Video,500,"video.mp4"' },
  /** The numbered form of the event, an AVI that has to be converted; first frame at 0. */
  avi: { version: 'Avi', event: '1,0,"video.avi"' },
  /** A video the set does not hold. */
  gone: { version: 'Gone', event: 'Video,0,"missing.mp4"' },
  /** A second MP4 map, for a project made with the setting off. */
  off: { version: 'Off', event: 'Video,0,"video.mp4"' },
  /** An MP4 map played with DT: the video plays at the play's 1.5 rate. */
  dt: { version: 'Dt', event: 'Video,0,"video.mp4"' },
} as const;
type Which = keyof typeof DIFFICULTIES;

function osuOf(which: Which): string {
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Video Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: DIFFICULTIES[which].version,
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    events: ['0,0,"bg.png",0,0', DIFFICULTIES[which].event, '2,3600,4400'],
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects: [
      '100,100,1000,5,0,0:0:0:0:',
      '220,140,1500,1,2,0:0:0:0:',
      '340,100,2000,1,0,0:0:0:0:',
    ],
  });
}

const md5Of = (which: Which): string => createHash('md5').update(osuOf(which)).digest('hex');

let launched: LaunchedApp;
let page: Page;

/** The video's frame at the middle of the top edge, where no element of the game is drawn. */
const PROBE = { x: 0.5, y: 0.03 };

/** The colour of the pixel at `PROBE` of an RGBA picture of `height` rows. */
function probed(pixels: Buffer, height = 1080): [number, number, number] {
  const width = pixels.length / 4 / height;
  const at = (Math.round(height * PROBE.y) * width + Math.round(width * PROBE.x)) * 4;
  return [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
}

const FOLDER = '1 Synthetic Artist - Video Song';
let stableRoot = '';
/** What the fake osu! folder held before the app ran: it must hold exactly this after. */
let stableBefore: Record<string, string> = {};

beforeAll(async () => {
  launched = await launchApp(
    async ({ tempDir }) => {
      // The video is of a beatmap in an osu! folder: a set imported from an .osz has no video
      // (the import leaves videos out), and a folder the application only reads has it.
      stableRoot = path.join(tempDir, 'osu!');
      const folder = path.join(stableRoot, 'Songs', FOLDER);
      await mkdir(folder, { recursive: true });
      makeVideo(
        path.join(folder, 'video.mp4'),
        ['-c:v', 'libx264', '-bf', '2', '-pix_fmt', 'yuv420p'],
        ['-c:a', 'aac'],
      );
      // Old formats: MPEG-4 part 2 and MP3 in an AVI, which the application does not read itself.
      ffmpeg([
        '-i',
        path.join(folder, 'video.mp4'),
        '-c:v',
        'mpeg4',
        '-c:a',
        'libmp3lame',
        path.join(folder, 'video.avi'),
      ]);
      // A file changed a moment ago is taken as still being written and cannot be linked: the
      // video is as old as the files of a real set.
      const old = new Date('2020-01-01');
      await utimes(path.join(folder, 'video.mp4'), old, old);
      await writeFile(path.join(folder, 'click.wav'), clickTrackWav(8000));
      await writeFile(
        path.join(folder, 'bg.png'),
        makePng(320, 180, () => [255, 255, 255, 255]),
      );
      const entries = [];
      for (const which of Object.keys(DIFFICULTIES) as Which[]) {
        const osuFileName = `${which}.osu`;
        await writeFile(path.join(folder, osuFileName), osuOf(which));
        entries.push({
          folder: FOLDER,
          osuFile: osuFileName,
          md5: md5Of(which),
          artist: 'Synthetic Artist',
          title: 'Video Song',
          creator: 'Test Mapper',
          version: DIFFICULTIES[which].version,
          audio: 'click.wav',
          objects: [3, 0, 0] as const,
          difficulty: [8, 4, 4, 6] as const,
          totalTimeMs: 2500,
        });
      }
      await writeFile(path.join(stableRoot, 'osu!.db'), osuDbFile({ entries }));
      stableBefore = await snapshotTree(stableRoot);
    },
    () => ({ ORD_STABLE_PATH: stableRoot }),
  );
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForSelector(`[data-set-id="stable:${FOLDER}"]`, { timeout: 60_000 });
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

/** Plays `which` with Auto (and the mods toggled in `mods`, such as DT) in the studio, paused. */
async function openStudio(which: Which, mods: readonly string[] = []): Promise<void> {
  if (await page.isVisible('.playback')) {
    await page.click('[data-tip="Back to the library"]');
  }
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click(`#beatmap-sets [data-set-id="stable:${FOLDER}"]`);
  await page.click(`#detail [data-md5="${md5Of(which)}"]`);
  if (mods.length > 0) {
    await page.click('[data-subtab="auto"]');
    for (const mod of mods) await page.click(`[data-auto-mod="${mod}"]`);
  }
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
}

const videoTrack = (timeline: EditTimeline) => timeline.video.find((track) => track.name === TRACK);
const gameplayOf = (timeline: EditTimeline): PlayfieldClip =>
  timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'playfield') as PlayfieldClip;

/**
 * Where the clip of a video whose first frame is at beatmap time `offset` starts, where in its
 * file (file ms), how long it lasts (video ms: the rest of the file at the play's rate) and its speed.
 */
function expectedSpan(timeline: EditTimeline, offset: number) {
  const play = gameplayOf(timeline);
  const rate = timeline.clockRate;
  const first = play.start + (offset - play.inPoint) / rate;
  const start = Math.max(play.start, first);
  const inPoint = Math.max(0, start - first) * rate;
  return { start, inPoint, speed: rate, duration: (VIDEO_MS - inPoint) / rate };
}

/** The clip of the video, once the project has it; fails after a while. */
async function clipOf(): Promise<ElementClip> {
  const timeline = await savedWhen(
    page,
    (candidate) => (videoTrack(candidate)?.clips.length ?? 0) > 0,
  );
  return videoTrack(timeline)!.clips[0] as ElementClip;
}

/** The library's files (what the application imported). */
const assets = () => invoke(page, 'assets.list', {});

/** The colour the monitor shows at video time `ms`, at the probe. */
async function monitorColour(ms: number): Promise<[number, number, number]> {
  return probed(await previewPixels(page, ms));
}

/** Whether `colour` is a red darkened to about 30 % (the 70 % dim) and nothing of the white picture under it. */
function darkRed([r, g, b]: readonly number[]): boolean {
  return r! >= 55 && r! <= 100 && g! < 20 && b! < 20;
}

describeWithFfmpeg('the beatmap video', () => {
  it('is on by default, and a player who turns it off gets a new project with no video clip', async () => {
    expect((await effectivePrefs(page)).playback).toMatchObject({ beatmapVideo: true });
    await page.click('#settings-button');
    await page.click('[data-category="playback"]');
    await page.click('[data-setting="beatmap-video"] [data-switch="beatmapVideo"]');
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-setting="beatmap-video"] [data-switch="beatmapVideo"]')
          ?.getAttribute('aria-checked') === 'false',
    );
    await page.click('[data-settings="close"]');
    await page.waitForSelector('.settings', { state: 'detached' });
    await openStudio('off');
    await flushSaves(page);
    const timeline = (await savedProject(page)).project.timeline;
    expect(videoTrack(timeline)).toBeUndefined();
    // Nothing was looked at or imported.
    expect(await assets()).toEqual([]);
  });

  it('is listed in the Project section and added to its own track above the background, as one step', async () => {
    await page.click('[data-tab="media"]');
    const row = '[data-project="beatmapVideo"]';
    await page.waitForSelector(row);
    expect((await page.textContent(`${row} [data-use]`))!.trim()).toBe('not used');
    expect(await page.textContent(`${row} .studio-media__detail`)).toBe('video.mp4');
    await page.hover(row);
    await page.click(`${row} [data-project-add]`);
    const clip = await clipOf();
    const timeline = await savedTimeline(page);
    const names = timeline.video.map((track) => track.name);
    expect(names.indexOf(TRACK)).toBe(names.indexOf('Background') + 1);
    const wanted = expectedSpan(timeline, 0);
    expect(clip.start).toBeCloseTo(wanted.start, 0);
    expect(clip.media.inPoint).toBeCloseTo(wanted.inPoint, 0);
    expect(clip.duration).toBeCloseTo(VIDEO_MS, -1);
    // No sound: the library file keeps no sound track, and no clip plays it.
    const [video] = await assets();
    expect(video).toMatchObject({
      type: 'mp4',
      name: 'Synthetic Artist - Video Song [Off]',
      linked: true,
      beatmapVideo: { title: 'Synthetic Artist - Video Song [Off]', source: 'stable' },
    });
    expect(video!.sounds?.tracks ?? []).toEqual([]);
    expect(clip).toMatchObject({
      type: 'video',
      name: TRACK,
      options: { fit: 'cover', dim: 70 },
    });
    expect(
      timeline.audio.flatMap((track) => track.clips).some((entry) => entry.kind === 'media'),
    ).toBe(false);
    expect((await page.textContent(`${row} [data-use]`))!.trim()).toBe('used · 1 clip');
  });

  it('lists the linked video in the Beatmap videos section, not among the imported files', async () => {
    await page.waitForSelector('[data-bin="media-beatmap-videos"]');
    expect(await page.locator('[data-bin-body="media-imported"] [data-media]').count()).toBe(0);
    const row = page.locator('[data-bin-body="media-beatmap-videos"] [data-media]');
    expect(await row.count()).toBe(1);
    expect(await row.locator('.studio-media__name').textContent()).toBe(
      'Synthetic Artist - Video Song [Off]',
    );
    expect(await row.locator('.studio-media__detail').textContent()).toContain('from stable');
    expect(await row.locator('[data-mark="linked"]').count()).toBe(1);
  });

  it('draws the video in the monitor, its dim on the video and the white picture under it not showing through', async () => {
    const clip = await clipOf();
    // The red segment, the blue one and the white one: dimmed to 30 %.
    const red = await monitorColour(clip.start + SEGMENT_MS / 2);
    expect(darkRed(red), `red segment: ${red}`).toBe(true);
    const [r, g, b] = await monitorColour(clip.start + SEGMENT_MS * 2.5);
    expect(b).toBeGreaterThanOrEqual(55);
    expect(b).toBeLessThanOrEqual(100);
    expect(r).toBeLessThan(20);
    expect(g).toBeLessThan(20);
    const white = await monitorColour(clip.start + SEGMENT_MS * 3.5);
    for (const level of white) {
      expect(level).toBeGreaterThanOrEqual(55);
      expect(level).toBeLessThanOrEqual(100);
    }
    // After the video ends the background picture shows again: white at 30 %, dimmed as before.
    const after = await monitorColour(clip.start + VIDEO_MS + 400);
    for (const level of after) expect(level).toBeGreaterThanOrEqual(55);
    await saveShot(page, 'beatmap-video-studio', { stable: ['.playback-stage canvas'] });
  });

  it('takes the undo back in one step', async () => {
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (timeline) => videoTrack(timeline) === undefined);
    await page.keyboard.press('Control+KeyY');
    await clipOf();
  });

  it('toggles in the Playback settings and is kept', async () => {
    await closeOpenDialogs(page).catch(() => undefined);
    await page.click('[data-tip="Back to the library"]');
    await page.click('#settings-button');
    await page.waitForSelector('.settings');
    await page.click('[data-category="playback"]');
    const switchSelector = '[data-setting="beatmap-video"] [data-switch="beatmapVideo"]';
    await page.waitForSelector(switchSelector);
    expect(await page.getAttribute(switchSelector, 'aria-checked')).toBe('false');
    await page.click(switchSelector);
    await page.waitForFunction(
      (selector) => document.querySelector(selector)?.getAttribute('aria-checked') === 'true',
      switchSelector,
    );
    expect((await effectivePrefs(page)).playback).toMatchObject({ beatmapVideo: true });
    await page.click('[data-settings="close"]');
    await page.waitForSelector('.settings', { state: 'detached' });
  });

  it('gives a new project the video by itself, from the first frame the beatmap says', async () => {
    await openStudio('mp4');
    const clip = await clipOf();
    const timeline = await savedTimeline(page);
    const names = timeline.video.map((track) => track.name);
    expect(names.indexOf(TRACK)).toBe(names.indexOf('Background') + 1);
    const wanted = expectedSpan(timeline, 500);
    expect(clip.start).toBeCloseTo(wanted.start, 0);
    expect(clip.media.inPoint).toBeCloseTo(wanted.inPoint, 0);
    // The same file as the first project's: linked once, not a second item.
    expect((await assets()).filter((asset) => asset.beatmapVideo !== undefined)).toHaveLength(1);
    expect((await assets()).filter((asset) => asset.linked === true)).toHaveLength(1);
    expect(darkRed(await monitorColour(clip.start + SEGMENT_MS / 2))).toBe(true);
  });

  it('shows the video in the player too, under the gameplay', async () => {
    const clip = await clipOf();
    const timeline = await savedTimeline(page);
    const play = gameplayOf(timeline);
    // Back to the player: the studio closes and the renderer draws the project.
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => !document.querySelector('.playback[data-studio]'));
    const state = await waitForPlayback(page, () => true);
    // The beatmap time at which the clip is in its red segment.
    const time = play.inPoint + (clip.start + SEGMENT_MS / 2 - play.start) * timeline.clockRate;
    await clickTimeline(page, time, state.range);
    await waitForStableLayout(page, ['.playback-stage canvas']);
    const png = await page.locator('.playback-stage canvas:not(.preview-canvas)').screenshot();
    // The size is in the PNG's header; the pixels are read through ffmpeg, as the preview's are.
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    const decoded = spawnSync(
      FFMPEG,
      ['-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
      { input: png, maxBuffer: 256 * 1024 * 1024, windowsHide: true },
    );
    expect(decoded.status).toBe(0);
    expect(decoded.stdout.length).toBe(width * height * 4);
    const colour = probed(decoded.stdout, height);
    expect(darkRed(colour), `player: ${colour}`).toBe(true);
    await saveShot(page, 'beatmap-video-player', { stable: ['.playback-stage canvas'] });
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  });

  it('shows Media offline when the video file goes, and back when it is there again', async () => {
    await page.click('[data-tab="media"]');
    const row = page.locator('[data-bin-body="media-beatmap-videos"] [data-media]');
    await row.waitFor();
    const file = path.join(stableRoot, 'Songs', FOLDER, 'video.mp4');
    const away = `${file}.away`;
    await untilFileRead(row);
    // The fake folder is put back as it was before the check at the end.
    await rename(file, away);
    try {
      // Coming back to the window looks at once; that it is there again is seen without that.
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await row.locator('[data-mark="offline"]').waitFor({ timeout: 20_000 });
      expect(await row.getAttribute('data-state')).toBe('offline');
      expect(await row.locator('[data-media-relink]').count()).toBe(1);
    } finally {
      await rename(away, file);
    }
    await row.locator('[data-mark="offline"]').waitFor({ state: 'detached', timeout: 20_000 });
  });

  it('says the same in the library confirmation of Remove link', async () => {
    const row = page.locator('[data-bin-body="media-beatmap-videos"] [data-media]');
    await row.hover();
    await row.locator('[data-media-menu]').click();
    await page.click('.menu [data-item="remove-link"]');
    const dialog = 'dialog[data-dialog="library-remove"]';
    await page.waitForSelector(`${dialog}[open]`);
    expect(await page.textContent(`${dialog} [data-beatmap-video]`)).toContain('comes back');
    await page.click(`${dialog} [data-action="cancel"]`);
  });

  it('says that a removed beatmap video comes back when the beatmap’s video is placed again', async () => {
    const row = page.locator('[data-bin-body="media-beatmap-videos"] [data-media]');
    await row.focus();
    await page.keyboard.press('Delete');
    const dialog = 'dialog[data-dialog="media-remove"]';
    await page.waitForSelector(`${dialog}[open]`);
    expect(await page.textContent(dialog)).toContain(
      'comes back when the beatmap’s video is placed',
    );
    await page.click(`${dialog} [data-action="confirm"]`);
    await page.locator('.toast', { hasText: /comes back when the beatmap’s video/ }).waitFor();
    expect(await page.locator('[data-bin="media-beatmap-videos"]').count()).toBe(0);
    // Added again from the Project section: the same link, the same single item.
    await page.click('[data-project="beatmapVideo"] [data-project-add]');
    await page.waitForSelector('[data-bin-body="media-beatmap-videos"] [data-media]');
    expect(await assets().then((all) => all.filter((asset) => asset.linked === true))).toHaveLength(
      1,
    );
  });

  it('converts an AVI into the library and puts the converted video on the track', async () => {
    await openStudio('avi');
    const clip = await clipOf();
    const timeline = await savedTimeline(page);
    const wanted = expectedSpan(timeline, 0);
    expect(clip.start).toBeCloseTo(wanted.start, 0);
    const all = await assets();
    const converted = all.find((asset) => asset.converted !== undefined);
    expect(converted, JSON.stringify(all)).toBeDefined();
    expect(converted?.converted).toMatch(/AVI|MPEG/i);
    expect(converted).toMatchObject({
      name: 'Synthetic Artist - Video Song [Avi]',
      beatmapVideo: { source: 'stable' },
    });
    expect(converted!.linked).toBeUndefined();
    expect(converted).toMatchObject({ type: 'mp4' });
    expect(converted!.sounds?.tracks ?? []).toEqual([]);
    expect(darkRed(await monitorColour(clip.start + SEGMENT_MS / 2))).toBe(true);
    expect(
      (await savedTimeline(page)).audio
        .flatMap((track) => track.clips)
        .some((entry) => entry.kind === 'media'),
    ).toBe(false);
    expect(launched.consoleErrors).toEqual([]);
  });

  it('plays at the clock rate of the play: a DT play puts the video at 150 %', async () => {
    await openStudio('dt', ['DT']);
    const clip = await clipOf();
    const timeline = await savedTimeline(page);
    expect(timeline.clockRate).toBe(1.5);
    const wanted = expectedSpan(timeline, 0);
    expect(clip.media.speed).toBe(1.5);
    expect(clip.start).toBeCloseTo(wanted.start, 0);
    expect(clip.media.inPoint).toBeCloseTo(wanted.inPoint, 0);
    // The rest of the 2 s file at 150 %: 1.33 s, not the file's own length.
    expect(clip.duration).toBeCloseTo(VIDEO_MS / 1.5, -1);
    // The picture follows the source time: red until the file's 0.5 s, which is 0.33 s of the clip.
    expect(darkRed(await monitorColour(clip.start + 150))).toBe(true);
    // Then green (dimmed: ffmpeg's green is 128 at full strength).
    const [r, g, b] = await monitorColour(clip.start + SEGMENT_MS / 1.5 + 100);
    expect(g).toBeGreaterThanOrEqual(20);
    expect(r).toBeLessThan(20);
    expect(b).toBeLessThan(20);
    expect(await page.locator('.tl-clip__speed').first().textContent()).toBe('150%');
    // Back to a normal rate for what follows.
    await page.click('[data-tip="Back to the library"]');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click(`#beatmap-sets [data-set-id="stable:${FOLDER}"]`);
    await page.click(`#detail [data-md5="${md5Of('dt')}"]`);
    await page.click('[data-subtab="auto"]');
    await page.click('[data-auto-mod="DT"]');
  });

  it('has no clip, only a note, for a video the set does not hold', async () => {
    await openStudio('gone');
    await page.locator('.toast', { hasText: /missing\.mp4.*missing/ }).waitFor({ timeout: 20_000 });
    await flushSaves(page);
    const timeline = (await savedProject(page)).project.timeline;
    expect(videoTrack(timeline)).toBeUndefined();
    // The project is as any other: the play is there.
    expect(gameplayOf(timeline)).toBeDefined();
    expect(await page.locator('dialog[open]').count()).toBe(0);
  });

  it('only reads the osu! folder: the converted video went to the library', async () => {
    // The offline check moved the video away and back inside the fake folder (never the application:
    // it only reads), which changes the folder's own modification time and nothing else.
    const withoutFolderTimes = (tree: Record<string, string>) =>
      Object.fromEntries(
        Object.entries(tree).map(([name, value]) => [name, value.endsWith(' dir') ? 'dir' : value]),
      );
    expect(withoutFolderTimes(await snapshotTree(stableRoot))).toEqual(
      withoutFolderTimes(stableBefore),
    );
  });
});
