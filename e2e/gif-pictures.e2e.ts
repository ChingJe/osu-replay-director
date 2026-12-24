// End-to-end check of an animated profile picture, filled in from a player looked up before or the
// website's own: a card, a player element and the rows of a leaderboard draw it at the time of
// their clip, the inspector shows it, and an export of the same range draws the same pictures as
// the preview, bit for bit.
import { cardClipsOf } from '@ord/core/edit';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makeGif } from '../test-support/images.ts';
import type { Rgba } from '../test-support/images.ts';
import { cacheAnswer, cachePicture, inventedUser } from './api-cache.ts';
import {
  LEADERBOARD,
  PLAYER_ID,
  avatarAddress,
  fakeImageHost,
  fakeOnlineAnswers,
} from './fake-online.ts';
import { watchRenderWindow } from './export-run.ts';
import { waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  FRAME_MS,
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { clickClip, openSyntheticReplayStudio, savedElementClips } from './studio-elements.ts';
import { markAt } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

const PLAYER = 'Synthetic Player';
const AVATAR = 'https://a.ppy.sh/31?1700000000.gif';
/** Their picture plays its frames once. */
const ONCE_PLAYER = 'Synthetic Once';
const ONCE_AVATAR = 'https://a.ppy.sh/32?1700000000.gif';
const DAY = 24 * 3600_000;
/**
 * How long each frame of the picture shows (no start of a clip is a whole number of rounds of
 * them), and their colours, in order: no other thing is so bright.
 */
const FRAME = 230;
const COLOURS = [
  [255, 0, 255, 255],
  [0, 255, 0, 255],
  [255, 255, 0, 255],
] as const satisfies readonly Rgba[];
const movingPicture = (loops: number | null): Uint8Array =>
  makeGif(
    64,
    64,
    [...COLOURS, [0, 0, 0, 255]],
    COLOURS.map((_, index) => ({ pixels: () => index, delayMs: FRAME })),
    loops,
  );
/** How long the part exported is: a time of each frame. */
const SPAN = 1000;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let element: string;

const inspector = '[data-studio="inspector"]';

/** Which frame of the picture the preview shows at `ms`: the colour most of its pixels have; null: none. */
async function frameAt(ms: number): Promise<number | null> {
  const pixels = await previewPixels(page, ms);
  const counts = COLOURS.map(() => 0);
  for (let at = 0; at < pixels.length; at += 4) {
    const index = COLOURS.findIndex((colour) =>
      [0, 1, 2].every((part) => Math.abs(pixels[at + part]! - colour[part]!) < 12),
    );
    if (index >= 0) counts[index]!++;
  }
  const most = Math.max(...counts);
  return most < 200 ? null : counts.indexOf(most);
}

async function playerCard(): Promise<SceneClip> {
  const { timeline } = (await savedProject(page)).project;
  return cardClipsOf(timeline).find((card) => card.scene === 'playerCard')!;
}

/** Fills the player `name` into the selected clip. */
async function fillIn(name = PLAYER): Promise<void> {
  await page.click(`${inspector} [data-studio="player-fill"]`);
  await page.click(`.player-fill__row >> text=${name}`);
  // The picture itself, in its row and in its frame.
  for (const place of ['.player-pic__thumb img', '[data-studio="player-frame-avatar"] img']) {
    await page.waitForFunction(
      (selector) => (document.querySelector<HTMLImageElement>(selector)?.naturalWidth ?? 0) > 0,
      `${inspector} ${place}`,
    );
  }
  expect(await page.locator('.toast', { hasText: 'Left out' }).count()).toBe(0);
}

/** The player element added, as it was saved last. */
const elementClip = async (): Promise<ElementClip> =>
  (await savedElementClips(page)).find((one) => one.id === element)!;

/** Adds a player element where the play starts; its id. */
async function addPlayerElement(): Promise<string> {
  const start = playStart((await savedProject(page)).project.timeline);
  const known = new Set((await savedElementClips(page)).map((clip) => clip.id));
  const refused = await page.evaluate(
    (at) => window.__ordTestEdit!({ op: 'addElement', type: 'playerInfo', at }),
    start,
  );
  expect(refused).toBeNull();
  const added = await untilValue(
    async () => (await savedElementClips(page)).find((clip) => !known.has(clip.id)),
    (clip) => clip !== undefined,
  );
  return added!.id;
}

/** Opens the studio with the marks around `span` ms from `from`, the element's clip changed by `change`. */
async function markFrom(
  from: number,
  change: (clip: ElementClip) => ElementClip[] = (clip) => [clip],
): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      project.inOut = { in: from, out: from + SPAN };
      for (const track of project.timeline.video) {
        track.clips = track.clips.flatMap((clip) =>
          clip.kind === 'element' && clip.id === element ? change(clip) : [clip],
        );
      }
    },
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/** Three moments of the range from `from`, each in the middle of another frame of the picture. */
const moments = (offset: number): { name: string; at: number }[] =>
  [0, 1, 2].map((index) => {
    const wanted = (index + 0.5) * FRAME;
    const into = (((wanted - offset) % (3 * FRAME)) + 3 * FRAME) % (3 * FRAME);
    return { name: `frame ${index}`, at: Math.round(into / FRAME_MS) * FRAME_MS };
  });

