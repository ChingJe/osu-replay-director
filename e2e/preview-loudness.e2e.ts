// End-to-end check of the studio's loudness normalisation on a project of 12 minutes (a synthetic
// map played by Auto): the sound is brought to the target at once from the song while the whole
// mix is measured, the Master says how far the measure is, the gain is then corrected, a new
// target or switching the normalisation off and on needs no new measure, nor does an edit that
// leaves the sound alone, and the project file keeps the measure for the next time it is opened.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { waitForInspector } from './inspector.ts';
import { placeElement } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';
import { saveShot, appendShotNote } from './shots.ts';
import { quietFor, untilValue } from './timing.ts';

/** The time of the map's last circle, ms. */
const LAST_MS = 12 * 60_000;
const RESULT = '[data-mixer="loudness-result"]';
const MIXER = '[data-studio="mixer"]';
const MEASURED =
  /^Measured (-?\d+\.\d) LUFS · ([+-]?\d+\.\d) dB(?: → -?\d+\.\d LUFS \(peak-limited\))?$/;

let launched: LaunchedApp;
let page: Page;

/** What the Loudness line said, and the gain the sound had when it said it. */
interface Said {
  readonly text: string;
  readonly gain: number;
  /** The page's clock, ms, when the line said it. */
  readonly at: number;
}

/** Writes a measurement down where the run's report is made from. */
async function note(line: string): Promise<void> {
  await appendShotNote('preview-loudness-notes.txt', line);
}

/** Records what the line says every time it changes, with the gain the sound has at that moment. */
async function watch(): Promise<void> {
  await page.evaluate((result) => {
    const seen: Said[] = [];
    const record = (): void => {
      const text = document.querySelector(result)?.textContent;
      if (text && text !== seen.at(-1)?.text) {
        seen.push({
          text,
          gain: window.__ordTestPreview!.snapshot().audio.normalization,
          at: performance.now(),
        });
      }
    };
    new MutationObserver(record).observe(document.body, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    (window as unknown as { __said: Said[] }).__said = seen;
    record();
  }, RESULT);
}

const said = (): Promise<Said[]> =>
  page.evaluate(() => (window as unknown as { __said: Said[] }).__said);
const gain = (): Promise<number> =>
  page.evaluate(() => window.__ordTestPreview!.snapshot().audio.normalization);
const dB = (linear: number): number => 20 * Math.log10(linear);

async function showMixer(): Promise<void> {
  await page.click('[data-tl-tab="mixer"]');
  await page.waitForSelector(MIXER, { state: 'visible' });
}

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap(async () => {}, LAST_MS));
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await showMixer();
  await watch();
}, 900_000);

afterAll(async () => {
  await launched?.close();
});

