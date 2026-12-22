// End-to-end check of the players' profile pictures: with the osu! API answered by made-up data
// in the main process (see fake-online.ts) whose players all have a picture, and the website's
// image host stood in for by made-up pictures (one colour each), the Showcase preset's leaderboard
// draws every player's picture, downloaded once; an export queued from the player carries the
// pictures the preview drew, draws them (the same pixels on a second export of the job, other
// pixels without them), and downloads nothing more. The exports write only the parts of the video
// where a picture is drawn: the gameplay and each card that shows the player's. Screenshots of the leaderboard are kept in
// `test-results/e2e`. Every name and picture is made up.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_LAYOUT_PRESETS, savedElementClips } from '@ord/core';
import type { ExportJob, SceneKind } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import type { Rgba } from '../test-support/images.ts';
import {
  drawnFrameHashes,
  hashDrawnFrames,
  exportEnd,
  queuedJob,
  runExport,
  watchRenderWindow,
} from './export-run.ts';
import type { ExportedItem } from './export-run.ts';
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
import { saveShot, saveShotOf } from './shots.ts';
import { frameRange } from './studio-elements.ts';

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

/** A part of the video, video ms. */
type Range = { start: number; end: number };

/** How long each part of the video the exports write is, ms. */
const SPAN_MS = 1500;
/** How far into a card its part starts: past the fade in from black. */
const CARD_FROM_MS = 1000;

/**
 * Where the pictures are drawn, as the parts of the video of `job` that the exports write instead
 * of the whole of it: the gameplay (the leaderboard's rows and the player's picture on the map
 * bar), and each of the two cards of the player (the player card and the results).
 */
function placesOf(
  job: ExportJob,
): Record<'play' | Extract<SceneKind, 'playerCard' | 'results'>, Range> {
  const fps = job.video.fps;
  const playfield = job.timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'playfield');
  if (playfield === undefined) throw new Error('The time line has no gameplay');
  const card = (scene: SceneKind): Range => {
    const clip = cardClipsOf(job.timeline).find((entry) => entry.scene === scene);
    if (clip === undefined) throw new Error(`The time line has no ${scene} card`);
    expect(clip.duration).toBeGreaterThan(CARD_FROM_MS + SPAN_MS);
    return frameRange(clip.start + CARD_FROM_MS, clip.start + CARD_FROM_MS + SPAN_MS, fps);
  };
  return {
    play: frameRange(playfield.start, playfield.start + SPAN_MS, fps),
    playerCard: card('playerCard'),
    results: card('results'),
  };
}

/** Cancels the queued job `id` and waits until the queue has let go of it. */
async function cancelled(id: string): Promise<void> {
  await invoke(page, 'export.cancel', { id });
  const item = await exportEnd(page, id);
  expect(item.state).toBe('cancelled');
}

/** `job` as it was made, writing only `range`, under the name `name`. */
function writing(job: ExportJob, name: string, range: Range): ExportJob {
  const copy = structuredClone(job);
  copy.output = { ...copy.output, fileNameTemplate: name, range };
  return copy;
}

/** The pixels drawn for `job` and for the same job without a picture, over `range`: they differ. */
async function expectPicturesDrawn(job: ExportJob, name: string, range: Range): Promise<void> {
  const withPictures = await runExport(page, writing(job, name, range));
  expect(withPictures.error).toBeNull();
  expect(withPictures.warnings).toEqual([]);
  const without = writing(job, `${name}-none`, range);
  without.online!.avatars = [];
  const plain = await runExport(page, without);
  expect(plain.error).toBeNull();
  const drawn = await drawnFrameHashes(page, withPictures);
  const plainDrawn = await drawnFrameHashes(page, plain);
  expect(plainDrawn).toHaveLength(drawn.length);
  expect(plainDrawn.filter((hash, index) => hash !== drawn[index]).length).toBeGreaterThan(0);
}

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

/** The picture of the leaderboard's box on the playback's canvas, saved as `name`. */
async function boardShot(name: string): Promise<Buffer> {
  // The one shown: the studio's preview draws in place of the player's own.
  const canvas = page.locator('canvas.game-canvas:visible');
  await saveShot(canvas, `${name}-frame`);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('The playback canvas is not visible.');
  const scale = box.width / 1920;
  const png = await page.screenshot({
    clip: {
      x: box.x + BOARD.x * scale,
      y: box.y + BOARD.y * scale,
      width: BOARD.width * scale,
      height: BOARD.height * scale,
    },
  });
  await saveShotOf(() => png, name);
  return png;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await hashDrawnFrames(page);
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

  let first: ExportedItem;
  /** The parts of the video the exports write (see `placesOf`). */
  let places: ReturnType<typeof placesOf>;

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
    expect(byId(queuedJob(queued).online!.avatars)).toEqual(byId(preview.avatars!));
    expect(queuedJob(queued).online!.boards[0]!.scores).toHaveLength(LEADERBOARD.length);
    // The job is what the dialog queued; its video is not needed whole: the part where the
    // leaderboard is on show is written instead (the cards' parts are checked in the next test).
    await cancelled(queued.id);
    places = placesOf(queuedJob(queued));
    const asked = (await onlineAsks()).length;
    first = await runExport(page, writing(queuedJob(queued), 'avatars-first', places.play));
    expect(first.error).toBeNull();
    expect(first.warnings).toEqual([]);
    // The export asked the website nothing: its job keeps what the preview was told.
    expect((await onlineAsks()).slice(asked)).toEqual([]);
  });

  it('give the same pixels on a second export, and others without them', async () => {
    const drawn = await drawnFrameHashes(page, first);
    expect(drawn.length).toBe(first.progress?.frames);
    const second = await runExport(page, writing(first.job, 'avatars-again', places.play));
    expect(second.error).toBeNull();
    expect(await drawnFrameHashes(page, second)).toEqual(drawn);
    const without = writing(first.job, 'avatars-none', places.play);
    without.online!.avatars = [];
    const plain = await runExport(page, without);
    expect(plain.error).toBeNull();
    const plainDrawn = await drawnFrameHashes(page, plain);
    expect(plainDrawn.filter((hash, index) => hash !== drawn[index]).length).toBeGreaterThan(0);
    // The player's picture on each of the cards (the leaderboard is not in them).
    await expectPicturesDrawn(first.job, 'avatars-player-card', places.playerCard);
    await expectPicturesDrawn(first.job, 'avatars-results', places.results);
    // A picture no longer kept: its player's initial, and a warning; the video is made.
    const lost = writing(first.job, 'avatars-lost', places.play);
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
  });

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
    const board = queuedJob(queued)
      .timeline.video.flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.type === 'leaderboard');
    expect(board).toMatchObject({ styleId: 'builtin:leaderboard.arc' });
    const byId = (list: readonly { userId: number }[]) =>
      [...list].sort((a, b) => a.userId - b.userId);
    expect(byId(queuedJob(queued).online!.avatars)).toEqual(byId(preview.avatars!));
    await cancelled(queued.id);
    // Without its pictures the same job draws other pixels: the pictures are in the video.
    await expectPicturesDrawn(queuedJob(queued), 'avatars-arc', placesOf(queuedJob(queued)).play);
    expect(await imageRequests()).toHaveLength(ADDRESSES.length);
  });
});

describe('the run', () => {
  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