/** The preview shows the frame `shows` of the picture at each moment, and the export draws the same. */
async function expectFrames(
  from: number,
  scenarios: readonly { name: string; at: number }[],
  shows: readonly number[] = [0, 1, 2],
  span = SPAN,
): Promise<void> {
  for (const [index, { at }] of scenarios.entries()) {
    // The preview draws a picture once it is loaded, and the frame again then.
    const shown = await untilValue(
      () => frameAt(from + at),
      (frame) => frame !== null,
    );
    expect(shown, scenarios[index]!.name).toBe(shows[index]);
  }
  const { unequal, identical } = await comparePreviewWithExport(page, from, { span, scenarios });
  expect(unequal).toEqual([]);
  expect(identical).toBe(scenarios.length);
  expect(render.errors).toEqual([]);
  expect(launched.consoleErrors).toEqual([]);
}

/** Opens the app with the players looked up before, and the studio of Auto's play with a player element. */
async function launch(mods: readonly string[] = []): Promise<void> {
  ({ launched, page, render } = await launchWithLongMap());
  for (const [userId, name, avatarUrl, loops] of [
    [31, PLAYER, AVATAR, 0],
    [32, ONCE_PLAYER, ONCE_AVATAR, null],
  ] as const) {
    await cachePicture(launched, avatarUrl, movingPicture(loops), 'gif', DAY);
    await cacheAnswer(
      launched,
      `user:id:${userId}`,
      inventedUser(userId, name, { avatarUrl }),
      2 * DAY,
    );
  }
  if (mods.length > 0) await page.click('[data-subtab="auto"]');
  for (const mod of mods) await page.click(`[data-auto-mod="${mod}"]`);
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  element = await addPlayerElement();
}

