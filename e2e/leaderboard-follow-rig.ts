// The checks the end-to-end tests of the leaderboards that follow the play share (see
// `leaderboard-follow-sets.e2e.ts` and `leaderboard-follow-rows.e2e.ts`), with the osu! API
// answered by made-up data (see fake-online.ts): a hundred players whom the play of Auto passes,
// ranked by pp, so that its place is unknown at first, becomes known as it climbs past the last of
// them, and ends near the top. The first style of a file gets every check: the preview draws the
// list at its place in the middle of a swap too and the same at a time however it was reached, and
// the options (the list, the player's position, the scroll time) change what is drawn. Every style
// has its pictures looked at (the rows' pictures after a seek) and an export that draws what the
// preview does, frame by frame, over a swap that starts the export in its middle or near the top.
// The rules of the window (rows, scrolling, dimming) are proven for every style by unit tests
// (`builtin-leaderboard-follow.test.ts`, `set-leaderboard-follow.test.ts`); what only the app
// proves, drawing in the real renderer, is looked at here for each style. The pictures of the
// window go to `test-results/e2e` (and `ORD_E2E_SHOTS_DIR`).
//
// The studio is opened once per test file. Each case changes the style, the options and the marks
// of the open studio, with the edits the user's own controls make (and the playhead's keys), as
// opening it again for every case would take most of the file's time.
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';
import { createHash } from 'node:crypto';
import { BUILTIN_STYLES, defaultOptions, type OptionValue } from '@ord/core';
import { elementClipsOf, lookKey } from '@ord/core/edit';
import type { EditTimeline, ElementClip, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makePng, solidPng } from '../test-support/images.ts';
import type { Rgba } from '../test-support/images.ts';
import { PLAYER_ID, avatarAddress, fakeImageHost, fakeOnlineAnswers } from './fake-online.ts';
import type { LaunchedApp } from './launch.ts';
import {
  FRAME_MS,
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewHash,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import type { SavedProjectData } from './saved.ts';
import { saveShotOf } from './shots.ts';
import { untilValue } from './timing.ts';

/** The In and Out marks of a project (null for none). */
type Marks = { in: number | null; out: number | null };

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

/** The styles that follow the play, by the name of their id (`builtin:leaderboard.<name>`). */
const STYLES = [...LOOK_IDS, 'classic', 'avatar', 'compact', 'card'] as const;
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
  riso: { x: 0, y: 374, width: 304, height: 400 },
  visor: { x: 0, y: 374, width: 304, height: 400 },
  facet: { x: 0, y: 374, width: 304, height: 400 },
  classic: { x: 16, y: 304, width: 280, height: 216 },
  compact: { x: 16, y: 304, width: 300, height: 230 },
  avatar: { x: 16, y: 304, width: 340, height: 440 },
  card: { x: 16, y: 304, width: 420, height: 420 },
};

/** The box of the leaderboard being looked at (set by `showBoard`). */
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
    // In its box, not moved from it (the studio's edits may have moved the clip).
    clip.transform.position.value = [0, 0];
  }
}

/** Waits for the preview to show the exact frame it is at. */
const waitForExact = (): Promise<unknown> =>
  waitForPreview(page, (now) => now.ready && now.exact, 120_000);

/**
 * Opens the studio again, from the project saved, with the leaderboard of `style` as `options`
 * say (the project is patched before it is opened).
 */
async function reopenWith(style: StyleName, options: Record<string, unknown>): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => setBoard(project, style, options),
  );
  await waitForExact();
}

/** The project as the open studio has it now (not as its file has it). */
async function liveProject(): Promise<{ timeline: EditTimeline; inOut: Marks }> {
  const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
  return live!.project as { timeline: EditTimeline; inOut: Marks };
}

/** The leaderboard clip of the project as the open studio has it now. */
async function liveBoard(): Promise<ElementClip> {
  const { timeline } = await liveProject();
  const boards = (elementClipsOf(timeline) as ElementClip[]).filter(
    (clip) => clip.type === 'leaderboard' && !clip.disabled,
  );
  expect(boards, 'the enabled leaderboards of the project').toHaveLength(1);
  return boards[0]!;
}

