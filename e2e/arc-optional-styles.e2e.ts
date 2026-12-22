// End-to-end check of the looks' optional styles in the running studio: choosing one in the inspector
// brings its look's theme to a clip whose theme was not edited, in one step that one Undo takes back,
// and choosing it again changes nothing; a clip changed to one, and its options changed, leaves
// the picture of another clip of the same element exactly as it was (for the rank chase, of the
// same board); and the rank chase on a board where the play is below every score listed draws what
// Arc's board draws, the dots and no chip. The pictures of the boards go to `test-results/e2e` (and
// `ORD_E2E_SHOTS_DIR`).
import { createHash } from 'node:crypto';
import { BUILTIN_STYLES, BUILTIN_THEMES, defaultOptions } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type {
  AnyClip,
  EditTimeline,
  ElementClip,
  PropertyOwner,
  TimelineEdit,
} from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FRAME_MS,
  clipsOf,
  contextFor,
  durationOf,
  pairOf,
  run,
} from '../packages/web/test/clip-independence-pairs.ts';
import { makePng } from '../test-support/images.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import {
  onFrameGrid,
  playStart,
  previewHash,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import type { SavedProjectData } from './saved.ts';
import { saveShotBytes } from './shots.ts';
import { clickClip } from './studio-elements.ts';
import { INSPECTOR, undo, undoNames } from './theme-section.ts';

let app: PreviewApp;
let page: Page;

/** The pair of clips of each element looked at: A, which is changed, and B, its other half. */
const pairs = new Map<PropertyOwner, { a: string; b: string }>();
const OWNERS: readonly PropertyOwner[] = [
  'element:combo',
  'element:stars',
  'element:hitError',
  'element:leaderboard',
];

/** The play's facts as the saved time line says them (the synthetic map is 40 s long). */
function factsOf(timeline: EditTimeline) {
  const play = timeline.video
    .find((track) => track.id === 'playfield')!
    .clips.find((clip) => clip.kind === 'playfield')!;
  if (play.kind !== 'playfield') throw new Error('The project has no playfield clip');
  return {
    play: {
      start: play.inPoint,
      end: play.outPoint,
      failTime: null,
      clockRate: timeline.clockRate,
    },
    previewTime: -1,
    songLength: 46_000,
    appears: {},
  };
}

async function savedClip(id: string): Promise<AnyClip> {
  return clipsOf((await savedProject(page)).project.timeline as EditTimeline).find(
    (clip) => clip.id === id,
  )!;
}

/** Applies `edits` to the open studio as the user's edits are; fails when one is refused. */
async function applyToStudio(...edits: TimelineEdit[]): Promise<void> {
  const refused = await page.evaluate((applied) => {
    for (const edit of applied) {
      const reason = window.__ordTestEdit!(edit);
      if (reason !== null) return `${edit.op} was refused: ${reason}`;
    }
    return null;
  }, edits);
  if (refused !== null) throw new Error(`The edit ${refused}`);
}

/** Clears the selection with a click on the black around the picture: a selected clip is drawn on the monitor. */
async function clearSelection(): Promise<void> {
  const stage = (await page.locator('.playback-stage').boundingBox())!;
  const canvas = (await page.locator('.playback-stage .preview-canvas').boundingBox())!;
  const black =
    canvas.x - stage.x > 12
      ? { x: stage.x + 6, y: stage.y + stage.height / 2 }
      : { x: stage.x + stage.width / 2, y: stage.y + 6 };
  await page.mouse.click(black.x, black.y);
}

/** What the preview draws in the middle of the clip `id`, as a hash, once the studio has taken up the edits. */
async function pictureOf(id: string): Promise<string> {
  const clip = await savedClip(id);
  const ms = Math.round((clip.start + durationOf(clip) / 2) / FRAME_MS) * FRAME_MS;
  await clearSelection();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  // A seek to another frame and back: the frame read is drawn from the project as it is now.
  await previewHash(page, ms + 7 * FRAME_MS, 60_000, 20);
  return previewHash(page, ms, 60_000, 20);
}

