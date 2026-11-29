// End-to-end check of the players' profile pictures: with the osu! API answered by made-up data
// in the main process (see fake-online.ts) whose players all have a picture, and the website's
// image host stood in for by made-up pictures (one colour each), the Showcase preset's leaderboard
// draws every player's picture, downloaded once; an export queued from the player carries the
// pictures the preview drew, draws them (the same pixels on a second export of the job, other
// pixels without them), and downloads nothing more. Screenshots of the leaderboard are kept in
// `test-results/e2e`. Every name and picture is made up.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_LAYOUT_PRESETS, savedElementClips } from '@ord/core';
import type { ExportQueueItem } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import type { Rgba } from '../test-support/images.ts';
import { drawnFrameHashes, exportEnd, runExport, watchRenderWindow } from './export-run.ts';
import {
  LEADERBOARD,
  PLAYER_ID,
  avatarAddress,
  fakeImageHost,
  fakeOnlineAnswers,
  onlineAsks as askedOnline,
} from './fake-online.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let imageRequests: () => Promise<string[]>;
/** The `osuApi.*` channels asked so far (but the pictures'), in order. */
const onlineAsks = () => askedOnline(launched);

const OSU_TEXT = syntheticOsuFile('click.wav');

/** Each player's picture: one colour, far from the Showcase look's own. */
const COLOURS: readonly Rgba[] = [
  [255, 0, 255, 255],
  [0, 255, 0, 255],
  [255, 255, 0, 255],
  [0, 255, 255, 255],
  [255, 128, 0, 255],
  [128, 0, 255, 255],
];
const PLAYER_COLOUR: Rgba = [255, 0, 0, 255];
const RIVAL_IDS = LEADERBOARD.map((_, index) => index + 1);
const ADDRESSES = [...RIVAL_IDS, PLAYER_ID].map(avatarAddress);

/** The Showcase leaderboard's box in the 1920x1080 frame. */
const BOARD = savedElementClips(
  BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === 'builtin:showcase')!.parts.tracks,
).find((clip) => clip.type === 'leaderboard')!.transform.rect!;

/**
 * How many pixels of `picture` (a PNG) have each of `colours` (within a few levels), decoded in
 * the page.
 */
function colourCounts(picture: Buffer, colours: readonly Rgba[]): Promise<number[]> {
  return page.evaluate(
    async ({ base64, colours }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      return colours.map(([r, g, b]) => {
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const near =
            Math.abs(data[i]! - r) <= 6 &&
            Math.abs(data[i + 1]! - g) <= 6 &&
            Math.abs(data[i + 2]! - b) <= 6;
          if (near) count++;
        }
        return count;
      });
    },
    { base64: picture.toString('base64'), colours: colours.map(([r, g, b]) => [r, g, b] as const) },
  );
}

