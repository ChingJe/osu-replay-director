// End-to-end check of the built-in leaderboards that follow the play: a project with a board in
// every style, all looked at in the same frames, in the preview and in exports. The rules of the
// window (rows, scrolling, dimming) are the unit tests' (`builtin-` and `set-leaderboard-follow.test.ts`).
import { createHash } from 'node:crypto';
import { BUILTIN_STYLES, defaultOptions, type OptionValue } from '@ord/core';
import { elementClipsOf, lookKey } from '@ord/core/edit';
import type { EditTimeline, ElementClip, TimelineEdit, VideoClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import type { Rgba } from '../test-support/images.ts';
import { PLAYER_ID, avatarAddress, fakeImageHost, fakeOnlineAnswers } from './fake-online.ts';
import type { LaunchedApp } from './launch.ts';
import {
  FRAME_MS,
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewHash,
  rgba,
  waitForPreview,
} from './preview-rig.ts';
import type { Bounds } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import type { SavedProjectData } from './saved.ts';
import { saveShotOf } from './shots.ts';
import { untilValue } from './timing.ts';

/** The In and Out marks of a project (null for none). */
type Marks = { in: number | null; out: number | null };

/** The styles that follow the play, by the name of their id (`builtin:leaderboard.<name>`). */
const STYLES = [...LOOK_IDS, 'classic', 'compact', 'avatar', 'card'] as const;
type StyleName = (typeof STYLES)[number];
type Options = Record<string, OptionValue>;
type Box = { x: number; y: number; width: number; height: number };

/** Where the board of each style is put in the frame, in its style's own size (see the sets' `geometry.ts`). */
const BOXES: Record<StyleName, Box> = {
  arc: { x: 0, y: 40, width: 304, height: 400 },
  block: { x: 320, y: 40, width: 304, height: 400 },
  hairline: { x: 640, y: 40, width: 304, height: 400 },
  arcade: { x: 960, y: 40, width: 304, height: 400 },
  riso: { x: 1280, y: 40, width: 304, height: 400 },
  visor: { x: 1600, y: 40, width: 304, height: 400 },
  facet: { x: 0, y: 560, width: 304, height: 400 },
  classic: { x: 330, y: 560, width: 280, height: 216 },
  compact: { x: 640, y: 560, width: 300, height: 230 },
  avatar: { x: 970, y: 560, width: 340, height: 440 },
  card: { x: 1340, y: 560, width: 420, height: 420 },
};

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
/** In the middle of a swap: the play passes places at the first objects after the break. */
const SWAP = MOMENTS.resume[2]!;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

const styleIdOf = (name: StyleName): string => `builtin:leaderboard.${name}`;
const optionKeysOf = (name: StyleName): string[] =>
  BUILTIN_STYLES.get(styleIdOf(name))!.options.map((spec) => spec.key);
const hasPictures = (name: StyleName): boolean =>
  optionKeysOf(name).some((key) => key === 'avatar' || key === 'avatars');

/** `make` of every style, by style. */
function byStyle<T>(make: (name: StyleName) => T): Record<StyleName, T> {
  return Object.fromEntries(STYLES.map((name) => [name, make(name)])) as Record<StyleName, T>;
}

/**
 * All options of the board of `name` with `options` over the defaults. The rivals' pictures are found
 * by their colours: the other rows are not dimmed, which would change them.
 */
function optionsOf(name: StyleName, options: Options): Options {
  return {
    ...defaultOptions(BUILTIN_STYLES.get(styleIdOf(name))!.options),
    order: 'pp',
    ...(optionKeysOf(name).includes('otherRows') ? { otherRows: 100 } : {}),
    ...options,
  };
}

const boardId = (name: StyleName): string => `board-${name}`;

/**
 * Leaves nothing in the picture of `project` but a leaderboard for each style, all still in the
 * first one, on tracks of their own. The play is transparent: seen through the boards, its movement
 * would pass for theirs.
 */
function onlyBoards({ timeline }: SavedProjectData): void {
  const isBoard = (clip: VideoClip): clip is ElementClip =>
    clip.kind === 'element' && clip.type === 'leaderboard';
  const track = timeline.video.find(({ clips }) => clips.some(isBoard))!;
  const board = track.clips.find(isBoard)!;
  for (const { clips } of timeline.video) {
    for (const clip of clips) {
      if (clip.kind === 'playfield') clip.transform.opacity.value = 0;
      else clip.disabled = true;
    }
  }
  for (const name of STYLES) {
    const clip: ElementClip = {
      ...structuredClone(board),
      id: boardId(name),
      disabled: false,
      styleId: styleIdOf(STYLES[0]),
      options: optionsOf(STYLES[0], {}) as never,
    };
    timeline.video.push({ ...track, id: `track-${name}`, name, group: null, clips: [clip] });
  }
}

const waitForExact = (): Promise<unknown> =>
  waitForPreview(page, (now) => now.ready && now.exact, 120_000);

/** The project as the open studio has it now (not as its file has it). */
async function liveProject(): Promise<{ timeline: EditTimeline; inOut: Marks }> {
  const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
  return live!.project as { timeline: EditTimeline; inOut: Marks };
}

/** The enabled leaderboards of `timeline`: one of each style, by style. */
function boardsOf(timeline: EditTimeline): Record<StyleName, ElementClip> {
  const boards = (elementClipsOf(timeline) as ElementClip[]).filter((clip) => !clip.disabled);
  expect(boards.map((clip) => clip.styleId).sort()).toEqual(STYLES.map(styleIdOf).sort());
  return byStyle((name) => boards.find((clip) => clip.styleId === styleIdOf(name))!);
}

/** Applies `edit` to the open studio, as the user's controls do; fails when it is refused. */
async function applyEdit(edit: TimelineEdit): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied), edit);
  if (refused !== null) throw new Error(`The edit ${edit.op} was refused: ${refused}`);
}