/** Applies `edit` to the open studio, as the user's controls do; fails when it is refused. */
async function applyEdit(edit: TimelineEdit): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied), edit);
  if (refused !== null) throw new Error(`The edit ${edit.op} was refused: ${refused}`);
}

/**
 * Waits until the preview has taken up the edits just made. It follows the project from the next
 * animation frame, and then builds its picture from the whole project as it is then, so after two
 * frames an exact picture is one of the edited project. That the preview has the look of `board`
 * (its style and options) is waited for in what it says: the boxes it draws are named by the look
 * of their element (`lookKey`).
 */
async function afterEdit(board: ElementClip): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await untilValue(
    async () => Object.keys(await page.evaluate(() => window.__ordTestPreview!.rects())),
    (keys) => keys.includes(lookKey(board)),
  );
  await waitForExact();
}

/** The In and Out marks the open studio has (null for none). */
const marksOf = async (): Promise<Marks> => (await liveProject()).inOut;

/**
 * Puts the play's In and Out marks at `from` and `from + span` with the playhead and the keys of
 * the marks, or clears them. The old marks go first: an In after the Out of the old range is refused.
 */
async function markRange(range: { from: number; span: number } | undefined): Promise<void> {
  const old = await marksOf();
  if (old.in !== null || old.out !== null) {
    await page.click('[data-studio="io-clear"]');
    await untilValue(marksOf, (now) => now.in === null && now.out === null);
  }
  if (range === undefined) return;
  for (const [key, ms] of [
    ['KeyI', range.from],
    ['KeyO', range.from + range.span],
  ] as const) {
    await page.evaluate(
      (frame) => window.__ordTestPreview!.seekFrame(frame),
      Math.round(ms / FRAME_MS),
    );
    await page.keyboard.press(key);
  }
  // On the frame grid, as the playhead is: within a thousandth of a millisecond of what was asked.
  await untilValue(
    marksOf,
    (now) =>
      Math.abs((now.in ?? NaN) - range.from) < 1e-3 &&
      Math.abs((now.out ?? NaN) - (range.from + range.span)) < 1e-3,
  );
}

/** Where each style puts its leaderboard when the clip has no box of its own (reference pixels), as the preview draws it. */
const ownPlace = new Map<StyleName, { x: number; y: number; width: number; height: number }>();

/**
 * Reads where each style puts its leaderboard with its default options and no transform, once,
 * in the same state for every style (what a case does is no part of it). The boards of all styles
 * are as wide and high as the crop of the tests (`BOXES`); where they start in the frame differs.
 */
async function measureOwnPlaces(styles: readonly StyleName[]): Promise<void> {
  await previewHash(page, await moment(MOMENTS.rest));
  for (const style of styles) {
    const styleId = `builtin:leaderboard.${style}`;
    const board = await liveBoard();
    await applyEdit(
      board.styleId === styleId
        ? { op: 'setLook', clips: [board.id], resetOptions: true }
        : { op: 'setLook', clips: [board.id], styleId },
    );
    await applyEdit({ op: 'resetTransform', clips: [board.id] });
    await afterEdit(await liveBoard());
    // The boxes are named by the look of the element, which starts with its type.
    const boxes = Object.entries(await page.evaluate(() => window.__ordTestPreview!.rects()));
    const boards = boxes.filter(([key]) => key.startsWith('["leaderboard",'));
    expect(boards, `the boxes of the ${style} leaderboards`).toHaveLength(1);
    const own = boards[0]![1];
    expect({ width: own.width, height: own.height }, `the size of the ${style} board`).toEqual({
      width: BOXES[style].width,
      height: BOXES[style].height,
    });
    // Inside the frame, so that moving it to the crop is a move of a drawn board.
    expect(own.x, `the left of the ${style} board`).toBeGreaterThanOrEqual(0);
    expect(own.y, `the top of the ${style} board`).toBeGreaterThanOrEqual(0);
    expect(own.x + own.width, `the right of the ${style} board`).toBeLessThanOrEqual(1920);
    expect(own.y + own.height, `the bottom of the ${style} board`).toBeLessThanOrEqual(1080);
    ownPlace.set(style, own);
  }
}

