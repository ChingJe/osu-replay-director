// End-to-end check of the leaderboards of the built-in styles that follow the play (the four sets,
// Arc, Block, Hairline and Arcade, and the studio's Classic, Avatar + grade, Compact rows and
// Showcase cards), with the osu! API answered by made-up data (see fake-online.ts): a hundred players
// whom the play of Auto passes, ranked by pp, so that its place is unknown at first, becomes known
// as it climbs past the last of them, and ends near the top. For each style, the preview draws the
// list at its place in the middle of a swap too and the same at a time however it was reached; an
// export draws what the preview does, frame by frame, including one that starts in the middle of a
// swap; and the options (the list, the player's position, the scroll time) change what is drawn.
// The pictures of the window go to `test-results/e2e` (and `ORD_E2E_SHOTS_DIR`).
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_STYLES, defaultOptions } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makePng, solidPng } from '../test-support/images.ts';
import type { Rgba } from '../test-support/images.ts';
import { PLAYER_ID, avatarAddress, fakeImageHost, fakeOnlineAnswers } from './fake-online.ts';
import { screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import type { SavedProjectData } from './saved.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

/** The styles that follow the play, by the name of their id (`builtin:leaderboard.<name>`). */
const STYLES = [
  'arc',
  'block',
  'hairline',
  'arcade',
  'classic',
  'avatar',
  'compact',
  'card',
] as const;
type StyleName = (typeof STYLES)[number];

/** A hundred made-up players, best first: from 1500 pp down by 10 pp a place (the play passes two a swing). */
const PLAYERS = Array.from(
  { length: 100 },
  (_, index) => [`Fake Rival ${String(index + 1).padStart(3, '0')}`, 1500 - index * 10] as const,
);

/** The colours of the rivals' pictures (by user id) and of the player's: far from any style's own. */
const RIVAL_COLOURS: readonly Rgba[] = [
  [255, 0, 255, 255],
  [0, 255, 0, 255],
  [255, 255, 0, 255],
  [0, 255, 255, 255],
  [255, 128, 0, 255],
  [128, 0, 255, 255],
];
const PLAYER_COLOUR: Rgba = [255, 0, 0, 255];
const rivalColour = (userId: number): Rgba => RIVAL_COLOURS[userId % RIVAL_COLOURS.length]!;

/** How many pixels of the board's box in `pixels` (a 1920x1080 frame) have each of `colours`, within a few levels. */
function colourCounts(pixels: Buffer, colours: readonly Rgba[]): number[] {
  const box = crop(pixels);
  return colours.map(([r, g, b]) => {
    let count = 0;
    for (let at = 0; at < box.length; at += 4) {
      if (
        Math.abs(box[at]! - r) <= 6 &&
        Math.abs(box[at + 1]! - g) <= 6 &&
        Math.abs(box[at + 2]! - b) <= 6
      ) {
        count++;
      }
    }
    return count;
  });
}

/** Where the leaderboard of each style is put in the frame, and how large (its own size, see the sets' `geometry.ts`). */
const BOXES: Record<StyleName, { x: number; y: number; width: number; height: number }> = {
  arc: { x: 0, y: 374, width: 304, height: 400 },
  block: { x: 0, y: 374, width: 304, height: 400 },
  hairline: { x: 0, y: 374, width: 304, height: 400 },
  arcade: { x: 0, y: 374, width: 304, height: 400 },
  classic: { x: 16, y: 304, width: 280, height: 216 },
  compact: { x: 16, y: 304, width: 300, height: 230 },
  avatar: { x: 16, y: 304, width: 340, height: 440 },
  card: { x: 16, y: 304, width: 420, height: 420 },
};

/** The box of the leaderboard being looked at (set by `openWith`). */
let BOX = BOXES.arc;

/** The leaderboard clips of `project` in the style of `style`, with these values of its options over the defaults. */
function setBoard(
  project: SavedProjectData,
  name: StyleName,
  options: Record<string, unknown>,
): void {
  const styleId = `builtin:leaderboard.${name}`;
  const style = BUILTIN_STYLES.get(styleId)!;
  BOX = BOXES[name];
  for (const clip of elementClipsOf(project.timeline) as ElementClip[]) {
    if (clip.type !== 'leaderboard') {
      // Only the leaderboard is looked at: the rest of the layout would be in its way.
      clip.disabled = true;
      continue;
    }
    clip.styleId = styleId;
    clip.disabled = false;
    // The pictures are found by their colours: the other rows are not dimmed, which would change them.
    clip.options = {
      ...defaultOptions(style.options),
      order: 'pp',
      ...(style.options.some((spec) => spec.key === 'otherRows') ? { otherRows: 100 } : {}),
      ...options,
    } as never;
    clip.transform.rect = { ...BOX };
  }
}

/** Opens the studio with the leaderboard of `style` as `options` say, the marks In at `from` and Out after `span`. */
async function openWith(
  style: StyleName,
  options: Record<string, unknown>,
  from?: number,
  span = 0,
): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      setBoard(project, style, options);
      if (from !== undefined) project.inOut = { in: from, out: from + span };
    },
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/** A moment of the play on the frame grid, `after` ms from the start of its clip. */
async function moment(after: number): Promise<number> {
  return onFrameGrid(playStart((await savedProject(page)).project.timeline) + after);
}