/** The boxes the preview draws, by the look of their element (`lookKey`). */
const drawnBoxes = (): Promise<Record<string, Box>> =>
  page.evaluate(() => window.__ordTestPreview!.rects());

/**
 * Waits until the preview has taken up the edits just made. It follows the project from the next
 * animation frame, and then builds its picture from the whole project as it is then, so after two
 * frames an exact picture is one of the edited project. That the preview has the looks of the
 * boards (their styles and options) is waited for in what it says.
 */
async function afterEdits(): Promise<Record<StyleName, ElementClip>> {
  const boards = boardsOf((await liveProject()).timeline);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await untilValue(
    async () => Object.keys(await drawnBoxes()),
    (keys) => Object.values(boards).every((board) => keys.includes(lookKey(board))),
  );
  await waitForExact();
  return boards;
}

/** Shows every board with `options` over its defaults, by the edits of the Inspector. */
async function showBoards(options: Options): Promise<void> {
  // The order the list is ranked by (pp) is data, which a reset keeps.
  await applyEdit({ op: 'setLook', clips: STYLES.map(boardId), resetOptions: true });
  const undimmed = STYLES.filter((name) => optionKeysOf(name).includes('otherRows'));
  await applyEdit({
    op: 'setLook',
    clips: undimmed.map(boardId),
    option: { key: 'otherRows', value: 100 },
  });
  for (const [key, value] of Object.entries(options)) {
    await applyEdit({ op: 'setLook', clips: STYLES.map(boardId), option: { key, value } });
  }
  const boards = await afterEdits();
  expect(byStyle((name) => boards[name].options)).toEqual(
    byStyle((name) => optionsOf(name, options)),
  );
}

/**
 * Gives the boards, all of the first style, the style each is named after, and moves them from the
 * places the styles have for them to `BOXES` by the Inspector's Position, as a user moves a box.
 */