describe('the loudness of a long project', () => {
  it('is brought to the target at once from the song, says how far the measure is, then corrects the gain', async () => {
    const started = performance.now();
    // The Master line while the mix is being measured.
    await page.waitForFunction(
      (selector) => /^Measuring… \d+ %$/.test(document.querySelector(selector)?.textContent ?? ''),
      RESULT,
      { timeout: 600_000, polling: 100 },
    );
    await saveShot(page.locator('[data-mixer-master]'), 'pf-loudness-measuring');
    const seen = await untilValue(said, (all) => all.some((entry) => MEASURED.test(entry.text)), {
      timeoutMs: 600_000,
      intervalMs: 250,
    });
    const took = performance.now() - started;
    const first = seen[0]!.at;
    const guessed = seen.find((entry) => entry.gain !== 1);
    const done = seen.find((entry) => MEASURED.test(entry.text))!;
    await note(
      `first measure: ${seen.map((entry) => `${entry.text} [gain ${entry.gain.toFixed(3)}]`).join(' | ')}; the gain left 1 (the song's guess) after ${guessed === undefined ? 'never' : (guessed.at - first).toFixed(0)} ms, the line said Measured after ${(done.at - first).toFixed(0)} ms, polled ${took} ms after the studio opened`,
    );
    const measuring = seen.filter((entry) => entry.text.startsWith('Measuring'));
    // It said how far the measure was, and the sound was brought to a gain from the song meanwhile.
    expect(measuring.some((entry) => /\d+ %/.test(entry.text))).toBe(true);
    expect(measuring.some((entry) => entry.gain !== 1)).toBe(true);
    // The measure corrects it: the gain is the one the line says.
    const last = seen.at(-1)!;
    expect(dB(last.gain)).toBeCloseTo(Number(MEASURED.exec(last.text)![2]), 0);
    await saveShot(page.locator('[data-mixer-master]'), 'pf-loudness-measured');
  }, 900_000);

  it('keeps the measure in the project file', async () => {
    const stored = await untilValue(
      async () => (await savedProject(page)).project.loudness,
      (loudness) => loudness !== null,
      { timeoutMs: 20_000 },
    );
    expect(stored!.key).toMatch(/^[0-9a-f]{64}$/);
    expect(Number.isFinite(stored!.lufs)).toBe(true);
  });

  it('works the gain out again at once for another target, with no new measure', async () => {
    const before = await gain();
    const count = (await said()).length;
    await page.fill('[data-field="master-target"]', '-23');
    // The page's long tasks from here on, with where they were against the Enter (diagnosis).
    await page.evaluate(() => {
      const w = window as unknown as { __long: { at: number; ms: number }[] };
      w.__long = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          w.__long.push({ at: entry.startTime, ms: entry.duration });
      }).observe({ entryTypes: ['longtask'] });
    });
    // The line says the new gain in the same step that tells the sound, so when it changes is when
    // the gain does, even if the page is busy for long after that. What is checked is the order
    // of what the page does, not how long it takes (which is the computer's): the line changes
    // in the animation frame that follows the Enter, which a frame requested at the Enter comes
    // after. (A frame's callbacks run in the order they were requested, and the studio asked for
    // its own long before the Enter.)
    const enterAt = await page.evaluate((selector) => {
      const w = window as unknown as { __order: string[]; __lineAt: number | null };
      w.__order = [];
      w.__lineAt = null;
      const node = document.querySelector(selector)!;
      const was = node.textContent;
      new MutationObserver(() => {
        if (w.__lineAt === null && node.textContent !== was) {
          w.__lineAt = performance.now();
          w.__order.push('line');
        }
      }).observe(node, { childList: true, characterData: true, subtree: true });
      document.addEventListener(
        'keydown',
        (event) => {
          if (event.key !== 'Enter') return;
          w.__order.push('enter');
          requestAnimationFrame(() => w.__order.push('frame'));
        },
        { capture: true, once: true },
      );
      return performance.now();
    }, RESULT);
    const asked = performance.now();
    await page.keyboard.press('Enter');
    // The time to the sound is the sound's own gain changing, not the project being written to disk.
    const after = await untilValue(gain, (value) => value !== before, {
      timeoutMs: 5000,
      intervalMs: 10,
    });
    const took = performance.now() - asked;
    const order = await untilValue(
      () => page.evaluate(() => (window as unknown as { __order: string[] }).__order),
      (events) => events.includes('frame'),
      { timeoutMs: 5000, intervalMs: 10 },
    );
    const long = await page.evaluate(
      () => (window as unknown as { __long: { at: number; ms: number }[] }).__long,
    );
    const lineAt = await page.evaluate(
      () => (window as unknown as { __lineAt: number | null }).__lineAt,
    );
    await note(
      `the line (and the gain) changed ${lineAt === null ? 'never' : (lineAt - enterAt).toFixed(0)} ms after the Enter, in the order ${order.join(', ')}`,
    );
    // At the Enter's own frame, not after other work in the middle of it (the cards made for the
    // first time, say): the line changed before the next frame was drawn.
    expect(order).toEqual(['enter', 'line', 'frame']);
    await note(
      `long tasks after the Enter: ${long.map((t) => `+${(t.at - enterAt).toFixed(0)} ms for ${t.ms.toFixed(0)} ms`).join(', ')}`,
    );
    await savedWhen(page, (timeline) => timeline.master.targetLufs === -23);
    await note(
      `a target change took ${took} ms to reach the sound: gain ${before.toFixed(3)} -> ${after.toFixed(3)}`,
    );
    // A quieter target: a lower gain (the peak ceiling held the one for -14 LUFS back).
    expect(dB(after)).toBeLessThan(dB(before));
    const lines = (await said()).slice(count);
    expect(lines.some((entry) => entry.text.startsWith('Measuring'))).toBe(false);
    expect(lines.some((entry) => MEASURED.test(entry.text))).toBe(true);
    await page.fill('[data-field="master-target"]', '-14');
    await page.keyboard.press('Enter');
    await savedWhen(page, (timeline) => timeline.master.targetLufs === -14);
  });

  it('needs no measure to switch the normalisation off and on again', async () => {
    const before = await gain();
    const count = (await said()).length;
    await page.click('[data-switch="master-normalize"]');
    await savedWhen(page, (timeline) => !timeline.master.normalize);
    await untilValue(gain, (value) => value === 1, { timeoutMs: 5000, intervalMs: 20 });
    await page.click('[data-switch="master-normalize"]');
    await savedWhen(page, (timeline) => timeline.master.normalize);
    const back = await untilValue(gain, (value) => value !== 1, {
      timeoutMs: 5000,
      intervalMs: 20,
    });
    expect(back).toBeCloseTo(before, 6);
    const lines = (await said()).slice(count);
    await note(`off and on again: ${lines.map((entry) => entry.text).join(' | ')}`);
    expect(lines.some((entry) => entry.text.startsWith('Measuring'))).toBe(false);
    // The line is back as it was (the observer saw the same text again, which is no change).
    expect(MEASURED.test((await page.textContent(RESULT)) ?? '')).toBe(true);
  });

  it('does not measure again for an edit of the picture', async () => {
    const count = (await said()).length;
    await page.click('[data-tl-tab="timeline"]');
    const timeline = await savedTimeline(page);
    for (const group of timeline.groups.filter((entry) => entry.collapsed)) {
      await page.click(`[data-group-head="${group.id}"] [data-act="collapse"]`);
    }
    const element = timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element')!;
    await page.click(`[data-clip="${element.id}"]`);
    await waitForInspector(page, element.id);
    await placeElement(page, element.id, 40, 30);
    await showMixer();
    await quietFor(1500);
    expect(await page.textContent(RESULT)).toMatch(MEASURED);
    expect((await said()).slice(count).some((entry) => entry.text.startsWith('Measuring'))).toBe(
      false,
    );
  });

  it('has the measure at once when the project is opened again', async () => {
    await openStudioWith(
      page,
      false,
      () => undefined,
      () => {},
    );
    await showMixer();
    await watch();
    await waitForPreview(page, (now) => now.ready);
    const seen = await untilValue(said, (all) => all.some((entry) => MEASURED.test(entry.text)), {
      timeoutMs: 5000,
      intervalMs: 50,
    });
    await note(
      `opened again: ${seen.map((entry) => `${entry.text} [gain ${entry.gain.toFixed(3)}]`).join(' | ')}`,
    );
    expect(seen.some((entry) => entry.text.startsWith('Measuring'))).toBe(false);
    expect(seen.find((entry) => MEASURED.test(entry.text))!.gain).not.toBe(1);
  });
});
