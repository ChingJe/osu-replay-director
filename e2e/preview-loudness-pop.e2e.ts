// End-to-end check of the sound the studio's preview really outputs (the worklet's samples, read
// by the test build's tap) while the loudness of the mix is measured again after an edit: no
// block of it may be louder than the steady sound around it when the measure finishes or when
// playing starts during a measure.
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { wavFile } from '../test-support/wav.ts';
import { screenshotDir, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  FRAME_MS,
  dragFaderSlowly,
  playStart,
  playedFor,
  previewDrained,
  previewStatus,
  waitForFrame,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedTimeline } from './timeline-parts.ts';
import { addedSound, bumps, eventTimes } from './tap-analysis.ts';
import type { Recording } from './tap-analysis.ts';

const LAST_MS = 60_000;
/** The map's circles are 400 ms apart: 40 blocks of 10 ms. */
const BEAT_BLOCKS = 40;
/**
 * How far above the same moment of the beat before and after a block may be, dB. The hit sounds
 * vary by up to about 6 dB between beats; the pops that were heard in a recording are 12 dB or
 * more above the sound.
 */
const POP_DB = 8;
/**
 * How far above the same play without the edit the sound may be at any 30 ms, dB. A pop heard in
 * a recording is 12 dB or more; the same play twice differs by up to about 3 dB at an
 * unaligned start.
 */
const ADDED_DB = 6;
const RESULT = '[data-mixer="loudness-result"]';
const MEASURED = /^Measured /;

let launched: LaunchedApp;
let page: Page;
let gameId = '';

async function note(line: string): Promise<void> {
  const { appendFile, mkdir } = await import('node:fs/promises');
  const folder = process.env.ORD_E2E_SHOTS_DIR ?? screenshotDir;
  await mkdir(folder, { recursive: true });
  await appendFile(path.join(folder, 'preview-loudness-pop-notes.txt'), `${line}\n`);
}

const lineText = (): Promise<string> =>
  page.evaluate((selector) => document.querySelector(selector)?.textContent ?? '', RESULT);

async function waitLine(test: (text: string) => boolean, timeout = 120_000): Promise<void> {
  await until(lineText, test, { timeoutMs: timeout, intervalMs: 20 }).catch(async () => {
    throw new Error(`The Loudness line never said the wanted thing; it says "${await lineText()}"`);
  });
}

/** Sets the fader's number box of the game sound's track, as a drag's last step would. */
async function setFader(db: number): Promise<void> {
  await page.fill(`[data-field="mixer-track-${gameId}"]`, String(db));
  await page.keyboard.press('Enter');
}

const startTap = (): Promise<void> => page.evaluate(() => window.__ordTestPreview!.tap.start());
const stopTap = (): Promise<Recording> => page.evaluate(() => window.__ordTestPreview!.tap.stop());

async function report(name: string, whole: Recording, threshold: number): Promise<number> {
  // What the worklet outputs and, after the listening volume, what reaches the speakers.
  const worst = [
    await look(`${name} (worklet)`, whole, threshold),
    await look(
      `${name} (speakers)`,
      { ...whole, rms: whole.finalRms, first: whole.finalFirst },
      threshold,
    ),
  ];
  return Math.max(...worst);
}

