// End-to-end checks of the loudness of the studio's preview while the play runs and the mix
// changes. The three parts each start their own app, because each needs a different one (a real
// play, a long play with a pure tone for a song, a play whose mix worker is slowed down and whose
// loudness was never measured):
//  - the loudness measured while a track's fader is dragged slowly during playing, on a real play:
//    every measure that finishes is that of the mix as it stands, the one a measure made while
//    nothing else moves gives for the same fader setting;
//  - the sound the studio's preview really outputs (the worklet's samples, read by the test
//    build's tap) while the loudness of the mix is measured again after an edit: no block of it
//    may be louder than the steady sound around it when the measure finishes, when playing
//    starts during a measure, or when a fader is dragged during playing;
//  - the studio's sound does not start before its loudness gain is known: right after the studio
//    opens, a seek to somewhere in the play and a press on Play must not sound at full level and
//    drop once the gain arrives. Play waits (the monitor says "Measuring loudness…"), the sound
//    starts by itself at the gain, and a pause while it waits cancels it.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { random } from '../test-support/random.ts';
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
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { firstStableReplay, openReal } from './real-studio.ts';
import type { Real } from './real-studio.ts';
import { saveShot } from './shots.ts';
import { addedSound, bumps, eventTimes } from './tap-analysis.ts';
import type { Recording } from './tap-analysis.ts';
import { savedTimeline } from './timeline-parts.ts';
import { playFor, quietFor, spacedBy } from './timing.ts';

describe('the loudness measured while faders are moved on a real play', () => {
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
        // The reference: what each fader setting measures with nothing else going on.
        const grid: [number, number][] = [];
        for (let db = -4; db >= -16; db -= 1) {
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
        for (const k of [
          1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 9, 8, 7, 6, 5, 6, 7, 8, 9, 10, 11, 12, 13,
        ]) {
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
});

describe('the sound output while the loudness is measured', () => {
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
      throw new Error(
        `The Loudness line never said the wanted thing; it says "${await lineText()}"`,
      );
    });
  }

  /** Sets the fader's number box of the game sound's track, as a drag's last step would. */
  async function setFader(db: number): Promise<void> {
    await page.fill(`[data-field="mixer-track-${gameId}"]`, String(db));
    await page.keyboard.press('Enter');
  }

  const startTap = (): Promise<void> => page.evaluate(() => window.__ordTestPreview!.tap.start());
  const stopTap = (): Promise<Recording> =>
    page.evaluate(() => window.__ordTestPreview!.tap.stop());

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
});

describe('the sound of a play right after the studio opens', () => {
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
        Worker.prototype.postMessage = function (
          this: Worker,
          message: unknown,
          ...rest: unknown[]
        ) {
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
    await until(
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
        await until(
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
});
