// End-to-end check that nothing but the studio's preview sounds while the studio is open: the
// player under it has its own audio output (music and hit sounds), and a test build records what
// that output plays and what level reaches its speakers.
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { wavFile } from '../test-support/wav.ts';
import { screenshotDir, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedTimeline } from './timeline-parts.ts';
import { quietFor } from './timing.ts';
import {
  FRAME_MS,
  dragFaderSlowly,
  playStart,
  playedFor,
  previewDrained,
  waitForFrame,
  waitForPreview,
} from './preview-rig.ts';

const LAST_MS = 60_000;
const RESULT = '[data-mixer="loudness-result"]';
const MEASURED = /^Measured /;

let launched: LaunchedApp;
let page: Page;
let gameId = '';

async function note(line: string): Promise<void> {
  const { appendFile, mkdir } = await import('node:fs/promises');
  const folder = process.env.ORD_E2E_SHOTS_DIR ?? screenshotDir;
  await mkdir(folder, { recursive: true });
  await appendFile(path.join(folder, 'studio-player-audio-notes.txt'), `${line}\n`);
}

const lineText = (): Promise<string> =>
  page.evaluate((selector) => document.querySelector(selector)?.textContent ?? '', RESULT);

async function waitLine(test: (text: string) => boolean, timeout = 120_000): Promise<void> {
  await until(lineText, test, { timeoutMs: timeout, intervalMs: 20 }).catch(async () => {
    throw new Error(`The Loudness line never said the wanted thing; it says "${await lineText()}"`);
  });
}

/** Waits until the player (the screen under the studio) has played `ms` more of the beatmap. */
async function playerPlayedFor(ms: number): Promise<void> {
  const time = (): Promise<number> =>
    page.evaluate(() => window.__ordTest!.playback()?.time ?? Number.NaN);
  const wanted = (await time()) + ms;
  await until(time, (now) => now >= wanted, { timeoutMs: 60_000, intervalMs: 50 });
}

/** Presses Play with the key and waits until the preview in the studio is playing. */
async function playWithKey(): Promise<void> {
  await page.keyboard.press('Space');
  await waitForPreview(page, (now) => now.playing);
}

async function setFader(db: number): Promise<void> {
  await page.fill(`[data-field="mixer-track-${gameId}"]`, String(db));
  await page.keyboard.press('Enter');
}

/** Runs `steps` while the player's output is recorded, and says what it played. */
async function playerOutput(steps: () => Promise<void>): Promise<{
  loudest: number;
}> {
  await page.evaluate(() => window.__ordTestMasterTap!.start());
  await steps();
  const got = await page.evaluate(() => window.__ordTestMasterTap!.stop());
  // The first 50 ms may hold the tail of what the player sounded before (the analyser keeps a window).
  const loudest = Math.max(0, ...got.peak.slice(5));
  await note(
    `recorded ${(got.rms.length / 100).toFixed(1)} s; loudest ${loudest.toExponential(2)}`,
  );
  return { loudest };
}