describe('a picture filled in', () => {
  beforeAll(() => launch(), 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  describe('a player whose profile picture is a GIF', () => {
    it('is filled into a card and an element, picture and all', async () => {
      const card = (await playerCard()).id;
      for (const id of [card, element]) {
        await clickClip(page, id);
        await waitForInspector(page, [id]);
        await fillIn();
      }
      const avatars = await untilValue(
        async () => [
          (await playerCard()).player?.avatar?.asset,
          (await savedElementClips(page)).find((clip) => clip.id === element)?.player?.avatar
            ?.asset,
        ],
        (assets) => assets.every((asset) => asset !== undefined),
      );
      expect(avatars.map((asset) => asset?.type)).toEqual(['gif', 'gif']);
    });
  });

  describeWithFfmpeg('the frames of the picture', () => {
    it('follow the time of the card, in the preview and the export', async () => {
      const card = await playerCard();
      const from = onFrameGrid(card.start + 1500);
      await markFrom(from);
      await expectFrames(from, moments(from - card.start + card.inPoint));
    }, 900_000);

    /** How long after the play starts the element's clip does, and how far into it it is cut, ms. */
    const LATE = 730;
    const CUT = 800;
    /** The clip starting late, cut in two. */
    const lateAndCut = (clip: ElementClip): ElementClip[] => {
      const part = (from: number, to: number, id: string): ElementClip => ({
        ...structuredClone(clip),
        id,
        start: clip.start + LATE + from,
        duration: to - from,
        media: { inPoint: from, speed: 1 },
        replay: clip.replay === null ? null : { inPoint: clip.replay.inPoint + LATE + from },
      });
      return [part(0, CUT, clip.id), part(CUT, 4000, `${clip.id}-cut`)];
    };

    it('follow the time of an element that starts late and is cut, in the preview and the export', async () => {
      const start = (await elementClip()).start + LATE;
      const from = onFrameGrid(start + 400);
      await markFrom(from, lateAndCut);
      await expectFrames(from, moments(from - start));
    }, 900_000);

    it('are each shown once by an element whose picture does not loop, from where it starts', async () => {
      await clickClip(page, element);
      await waitForInspector(page, [element]);
      await fillIn(ONCE_PLAYER);
      const { start } = await elementClip();
      const from = onFrameGrid(start);
      await markFrom(from);
      const scenarios = [0.5, 1.5, 2.5, 3.3].map((frames) => ({
        name: `after ${frames} frames`,
        at: Math.round((frames * FRAME) / FRAME_MS) * FRAME_MS,
      }));
      await expectFrames(from, scenarios, [0, 1, 2, 2]);
    }, 900_000);
  });
});

describeWithFfmpeg('a picture filled in, in a play at 150 %', () => {
  beforeAll(() => launch(['DT']), 300_000);
  afterAll(async () => {
    await launched?.close();
  });

  it('shows its frames as long as they last in the element, in the preview and the export', async () => {
    const { clockRate } = (await savedProject(page)).project.timeline;
    expect(clockRate).toBe(1.5);
    await clickClip(page, element);
    await waitForInspector(page, [element]);
    await fillIn();
    const { start, media } = await elementClip();
    const from = onFrameGrid(start + 400);
    await markFrom(from);
    await expectFrames(from, moments(from - start + media.inPoint));
  }, 900_000);
});

describeWithFfmpeg('the website’s own picture', () => {
  beforeAll(async () => {
    launched = await launchApp();
    ({ page } = launched);
    render = watchRenderWindow(launched);
    await page.setViewportSize({ width: 1600, height: 900 });
    await fakeOnlineAnswers(launched, { avatars: true });
    const everyone = [...LEADERBOARD.map((_, index) => index + 1), PLAYER_ID];
    await fakeImageHost(
      launched,
      Object.fromEntries(everyone.map((id) => [avatarAddress(id), movingPicture(0)])),
    );
    await openSyntheticReplayStudio(launched);
  }, 300_000);
  afterAll(async () => {
    await launched?.close();
  });

  /**
   * Puts the marks around a part of the video near `ms`, later than the part marked before (the In
   * point cannot be put after the Out point); where they are on the frame grid.
   */
  async function markNear(ms: number): Promise<{ from: number; span: number }> {
    await markAt(page, ms + SPAN, 'KeyO');
    await markAt(page, ms, 'KeyI');
    const marks = await untilValue(
      async () => (await savedProject(page)).project.inOut,
      (now) => now !== null && now.in !== null && now.out !== null && now.in > ms - SPAN / 2,
    );
    return { from: marks!.in!, span: marks!.out! - marks!.in! };
  }

  it('moves on a card with its time, in the preview and the export', async () => {
    const card = await playerCard();
    const { from, span } = await markNear(card.start + 1200);
    await expectFrames(from, moments(from - card.start + card.inPoint), [0, 1, 2], span);
  }, 900_000);

  it('moves in a leaderboard and a player element with their time, in the preview and the export', async () => {
    const board = (await savedElementClips(page)).find((clip) => clip.type === 'leaderboard')!;
    const refused = await page.evaluate(
      (clip) =>
        window.__ordTestEdit!({
          op: 'setLook',
          clips: [clip],
          styleId: 'builtin:leaderboard.avatar',
        }),
      board.id,
    );
    expect(refused).toBeNull();
    const { from, span } = await markNear(board.start + 1200);
    await expectFrames(from, moments(from - board.start + board.media.inPoint), [0, 1, 2], span);
  }, 900_000);
});
