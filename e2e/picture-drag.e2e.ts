// End-to-end check that a picture of the user's stays on the monitor while it is moved in its
// frame: every frame the monitor shows during the drag is looked at, and in none of them is the
// picture (or the card or element that draws it) gone. The cover and the avatar of a player card
// and the avatar of a player element are dragged on the monitor, the picture of a leaderboard row
// in the inspector. A card given another value goes on showing until it is made again.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cardClipsOf } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makePng } from '../test-support/images.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { settledBox } from './layout.ts';
import { previewHash } from './preview-rig.ts';
import { savedProject } from './saved.ts';
import { openSyntheticReplayStudio, savedElementClips, selectClip } from './studio-elements.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;
let picture: string;

const INSPECTOR = '[data-studio="inspector"]';

/** How many pixels of a frame of the monitor are each half of the picture. */
interface Seen {
  readonly magenta: number;
  readonly green: number;
}

const total = ({ magenta, green }: Seen): number => magenta + green;

/** Looks at the monitor's canvas on every frame of the window until `stopWatching`. */
function watchMonitor(): Promise<void> {
  return page.evaluate(() => {
    const seen: { magenta: number; green: number }[] = [];
    const context = new OffscreenCanvas(960, 540).getContext('2d', { willReadFrequently: true })!;
    const watch = { seen, on: true };
    (window as unknown as { __monitorWatch: typeof watch }).__monitorWatch = watch;
    const look = (): void => {
      if (!watch.on) return;
      const canvas = document.querySelector<HTMLCanvasElement>('.playback-stage .preview-canvas');
      context.clearRect(0, 0, 960, 540);
      if (canvas !== null) context.drawImage(canvas, 0, 0, 960, 540);
      const { data } = context.getImageData(0, 0, 960, 540);
      const counted = { magenta: 0, green: 0 };
      for (let at = 0; at < data.length; at += 4) {
        // The card's banner darkens its cover to a little over half.
        const [red, green, blue] = [data[at]!, data[at + 1]!, data[at + 2]!];
        if (red > 120 && green < 60 && blue > 120) counted.magenta++;
        else if (red < 60 && green > 120 && blue < 60) counted.green++;
      }
      seen.push(counted);
      requestAnimationFrame(look);
    };
    look();
  });
}

/** What the monitor showed on each frame since `watchMonitor`. */
function stopWatching(): Promise<Seen[]> {
  return page.evaluate(() => {
    const watch = (window as unknown as { __monitorWatch: { seen: Seen[]; on: boolean } })
      .__monitorWatch;
    watch.on = false;
    return watch.seen;
  });
}

/** What the monitor shows of the picture now. */
async function seenNow(): Promise<Seen> {
  await watchMonitor();
  return (await stopWatching())[0]!;
}

/** Drags from the middle of `selector` to the left and back, in moves that each get a frame. */
async function dragAcross(selector: string, by: number): Promise<void> {
  const box = await settledBox(page.locator(selector));
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const share of [0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.75, 1]) {
    await page.mouse.move(x - by * share, y);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  }
  await page.mouse.up();
}

/** No frame of `frames` lacks the picture that `before` shows. */
function expectNeverGone(frames: readonly Seen[], before: Seen): void {
  expect(total(before)).toBeGreaterThan(50);
  expect(frames.length).toBeGreaterThan(8);
  expect(Math.min(...frames.map(total))).toBeGreaterThan(total(before) * 0.6);
}

/** Puts the made-up picture into the field `field` of the selection, and waits until it is drawn. */
async function choose(prop: string, field: 'avatar' | 'cover'): Promise<Seen> {
  await answerImportDialog(launched.app, [picture]);
  await page.click(`${INSPECTOR} [data-prop="${prop}"] [data-asset-pick="${field}"]`);
  await page.waitForSelector(`${INSPECTOR} [data-studio="player-frame-${field}"]`, {
    timeout: 30_000,
  });
  return untilValue(seenNow, (seen) => total(seen) > 50, { timeoutMs: 30_000 });
}

async function playerCard(): Promise<SceneClip> {
  const { timeline } = (await savedProject(page)).project;
  return cardClipsOf(timeline).find((card) => card.scene === 'playerCard')!;
}

/** Selects the player card, whole on the monitor. */
async function showCard(): Promise<void> {
  const card = await playerCard();
  await selectClip(page, card.id);
  await waitForInspector(page, [card.id]);
  await previewHash(page, card.start + card.duration * 0.5);
}

