// End-to-end check that the player card follows the player, not the leaderboard: with the osu! API
// answered by made-up data (see fake-online.ts) an Auto project has the website's leaderboard but
// no player, and its player card in the first seconds is the title bar, the same picture as in a
// project that has no API at all, not a card of the website's with an empty player.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

/** What the cards of a fresh Auto project have typed on them, by clip id. */
type Typed = Map<string, { player?: unknown; topPlays?: unknown }>;

/** An app that opened the Auto studio once: with the made-up website's answers, or without them. */
interface Studio {
  readonly app: LaunchedApp;
  readonly withApi: boolean;
  readonly fresh: Typed;
}

const studios: Studio[] = [];

/** Launches an app and opens the Auto studio in it; with the answers of the made-up website when `withApi`. */
async function openStudio(withApi: boolean): Promise<Studio> {
  const app = await launchApp();
  const { page } = app;
  await page.setViewportSize({ width: 1600, height: 1000 });
  if (withApi) await fakeOnlineAnswers(app);
  await openAutoStudio(app);
  const saved = await savedProjectWhen(
    page,
    (project) => cardClipsOf(project.project.timeline).length > 0,
  );
  const fresh: Typed = new Map(
    cardClipsOf(saved.project.timeline).map((card) => [
      card.id,
      structuredClone({ player: card.player, topPlays: card.topPlays }),
    ]),
  );
  const studio = { app, withApi, fresh };
  studios.push(studio);
  return studio;
}

/**
 * The picture of the `kind` card on the monitor (cropped to where the card stands, as a PNG), once
 * the monitor has drawn it exactly, in the app of `studio`, with the player values `typed` and the
 * best `scores` typed on the `kind` card. Every picture starts from the cards as a fresh project
 * has them, so that what an earlier picture typed is not on this one. The app with the answers
 * must have asked for the beatmap's page and a leaderboard, so that it is not the same as one
 * without them by accident.
 */
async function cardPicture(
  studio: Studio,
  kind: Kind,
  name: string,
  typed?: Record<string, unknown>,
  scores?: TopPlays,
): Promise<Buffer> {
  const { app, withApi, fresh } = studio;
  const { page } = app;
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => {
      for (const card of cardClipsOf(project.timeline)) {
        const fields = card as unknown as Record<string, unknown>;
        const own = structuredClone(fresh.get(card.id)!);
        for (const key of ['player', 'topPlays'] as const) {
          if (own[key] === undefined) delete fields[key];
          else fields[key] = own[key];
        }
        if (card.scene !== kind) continue;
        if (typed !== undefined) card.player = typed;
        if (scores !== undefined) card.topPlays = scores;
      }
    },
  );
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
  // One app with the answers and one without; each picture reopens the studio on a project patched
  // from the fresh one, as a launch of its own would have it.
  let without: Studio;
  let connected: Studio;

  beforeAll(async () => {
    without = await openStudio(false);
    connected = await openStudio(true);
  }, 240_000);

  afterAll(async () => {
    for (const { app } of studios) await app.close();
  });

  it('draw the title bar of the player card as without the API, and the beatmap’s status', async () => {
    const plain = await cardPicture(without, 'playerCard', 'auto-player-card-without-api');
    const api = await cardPicture(connected, 'playerCard', 'auto-player-card-with-api');
    expect(api.equals(plain)).toBe(true);
    // The beatmap card is the website's: its status and facts are there only when it is connected.
    const mapWithout = await cardPicture(without, 'beatmapCard', 'auto-beatmap-card-without-api');
    const mapConnected = await cardPicture(connected, 'beatmapCard', 'auto-beatmap-card-with-api');
    expect(mapConnected.equals(mapWithout)).toBe(false);
  }, 360_000);

  it('draw a rank typed on the player card, with the API or without it', async () => {
    const typed = { globalRank: 1234, pp: 5678 };
    const title = await cardPicture(without, 'playerCard', 'auto-player-card-title-bar');
    const api = await cardPicture(connected, 'playerCard', 'auto-player-card-typed-api', typed);
    const plain = await cardPicture(without, 'playerCard', 'auto-player-card-typed-no-api', typed);
    expect(api.equals(title)).toBe(false);
    expect(api.equals(plain)).toBe(true);
  }, 480_000);

  it('draw a rank typed on the results card, with the API or without it', async () => {
    const typed = { globalRank: 1234, pp: 5678 };
    for (const studio of [without, connected]) {
      const where = studio.withApi ? 'api' : 'no-api';
      const plain = await cardPicture(studio, 'results', `auto-results-card-plain-${where}`);
      const own = await cardPicture(studio, 'results', `auto-results-card-typed-${where}`, typed);
      expect(own.equals(plain), where).toBe(false);
    }
  }, 480_000);

  it('draw the best scores typed on the results card, with the API or without it', async () => {
    const scores = {
      edits: {},
      added: [{ id: 'one', title: 'Typed Score', mods: 'HD', accuracy: 0.97, pp: 321.5 }],
    };
    for (const studio of [without, connected]) {
      const where = studio.withApi ? 'api' : 'no-api';
      const plain = await cardPicture(studio, 'results', `auto-results-card-plain-${where}`);
      const own = await cardPicture(
        studio,
        'results',
        `auto-results-card-scores-${where}`,
        undefined,
        scores,
      );
      expect(own.equals(plain), where).toBe(false);
    }
  }, 480_000);
});
