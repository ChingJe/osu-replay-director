// End-to-end check that the studio's sound does not start before its loudness gain is known: right
// after the studio opens, a seek to somewhere in the play and a press on Play must not sound at
// full level and drop once the gain arrives. Play waits (the monitor says "Measuring loudness…"),
// the sound starts by itself at the gain, and a pause while it waits cancels it.
import { mkdir } from 'node:fs/promises';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { playedFor, waitForPreview } from './preview-rig.ts';
import { saveShot } from './shots.ts';
import { screenshotDir } from './launch.ts';
import { quietFor, untilValue } from './timing.ts';

const HINT = '[data-studio="loudness-wait"]';

let app: PreviewApp;
let page: Page;

/** One reading of the preview while it plays or waits. */
interface Sample {
  at: number;
  playing: boolean;
  waiting: boolean;
  /** Where the sound is (video ms); null until it has reached the position it was asked to play from. */
  soundMs: number | null;
  /** The loudness gain the sound was told. */
  gain: number;
  /** Whether the monitor's header shows the hint. */
  hint: boolean;
}

/** Starts reading the preview on every animation frame. */
async function startSampling(): Promise<void> {
  await page.evaluate((hint) => {
    const samples: Sample[] = [];
    const state = { running: true, samples };
    (window as unknown as { __loudnessSamples: typeof state }).__loudnessSamples = state;
    const tick = (): void => {
      if (!state.running) return;
      const now = window.__ordTestPreview!.snapshot();
      const node = document.querySelector<HTMLElement>(hint);
      samples.push({
        at: performance.now(),
        playing: now.playing,
        waiting: now.loudnessWait,
        soundMs: now.audio.ms,
        gain: now.audio.normalization,
        hint: node !== null && !node.hidden && (node.textContent ?? '') !== '',
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, HINT);
}

async function stopSampling(): Promise<Sample[]> {
  return page.evaluate(() => {
    const state = (
      window as unknown as { __loudnessSamples: { running: boolean; samples: unknown[] } }
    ).__loudnessSamples;
    state.running = false;
    return state.samples;
  }) as Promise<Sample[]>;
}

/** How late everything reaches the mix worker (in the order it was sent), ms: a slow computer, so that the wait can be looked at. */
const SONG_LATE_MS = 4000;
/** The time of the map's last circle, ms: a song whose loudness is not nothing. */
const MAP_MS = 5 * 60_000;

/** A studio just opened on a play that was never measured, with the page sized for the screenshots. */
async function openFresh(): Promise<void> {
  app = await launchWithLongMap(async (launched) => {
    // The mix worker (the guess at the loudness, the measure, the mixing) gets its messages late.
    await launched.page.evaluate((late) => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
        const call = () => (post as (...args: unknown[]) => void).call(this, message, ...rest);
        if ((message as { type?: string } | null)?.type !== 'link') setTimeout(call, late);
        else call();
      } as typeof post;
    }, SONG_LATE_MS);
  }, MAP_MS);
  page = app.page;
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
  await untilValue(
    () => page.evaluate(() => window.__ordTestPreview?.snapshot().ready ?? false),
    Boolean,
    { timeoutMs: 60_000 },
  );
}

/** As quick as a hand: a seek to a part of the play, and Play. */
async function seekAndPlay(): Promise<void> {
  await page.evaluate(() => {
    window.__ordTestPreview!.seekFrame(60 * 6);
    window.__ordTestPreview!.play();
  });
}

describe('the sound of the preview and its loudness gain', () => {
  describe('Play right after a seek', () => {
    beforeAll(openFresh, 300_000);
    afterAll(async () => {
      await app?.launched.close();
    });

    it('waits for the gain, then sounds at it and never at full level', async () => {
      await startSampling();
      await seekAndPlay();
      // The hint, if play waits (the header is drawn a few times a second).
      const shown = await page
        .waitForSelector(HINT, { state: 'visible', timeout: 5000 })
        .then(() => true)
        .catch(() => false);
      if (shown) {
        await mkdir(screenshotDir, { recursive: true });
        await saveShot(page.locator('.studio-monhead'), 'loudness-wait-hint');
        await saveShot(page, 'loudness-wait-page');
      }
      await waitForPreview(page, (now) => now.audio.ms !== null && now.audio.ms > 6000, 60_000);
      // The sound keeps playing a moment longer, so that the samples show it going on.
      await playedFor(page, 300);
      const samples = await stopSampling();
      const started = samples.findIndex((sample) => sample.soundMs !== null);
      expect(started).toBeGreaterThan(0);
      // Until the sound was there, play waited: nothing moved and the hint was on.
      const before = samples.slice(0, started);
      expect(before.some((sample) => sample.waiting)).toBe(true);
      // The header is drawn a few times a second, so the hint follows the wait a moment late.
      expect(before.some((sample) => sample.waiting && sample.hint)).toBe(true);
      // The sound never played at full level: the gain was told before it started. (It may change
      // when the measure of the whole mix replaces the guess, so only 1 is ruled out.)
      expect(samples[started]!.gain).not.toBe(1);
      expect(samples.slice(started).every((sample) => sample.gain !== 1)).toBe(true);
      // And the hint is gone once it plays.
      expect(samples.slice(started + 2).some((sample) => sample.hint)).toBe(false);
      await page.evaluate(() => window.__ordTestPreview!.pause());
      expect(shown).toBe(true);
    }, 120_000);
  });

  describe('a pause while Play waits', () => {
    beforeAll(openFresh, 300_000);
    afterAll(async () => {
      await app?.launched.close();
    });

    it('cancels it: nothing sounds, the hint goes, and the playhead stays', async () => {
      await startSampling();
      await seekAndPlay();
      expect(await page.evaluate(() => window.__ordTestPreview!.snapshot().loudnessWait)).toBe(
        true,
      );
      await page.evaluate(() => window.__ordTestPreview!.pause());
      const now = await page.evaluate(() => window.__ordTestPreview!.snapshot());
      expect(now.playing).toBe(false);
      expect(now.loudnessWait).toBe(false);
      // The gain comes (it is the guess that tells it; a play that was not cancelled would be
      // released then), and then long enough for a mixing that is late by `SONG_LATE_MS` to have
      // begun: the sound must not start by itself.
      await untilValue(
        () => page.evaluate(() => window.__ordTestPreview!.snapshot().audio.normalization),
        (gain) => gain !== 1,
        { timeoutMs: 60_000, intervalMs: 50 },
      );
      // A quiet time, longer than the delay of the mix worker: the sound must not start by itself.
      await quietFor(SONG_LATE_MS + 1500);
      const samples = await stopSampling();
      expect(samples.every((sample) => sample.soundMs === null)).toBe(true);
      expect(samples.at(-1)!.hint).toBe(false);
      const last = await page.evaluate(() => window.__ordTestPreview!.snapshot());
      expect(last.playing).toBe(false);
      expect(last.time).toBeGreaterThan(5900);
      expect(last.time).toBeLessThan(6100);
    }, 120_000);
  });
});
