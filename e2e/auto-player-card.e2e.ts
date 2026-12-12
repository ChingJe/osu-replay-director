// End-to-end check that the player card follows the player, not the leaderboard: with the osu! API
// answered by made-up data (see fake-online.ts) an Auto project has the website's leaderboard but
// no player, and its player card in the first seconds is the title bar, the same picture as in a
// project that has no API at all, not a card of the website's with an empty player.
import type { Page } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import { cardClipsOf } from '@ord/core/edit';
import { fakeOnlineAnswers } from './fake-online.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProjectWhen } from './saved.ts';
import { saveShotBytes } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { selectClipAndShow } from './timeline-parts.ts';

const opened: LaunchedApp[] = [];

/**
 * The picture of the player card on the monitor (cropped to where the card stands, as a PNG),
 * once the monitor has drawn it exactly, with the made-up website's answers or none.
 */
async function playerCardPicture(withApi: boolean, name: string): Promise<Buffer> {
  const app = await launchApp();
  opened.push(app);
  const { page } = app;
  await page.setViewportSize({ width: 1600, height: 1000 });
  if (withApi) await fakeOnlineAnswers(app);
  await openAutoStudio(app);
  const saved = await savedProjectWhen(
    page,
    (project) => cardClipsOf(project.project.timeline).length > 0,
  );
  const card = cardClipsOf(saved.project.timeline).find((clip) => clip.scene === 'playerCard')!;
  await selectClipAndShow(page, `[data-clip="${card.id}"]`);
  const png = await monitorCrop(page);
  await saveShotBytes(png, name);
  return png;
}

/** The monitor's picture once exact, cropped to the middle of the frame where the cards stand. */
async function monitorCrop(page: Page): Promise<Buffer> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  const data = await page.evaluate(async () => {
    const image = new Image();
    image.src = window.__ordTestPreview!.png()!;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * 0.7);
    canvas.height = Math.round(image.height * 0.7);
    canvas
      .getContext('2d')!
      .drawImage(
        image,
        Math.round(image.width * 0.15),
        Math.round(image.height * 0.15),
        canvas.width,
        canvas.height,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  return Buffer.from(data, 'base64');
}

afterAll(async () => {
  await Promise.all(opened.map((app) => app.close()));
});

describe('the player card of an Auto project', () => {
  it('is the title bar with the API connected, as it is without it', async () => {
    const without = await playerCardPicture(false, 'auto-player-card-without-api');
    const connected = await playerCardPicture(true, 'auto-player-card-with-api');
    expect(connected.equals(without)).toBe(true);
  }, 240_000);
});