/** The pixels of the board's box in a 1920x1080 frame, as RGBA rows. */
function crop(pixels: Buffer): Buffer {
  const out = Buffer.alloc(BOX.width * BOX.height * 4);
  for (let y = 0; y < BOX.height; y++) {
    const start = ((BOX.y + y) * 1920 + BOX.x) * 4;
    pixels.copy(out, y * BOX.width * 4, start, start + BOX.width * 4);
  }
  return out;
}

const digestOf = (pixels: Buffer): string => createHash('sha1').update(crop(pixels)).digest('hex');

/** Writes the board's box of `pixels` as the picture `name` (to the folders the pictures of a run go to). */
async function writePicture(name: string, pixels: Buffer): Promise<void> {
  const box = crop(pixels);
  const png = makePng(BOX.width, BOX.height, (x, y) => {
    const at = (y * BOX.width + x) * 4;
    return [box[at]!, box[at + 1]!, box[at + 2]!, box[at + 3]!];
  });
  for (const folder of [screenshotDir, process.env.ORD_E2E_SHOTS_DIR]) {
    if (!folder) continue;
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, `${name}.png`), png);
  }
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap(async (app) => {
    // Every player has a profile picture, one colour each, so that the pictures can be told.
    await fakeOnlineAnswers(app, { players: PLAYERS, avatars: true });
  }));
  await fakeImageHost(
    launched,
    Object.fromEntries([
      ...PLAYERS.map((_, index) => [
        avatarAddress(index + 1),
        solidPng(64, 64, rivalColour(index + 1)),
      ]),
      [avatarAddress(PLAYER_ID), solidPng(64, 64, PLAYER_COLOUR)],
    ]),
  );
  // The play is opened once, to make its project.
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => setBoard(project, 'arc', {}),
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/**
 * The moments looked at, ms after the play starts. The play judges an object every 400 ms from
 * 1 s (not from 17 s to 24 s: a break) and passes a score's worth of pp (20) for each, so with
 * the players 10 pp apart it passes two places a swing: the place is not known until the pp is
 * above the last player's, at about 11.7 s; it is the first of the list at about 39 s. (The video
 * is about 1 s behind the map's own time: the preview starts with the play's lead-in.)
 */
const MOMENTS = {
  unknown: 4000,
  crossing: [11_700, 11_800, 11_900, 12_000, 12_100],
  rest: 21_000,
  resume: [25_200, 25_240, 25_280, 25_320, 25_360, 25_400, 25_440, 25_480, 25_520, 25_600],
  top: [36_300, 36_800, 37_300, 37_700, 38_100, 38_500, 39_000, 39_600],
};