describe('an optional style chosen in the inspector', () => {
  beforeAll(async () => {
    app = await launchWithLongMap();
    page = app.page;
    await openStudioWith(
      page,
      true,
      () => undefined,
      (project) => {
        const ctx = contextFor(BUILTIN_STYLES, factsOf(project.timeline));
        let timeline = project.timeline;
        for (const owner of OWNERS) {
          const pair = pairOf(timeline, ctx, owner, null);
          timeline = pair.timeline;
          pairs.set(owner, { a: pair.a.id, b: pair.b.id });
        }
        // Both halves in Block's theme, not edited: a style of a look brings that look's.
        for (const clip of clipsOf(timeline)) {
          if ([...pairs.values()].some((pair) => pair.a === clip.id || pair.b === clip.id)) {
            (clip as { theme: unknown }).theme = structuredClone(BUILTIN_THEMES.block);
          }
        }
        project.timeline = timeline;
      },
    );
    await page.waitForSelector(INSPECTOR);
  }, 240_000);

  afterAll(async () => {
    await app?.launched.close();
  });

  for (const [owner, styleId, look] of [
    ['element:combo', 'builtin:combo.arc-track', 'arc'],
    ['element:hitError', 'builtin:hitError.arc-histogram', 'arc'],
    ['element:leaderboard', 'builtin:leaderboard.riso-chase', 'riso'],
  ] as const) {
    it(`brings the look’s theme to an unedited theme in one step, which one Undo takes back (${styleId})`, async () => {
      const { a } = pairs.get(owner)!;
      const before = await savedClip(a);
      expect((before as { theme: unknown }).theme).toEqual(BUILTIN_THEMES.block);
      await clickClip(page, a);
      await waitForInspector(page);
      await page.click(`${INSPECTOR} [data-style="${styleId}"]`);
      await undoNames(page, 'Style of');
      await waitForInspector(page);
      const chosen = (await savedClip(a)) as { styleId: string; theme: unknown };
      expect(chosen.styleId).toBe(styleId);
      expect(chosen.theme).toEqual(BUILTIN_THEMES[look]);
      // Chosen again: nothing changes.
      await page.click(`${INSPECTOR} [data-style="${styleId}"]`);
      await waitForInspector(page);
      expect(await savedClip(a)).toEqual(chosen);
      // One Undo gives back the style and the theme together.
      await undo(page);
      await page.waitForFunction(
        ([id, wanted]) => {
          const live = window.__ordTestProject?.()?.project as
            { timeline: { video: { clips: { id: string; styleId?: string }[] }[] } } | undefined;
          const clip = live?.timeline.video
            .flatMap((track) => track.clips)
            .find((c) => c.id === id);
          return clip !== undefined && clip.styleId !== wanted;
        },
        [a, styleId] as const,
        { timeout: 10_000 },
      );
      await waitForInspector(page);
      const undone = (await savedClip(a)) as { styleId: string; theme: unknown };
      expect(undone.styleId).toBe((before as { styleId: string }).styleId);
      expect(undone.theme).toEqual(BUILTIN_THEMES.block);
    });
  }

  it('changes nothing in the picture of the other clip of the element, with its options', async () => {
    for (const [owner, styleId, option] of [
      ['element:combo', 'builtin:combo.arc-track', { key: 'notch', value: false }],
      ['element:stars', 'builtin:stars.arc-badge', { key: 'difficulty', value: false }],
      ['element:hitError', 'builtin:hitError.arc-histogram', { key: 'counts', value: false }],
    ] as const) {
      const { a, b } = pairs.get(owner)!;
      const otherBefore = await pictureOf(b);
      const ownBefore = await pictureOf(a);
      await applyToStudio({ op: 'setLook', clips: [a], styleId });
      const ownStyled = await pictureOf(a);
      expect(ownStyled, `${owner}: A is seen`).not.toBe(ownBefore);
      await applyToStudio({ op: 'setLook', clips: [a], option });
      expect(await pictureOf(a), `${owner}: the option is seen`).not.toBe(ownStyled);
      expect(await pictureOf(b), owner).toBe(otherBefore);
      expect(((await savedClip(b)) as { styleId: string }).styleId).not.toBe(styleId);
    }
  });
});