/** Whether `style` puts its board where the crop of the tests is (else the board is moved there). */
const isPlacedAtBox = (style: StyleName): boolean => {
  const own = ownPlace.get(style)!;
  return own.x === BOXES[style].x && own.y === BOXES[style].y;
};

/**
 * Puts the leaderboard clip in the box looked at (`BOXES`), as a project patched before it is
 * opened has it (`setBoard`): the clip's transform is put back to the style's own box, and the clip
 * is moved from there to the box by the Inspector's Position, as a user moves a box.
 */
async function placeBoard(style: StyleName, id: string): Promise<void> {
  await applyEdit({ op: 'resetTransform', clips: [id] });
  const own = ownPlace.get(style)!;
  const offset: [number, number] = [BOXES[style].x - own.x, BOXES[style].y - own.y];
  if (offset[0] !== 0 || offset[1] !== 0) {
    await applyEdit({ op: 'setProperty', clip: id, property: 'position', at: null, value: offset });
  }
}

/**
 * Shows the leaderboard of `style` as `options` say over the defaults, in the studio that is
 * open: the style and options are changed with the edits of the Inspector, and the marks In at
 * `from` and Out after `span` are set with the playhead and its keys (cleared without `from`).
 * The result is the one a project patched before it is opened has (`setBoard`), which is checked:
 * the clip has the style and exactly these options, and it is drawn in the box looked at.
 */
async function showBoard(
  style: StyleName,
  options: Record<string, unknown>,
  from?: number,
  span = 0,
): Promise<void> {
  const styleId = `builtin:leaderboard.${style}`;
  const board = await liveBoard();
  BOX = BOXES[style];
  // The pictures are found by their colours, so the other rows are not dimmed (as `setBoard` has it):
  // changing the look brings back the style's own dimming, which is put to none after it.
  const asked: Record<string, unknown> = {
    ...(BUILTIN_STYLES.get(styleId)!.options.some((spec) => spec.key === 'otherRows')
      ? { otherRows: 100 }
      : {}),
    ...options,
  };
  // A new style brings its defaults; the same style is put back to them. The order the list is
  // ranked by (pp) is data, which both keep.
  await applyEdit(
    board.styleId === styleId
      ? { op: 'setLook', clips: [board.id], resetOptions: true }
      : { op: 'setLook', clips: [board.id], styleId },
  );
  for (const [key, value] of Object.entries(asked)) {
    await applyEdit({
      op: 'setLook',
      clips: [board.id],
      option: { key, value: value as OptionValue },
    });
  }
  await placeBoard(style, board.id);
  await markRange(from === undefined ? undefined : { from, span });
  const shown = await liveBoard();
  expect(shown.styleId).toBe(styleId);
  expect(shown.options).toEqual({
    ...defaultOptions(BUILTIN_STYLES.get(styleId)!.options),
    order: 'pp',
    ...asked,
  });
  expect(shown.transform.rect, 'the clip has no box of its own').toBeNull();
  await afterEdit(shown);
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
  const png = () =>
    makePng(BOX.width, BOX.height, (x, y) => {
      const at = (y * BOX.width + x) * 4;
      return [box[at]!, box[at + 1]!, box[at + 2]!, box[at + 3]!];
    });
  await saveShotOf(png, name);
}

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

/**
 * Registers the checks of the leaderboards of `styles` in the test file that calls it: one studio
 * is opened for the file, and each style is checked in it, in the preview and in an export.
 * `reopened` adds the checks of a studio opened again from the project saved, which need styles
 * the studio moves to the crop of the tests (a style that is placed there already has nothing to move).
 */
