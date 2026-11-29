// End-to-end check of a leaderboard on a beatmap the website gives no pp for (loved, qualified):
// the made-up answers (see fake-online.ts) carry scores without pp. A new leaderboard ranks by pp
// by default, and falls back to the total score then: the board the playback draws is by score,
// its rows are ordered by their scores and the play is placed among them by its score. With pp
// in the answers the same leaderboard is by pp, unless the pp of the play itself cannot be worked
// out: the play could not be placed among scores by pp, so that board is by score too.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';

let launched: LaunchedApp;
let page: Page;

const OSU_TEXT = syntheticOsuFile('click.wav');

/** Plays the synthetic replay and pauses it: the playback draws the leaderboard of its project. */
async function playSyntheticReplay(): Promise<void> {
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
  await writeFile(
    set,
    makeZip([
      {
        name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
        data: OSU_TEXT,
      },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await writeFile(replay, syntheticReplayFile(OSU_TEXT));
  await answerImportDialog(launched.app, [set, replay]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#detail [data-replay]');
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
}

describe.each([
  { name: 'without pp', withoutPp: true, playPpFails: false, order: 'score' },
  { name: 'with pp', withoutPp: false, playPpFails: false, order: 'pp' },
  { name: 'with pp for a play without one', withoutPp: false, playPpFails: true, order: 'score' },
])('a new leaderboard on scores $name', ({ withoutPp, playPpFails, order }) => {
  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await page.setViewportSize({ width: 1600, height: 900 });
    await fakeOnlineAnswers(launched, { withoutPp, playPpFails });
  }, 120_000);

  afterAll(async () => {
    await launched?.close();
  });

  it(`ranks by ${order}, in the order of the website's scores`, async () => {
    await playSyntheticReplay();
    const state = await waitForPlayback(page, (now) => now.leaderboard != null);
    expect(state.leaderboard!.order).toBe(order);
    // The made-up players are best first by pp and by total score alike.
    expect(state.leaderboard!.players).toEqual([
      'Fake Rival A',
      'Fake Rival B',
      'Fake Rival C',
      'Fake Rival D',
      'Fake Rival E',
      'Fake Rival F',
    ]);
  }, 180_000);
});
