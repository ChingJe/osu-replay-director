// The player's own audio output stays silent while the studio is open on a real play (see
// `studio-player-audio.e2e.ts`): its music and hit sounds are real here.
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { screenshotDir, until } from './launch.ts';
import { firstStableReplay, openReal } from './real-studio.ts';
import type { Real } from './real-studio.ts';
import { savedTimeline } from './timeline-parts.ts';
import { spacedBy } from './timing.ts';
import { playedFor, previewDrained, waitForFrame } from './preview-rig.ts';

const RESULT = '[data-mixer="loudness-result"]';
const MEASURED = /^Measured /;

async function note(line: string): Promise<void> {
  const { appendFile, mkdir } = await import('node:fs/promises');
  const folder = process.env.ORD_E2E_SHOTS_DIR ?? screenshotDir;
  await mkdir(folder, { recursive: true });
  await appendFile(path.join(folder, 'studio-player-audio-real-notes.txt'), `${line}\n`);
}

describeWithLocalData(
  'the player under the studio open on a real play',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let real: Real;
    let page: Page;
    let gameId = '';
    const lineText = (): Promise<string> =>
      page.evaluate((selector) => document.querySelector(selector)?.textContent ?? '', RESULT);
    async function waitLine(test: (text: string) => boolean, timeout = 180_000): Promise<void> {
      await until(lineText, test, { timeoutMs: timeout, intervalMs: 20 }).catch(async () => {
        throw new Error(`The Loudness line says "${await lineText()}"`);
      });
    }
    async function setFader(db: number): Promise<void> {
      await page.fill(`[data-field="mixer-track-${gameId}"]`, String(db));
      await page.keyboard.press('Enter');
    }
    async function dragSlowly(pixels: number, everyMs: number): Promise<void> {
      const cap = page.locator(`[data-fader="track-${gameId}"] .mx-fader__cap`);
      const box = (await cap.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let k = 1; k <= pixels; k++) {
        await page.mouse.move(x, y + k);
        await spacedBy(everyMs);
      }
      await page.mouse.up();
    }
    beforeAll(async () => {
      real = await openReal(firstStableReplay(), () => {});
      page = real.page;
      await page.click('[data-tl-tab="mixer"]');
      await page.waitForSelector('[data-studio="mixer"]', { state: 'visible' });
      const timeline = await savedTimeline(page);
      gameId = timeline.audio.find((t) => t.clips.some((c) => c.kind === 'gameplayAudio'))!.id;
      await waitLine((text) => MEASURED.test(text), 600_000);
      await page.evaluate(() => {
        const slider = document.querySelector<HTMLInputElement>('[data-studio="listen-volume"]')!;
        slider.value = '22';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }, 900_000);
    afterAll(async () => {
      await real?.launched.close();
    });

    it('plays nothing while a fader is dragged and moved in steps during the preview', async () => {
      await page.evaluate(() => window.__ordTestPreview!.seekFrame(0));
      await waitForFrame(page, 0);
      await page.evaluate(() => window.__ordTestMasterTap!.start());
      await page.evaluate(() => window.__ordTestPreview!.play());
      await playedFor(page, 2500);
      await dragSlowly(40, 150);
      await waitLine((text) => MEASURED.test(text));
      for (const db of [-1, -2, -3]) {
        await setFader(db);
        await waitLine((text) => text.startsWith('Measuring'), 20_000).catch(() => {});
        await waitLine((text) => MEASURED.test(text));
        await playedFor(page, 1200);
      }
      await page.evaluate(() => window.__ordTestPreview!.pause());
      await previewDrained(page);
      const got = await page.evaluate(() => window.__ordTestMasterTap!.stop());
      const loudest = Math.max(0, ...got.peak.slice(5));
      await note(
        `recorded ${(got.rms.length / 100).toFixed(1)} s; loudest ${loudest.toExponential(2)}`,
      );
      expect(loudest).toBeLessThan(1e-4);
    }, 600_000);
  },
);