export function followingSuites(styles: readonly StyleName[], reopened: boolean): void {
  /** The style that has every check; the others have the pictures of their rows and the export. */
  const [first] = styles;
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
    await waitForExact();
    await measureOwnPlaces(styles);
  }, 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  describe.each(styles)('the %s leaderboard following the play', (style) => {
    const thorough = style === first;
    it.runIf(thorough)(
      'draws the list below the last known score with a break and no rank, then at its place',
      async () => {
        await showBoard(style, {});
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
      },
      900_000,
    );

    it.runIf(!thorough)(
      'draws the list below the last known score, at rest, in the middle of a swap and at the top',
      async () => {
        await showBoard(style, {});
        const digests: string[] = [];
        for (const after of [MOMENTS.unknown, MOMENTS.rest, MOMENTS.resume[2]!, MOMENTS.top[0]!]) {
          const pixels = await previewPixels(page, await moment(after));
          await writePicture(`${style}-${after}`, pixels);
          digests.push(digestOf(pixels));
        }
        expect(new Set(digests).size, 'the four moments look alike').toBe(digests.length);
        expect(render.errors).toEqual([]);
      },
      900_000,
    );

    it('draws the pictures of the rows in a scrolled list after a seek, when the style has them', async () => {
      const styleId = `builtin:leaderboard.${style}`;
      const pictures = BUILTIN_STYLES.get(styleId)!.options.some(
        (spec) => spec.key === 'avatar' || spec.key === 'avatars',
      );
      // The project is opened and the playhead taken straight to a scrolled list, paused.
      await showBoard(style, {});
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

    it.runIf(thorough)(
      'draws the first rows as before when the list is asked to stay at the top',
      async () => {
        await showBoard(style, { listMode: 'top' });
        const at = await moment(MOMENTS.rest);
        const pixels = await previewPixels(page, at);
        await writePicture(`${style}-top-mode-${MOMENTS.rest}`, pixels);
        const following = digestOf(pixels);
        await showBoard(style, {});
        expect(digestOf(await previewPixels(page, at))).not.toBe(following);
      },
      900_000,
    );

    it.runIf(thorough)(
      'moves the play’s row with the option of its position, and scrolls slower with a longer time',
      async () => {
        const at = await moment(MOMENTS.rest);
        const digests: string[] = [];
        for (const options of [{ anchor: 'bottom' }, { anchor: 'second' }, { anchor: 'middle' }]) {
          await showBoard(style, options);
          const pixels = await previewPixels(page, at);
          await writePicture(`${style}-${String(options.anchor)}-${MOMENTS.rest}`, pixels);
          digests.push(digestOf(pixels));
        }
        expect(new Set(digests).size).toBe(3);
        // In the middle of a swap a longer scroll time has gone less far.
        const swap = await moment(MOMENTS.resume[2]!);
        await showBoard(style, { scrollTime: 300 });
        const quick = digestOf(await previewPixels(page, swap));
        await showBoard(style, { scrollTime: 1000 });
        expect(digestOf(await previewPixels(page, swap))).not.toBe(quick);
      },
      900_000,
    );
  });

  if (reopened) {
    describe('the leaderboard in a studio opened again', () => {
      /** At rest, and in the middle of a swap (where the scroll time shows). */
      const moments = [MOMENTS.rest, MOMENTS.resume[2]!];
      const options = { anchor: 'second', scrollTime: 300 };
      const drawn = async (): Promise<string[]> => {
        const digests: string[] = [];
        for (const after of moments) {
          digests.push(digestOf(await previewPixels(page, await moment(after))));
        }
        return digests;
      };

      it('draws what the edits of the open studio drew, from the project saved with them', async () => {
        const style = 'avatar';
        await showBoard(style, options);
        const edited = await drawn();
        expect(new Set(edited).size, 'the two moments look alike').toBe(moments.length);
        // What the studio saved of the edits (the project is read after the page has written it).
        const saved = elementClipsOf((await savedProject(page)).project.timeline).find(
          (clip) => clip.type === 'leaderboard' && !clip.disabled,
        )!;
        expect(saved.styleId).toBe(`builtin:leaderboard.${style}`);
        expect(saved.options).toMatchObject(options);
        // The play opened again from that project, unpatched.
        await openStudioWith(
          page,
          false,
          () => undefined,
          () => undefined,
        );
        await waitForExact();
        expect(await drawn(), 'opened again from the saved project').toEqual(edited);
        expect(render.errors).toEqual([]);
      }, 900_000);

      // The cases draw the board in a box of the frame by moving the clip from the style's own place;
      // a project patched before it is opened gives the clip that box as its own. Both draw the same.
      it('draws what a project patched with a box of its own draws, in a style whose board is moved to the box', async () => {
        const moved = styles.filter((style) => !isPlacedAtBox(style));
        expect(moved.length, 'the styles that need moving').toBeGreaterThan(0);
        // One of them: the two ways to the same box do not depend on the style.
        for (const style of moved.slice(0, 1)) {
          await showBoard(style, options);
          const edited = await drawn();
          expect(new Set(edited).size, `${style}: the two moments look alike`).toBe(moments.length);
          await reopenWith(style, options);
          expect(await drawn(), `${style}: opened again from a patched project`).toEqual(edited);
        }
        expect(render.errors).toEqual([]);
      }, 900_000);
    });
  }

  describeWithFfmpeg('an export of a leaderboard that follows the play', () => {
    /** An export of 36 frames, from which five frames 130 ms apart are compared. */
    const EXPORT_SPAN = 600;
    /** Frames 130 ms apart from the start: they fall on several phases of the swap that passes the board in them. */
    const compared = Array.from({ length: 5 }, (_, k) => ({
      name: `${k * 130} ms`,
      at: k * 130,
    }));

    /**
     * Where each style's export starts and the options it is drawn with: in the middle of a swap
     * (the play passes places at the first objects after the break), or in the last swaps, where
     * the place is near the top. Each moment has styles with and without pictures.
     */
    const EXPORTS: Record<StyleName, { from: number; options: Record<string, unknown> }> = {
      arc: { from: MOMENTS.resume[2]!, options: { scrollTime: 600 } },
      hairline: { from: MOMENTS.resume[2]!, options: { scrollTime: 600 } },
      classic: { from: MOMENTS.resume[2]!, options: { scrollTime: 600 } },
      card: { from: MOMENTS.resume[2]!, options: { scrollTime: 600 } },
      block: { from: MOMENTS.top[0]!, options: { anchor: 'middle' } },
      arcade: { from: MOMENTS.top[0]!, options: { anchor: 'middle' } },
      riso: { from: MOMENTS.top[0]!, options: { anchor: 'middle' } },
      visor: { from: MOMENTS.top[0]!, options: { anchor: 'middle' } },
      facet: { from: MOMENTS.top[0]!, options: { anchor: 'middle' } },
      avatar: { from: MOMENTS.top[0]!, options: { anchor: 'middle' } },
      compact: { from: MOMENTS.top[0]!, options: { anchor: 'middle' } },
    };

    it.each(styles)(
      'draws what the preview draws, frame by frame, over a swap: %s',
      async (style) => {
        const from = await moment(EXPORTS[style].from);
        const span = EXPORT_SPAN;
        await showBoard(style, EXPORTS[style].options, from, span);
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
        // The frames compared have the board moving: they are not all one picture.
        const looks = new Set<string>();
        for (const scenario of compared) {
          looks.add(digestOf(await previewPixels(page, from + scenario.at)));
        }
        expect(looks.size, 'the different pictures of the board in the frames compared').toBe(
          compared.length,
        );
        const { unequal, identical } = await comparePreviewWithExport(page, from, {
          span,
          scenarios: compared,
        });
        expect(unequal).toEqual([]);
        expect(identical).toBe(compared.length);
        expect(render.errors).toEqual([]);
      },
      900_000,
    );
  });
}
