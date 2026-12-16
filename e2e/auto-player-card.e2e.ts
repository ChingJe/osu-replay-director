// End-to-end check that the player card follows the player, not the leaderboard: with the osu! API
// answered by made-up data (see fake-online.ts) an Auto project has the website's leaderboard but
// no player, and its player card in the first seconds is the title bar, the same picture as in a
// project that has no API at all, not a card of the website's with an empty player.
import type { Page } from 'playwright';
import { describe, expect, it } from 'vitest';
import { openStudioWith } from './preview-setup.ts';
import type { TopPlays } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import { fakeOnlineAnswers, onlineAsks } from './fake-online.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProjectWhen } from './saved.ts';
import { saveShotBytes } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { selectClipAndShow } from './timeline-parts.ts';

type Kind = 'playerCard' | 'beatmapCard' | 'results';

/**
 * The picture of the `kind` card on the monitor (cropped to where the card stands, as a PNG), once
 * the monitor has drawn it exactly, with the made-up website's answers or none, and with the
 * player values `typed` and the best `scores` typed on the `kind` card. The run with the answers
 * must have asked for the beatmap's page and a leaderboard, so that it is not the same as one
 * without them by accident.
 */
async function cardPicture(
  withApi: boolean,
  kind: Kind,
  name: string,
  typed?: Record<string, unknown>,
  scores?: TopPlays,
): Promise<Buffer> {
  const app = await launchApp();
  try {
    return await pictureIn(app, withApi, kind, name, typed, scores);
  } finally {
    await app.close();
  }
}

/** `cardPicture` in the running `app`. */
async function pictureIn(
  app: LaunchedApp,
  withApi: boolean,
  kind: Kind,
  name: string,
  typed?: Record<string, unknown>,
  scores?: TopPlays,
): Promise<Buffer> {
  const { page } = app;
  await page.setViewportSize({ width: 1600, height: 1000 });
  if (withApi) await fakeOnlineAnswers(app);
  await openAutoStudio(app);
  if (typed !== undefined || scores !== undefined) {
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        for (const card of cardClipsOf(project.timeline)) {
          if (card.scene !== kind) continue;
          if (typed !== undefined) card.player = typed;
          if (scores !== undefined) card.topPlays = scores;
        }
      },
    );
  }
  const saved = await savedProjectWhen(
    page,
    (project) => cardClipsOf(project.project.timeline).length > 0,
  );
  const card = cardClipsOf(saved.project.timeline).find((clip) => clip.scene === kind)!;
  await selectClipAndShow(page, `[data-clip="${card.id}"]`);
  const png = await monitorCrop(page);
  await saveShotBytes(png, name);
  const asks = await onlineAsks(app);
  const board = asks.some((channel) => channel.endsWith('eaderboard'));
  const page_ = asks.some((channel) => /beatmap/i.test(channel));
  expect(board, 'a leaderboard was asked for').toBe(withApi);
  expect(page_, 'the beatmap’s page was asked for').toBe(withApi);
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

describe('the cards of an Auto project with the API connected', () => {
  it('draw the title bar of the player card as without the API, and the beatmap’s status', async () => {
    const without = await cardPicture(false, 'playerCard', 'auto-player-card-without-api');
    const connected = await cardPicture(true, 'playerCard', 'auto-player-card-with-api');
    expect(connected.equals(without)).toBe(true);
    // The beatmap card is the website's: its status and facts are there only when it is connected.
    const mapWithout = await cardPicture(false, 'beatmapCard', 'auto-beatmap-card-without-api');
    const mapConnected = await cardPicture(true, 'beatmapCard', 'auto-beatmap-card-with-api');
    expect(mapConnected.equals(mapWithout)).toBe(false);
  }, 360_000);

  it('draw a rank typed on the player card, with the API or without it', async () => {
    const typed = { globalRank: 1234, pp: 5678 };
    const title = await cardPicture(false, 'playerCard', 'auto-player-card-title-bar');
    const connected = await cardPicture(true, 'playerCard', 'auto-player-card-typed-api', typed);
    const without = await cardPicture(false, 'playerCard', 'auto-player-card-typed-no-api', typed);
    expect(connected.equals(title)).toBe(false);
    expect(connected.equals(without)).toBe(true);
  }, 480_000);

  it('draw a rank typed on the results card, with the API or without it', async () => {
    const typed = { globalRank: 1234, pp: 5678 };
    for (const withApi of [false, true]) {
      const where = withApi ? 'api' : 'no-api';
      const plain = await cardPicture(withApi, 'results', `auto-results-card-plain-${where}`);
      const own = await cardPicture(withApi, 'results', `auto-results-card-typed-${where}`, typed);
      expect(own.equals(plain), where).toBe(false);
    }
  }, 480_000);

  it('draw the best scores typed on the results card, with the API or without it', async () => {
    const scores = {
      edits: {},
      added: [{ id: 'one', title: 'Typed Score', mods: 'HD', accuracy: 0.97, pp: 321.5 }],
    };
    for (const withApi of [false, true]) {
      const where = withApi ? 'api' : 'no-api';
      const plain = await cardPicture(withApi, 'results', `auto-results-card-plain-${where}`);
      const own = await cardPicture(
        withApi,
        'results',
        `auto-results-card-scores-${where}`,
        undefined,
        scores,
      );
      expect(own.equals(plain), where).toBe(false);
    }
  }, 480_000);
});
