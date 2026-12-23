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
import { playFor, spacedBy } from './timing.ts';

const RESULT = '[data-mixer="loudness-result"]';
const LUFS = /^Measured ([-\u2212]?[\d.]+) LUFS/;

describeWithLocalData(
  'the loudness measured while faders are moved',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let real: Real;
    let page: Page;
    let gameId = '';
    /** The reading once a measure has finished: after the line has said Measuring… when `edited`, else as it is. */
    async function settle(edited = false): Promise<number> {
      if (edited) {
        await page
          .waitForFunction(
            (sel) => (document.querySelector(sel)?.textContent ?? '').startsWith('Measuring'),
            RESULT,
            { timeout: 5000 },
          )
          .catch(() => undefined);
      }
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
      // The reference: what each fader setting measures with nothing else going on. Between two
      // settings 2 dB apart the loudness is a line to within 0.03 dB: the powers of two sounds add up.
      const grid: [number, number][] = [];
      for (let db = -4; db >= -16; db -= 2) {
        await setFader(gameId, db);
        grid.push([db, await settle(true)]);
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
      await settle(true);
      await page.evaluate(() => window.__ordTestPreview!.seekFrame(0));
      await page.evaluate(() => window.__ordTestPreview!.tap.start());
      await page.evaluate(() => window.__ordTestPreview!.play());
      await playFor(1500);
      const heard: { db: number; lufs: number }[] = [];
      const read = (): Promise<{ text: string; db: string }> =>
        page.evaluate(
          ([sel, box]) => ({
            text: document.querySelector(sel!)?.textContent ?? '',
            db: (document.querySelector(box!) as HTMLInputElement | null)?.value ?? '',
          }),
          [RESULT, `[data-field="mixer-track-${gameId}"]`],
        );
      // Read one after the other (a read is not started before the one before is back).
      let polling = true;
      const poll = (async () => {
        while (polling) {
          const { text: now, db } = await read().catch(() => ({ text: '', db: '' }));
          const found = LUFS.exec(now);
          if (found !== null) {
            const lufs = Number(found[1]!.replace('\u2212', '-'));
            if (heard.at(-1)?.lufs !== lufs) {
              heard.push({ db: Number(db.replace('\u2212', '-')), lufs });
            }
          }
        }
      })();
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
        await spacedBy(150 + Math.round(wait() * 1250));
      }
      await page.mouse.up();
      await playFor(2500);
      polling = false;
      await poll;
      await page.evaluate(() => window.__ordTestPreview!.pause());
      const recording = await page.evaluate(() => window.__ordTestPreview!.tap.stop());
      // Every gain the sound was told is for a project that is mixed, or the next to be (a measure
      // that is made ahead of its mixing): a gain is never for a project no sound will be of.
      const mixed = new Set<number>();
      let measuredMixes = 0;
      for (const { label } of recording.events) {
        const began = /^begin \w+ \d+ mix (\d+)$/.exec(label);
        if (began !== null) mixed.add(Number(began[1]));
        const told = /^gain [\d.]+ mix (\d+) (measured|guess)$/.exec(label);
        if (told !== null) {
          expect(Number(told[1])).toBeLessThanOrEqual(Math.max(0, ...mixed) + 1);
          if (told[2] === 'measured') measuredMixes++;
        }
      }
      expect(measuredMixes).toBeGreaterThan(3);
      for (const h of heard) {
        if (!Number.isNaN(expected(h.db)))
          expect(Math.abs(h.lufs - expected(h.db))).toBeLessThan(0.5);
      }
      expect(heard.length).toBeGreaterThan(5);
    }, 900_000);
  },
);
