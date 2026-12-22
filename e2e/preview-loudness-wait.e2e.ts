// End-to-end check that the studio's sound does not start before its loudness gain is known: right
// after the studio opens, a seek to somewhere in the play and a press on Play must not sound at
// full level and drop once the gain arrives. Play waits (the monitor says "Measuring loudness…"),
// the sound starts by itself at the gain, and a pause while it waits cancels it.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { playedFor, waitForPreview } from './preview-rig.ts';
import { flushSaves } from './saved.ts';
import { saveShot } from './shots.ts';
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

/** The time of the map's last circle, ms: a song whose loudness is not nothing. */
const MAP_MS = 5 * 60_000;

/**
 * Keeps from the mix worker (the guess at the loudness, the measure, the mixing) all that is sent to
 * it until `releaseMixWorker`: a computer so slow that the wait can be looked at.
 */
async function holdMixWorker(): Promise<void> {
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage as (...args: unknown[]) => void;
    const held: (() => void)[] = [];
    let holding = true;
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      const call = (): void => post.call(this, message, ...rest);
      if (holding && (message as { type?: string } | null)?.type !== 'link') held.push(call);
      else call();
    } as typeof Worker.prototype.postMessage;
    (window as unknown as { __releaseMixWorker: () => void }).__releaseMixWorker = () => {
      holding = false;
      for (const call of held.splice(0)) call();
    };
  });
}

const releaseMixWorker = (): Promise<void> =>
  page.evaluate(() =>
    (window as unknown as { __releaseMixWorker: () => void }).__releaseMixWorker(),
  );

/** The studio just opened on a play whose loudness neither the page nor the project knows. */
async function openUnmeasured(first: boolean): Promise<void> {
  if (!first) {
    await flushSaves(page);
    await page.reload();
  }
  await holdMixWorker();
  await openStudioWith(
    page,
    first,
    () => undefined,
    (project) => {
      project.loudness = null;
    },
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

beforeAll(async () => {
  app = await launchWithLongMap(async () => {}, MAP_MS);
  page = app.page;
}, 300_000);

afterAll(async () => {
  await app?.launched.close();
});

describe('the sound of the preview and its loudness gain', () => {
  it('waits for the gain after a seek and Play, then sounds at it and never at full level', async () => {
    await openUnmeasured(true);
    await startSampling();
    await seekAndPlay();
    await page.waitForSelector(HINT, { state: 'visible' });
    await saveShot(page.locator('.studio-monhead'), 'loudness-wait-hint');
    await saveShot(page, 'loudness-wait-page');
    await releaseMixWorker();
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
    // And the hint goes, a moment late as well, and stays away.
    const gone = samples.findIndex((sample, i) => i >= started && !sample.hint);
    expect(gone).toBeGreaterThan(0);
    expect(samples.slice(gone).some((sample) => sample.hint)).toBe(false);
    await page.evaluate(() => window.__ordTestPreview!.pause());
  }, 300_000);

  it('stays silent after a pause while Play waits: the hint goes, and the playhead stays', async () => {
    await openUnmeasured(false);
    await startSampling();
    await seekAndPlay();
    expect(await page.evaluate(() => window.__ordTestPreview!.snapshot().loudnessWait)).toBe(true);
    await page.evaluate(() => window.__ordTestPreview!.pause());
    const now = await page.evaluate(() => window.__ordTestPreview!.snapshot());
    expect(now.playing).toBe(false);
    expect(now.loudnessWait).toBe(false);
    await releaseMixWorker();
    // The gain comes: it is the guess that tells it, and a play that was not cancelled would be
    // released then.
    await untilValue(
      () => page.evaluate(() => window.__ordTestPreview!.snapshot().audio.normalization),
      (gain) => gain !== 1,
      { timeoutMs: 60_000, intervalMs: 50 },
    );
    // The sound must not start by itself.
    await quietFor(1500);
    const samples = await stopSampling();
    expect(samples.every((sample) => sample.soundMs === null)).toBe(true);
    expect(samples.at(-1)!.hint).toBe(false);
    const last = await page.evaluate(() => window.__ordTestPreview!.snapshot());
    expect(last.playing).toBe(false);
    expect(last.time).toBeGreaterThan(5900);
    expect(last.time).toBeLessThan(6100);
  }, 300_000);
});