// ---- the rank chase outside the board ------------------------------------------------------------

/** A hundred made-up players, best first: from 1500 pp down by 10 pp a place. */
const HUNDRED = Array.from(
  { length: 100 },
  (_, index) => [`Fake Rival ${String(index + 1).padStart(3, '0')}`, 1500 - index * 10] as const,
);

/** The board's box in the built-in layout presets. */
const BOARD_BOX = { x: 0, y: 374, width: 316, height: 424 };

/**
 * The moments looked at, ms after the play starts: below the first fifty scores (the play has no
 * place on a board of 50, and the dots stand above it), and among them on a board of 100.
 */
const OUTSIDE = 4000;
const AMONG = 21_000;
/** Moments after the cut between the two boards of the independence check, ms after the play starts. */
const LATER = [33_000, 34_000, 35_000, 36_000, 37_000, 38_000, 40_000];
/** Where the board of that check is cut in two, ms after the play starts. */
const CUT = 27_000;

describe('the rank chase on a board the play is below', () => {
  let launched: PreviewApp['launched'];
  let board: Page;

  beforeAll(async () => {
    ({ launched, page: board } = await launchWithLongMap(async (started) => {
      await fakeOnlineAnswers(started, { players: HUNDRED });
    }));
    // The helpers above that edit the studio and read its clips drive this page from here on.
    page = board;
    await openStudioWith(
      board,
      true,
      () => undefined,
      (project) => setBoard(project, 'builtin:leaderboard.arc', '50'),
    );
    await waitForPreview(board, (now) => now.ready && now.exact, 120_000);
  }, 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  /** Only the board, in `styleId`, listing `size` scores, in the preset's box. */
  function setBoard(project: SavedProjectData, styleId: string, size: string): void {
    const spec = BUILTIN_STYLES.get(styleId)!;
    for (const clip of elementClipsOf(project.timeline) as ElementClip[]) {
      if (clip.type !== 'leaderboard') {
        clip.disabled = true;
        continue;
      }
      clip.styleId = styleId;
      clip.disabled = false;
      clip.options = { ...defaultOptions(spec.options), order: 'pp', boardSize: size } as never;
      clip.transform.rect = { ...BOARD_BOX };
    }
  }

  /** The picture of the board's box at `at` ms of the time line, kept as the shot `name`; its hash. */
  async function boxPicture(at: number, name: string): Promise<string> {
    const pixels = await previewPixels(board, at);
    const { x, y, width, height } = BOARD_BOX;
    const crop = Buffer.alloc(width * height * 4);
    for (let row = 0; row < height; row++) {
      const start = ((y + row) * 1920 + x) * 4;
      pixels.copy(crop, row * width * 4, start, start + width * 4);
    }
    const png = makePng(width, height, (px, py) => {
      const i = (py * width + px) * 4;
      return [crop[i]!, crop[i + 1]!, crop[i + 2]!, crop[i + 3]!];
    });
    await saveShotBytes(png, name);
    return createHash('sha1').update(crop).digest('hex');
  }

  /** The picture of the board's box at `after` ms into the play, kept as a shot; its hash. */
  async function boardPicture(styleId: string, size: string, after: number): Promise<string> {
    await openStudioWith(
      board,
      false,
      () => undefined,
      (project) => setBoard(project, styleId, size),
    );
    await waitForPreview(board, (now) => now.ready && now.exact, 120_000);
    const at = onFrameGrid(playStart((await savedProject(board)).project.timeline) + after);
    return boxPicture(at, `rank-chase-${styleId.split('.')[1]}-n${size}-${after}`);
  }

  it('draws Arc’s board with the dots and no chip, and its chips once the play has a place', async () => {
    const arcOutside = await boardPicture('builtin:leaderboard.arc', '50', OUTSIDE);
    const chaseOutside = await boardPicture('builtin:leaderboard.arc-chase', '50', OUTSIDE);
    expect(chaseOutside).toBe(arcOutside);
    // Among the scores the chips are drawn: the same two styles differ there.
    const arcAmong = await boardPicture('builtin:leaderboard.arc', '100', AMONG);
    const chaseAmong = await boardPicture('builtin:leaderboard.arc-chase', '100', AMONG);
    expect(chaseAmong).not.toBe(arcAmong);
  }, 900_000);

  it.each(['arc-chase', 'riso-chase', 'visor-chase'])(
    'keeps the picture of another board of the chase as it was when Near level is changed on one (%s)',
    async (chase) => {
      // One board cut in two: A until `CUT`, B after it. Each is looked at once chips are drawn.
      const ids = { a: '', b: '' };
      await openStudioWith(
        board,
        false,
        () => undefined,
        (project) => {
          setBoard(project, `builtin:leaderboard.${chase}`, '100');
          const ctx = contextFor(BUILTIN_STYLES, factsOf(project.timeline));
          const boards = () =>
            (elementClipsOf(project.timeline) as ElementClip[])
              .filter((clip) => clip.type === 'leaderboard')
              .sort((x, y) => x.start - y.start)
              .map((clip) => clip.id);
          // The looks share a project: from the second one on, the board is cut already.
          if (boards().length === 1) {
            const at = onFrameGrid(playStart(project.timeline) + CUT);
            const cut = { op: 'split', clips: boards(), at, alone: true } as const;
            project.timeline = run(project.timeline, cut, ctx);
          }
          expect(boards()).toHaveLength(2);
          [ids.a, ids.b] = boards() as [string, string];
        },
      );
      await waitForPreview(board, (now) => now.ready && now.exact, 120_000);
      const start = playStart((await savedProject(board)).project.timeline);
      const inA = onFrameGrid(start + AMONG);
      const picture = (at: number, name: string) =>
        boxPicture(at, `rank-chase-near-${chase}-${name}`);

      // The moments that tell something about B are the ones where its own picture depends on its Near
      // level (a row passing the play's hides the chips). One of them is looked at.
      const moments = LATER.map((after) => onFrameGrid(start + after));
      const setNear = (clip: string, value: number) =>
        applyToStudio({ op: 'setLook', clips: [clip], option: { key: 'near', value } });
      const farOf: string[] = [];
      await setNear(ids.b, 0.5);
      for (const at of moments) farOf.push(await picture(at, `b-far-${at}`));
      await setNear(ids.b, 10);
      let inB = -1;
      for (const [i, at] of moments.entries()) {
        if ((await picture(at, `b-near-${at}`)) !== farOf[i]) {
          inB = at;
          break;
        }
      }
      expect(inB, 'B’s picture follows its own Near level at one of the moments').toBeGreaterThan(
        0,
      );
      // B stays at its least, the far side of A's last change below: a leak of A's 10 would show in B.
      await setNear(ids.b, 0.5);

      // A's Near level goes to its least, then its most: A's chips turn bright, and B's board stays.
      await setNear(ids.a, 0.5);
      const aFar = await picture(inA, 'a-far');
      const bBefore = await picture(inB, 'b-before');
      await setNear(ids.a, 10);
      expect(await picture(inA, 'a-near'), 'A is seen').not.toBe(aFar);
      expect(await picture(inB, 'b-after'), 'B is unchanged').toBe(bBefore);

      // B's chips are drawn at that moment: its own Chips option is seen there.
      await applyToStudio({
        op: 'setLook',
        clips: [ids.b],
        option: { key: 'chips', value: false },
      });
      expect(await picture(inB, 'b-chips-off'), 'B has chips').not.toBe(bBefore);
    },
    600_000,
  );
});