/** Selects the last element of `type`, which is over the others, with the playhead in it. */
async function showElement(type: string): Promise<string> {
  const clip = (await savedElementClips(page)).findLast((one) => one.type === type)!;
  await selectClip(page, clip.id);
  await waitForInspector(page, [clip.id]);
  await previewHash(page, clip.start + clip.duration * 0.5);
  return clip.id;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  const folder = path.join(launched.tempDir, 'pictures');
  await mkdir(folder, { recursive: true });
  picture = path.join(folder, 'Wide.png');
  // Far wider than any frame it goes in, so that it can be moved without a zoom.
  await writeFile(
    picture,
    makePng(1200, 100, (x) => (x < 600 ? [255, 0, 255, 255] : [0, 255, 0, 255])),
  );
  await fakeOnlineAnswers(launched, { avatars: true });
  await openSyntheticReplayStudio(launched);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describe('a picture dragged in its frame on the monitor', () => {
  for (const field of ['cover', 'avatar'] as const) {
    it(`stays on the player card with every frame of the drag: the ${field}`, async () => {
      await showCard();
      const before = await choose(`player:${field}`, field);
      const frame = `[data-studio="monitor-frame-${field}"]`;
      await page.waitForSelector(frame);
      await watchMonitor();
      await dragAcross(frame, 60);
      const frames = await stopWatching();
      expectNeverGone(frames, before);
      // The picture is drawn as it moves, not once at the end.
      expect(new Set(frames.map((seen) => seen.magenta)).size).toBeGreaterThan(2);
      await page.click(`${INSPECTOR} [data-studio="player-reset-${field}"]`);
      await untilValue(
        async () => (await playerCard()).player?.[field],
        (own) => own === undefined,
      );
    });
  }

  it('stays in the player element with every frame of the drag', async () => {
    const known = (await savedElementClips(page)).filter((c) => c.type === 'playerInfo').length;
    const refused = await page.evaluate(() => {
      const live = window.__ordTestProject!()!;
      const { timeline } = live.project as {
        timeline: { video: { clips: { kind: string; start: number }[] }[] };
      };
      const play = timeline.video.flatMap((track) => track.clips);
      const at = play.find((clip) => clip.kind === 'playfield')!.start;
      return window.__ordTestEdit!({ op: 'addElement', type: 'playerInfo', at });
    });
    expect(refused).toBeNull();
    await untilValue(
      async () => (await savedElementClips(page)).filter((clip) => clip.type === 'playerInfo'),
      (clips) => clips.length > known,
    );
    await showElement('playerInfo');
    const before = await choose('player:avatar', 'avatar');
    const frame = '[data-studio="monitor-frame-avatar"]';
    await page.waitForSelector(frame);
    await watchMonitor();
    // About half the width of the frame on the monitor: every move shows another part.
    await dragAcross(frame, 12);
    const frames = await stopWatching();
    expectNeverGone(frames, before);
    expect(new Set(frames.map((seen) => seen.magenta)).size).toBeGreaterThan(2);
    await page.click(`${INSPECTOR} [data-studio="player-reset-avatar"]`);
    await untilValue(seenNow, (seen) => total(seen) === 0, { timeoutMs: 30_000 });
  });
});

describe('a picture dragged in its frame in the inspector', () => {
  it('stays in the leaderboard’s row with every frame around the drop', async () => {
    const id = await showElement('leaderboard');
    const refused = await page.evaluate(
      (clip) =>
        window.__ordTestEdit!({
          op: 'setLook',
          clips: [clip],
          styleId: 'builtin:leaderboard.avatar',
        }),
      id,
    );
    expect(refused).toBeNull();
    await waitForInspector(page, [id]);
    await page.click(`${INSPECTOR} [data-studio="rows-list"] [data-row^="s:"] .studio-rows__name`);
    const before = await choose('rows:avatar', 'avatar');
    const rowFrame = async () => {
      const clip = (await savedElementClips(page)).find((one) => one.id === id)!;
      return Object.values(clip.rows?.edits ?? {})[0]?.avatar?.frame.x;
    };
    await watchMonitor();
    await dragAcross(`${INSPECTOR} [data-studio="player-frame-avatar"]`, 60);
    await untilValue(rowFrame, (x) => x !== undefined && x !== 0);
    await untilValue(
      () => page.evaluate(() => window.__ordTestPreview!.status().exact),
      (exact) => exact,
    );
    expectNeverGone(await stopWatching(), before);
  });
});

describe('a card given another value', () => {
  it('goes on showing until it is made again', async () => {
    await showCard();
    const before = await choose('player:cover', 'cover');
    await watchMonitor();
    const name = `${INSPECTOR} [data-prop="player:name"] [data-field="player-name"]`;
    for (const text of ['Another Name', 'A Third Name']) {
      const shown = await page.evaluate(() => window.__ordTestPreview!.snapshot().hash);
      await page.fill(name, text);
      await page.locator(name).blur();
      await untilValue(
        () => page.evaluate(() => window.__ordTestPreview!.snapshot()),
        (now) => now.exact && now.hash !== shown,
        { timeoutMs: 30_000 },
      );
    }
    expectNeverGone(await stopWatching(), before);
    expect(launched.consoleErrors).toEqual([]);
  });
});