beforeAll(async () => {
  const song = wavFile(LAST_MS + 6000, {
    sampleRate: 22_050,
    tone: { frequency: 220, amplitude: 0.5 },
  });
  ({ launched, page } = await launchWithLongMap(async () => {}, LAST_MS, undefined, song));
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await page.click('[data-tl-tab="mixer"]');
  await page.waitForSelector('[data-studio="mixer"]', { state: 'visible' });
  const timeline = await savedTimeline(page);
  gameId = timeline.audio.find((t) => t.clips.some((c) => c.kind === 'gameplayAudio'))!.id;
  await waitLine((text) => MEASURED.test(text), 300_000);
  await page.evaluate(() => {
    const slider = document.querySelector<HTMLInputElement>('[data-studio="listen-volume"]')!;
    slider.value = '22';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
}, 600_000);

afterAll(async () => {
  await launched?.close();
});

describe('the player under the open studio', () => {
  it('plays nothing while the preview plays and a fader is moved in steps', async () => {
    const out = await playerOutput(async () => {
      await page.evaluate(() => window.__ordTestPreview!.play());
      await playedFor(page, 1500);
      for (const db of [-1, -2, -3, -4]) {
        await setFader(db);
        await waitLine((text) => text.startsWith('Measuring'), 20_000).catch(() => {});
        await waitLine((text) => MEASURED.test(text));
        await playedFor(page, 800);
      }
      await page.evaluate(() => window.__ordTestPreview!.pause());
      await previewDrained(page);
    });
    expect(out.loudest).toBeLessThan(1e-4);
  }, 300_000);

  it('plays nothing when Play is pressed during a measure', async () => {
    const out = await playerOutput(async () => {
      await setFader(-5);
      await waitLine((text) => text.startsWith('Measuring'), 20_000);
      await page.evaluate(() => window.__ordTestPreview!.play());
      await waitLine((text) => MEASURED.test(text));
      await playedFor(page, 1500);
      await page.evaluate(() => window.__ordTestPreview!.pause());
      await previewDrained(page);
    });
    expect(out.loudest).toBeLessThan(1e-4);
  }, 300_000);

  it('plays nothing after the studio is opened on a player that was playing', async () => {
    // Back to the playback view, playing, then into the studio again.
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => !document.querySelector('.playback[data-studio]'));
    await page.keyboard.press('Space');
    // The player really plays before the studio opens over it.
    await playerPlayedFor(1500);
    const out = await playerOutput(async () => {
      await page.keyboard.press('KeyE');
      await page.waitForSelector('.playback[data-studio]');
      await page.evaluate(() => window.__ordTestPreview!.play());
      await playedFor(page, 1500);
      await setFader(-6);
      await waitLine((text) => MEASURED.test(text));
      await playedFor(page, 800);
    });
    expect(out.loudest).toBeLessThan(1e-4);
  }, 300_000);

  it('plays nothing when the studio is closed and opened during the preview', async () => {
    const out = await playerOutput(async () => {
      await page.evaluate(() => window.__ordTestPreview!.play());
      await playedFor(page, 800);
      for (let k = 0; k < 2; k++) {
        await page.keyboard.press('KeyE');
        await page.waitForFunction(() => !document.querySelector('.playback[data-studio]'));
        // Nothing may sound from the player with the studio closed over a preview that played.
        await quietFor(600);
        await page.keyboard.press('KeyE');
        await page.waitForSelector('.playback[data-studio]');
        await page.evaluate(() => window.__ordTestPreview!.play());
        await playedFor(page, 600);
        await setFader(-7 - k);
        await waitLine((text) => MEASURED.test(text));
        await playedFor(page, 600);
      }
      await page.evaluate(() => window.__ordTestPreview!.pause());
    });
    expect(out.loudest).toBeLessThan(1e-4);
  }, 300_000);

  it('plays nothing while other edits are saved and Play is pressed with the key', async () => {
    const out = await playerOutput(async () => {
      await playWithKey();
      await playedFor(page, 1000);
      for (const [k, db] of [-3, 0, -2].entries()) {
        const clip = (await savedTimeline(page)).audio
          .find((t) => t.id === gameId)!
          .clips.find((c) => c.kind === 'gameplayAudio')!.id;
        const refused = await page.evaluate((edit) => window.__ordTestEdit!(edit), {
          op: 'setEnabled',
          clips: [clip],
          enabled: k !== 1,
          alone: true,
        } as never);
        expect(refused).toBeNull();
        await playedFor(page, 1200);
        await setFader(db - 1);
        await waitLine((text) => MEASURED.test(text));
      }
      await page.keyboard.press('Space');
      await previewDrained(page);
    });
    expect(out.loudest).toBeLessThan(1e-4);
  }, 300_000);

  it('plays nothing when the preview is made again while it plays', async () => {
    const out = await playerOutput(async () => {
      await page.evaluate(() => window.__ordTestPreview!.play());
      await playedFor(page, 800);
      await page.evaluate(() => window.__ordTestPreview!.loseContext());
      // The preview is made again (it stands paused when it is): it plays again, so that the
      // silence below is of a player beside a preview that really sounds.
      await waitForPreview(page, (now) => now.ready && !now.playing);
      await page.evaluate(() => window.__ordTestPreview!.play());
      await playedFor(page, 3000);
    });
    expect(out.loudest).toBeLessThan(1e-4);
  }, 300_000);

  it('plays nothing while a fader is dragged slowly during the preview', async () => {
    const out = await playerOutput(async () => {
      await page.evaluate(() => window.__ordTestPreview!.pause());
      // From the start of the gameplay: the cards before it are silent.
      const frame = Math.round(playStart(await savedTimeline(page)) / FRAME_MS);
      await page.evaluate((index) => window.__ordTestPreview!.seekFrame(index), frame);
      await waitForFrame(page, frame);
      await page.evaluate(() => window.__ordTestPreview!.play());
      await playedFor(page, 2500);
      // A drag is a run of small edits, each of which starts a measure of the mix again.
      await dragFaderSlowly(page, gameId, 40, 150);
      await waitLine((text) => MEASURED.test(text));
      await page.evaluate(() => window.__ordTestPreview!.pause());
      await previewDrained(page);
    });
    expect(out.loudest).toBeLessThan(1e-4);
  }, 300_000);
});
