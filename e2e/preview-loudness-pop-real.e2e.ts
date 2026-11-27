// The sound the preview really outputs while the loudness of a real play is measured again after
// a fader moves (see `preview-loudness-pop.e2e.ts`), on the first stable replay of the r1 set.
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { screenshotDir } from './launch.ts';
import { addedSound, eventTimes } from './tap-analysis.ts';
import type { Recording } from './tap-analysis.ts';
import { firstStableReplay, openReal } from './real-studio.ts';
import type { Real } from './real-studio.ts';
import { savedTimeline } from './timeline-parts.ts';

/**
 * How far above the same play without the edit the sound may be at any 30 ms, dB. A pop heard in
 * a recording is 12 dB or more; the same play twice differs by up to about 3 dB at an
 * unaligned start.
 */
const ADDED_DB = 6;
const RESULT = '[data-mixer="loudness-result"]';
const MEASURED = /^Measured /;

async function note(line: string): Promise<void> {
  const { appendFile, mkdir } = await import('node:fs/promises');
  const folder = process.env.ORD_E2E_SHOTS_DIR ?? screenshotDir;
  await mkdir(folder, { recursive: true });
  await appendFile(path.join(folder, 'preview-loudness-pop-real-notes.txt'), `${line}\n`);
}

describeWithLocalData(
  'the sound output while a real play is measured again',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let real: Real;
    let page: Page;
    let gameId = '';
    const lineText = (): Promise<string> =>
      page.evaluate((selector) => document.querySelector(selector)?.textContent ?? '', RESULT);
    async function waitLine(test: (text: string) => boolean, timeout = 180_000): Promise<void> {
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        if (test(await lineText())) return;
        await page.waitForTimeout(20);
      }
      throw new Error(`The Loudness line says "${await lineText()}"`);
    }
    async function setFader(db: number): Promise<void> {
      await page.fill(`[data-field="mixer-track-${gameId}"]`, String(db));
      await page.keyboard.press('Enter');
    }
    beforeAll(async () => {
      real = await openReal(firstStableReplay(), () => {});
      page = real.page;
      await page.click('[data-tl-tab="mixer"]');
      await page.waitForSelector('[data-studio="mixer"]', { state: 'visible' });
      const timeline = await savedTimeline(page);
      gameId = timeline.audio.find((t) => t.clips.some((c) => c.kind === 'gameplayAudio'))!.id;
      await waitLine((text) => MEASURED.test(text), 600_000);
    }, 900_000);

    afterAll(async () => {
      await real?.launched.close();
    });

    /** Plays from the start for `ms`, doing `during` meanwhile, and gives what was output. */
    async function record(ms: number, during: () => Promise<void>): Promise<Recording> {
      await page.evaluate(() => window.__ordTestPreview!.seekFrame(0));
      await page.waitForTimeout(500);
      await page.evaluate(() => window.__ordTestPreview!.tap.start());
      await page.evaluate(() => window.__ordTestPreview!.play());
      const until = Date.now() + ms;
      await during();
      await page.waitForTimeout(Math.max(0, until - Date.now()));
      await page.evaluate(() => window.__ordTestPreview!.pause());
      await page.waitForTimeout(300);
      return page.evaluate(() => window.__ordTestPreview!.tap.stop());
    }

    /** Drags the game sound's fader down `pixels` slowly (a pixel every `everyMs`), as a user does. */
    async function dragSlowly(pixels: number, everyMs: number): Promise<void> {
      const cap = page.locator(`[data-fader="track-${gameId}"] .mx-fader__cap`);
      const box = (await cap.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let k = 1; k <= pixels; k++) {
        await page.mouse.move(x, y + k);
        await page.waitForTimeout(everyMs);
      }
      await page.mouse.up();
    }

    it('adds no sound when a fader is dragged slowly during playing', async () => {
      // A listening volume well below full, as a user has it: a sound that skips it is then loud.
      await page.evaluate(() => {
        const slider = document.querySelector<HTMLInputElement>('[data-studio="listen-volume"]')!;
        slider.value = '22';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const control = await record(14_000, async () => {});
      const test = await record(14_000, async () => {
        await page.waitForTimeout(2500);
        await dragSlowly(40, 150);
        await waitLine((text) => MEASURED.test(text));
      });
      const speakers = (r: Recording): Recording => ({
        ...r,
        rms: r.finalRms,
        first: r.finalFirst,
      });
      const found = [
        ...addedSound(control, test, ADDED_DB),
        ...addedSound(speakers(control), speakers(test), ADDED_DB).map((b) => ({
          ...b,
          at: -b.at,
        })),
      ];
      await note(
        `drag: events ${eventTimes(test)
          .map((e) => `${e.at.toFixed(3)} ${e.label}`)
          .join(' | ')}`,
      );
      for (const b of found) {
        await note(
          `drag: added sound at ${b.at.toFixed(2)} s: ${b.excess.toFixed(1)} dB, ${b.level.toFixed(1)} dBFS`,
        );
      }
      expect(found).toEqual([]);
    }, 600_000);

    it('adds no sound when a fader jumps between far levels during playing', async () => {
      // An edit lands before the one before it has been heard: the gain of a mix that was never
      // heard must not be taken for the next one (a jump of 15 dB is a burst of 15 dB).
      const control = await record(15_000, async () => {});
      const test = await record(15_000, async () => {
        await page.waitForTimeout(2500);
        for (const db of [-14, -9, -25, -3, -14, -25, -3, -9, -25, -3]) {
          await setFader(db);
          await page.waitForTimeout(350);
        }
        await waitLine((text) => MEASURED.test(text));
      });
      const found = addedSound(control, test, ADDED_DB);
      await note(
        `jumps: events ${eventTimes(test)
          .map((e) => `${e.at.toFixed(3)} ${e.label}`)
          .join(' | ')}`,
      );
      expect(found).toEqual([]);
    }, 600_000);

    it('adds no sound when a fader is moved in steps during playing', async () => {
      // The same play with nothing edited is what the sound is compared with.
      const control = await record(15_000, async () => {});
      const test = await record(15_000, async () => {
        await page.waitForTimeout(2500);
        for (const db of [-1, -2, -3, -4, -5]) {
          await setFader(db);
          await waitLine((text) => text.startsWith('Measuring'), 20_000).catch(() => {});
          await waitLine((text) => MEASURED.test(text));
          await page.waitForTimeout(1500);
        }
      });
      const found = addedSound(control, test, ADDED_DB);
      await note(
        `events ${eventTimes(test)
          .map((e) => `${e.at.toFixed(3)} ${e.label}`)
          .join(' | ')}`,
      );
      for (const b of found) {
        await note(
          `added sound at ${b.at.toFixed(2)} s: ${b.excess.toFixed(1)} dB, ${b.level.toFixed(1)} dBFS`,
        );
      }
      expect(found).toEqual([]);
    }, 600_000);
  },
);