async function arrangeBoards(): Promise<void> {
  for (const name of STYLES) {
    if (name !== STYLES[0]) {
      await applyEdit({ op: 'setLook', clips: [boardId(name)], styleId: styleIdOf(name) });
    }
  }
  await applyEdit({ op: 'resetTransform', clips: STYLES.map(boardId) });
  const boards = await afterEdits();
  const drawn = await drawnBoxes();
  for (const name of STYLES) {
    const own = drawn[lookKey(boards[name])]!;
    expect({ width: own.width, height: own.height }, `the size of the ${name} board`).toEqual({
      width: BOXES[name].width,
      height: BOXES[name].height,
    });
    // Inside the frame, so that the move is one of a drawn board.
    expect(own.x, `the left of the ${name} board`).toBeGreaterThanOrEqual(0);
    expect(own.y, `the top of the ${name} board`).toBeGreaterThanOrEqual(0);
    expect(own.x + own.width, `the right of the ${name} board`).toBeLessThanOrEqual(1920);
    expect(own.y + own.height, `the bottom of the ${name} board`).toBeLessThanOrEqual(1080);
    await applyEdit({
      op: 'setProperty',
      clip: boardId(name),
      property: 'position',
      at: null,
      value: [BOXES[name].x - own.x, BOXES[name].y - own.y],
    });
  }
  await afterEdits();
}

/** The In and Out marks the open studio has (null for none). */
const marksOf = async (): Promise<Marks> => (await liveProject()).inOut;

/**
 * Puts the play's In and Out marks at `from` and `from + span` with the playhead and the keys of
 * the marks. The old marks go first: an In after the Out of the old range is refused.
 */
