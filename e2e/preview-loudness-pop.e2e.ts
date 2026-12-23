// End-to-end check of the sound that is output while the studio is open, read by the test build's
// taps. The preview (the worklet's samples) while the loudness of the mix is measured again after
// an edit: no block of it may be louder than the steady sound around it when the measure finishes
// or when playing starts during a measure. The player under the studio, which has an audio output of
// its own (music and hit sounds): it must be silent.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { wavFile } from './wav.ts';
import type { LaunchedApp } from './launch.ts';
import {
  FRAME_MS,
  dragFaderSlowly,
  playStart,
  playedFor,
  previewDrained,
  previewStatus,
  waitForFrame,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedTimeline } from './timeline-parts.ts';
import { addedSound, bumps, eventTimes } from './tap-analysis.ts';
import type { Recording } from './tap-analysis.ts';
import { appendShotNote } from './shots.ts';
import { quietFor, untilValue } from './timing.ts';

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
/** The loudest a player that plays nothing may be. */
const SILENCE = 1e-4;
const RESULT = '[data-mixer="loudness-result"]';
const MEASURED = /^Measured /;

let launched: LaunchedApp;
let page: Page;
let gameId = '';

async function note(line: string): Promise<void> {
  await appendShotNote('preview-loudness-pop-notes.txt', line);
}

const lineText = (): Promise<string> =>
  page.evaluate((selector) => document.querySelector(selector)?.textContent ?? '', RESULT);

async function waitLine(test: (text: string) => boolean, timeout = 120_000): Promise<void> {
  await untilValue(lineText, test, { timeoutMs: timeout, intervalMs: 20 }).catch(async () => {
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

/** Waits until the player (the screen under the studio) has played `ms` more of the beatmap. */
async function playerPlayedFor(ms: number): Promise<void> {
  const time = (): Promise<number> =>
    page.evaluate(() => window.__ordTest!.playback()?.time ?? Number.NaN);
  const wanted = (await time()) + ms;
  await untilValue(time, (now) => now >= wanted, { timeoutMs: 60_000, intervalMs: 50 });
}

/** Presses Play with the key and waits until the preview in the studio is playing. */
async function playWithKey(): Promise<void> {
  await page.keyboard.press('Space');
  await waitForPreview(page, (now) => now.playing);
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
    const player = await playerOutput(async () => {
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
    });
    const worst = await report('fader steps', await stopTap(), POP_DB);
    expect(worst).toBeLessThan(POP_DB);
    expect(player.loudest, 'the player').toBeLessThan(SILENCE);
  }, 300_000);

  it('has none when playing starts during a measure', async () => {
    await startTap();
    const player = await playerOutput(async () => {
      await setFader(-5);
      await waitLine((text) => text.startsWith('Measuring'), 20_000);
      await page.evaluate(() => window.__ordTestPreview!.play());
      await waitLine((text) => MEASURED.test(text));
      await playedFor(page, 1500);
      await page.evaluate(() => window.__ordTestPreview!.pause());
      await previewDrained(page);
    });
    const worst = await report('play during a measure', await stopTap(), POP_DB);
    expect(worst).toBeLessThan(POP_DB);
    expect(player.loudest, 'the player').toBeLessThan(SILENCE);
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
    await untilValue(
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
    let test!: Recording;
    const player = await playerOutput(async () => {
      test = await record(12_000, async () => {
        await playedFor(page, 2500);
        await dragFaderSlowly(page, gameId, 40, 150);
        await waitLine((text) => MEASURED.test(text));
      });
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
    expect(player.loudest, 'the player').toBeLessThan(SILENCE);
  }, 300_000);
});

describe('the player under the open studio', () => {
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
    expect(out.loudest).toBeLessThan(SILENCE);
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
    expect(out.loudest).toBeLessThan(SILENCE);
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
    expect(out.loudest).toBeLessThan(SILENCE);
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
    expect(out.loudest).toBeLessThan(SILENCE);
  }, 300_000);
});
