// The loudness the preview measures while a track's fader is dragged slowly during playing, on a
// real play: every measure that finishes is that of the mix as it stands, the one a measure made
// while nothing else moves gives for the same fader setting.
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Page } from 'playwright';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { firstStableReplay, openReal } from './real-studio.ts';
import type { Real } from './real-studio.ts';
import { random } from '../test-support/random.ts';
import { savedTimeline } from './timeline-parts.ts';

const RESULT = '[data-mixer="loudness-result"]';
const LUFS = /^Measured ([-\u2212]?[\d.]+) LUFS/;

describeWithLocalData(
  'the loudness measured while faders are moved',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let real: Real;
    let page: Page;
    let gameId = '';
    async function settle(): Promise<number> {
      const done = await page.waitForFunction(
        (sel) => {
          const now = document.querySelector(sel)?.textContent ?? '';
          return /^Measured [-\u2212]?\d/.test(now) ? now : null;
        },
        RESULT,
        { timeout: 120_000 },
      );
      const said = (await done.jsonValue()) as string;
      const found = LUFS.exec(said);
      if (found === null) throw new Error(`Unreadable: ${JSON.stringify(said)}`);
      return Number(found[1]!.replace('\u2212', '-'));
    }
    async function setFader(id: string, db: number): Promise<void> {
      await page.fill(`[data-field="mixer-track-${id}"]`, String(db));
      await page.keyboard.press('Enter');
    }
    beforeAll(async () => {
      real = await openReal(firstStableReplay(), () => {});
      page = real.page;
      await page.click('[data-tl-tab="mixer"]');
      await page.waitForSelector('[data-studio="mixer"]', { state: 'visible' });
      const timeline = await savedTimeline(page);
      gameId = timeline.audio.find((t) => t.clips.some((c) => c.kind === 'gameplayAudio'))!.id;
    }, 900_000);
    afterAll(async () => {
      await real?.launched.close();
    });

    it('measures the mix as it stands while a fader is dragged during playing', async () => {
      await settle();
      // The reference: what each fader setting measures with nothing else going on.
      const grid: [number, number][] = [];
      for (let db = -4; db >= -16; db -= 1) {
        await setFader(gameId, db);
        await page.waitForTimeout(500);
        grid.push([db, await settle()]);
      }
      const expected = (db: number): number => {
        for (let i = 0; i + 1 < grid.length; i++) {
          const [d0, l0] = grid[i]!;
          const [d1, l1] = grid[i + 1]!;
          if (db <= d0 && db >= d1) return l0 + ((l1 - l0) * (db - d0)) / (d1 - d0);
        }
        return Number.NaN;
      };
      await setFader(gameId, -8.2);
      await settle();
      await page.evaluate(() => window.__ordTestPreview!.seekFrame(0));
      await page.evaluate(() => window.__ordTestPreview!.play());
      await page.waitForTimeout(1500);
      const heard: { db: number; lufs: number }[] = [];
      const read = (): Promise<{ text: string; db: string }> =>
        page.evaluate(
          ([sel, box]) => ({
            text: document.querySelector(sel!)?.textContent ?? '',
            db: (document.querySelector(box!) as HTMLInputElement | null)?.value ?? '',
          }),
          [RESULT, `[data-field="mixer-track-${gameId}"]`],
        );
      const poll = setInterval(() => {
        void read()
          .then(({ text: now, db }) => {
            const found = LUFS.exec(now);
            if (found === null) return;
            const lufs = Number(found[1]!.replace('−', '-'));
            const last = heard.at(-1);
            if (last === undefined || last.lufs !== lufs) {
              heard.push({ db: Number(db.replace('−', '-')), lufs });
            }
          })
          .catch(() => {});
      }, 10);
      const cap = page.locator(`[data-fader="track-${gameId}"] .mx-fader__cap`);
      const box = (await cap.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      const wait = random(7);
      let at = 0;
      // Down 10 px, back up 6, down again: slowly, a step every 0.15 to 1.4 s.
      for (const k of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 9, 8, 7, 6, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
        at = k;
        await page.mouse.move(x, y + at);
        await page.waitForTimeout(150 + Math.round(wait() * 1250));
      }
      await page.mouse.up();
      await page.waitForTimeout(2500);
      clearInterval(poll);
      await page.evaluate(() => window.__ordTestPreview!.pause());
      for (const h of heard) {
        if (!Number.isNaN(expected(h.db)))
          expect(Math.abs(h.lufs - expected(h.db))).toBeLessThan(0.5);
      }
      expect(heard.length).toBeGreaterThan(5);
    }, 900_000);
  },
);