async function look(name: string, rec: Recording, threshold: number): Promise<number> {
  const found = bumps(rec, threshold, BEAT_BLOCKS);
  const events = eventTimes(rec);
  await note(`${name}: ${(rec.rms.length / 100).toFixed(1)} s recorded`);
  await note(`${name}: events ${events.map((e) => `${e.at.toFixed(3)} ${e.label}`).join(' | ')}`);
  for (const bump of found) {
    await note(
      `${name}: bump at ${bump.at.toFixed(2)} s, ${bump.excess.toFixed(1)} dB above the sound around, ${bump.level.toFixed(1)} dBFS`,
    );
  }
  const norms = rec.norms.filter((_, i) => i % 200 === 0);
  await note(`${name}: norm gain every ~0.5 s ${norms.map(([, n]) => n.toFixed(3)).join(' ')}`);
  return found.length === 0 ? 0 : Math.max(...found.map((bump) => bump.excess));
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
  // A listening volume well below full, as a user has it: a sound that skips it is then loud.
  await page.evaluate(() => {
    const slider = document.querySelector<HTMLInputElement>('[data-studio="listen-volume"]')!;
    slider.value = '22';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // The audio output of a real computer is behind the stream by tens of milliseconds.
  const latency = Number(process.env.ORD_POP_LATENCY ?? 0);
  await page.evaluate((seconds) => {
    Object.defineProperty(AudioContext.prototype, 'outputLatency', { get: () => seconds });
  }, latency);
}, 600_000);

afterAll(async () => {
  await launched?.close();
});

describe('the sound that is output when a loudness measure finishes', () => {
  it('has no block louder than the steady sound around it while a fader is moved in steps', async () => {
    await startTap();
    await page.evaluate(() => window.__ordTestPreview!.play());
    await playedFor(page, 1500);
    for (const db of [-1, -2, -3, -4]) {
      await setFader(db);
      await waitLine((text) => text.startsWith('Measuring'), 20_000).catch(() => {});
      await waitLine((text) => MEASURED.test(text));
      await playedFor(page, 1200);
    }
    await page.evaluate(() => window.__ordTestPreview!.pause());
    // The sound that was already queued is still heard for a moment, and the tap records it.
    await previewDrained(page);
    const worst = await report('fader steps', await stopTap(), POP_DB);
    expect(worst).toBeLessThan(POP_DB);
  }, 300_000);

  it('has none when playing starts during a measure', async () => {
    await startTap();
    await setFader(-5);
    await waitLine((text) => text.startsWith('Measuring'), 20_000).catch(() => {});
    await page.evaluate(() => window.__ordTestPreview!.play());
    await waitLine((text) => MEASURED.test(text));
    await playedFor(page, 1500);
    await page.evaluate(() => window.__ordTestPreview!.pause());
    // The sound that was already queued is still heard for a moment, and the tap records it.
    await previewDrained(page);
    const worst = await report('play during a measure', await stopTap(), POP_DB);
    expect(worst).toBeLessThan(POP_DB);
  }, 300_000);

  /**
   * Plays from the start of the gameplay (the cards before it are silent) for `ms`, doing `during`
   * meanwhile, and gives what was output.
   */
  async function record(ms: number, during: () => Promise<void>): Promise<Recording> {
    const start = playStart(await savedTimeline(page));
    const frame = Math.round(start / FRAME_MS);
    await page.evaluate((index) => window.__ordTestPreview!.seekFrame(index), frame);
    await waitForFrame(page, frame);
    await startTap();
    await page.evaluate(() => window.__ordTestPreview!.play());
    await during();
    // The play is recorded up to video time `ms`, whatever `during` took.
    await until(
      () => previewStatus(page),
      (now) => now.time >= start + ms,
      { timeoutMs: 120_000, intervalMs: 50 },
    );
    await page.evaluate(() => window.__ordTestPreview!.pause());
    await previewDrained(page);
    return stopTap();
  }

  it('adds no sound when a fader is dragged slowly during playing', async () => {
    // The same play with nothing edited is what the sound is compared with: a drag is a run of
    // small edits that each start a measure again while the play is heard.
    const control = await record(12_000, async () => {});
    const test = await record(12_000, async () => {
      await playedFor(page, 2500);
      await dragFaderSlowly(page, gameId, 40, 150);
      await waitLine((text) => MEASURED.test(text));
    });
    const speakers = (rec: Recording): Recording => ({
      ...rec,
      rms: rec.finalRms,
      first: rec.finalFirst,
    });
    const found = [
      ...addedSound(control, test, ADDED_DB),
      ...addedSound(speakers(control), speakers(test), ADDED_DB).map((added) => ({
        ...added,
        at: -added.at,
      })),
    ];
    await note(
      `drag: events ${eventTimes(test)
        .map((event) => `${event.at.toFixed(3)} ${event.label}`)
        .join(' | ')}`,
    );
    for (const added of found) {
      await note(
        `drag: added sound at ${added.at.toFixed(2)} s: ${added.excess.toFixed(1)} dB, ${added.level.toFixed(1)} dBFS`,
      );
    }
    expect(found).toEqual([]);
  }, 300_000);
});