/** A screenshot of the leaderboard's box on the playback's canvas, written to `name`. */
async function boardShot(name: string): Promise<Buffer> {
  // The one shown: the studio's preview draws in place of the player's own.
  const canvas = page.locator('canvas.game-canvas:visible');
  await saveShot(canvas, `${name}-frame`);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('The playback canvas is not visible.');
  const scale = box.width / 1920;
  return saveShot(page, name, {
    clip: {
      x: box.x + BOARD.x * scale,
      y: box.y + BOARD.y * scale,
      width: BOARD.width * scale,
      height: BOARD.height * scale,
    },
  });
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await fakeOnlineAnswers(launched, { avatars: true });
  const pictures = Object.fromEntries(
    ADDRESSES.map((address, index) => [
      address,
      solidPng(64, 64, index < COLOURS.length ? COLOURS[index]! : PLAYER_COLOUR),
    ]),
  );
  imageRequests = await fakeImageHost(launched, pictures);
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('the players’ profile pictures', () => {
  let preview: PlaybackSnapshot;

  it('are drawn on the leaderboard, each downloaded once', async () => {
    const picked = path.join(launched.tempDir, 'picked');
    await mkdir(picked, { recursive: true });
    const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
    const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
    await writeFile(
      set,
      makeZip([
        {
          name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
          data: OSU_TEXT,
        },
        { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ]),
    );
    await writeFile(replay, syntheticReplayFile(OSU_TEXT));
    await answerImportDialog(launched.app, [set, replay]);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector('#detail [data-replay]');

    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    preview = await waitForPlayback(page, (state) => (state.avatars?.length ?? 0) > 0);
    // Every player of the leaderboard and the player, by their id.
    expect(preview.avatars!.map((avatar) => avatar.userId).sort((a, b) => a - b)).toEqual(
      [...RIVAL_IDS, PLAYER_ID].sort((a, b) => a - b),
    );
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing);
    // The Showcase preset's leaderboard draws the pictures.
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.click('[data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:showcase"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    const { range } = await waitForPlayback(page, (state) => !state.playing);
    // Before the play has judged anything: by pp it ranks below the six rivals, so every row is in
    // view and none is passing another (a row that is under the play's for a moment has no picture).
    await clickTimeline(page, 400, range);
    const counts = await colourCounts(await boardShot('avatars-leaderboard'), COLOURS);
    // Each rival's picture shows (the board shows them all: six rows and the player's).
    for (const [index, count] of counts.entries()) {
      expect(count, `rival ${index + 1}`).toBeGreaterThan(100);
    }
    expect([...(await imageRequests())].sort()).toEqual([...ADDRESSES].sort());
  });

  let first: ExportQueueItem;

  it('are what an export queued from the player carries and draws', async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('[data-select="export-fps"] .select__btn');
    await page.click('[data-select="export-fps"] [role="option"][data-value="30"]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queue = await invoke(page, 'export.queue', {});
    const queued = queue.items.at(-1)!;
    const byId = (list: readonly { userId: number }[]) =>
      [...list].sort((a, b) => a.userId - b.userId);
    expect(byId(queued.job.online!.avatars)).toEqual(byId(preview.avatars!));
    expect(queued.job.online!.leaderboard).toHaveLength(LEADERBOARD.length);
    const asked = (await onlineAsks()).length;
    first = await exportEnd(page, queued.id);
    expect(first.error).toBeNull();
    expect(first.warnings).toEqual([]);
    // The export asked the website nothing: its job keeps what the preview was told.
    expect((await onlineAsks()).slice(asked)).toEqual([]);
    // A whole export: longer than the default on a busy machine.
  }, 300_000);

  it('give the same pixels on a second export, and others without them', async () => {
    const drawn = await drawnFrameHashes(page, first);
    expect(drawn.length).toBe(first.progress?.frames);
    const again = structuredClone(first.job);
    again.output.fileNameTemplate = 'avatars-again';
    const second = await runExport(page, again);
    expect(second.error).toBeNull();
    expect(await drawnFrameHashes(page, second)).toEqual(drawn);
    const without = structuredClone(first.job);
    without.output.fileNameTemplate = 'avatars-none';
    without.online!.avatars = [];
    const plain = await runExport(page, without);
    expect(plain.error).toBeNull();
    const plainDrawn = await drawnFrameHashes(page, plain);
    expect(plainDrawn.filter((hash, index) => hash !== drawn[index]).length).toBeGreaterThan(0);
    // A picture no longer kept: its player's initial, and a warning; the video is made.
    const lost = structuredClone(first.job);
    lost.output.fileNameTemplate = 'avatars-lost';
    lost.online!.avatars[0]!.sha256 = 'f'.repeat(64);
    const partial = await runExport(page, lost);
    expect(partial.error).toBeNull();
    expect(partial.warnings).toEqual([
      'A profile picture was no longer kept (the osu! API cache was cleared): drawn with the players’ initials.',
    ]);
    // The exports downloaded nothing: the job's pictures were kept.
    expect(await imageRequests()).toHaveLength(ADDRESSES.length);
    // The one console error is the lost picture's, not found where it was kept; it is taken
    // here so that the run's check for console errors sees any other.
    expect(render.errors).toEqual([
      'Failed to load resource: the server responded with a status of 404 (Not Found)',
    ]);
    render.errors.length = 0;
    // Two whole exports.
  }, 600_000);

  it('are carried and drawn by an export of a leaderboard in another style', async () => {
    // The Arc layout preset's leaderboard is not the Showcase's style, but draws the pictures too.
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.click('[data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:arc"]');
    await page.waitForSelector('[data-layout-preset="builtin:arc"][aria-pressed="true"]');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    const board = queued.job.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.type === 'leaderboard');
    expect(board).toMatchObject({ styleId: 'builtin:leaderboard.arc' });
    const byId = (list: readonly { userId: number }[]) =>
      [...list].sort((a, b) => a.userId - b.userId);
    expect(byId(queued.job.online!.avatars)).toEqual(byId(preview.avatars!));
    const done = await exportEnd(page, queued.id);
    expect(done.error).toBeNull();
    expect(done.warnings).toEqual([]);
    // Without its pictures the same job draws other pixels: the pictures are in the video.
    const drawn = await drawnFrameHashes(page, done);
    const without = structuredClone(done.job);
    without.output.fileNameTemplate = 'avatars-arc-none';
    without.online!.avatars = [];
    const plain = await runExport(page, without);
    expect(plain.error).toBeNull();
    const plainDrawn = await drawnFrameHashes(page, plain);
    expect(plainDrawn.filter((hash, index) => hash !== drawn[index]).length).toBeGreaterThan(0);
    expect(await imageRequests()).toHaveLength(ADDRESSES.length);
    // Two whole exports.
  }, 600_000);
});

describe('the run', () => {
  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
