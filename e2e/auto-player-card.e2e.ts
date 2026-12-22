// End-to-end check that the player card follows the player, not the leaderboard: with the osu! API
// answered by made-up data (see fake-online.ts) an Auto project has the website's leaderboard but
// no player, and its player card in the first seconds is the title bar, the same picture as in a
// project that has no API at all, not a card of the website's with an empty player.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { previewHash, waitForPreview } from './preview-rig.ts';
import { openStudioWith } from './preview-setup.ts';
import type { TopPlays } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import { fakeOnlineAnswers, onlineAsks } from './fake-online.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProjectWhen } from './saved.ts';
import { saveShotOf } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';

type Kind = 'playerCard' | 'beatmapCard' | 'results';

/** What is typed on the cards, and the cards looked at in each case. */
const LOOKED_AT = {
  nothing: ['playerCard', 'beatmapCard', 'results'],
  rank: ['playerCard', 'results'],
  scores: ['results'],
} as const satisfies Record<string, readonly Kind[]>;
type Typing = keyof typeof LOOKED_AT;

const RANK = { globalRank: 1234, pp: 5678 };
const SCORES: TopPlays = {
  edits: {},
  added: [{ id: 'one', title: 'Typed Score', mods: 'HD', accuracy: 0.97, pp: 321.5 }],
};

/** The pictures of the cards of one app, by what was typed on them and the card. */
type Pictures = (typed: Typing, kind: Kind) => Buffer;

/**
 * The pictures of the cards of a fresh Auto project, in an app that has the made-up website's
 * answers when `withApi`, and that opens the studio once for each thing typed.
 */
async function picturesOfCards(app: LaunchedApp, withApi: boolean): Promise<Pictures> {
  const { page } = app;
  await page.setViewportSize({ width: 1600, height: 1000 });
  if (withApi) await fakeOnlineAnswers(app);
  await openAutoStudio(app);
  const opened = await savedProjectWhen(
    page,
    (project) => cardClipsOf(project.project.timeline).length > 0,
  );
  const cards = cardClipsOf(opened.project.timeline);
  const pictures = new Map<string, Buffer>();
  for (const [typed, kinds] of Object.entries(LOOKED_AT)) {
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        for (const card of cardClipsOf(project.timeline)) {
          // As the fresh project has it: nothing typed before is left on it.
          const { player, topPlays } = cards.find((fresh) => fresh.id === card.id)!;
          delete card.player;
          delete card.topPlays;
          if (player !== undefined) card.player = player;
          if (topPlays !== undefined) card.topPlays = topPlays;
          if (typed === 'rank' && card.scene !== 'beatmapCard') card.player = RANK;
          if (typed === 'scores' && card.scene === 'results') card.topPlays = SCORES;
        }
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    for (const kind of kinds) {
      const { start, duration } = cards.find((card) => card.scene === kind)!;
      const png = await monitorCrop(page, start + duration * 0.4);
      await saveShotOf(() => png, `auto-${kind}-${typed}-${withApi ? 'api' : 'no-api'}`);
      pictures.set(`${typed} ${kind}`, png);
    }
  }
  // Else the pictures with the answers would be the same as those without by accident.
  const asks = await onlineAsks(app);
  const board = asks.some((channel) => channel.endsWith('eaderboard'));
  expect(board, 'a leaderboard was asked for').toBe(withApi);
  const beatmap = asks.some((channel) => /beatmap/i.test(channel));
  expect(beatmap, 'the beatmap’s page was asked for').toBe(withApi);
  return (what, kind) => pictures.get(`${what} ${kind}`)!;
}

/** The monitor's picture at video time `ms`, cropped to the middle of the frame where the cards stand. */
async function monitorCrop(page: Page, ms: number): Promise<Buffer> {
  await previewHash(page, ms);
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
  const apps: LaunchedApp[] = [];
  let without: Pictures;
  let connected: Pictures;

  beforeAll(async () => {
    for (const withApi of [false, true]) {
      const app = await launchApp();
      apps.push(app);
      const pictures = await picturesOfCards(app, withApi);
      if (withApi) connected = pictures;
      else without = pictures;
    }
  }, 480_000);

  afterAll(async () => {
    for (const app of apps) await app.close();
  });

  it('draw the title bar of the player card as without the API, and the beatmap’s status', () => {
    const plain = without('nothing', 'playerCard');
    expect(connected('nothing', 'playerCard').equals(plain)).toBe(true);
    // The beatmap card is the website's: its status and facts are there only when it is connected.
    const beatmap = without('nothing', 'beatmapCard');
    expect(connected('nothing', 'beatmapCard').equals(beatmap)).toBe(false);
  });

  it('draw a rank typed on the player card, with the API or without it', () => {
    const typed = connected('rank', 'playerCard');
    expect(typed.equals(without('nothing', 'playerCard'))).toBe(false);
    expect(typed.equals(without('rank', 'playerCard'))).toBe(true);
  });

  it('draw a rank typed on the results card, with the API or without it', () => {
    for (const pictures of [without, connected]) {
      expect(pictures('rank', 'results').equals(pictures('nothing', 'results'))).toBe(false);
    }
  });

  it('draw the best scores typed on the results card, with the API or without it', () => {
    for (const pictures of [without, connected]) {
      expect(pictures('scores', 'results').equals(pictures('nothing', 'results'))).toBe(false);
    }
  });
});