describe.each(STYLES)('the %s leaderboard following the play', (style) => {
  it('draws the list below the last known score with a break and no rank, then at its place', async () => {
    await openWith(style, {});
    const frames = new Map<number, Buffer>();
    const all = [
      MOMENTS.unknown,
      ...MOMENTS.crossing,
      MOMENTS.rest,
      ...MOMENTS.resume,
      ...MOMENTS.top,
    ];
    for (const after of all) {
      const at = await moment(after);
      frames.set(after, await previewPixels(page, at));
    }
    for (const [after, pixels] of frames) await writePicture(`${style}-${after}`, pixels);
    // Every picture shows the board; the ones in the middle of a swap differ from those before and after.
    const digests = [...frames.values()].map(digestOf);
    // A few moments are at rest and look as the one before. A board of fewer rows shows the
    // play's value only as it is judged, every 400 ms, so moments 100 ms apart can be alike.
    const alike = ['classic', 'avatar', 'compact'].includes(style) ? 6 : 4;
    expect(new Set(digests).size).toBeGreaterThanOrEqual(all.length - alike);
    // The same picture at a time reached again from another direction.
    for (const after of [MOMENTS.rest, MOMENTS.resume[3]!, MOMENTS.unknown]) {
      const at = await moment(after);
      expect(digestOf(await previewPixels(page, at)), `${after} ms`).toBe(
        digestOf(frames.get(after)!),
      );
    }
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('draws the pictures of the rows in a scrolled list after a seek, when the style has them', async () => {
    const styleId = `builtin:leaderboard.${style}`;
    const pictures = BUILTIN_STYLES.get(styleId)!.options.some(
      (spec) => spec.key === 'avatar' || spec.key === 'avatars',
    );
    // The project is opened and the playhead taken straight to a scrolled list, paused.
    await openWith(style, {});
    const pixels = await previewPixels(page, await moment(MOMENTS.rest));
    await writePicture(`${style}-pictures-${MOMENTS.rest}`, pixels);
    const rivals = colourCounts(pixels, RIVAL_COLOURS);
    if (!pictures) {
      // A style without pictures draws none of them.
      expect(rivals.every((count) => count === 0)).toBe(true);
      return;
    }
    // The rows above the play's (Auto names no one: its row has an initial) have their pictures:
    // most of the six colours.
    expect(
      rivals.filter((count) => count > 100).length,
      'the rivals’ pictures',
    ).toBeGreaterThanOrEqual(4);
    // The same pictures when the playhead arrives again from elsewhere.
    await previewPixels(page, await moment(MOMENTS.unknown));
    const again = colourCounts(
      await previewPixels(page, await moment(MOMENTS.rest)),
      RIVAL_COLOURS,
    );
    expect(again).toEqual(rivals);
  }, 900_000);

  it('draws the first rows as before when the list is asked to stay at the top', async () => {
    await openWith(style, { listMode: 'top' });
    const at = await moment(MOMENTS.rest);
    const pixels = await previewPixels(page, at);
    await writePicture(`${style}-top-mode-${MOMENTS.rest}`, pixels);
    const following = digestOf(pixels);
    await openWith(style, {});
    expect(digestOf(await previewPixels(page, at))).not.toBe(following);
  }, 900_000);

  it('moves the play’s row with the option of its position, and scrolls slower with a longer time', async () => {
    const at = await moment(MOMENTS.rest);
    const digests: string[] = [];
    for (const options of [{ anchor: 'bottom' }, { anchor: 'second' }, { anchor: 'middle' }]) {
      await openWith(style, options);
      const pixels = await previewPixels(page, at);
      await writePicture(`${style}-${String(options.anchor)}-${MOMENTS.rest}`, pixels);
      digests.push(digestOf(pixels));
    }
    expect(new Set(digests).size).toBe(3);
    // In the middle of a swap a longer scroll time has gone less far.
    const swap = await moment(MOMENTS.resume[2]!);
    await openWith(style, { scrollTime: 300 });
    const quick = digestOf(await previewPixels(page, swap));
    await openWith(style, { scrollTime: 1000 });
    expect(digestOf(await previewPixels(page, swap))).not.toBe(quick);
  }, 900_000);
});

describeWithFfmpeg('an export of a leaderboard that follows the play', () => {
  /** The frames in the middle of the swaps: every 130 ms over `span`, which falls on every phase of one. */
  const scenarios = (span: number) =>
    Array.from({ length: Math.floor(span / 130) }, (_, k) => ({
      name: `${k * 130} ms`,
      at: k * 130,
    }));

  it.each(STYLES)(
    'draws what the preview draws, frame by frame, from a moment in the middle of a swap: %s',
    async (style) => {
      // The play passes places at the first objects after the break: start in the middle of one.
      const from = await moment(MOMENTS.resume[2]!);
      const span = 3900;
      await openWith(style, { scrollTime: 600 }, from, span);
      // A style with pictures draws them in the frame the export is compared with.
      const shown = BUILTIN_STYLES.get(`builtin:leaderboard.${style}`)!.options.some(
        (spec) => spec.key === 'avatar' || spec.key === 'avatars',
      );
      if (shown) {
        const seen = colourCounts(await previewPixels(page, from), RIVAL_COLOURS);
        expect(
          seen.filter((count) => count > 100).length,
          'pictures in the first frame',
        ).toBeGreaterThanOrEqual(4);
      }
      const { unequal, identical } = await comparePreviewWithExport(page, from, {
        span,
        scenarios: scenarios(span),
      });
      expect(unequal).toEqual([]);
      expect(identical).toBe(scenarios(span).length);
      expect(render.errors).toEqual([]);
    },
    900_000,
  );

  it.each(STYLES)(
    'draws the same in the last swaps, where the place is near the top: %s',
    async (style) => {
      const from = await moment(MOMENTS.top[0]!);
      const span = 3900;
      await openWith(style, { anchor: 'middle' }, from, span);
      const { unequal, identical } = await comparePreviewWithExport(page, from, {
        span,
        scenarios: scenarios(span),
      });
      expect(unequal).toEqual([]);
      expect(identical).toBe(scenarios(span).length);
    },
    900_000,
  );
});
