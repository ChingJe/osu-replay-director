// End-to-end check that the playback screen hears the project as the export does: with the game
// sound track muted, or its clip disabled, no hit sound plays over the play (the song of the map is
// silent, so what the player's output carries is the hit sounds alone); unmuted, they play again.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { wavFile } from '../test-support/wav.ts';
import { until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedTimeline } from './timeline-parts.ts';
import { quietFor } from './timing.ts';

const LAST_MS = 60_000;
/** What the output carries while hit sounds play (the quietest hit is far above this) and when nothing does. */
const HEARD = 1e-3;
const SILENT = 1e-4;

let launched: LaunchedApp;
let page: Page;
let gameId = '';
let clipId = '';

/** Waits until the playback has played `ms` more of the beatmap. */
async function playedFor(ms: number): Promise<void> {
  const time = (): Promise<number> =>
    page.evaluate(() => window.__ordTest!.playback()?.time ?? Number.NaN);
  const wanted = (await time()) + ms;
  await until(time, (now) => now >= wanted, { timeoutMs: 60_000, intervalMs: 50 });
}

/** Records the player's output while the playback plays on for `ms`, and says its loudest peak. */
async function loudestOver(ms: number): Promise<number> {
  await page.evaluate(() => window.__ordTestMasterTap!.start());
  await playedFor(ms);
  const got = await page.evaluate(() => window.__ordTestMasterTap!.stop());
  // The first 50 ms may hold the tail of what sounded before (the analyser keeps a window).
  return Math.max(0, ...got.peak.slice(5));
}

async function edit(change: unknown): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

/** Lets what a hit sound left ringing die down before the next recording. */
async function settle(): Promise<void> {
  await quietFor(600);
}

beforeAll(async () => {
  // A silent song: the hit sounds of Auto's circles are the only sound the player has.
  const song = wavFile(LAST_MS + 6000, { sampleRate: 22_050 });
  ({ launched, page } = await launchWithLongMap(async () => {}, LAST_MS, undefined, song));
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  const timeline = await savedTimeline(page);
  const game = timeline.audio.find((t) => t.clips.some((c) => c.kind === 'gameplayAudio'))!;
  gameId = game.id;
  clipId = game.clips.find((c) => c.kind === 'gameplayAudio' && c.part === 'play')!.id;
  // Out of the studio: the playback screen plays, and plays the hit sounds itself.
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => !document.querySelector('.playback[data-studio]'));
  await page.keyboard.press('Space');
  await until(
    () => page.evaluate(() => window.__ordTest!.playback()?.playing ?? false),
    (playing) => playing,
    { timeoutMs: 60_000, intervalMs: 50 },
  );
  // The play starts in its intro: from just before the first circle, every circle is heard.
  await until(
    () => page.evaluate(() => window.__ordTest!.playback()?.time ?? Number.NaN),
    (now) => now >= 800,
    { timeoutMs: 60_000, intervalMs: 50 },
  );
}, 600_000);

afterAll(async () => {
  await launched?.close();
});

describe('the hit sounds of the playback screen follow the game sound of the project', () => {
  it('plays them while the game sound is there', async () => {
    // Auto's circles every 400 ms from 1 s: this long holds several hits (and ends before the map's break).
    expect(await loudestOver(1800)).toBeGreaterThan(HEARD);
  }, 300_000);

  it('plays none on a muted game sound track, and plays them again when it is not muted', async () => {
    await edit({ op: 'setTrack', track: gameId, patch: { muted: true } });
    await settle();
    expect(await loudestOver(1800)).toBeLessThan(SILENT);
    await edit({ op: 'setTrack', track: gameId, patch: { muted: false } });
    await settle();
    expect(await loudestOver(1800)).toBeGreaterThan(HEARD);
  }, 300_000);

  it('plays none where the game sound clip is disabled, and plays them again when it is enabled', async () => {
    await edit({ op: 'setEnabled', clips: [clipId], enabled: false, alone: true });
    await settle();
    expect(await loudestOver(1800)).toBeLessThan(SILENT);
    await edit({ op: 'setEnabled', clips: [clipId], enabled: true, alone: true });
    await settle();
    expect(await loudestOver(1800)).toBeGreaterThan(HEARD);
  }, 300_000);
});
