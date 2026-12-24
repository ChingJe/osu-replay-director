// End-to-end check of an animated profile picture: a player looked up before whose avatar is a GIF
// is filled into the player card and a player element, both draw it (another frame at another
// time, the frame of that time), the inspector shows it, and an export of the same range draws the
// same pictures as the preview, bit for bit.
import { cardClipsOf } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makeGif } from '../test-support/images.ts';
import type { Rgba } from '../test-support/images.ts';
import { cacheAnswer, cachePicture, inventedUser } from './api-cache.ts';
import { waitForInspector } from './inspector.ts';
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
import { clickClip, savedElementClips } from './studio-elements.ts';
import { untilValue } from './timing.ts';

const PLAYER = 'Invented Animator';
const AVATAR = 'https://a.ppy.sh/31?1700000000.gif';
const DAY = 24 * 3600_000;
/** How long each frame of the picture shows, and their colours, in order: no other thing is so bright. */
const FRAME = 200;
const COLOURS = [
  [255, 0, 255, 255],
  [0, 255, 0, 255],
  [255, 255, 0, 255],
] as const satisfies readonly Rgba[];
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

/** Fills the player into the selected clip. */
async function fillIn(): Promise<void> {
  await page.click(`${inspector} [data-studio="player-fill"]`);
  await page.click(`.player-fill__row >> text=${PLAYER}`);
  // The picture itself, in its row and in its frame.
  for (const place of ['.player-pic__thumb img', '[data-studio="player-frame-avatar"] img']) {
    await page.waitForFunction(
      (selector) => (document.querySelector<HTMLImageElement>(selector)?.naturalWidth ?? 0) > 0,
      `${inspector} ${place}`,
    );
  }
  expect(await page.locator('.toast', { hasText: 'Left out' }).count()).toBe(0);
}

/** Opens the studio with the marks around `span` ms from `from`. */
async function markFrom(from: number): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      project.inOut = { in: from, out: from + SPAN };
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

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  const gif = makeGif(
    64,
    64,
    [...COLOURS, [0, 0, 0, 255]],
    COLOURS.map((_, index) => ({ pixels: () => index, delayMs: FRAME })),
  );
  await cachePicture(launched, AVATAR, gif, 'gif', DAY);
  await cacheAnswer(
    launched,
    'user:id:31',
    inventedUser(31, PLAYER, { avatarUrl: AVATAR }),
    2 * DAY,
  );
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  const start = playStart((await savedProject(page)).project.timeline);
  const refused = await page.evaluate(
    (at) => window.__ordTestEdit!({ op: 'addElement', type: 'playerInfo', at }),
    start,
  );
  expect(refused).toBeNull();
  const added = await untilValue(
    async () => (await savedElementClips(page)).find((clip) => clip.type === 'playerInfo'),
    (clip) => clip !== undefined,
  );
  element = added!.id;
}, 300_000);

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
        (await savedElementClips(page)).find((clip) => clip.id === element)?.player?.avatar?.asset,
      ],
      (assets) => assets.every((asset) => asset !== undefined),
    );
    expect(avatars.map((asset) => asset?.type)).toEqual(['gif', 'gif']);
  });
});

describeWithFfmpeg('the frames of the picture', () => {
  it('follow the card’s own time on the card, in the preview and the export', async () => {
    const card = await playerCard();
    const from = onFrameGrid(card.start + 1500);
    await markFrom(from);
    const scenarios = moments(from - card.start + card.inPoint);
    for (const [index, { at }] of scenarios.entries()) expect(await frameAt(from + at)).toBe(index);
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN,
      scenarios,
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(3);
  }, 900_000);

  it('follow the video’s time in the element, in the preview and the export', async () => {
    const clip = (await savedElementClips(page)).find((one) => one.id === element)!;
    const from = onFrameGrid(clip.start + 500);
    await markFrom(from);
    const scenarios = moments(from);
    for (const [index, { at }] of scenarios.entries()) expect(await frameAt(from + at)).toBe(index);
    const { unequal, identical } = await comparePreviewWithExport(page, from, {
      span: SPAN,
      scenarios,
    });
    expect(unequal).toEqual([]);
    expect(identical).toBe(3);
    expect(render.errors).toEqual([]);
    expect(launched.consoleErrors).toEqual([]);
  }, 900_000);
});