async function markRange(from: number, span: number): Promise<void> {
  const old = await marksOf();
  if (old.in !== null || old.out !== null) {
    await page.click('[data-studio="io-clear"]');
    await untilValue(marksOf, (now) => now.in === null && now.out === null);
  }
  for (const [key, ms] of [
    ['KeyI', from],
    ['KeyO', from + span],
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
      Math.abs((now.in ?? NaN) - from) < 1e-3 && Math.abs((now.out ?? NaN) - (from + span)) < 1e-3,
  );
}

/** A moment of the play on the frame grid, `after` ms from the start of its clip. */
async function moment(after: number): Promise<number> {
  return onFrameGrid(playStart((await savedProject(page)).project.timeline) + after);
}

/** The pixels of `box` in a 1920x1080 frame, as RGBA rows. */
function crop(pixels: Buffer, box: Box): Buffer {
  const out = Buffer.alloc(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const start = ((box.y + y) * 1920 + box.x) * 4;
    pixels.copy(out, y * box.width * 4, start, start + box.width * 4);
  }
  return out;
}

/** How many pixels of `board` have each of the rivals' colours, within a few levels. */
function rivalPixels(board: Buffer): number[] {
  return RIVAL_COLOURS.map(([r, g, b]) => {
    let count = 0;
    for (let at = 0; at < board.length; at += 4) {
      if (
        Math.abs(board[at]! - r) <= 6 &&
        Math.abs(board[at + 1]! - g) <= 6 &&
        Math.abs(board[at + 2]! - b) <= 6
      ) {
        count++;
      }
    }
    return count;
  });
}

/** The board of each style in the preview's exact picture at video time `ms`; `shot` names the picture kept of it. */
async function boardsAt(ms: number, shot: string): Promise<Record<StyleName, Buffer>> {
  await previewHash(page, ms);
  const url = await page.evaluate(() => window.__ordTestPreview!.png());
  const png = Buffer.from(url!.split(',')[1]!, 'base64');
  await saveShotOf(() => png, `leaderboards-${shot}`);
  const pixels = rgba(png);
  return byStyle((name) => crop(pixels, BOXES[name]));
}

/** A digest of the board of each style `after` ms from the start of the play. */
async function digestsAfter(
  after: number,
  shot = String(after),
): Promise<Record<StyleName, string>> {
  const boards = await boardsAt(await moment(after), shot);
  return byStyle((name) => createHash('sha1').update(boards[name]).digest('hex'));
}

/** How many different pictures of the board of each style are among `looks`. */
const differentLooks = (looks: readonly Record<StyleName, string>[]): Record<StyleName, number> =>
  byStyle((name) => new Set(looks.map((digests) => digests[name])).size);

/** The styles whose board has fewer than four of the six colours of the rivals' pictures. */
const withoutPictures = (boards: Record<StyleName, Buffer>): StyleName[] =>
  STYLES.filter(
    (name) =>
      hasPictures(name) && rivalPixels(boards[name]).filter((count) => count > 100).length < 4,
  );

/** The styles whose board is in `bounds`. */
const boardsIn = (bounds: Bounds | null): StyleName[] =>
  STYLES.filter((name) => {
    const box = BOXES[name];
    return (
      bounds !== null &&
      bounds.left < box.x + box.width &&
      bounds.right >= box.x &&
      bounds.top < box.y + box.height &&
      bounds.bottom >= box.y
    );
  });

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
        solidPng(64, 64, RIVAL_COLOURS[(index + 1) % RIVAL_COLOURS.length]!),
      ]),
      [avatarAddress(PLAYER_ID), solidPng(64, 64, PLAYER_COLOUR)],
    ]),
  );
  await openStudioWith(page, true, () => undefined, onlyBoards);
  await waitForExact();
  await previewHash(page, await moment(MOMENTS.rest));
  await arrangeBoards();
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('the leaderboards of every style following the play', () => {
  it('draw the pictures of the rows in a scrolled list after a seek, in the styles that have them', async () => {
    await showBoards({});
    const rest = await moment(MOMENTS.rest);
    const boards = await boardsAt(rest, 'pictures');
    // The rows above the play's (Auto names no one: its row has an initial) have their pictures.
    expect(withoutPictures(boards)).toEqual([]);
    const plain = STYLES.filter((name) => !hasPictures(name));
    expect(plain.filter((name) => rivalPixels(boards[name]).some((count) => count > 0))).toEqual(
      [],
    );
  }, 300_000);

  it('draw the list below the last known score with a break and no rank, then at its place', async () => {
    await showBoards({});
    const all = [
      MOMENTS.unknown,
      ...MOMENTS.crossing,
      MOMENTS.rest,
      ...MOMENTS.resume,
      ...MOMENTS.top,
    ];
    const seen = new Map<number, Record<StyleName, string>>();
    for (const after of all) seen.set(after, await digestsAfter(after));
    // The ones in the middle of a swap differ from those before and after. A few moments are at rest
    // and look as the one before. A board of fewer rows shows the play's value only as it is judged,
    // every 400 ms, so moments 100 ms apart can be alike.
    const alike = (name: StyleName): number =>
      ['classic', 'compact', 'avatar', 'card'].includes(name) ? 6 : 4;
    const different = differentLooks([...seen.values()]);
    expect(
      STYLES.filter((name) => different[name] < all.length - alike(name)),
      JSON.stringify(different),
    ).toEqual([]);
    const apart = [MOMENTS.unknown, MOMENTS.rest, SWAP, MOMENTS.top[0]!];
    expect(differentLooks(apart.map((after) => seen.get(after)!))).toEqual(
      byStyle(() => apart.length),
    );
    // The same picture at a time reached again from another direction.
    for (const after of [MOMENTS.rest, MOMENTS.resume[3]!, MOMENTS.unknown]) {
      expect(await digestsAfter(after, `${after}-again`), `${after} ms`).toEqual(seen.get(after));
    }
    expect(render.errors).toEqual([]);
  }, 300_000);

  it('draw another list when it is asked to stay at the top, the play’s row to be elsewhere, or a scroll to be slower', async () => {
    const looks: Record<StyleName, string>[] = [];
    for (const options of [
      { anchor: 'bottom' },
      { anchor: 'second' },
      { anchor: 'middle' },
      { listMode: 'top' },
    ]) {
      await showBoards(options);
      looks.push(await digestsAfter(MOMENTS.rest, Object.values(options)[0]));
    }
    expect(differentLooks(looks)).toEqual(byStyle(() => looks.length));
    // In the middle of a swap a longer scroll time has gone less far.
    const scrolled: Record<StyleName, string>[] = [];
    for (const scrollTime of [300, 1000]) {
      await showBoards({ scrollTime });
      scrolled.push(await digestsAfter(SWAP, `scroll-${scrollTime}`));
    }
    expect(differentLooks(scrolled)).toEqual(byStyle(() => scrolled.length));
  }, 300_000);

  it('draw the same in a studio opened again, from the project saved and from one with boxes of their own', async () => {
    const options: Options = { anchor: 'second', scrollTime: 300 };
    const drawn = async (shot: string): Promise<Record<StyleName, string>[]> => [
      await digestsAfter(MOMENTS.rest, `${shot}-rest`),
      await digestsAfter(SWAP, `${shot}-swap`),
    ];
    await showBoards(options);
    const edited = await drawn('edited');
    expect(differentLooks(edited)).toEqual(byStyle(() => edited.length));
    // What the studio saved of the edits (the project is read after the page has written it).
    const saved = boardsOf((await savedProject(page)).project.timeline);
    expect(byStyle((name) => saved[name].options)).toEqual(
      byStyle((name) => optionsOf(name, options)),
    );
    expect(byStyle((name) => saved[name].transform.rect)).toEqual(byStyle(() => null));
    const openAgain = (patch: (project: SavedProjectData) => void): Promise<unknown> =>
      openStudioWith(page, false, () => undefined, patch).then(waitForExact);
    await openAgain(() => undefined);
    expect(await drawn('saved'), 'opened again from the saved project').toEqual(edited);
    await openAgain((project) => {
      for (const [name, clip] of Object.entries(boardsOf(project.timeline))) {
        clip.transform.rect = { ...BOXES[name as StyleName] };
        clip.transform.position.value = [0, 0];
      }
    });
    expect(await drawn('patched'), 'opened again from a patched project').toEqual(edited);
    expect(render.errors).toEqual([]);
  }, 300_000);
});

describeWithFfmpeg('an export of the leaderboards that follow the play', () => {
  /** An export of 36 frames, from which five frames 130 ms apart are compared: they fall on several phases of a swap. */
  const EXPORT_SPAN = 600;
  const scenarios = Array.from({ length: 5 }, (_, k) => ({ name: `${k * 130} ms`, at: k * 130 }));

  it.each<{ name: string; after: number; options: Options }>([
    { name: 'the first swap after the break', after: SWAP, options: { scrollTime: 600 } },
    { name: 'the last swaps', after: MOMENTS.top[0]!, options: { anchor: 'middle' } },
  ])(
    'draws what the preview draws, frame by frame, over $name',
    async ({ after, options }) => {
      const from = await moment(after);
      await showBoards(options);
      await markRange(from, EXPORT_SPAN);
      expect(withoutPictures(await boardsAt(from, `export-${after}`))).toEqual([]);
      // The boards move in the frames compared.
      const looks: Record<StyleName, string>[] = [];
      for (const { at } of scenarios) looks.push(await digestsAfter(after + at));
      expect(differentLooks(looks)).toEqual(byStyle(() => scenarios.length));
      const { unequal, identical, differing } = await comparePreviewWithExport(page, from, {
        span: EXPORT_SPAN,
        scenarios,
      });
      const where = differing.map(({ scenario, bounds }) => [scenario, ...boardsIn(bounds)]);
      expect(unequal, `the boards where they differ: ${JSON.stringify(where)}`).toEqual([]);
      expect(identical).toBe(scenarios.length);
      expect(render.errors).toEqual([]);
    },
    300_000,
  );
});
