// End-to-end check that a practice computes its stars and pp with a helper of its own, which ends
// when the practice is left while the user's goes on; and that without a helper it starts as before.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { describeWithHelperBuild, helperExecutable } from '../test-support/helper.ts';
import { appProcessId } from './close-app.ts';
import { invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { practise, reloaded } from './practising.ts';
import { MAX_LISTING_MS, programProcesses } from './processes.ts';
import { openAutoPlay } from './studio-elements.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;
const measured: string[] = [];

/** The helpers this app started: those of the tests that run beside it are the same program. */
async function helpers(): Promise<number[]> {
  const app = await appProcessId(launched.app);
  const found = await programProcesses(path.basename(helperExecutable()), helperExecutable());
  return found
    .filter((entry) => entry.parent === app)
    .map((entry) => entry.pid)
    .sort((a, b) => a - b);
}

async function residentMb(pid: number): Promise<string> {
  if (process.platform !== 'linux') return 'not measured';
  const status = await readFile(`/proc/${pid}/status`, 'utf8');
  const kb = Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? Number.NaN);
  return `${(kb / 1024).toFixed(1)} MB`;
}

async function stars(): Promise<(number | null)[]> {
  const sets = await invoke(page, 'library.listBeatmapSets', {});
  return sets.flatMap((set) => set.difficulties.map((difficulty) => difficulty.starRating));
}

async function replayPp(): Promise<(number | null)[]> {
  const replays = await invoke(page, 'library.listReplays', {});
  return replays.map((replay) => replay.pp ?? null);
}

const known = (values: (number | null)[]) => values.length > 0 && values.every((v) => v !== null);

async function writeTimes(): Promise<void> {
  await mkdir(screenshotDir, { recursive: true });
  await writeFile(path.join(screenshotDir, 'practice-helper-times.txt'), measured.join('\n'));
}

async function keepLog(test: string): Promise<void> {
  const logs = await launched.app.evaluate(({ app }) => app.getPath('logs'));
  await mkdir(screenshotDir, { recursive: true });
  const kept = `practice-helper-${test.replace(/[^a-z]+/gi, '-')}.log`;
  await copyFile(path.join(logs, 'ord.log'), path.join(screenshotDir, kept));
}

beforeEach(({ task, onTestFailed }) => {
  onTestFailed(() => keepLog(task.name));
});

afterAll(async () => {
  await launched?.close();
  if (measured.length > 0) await writeTimes();
});

describeWithHelperBuild('practising with the helper', () => {
  let users: number[];
  let practices: number;

  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await openAutoPlay(launched);
    await untilValue(stars, known, { timeoutMs: 60_000 });
    users = await helpers();
    expect(users).toHaveLength(1);
  }, 180_000);

  it('computes the samples’ stars and pp with a helper of its own', async () => {
    const took = await practise(page);
    const startedAt = performance.now();
    await untilValue(stars, (values) => known(values) && values.length === 2, {
      timeoutMs: 60_000,
    });
    await untilValue(replayPp, (values) => known(values) && values.length === 2, {
      timeoutMs: 60_000,
    });
    const running = await helpers();
    const added = running.filter((pid) => !users.includes(pid));
    expect(added).toHaveLength(1);
    expect(running).toEqual(expect.arrayContaining(users));
    practices = added[0]!;
    measured.push(`With the helper, start as the page sees it: ${took} ms.`);
    measured.push(
      `Stars and pp of the samples known ${Math.round(performance.now() - startedAt)} ms after that.`,
    );
    measured.push(`The practice's helper: ${await residentMb(practices)} resident.`);
    measured.push(`The user's helper: ${await residentMb(users[0]!)} resident.`);
  }, 180_000);

  it(
    'ends that helper when the practice is left, and keeps the user’s',
    async () => {
      const navigated = page.waitForEvent('framenavigated');
      await page.keyboard.press('Escape');
      await navigated;
      await reloaded(page);
      await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      expect(
        await untilValue(helpers, (pids) => !pids.includes(practices), {
          timeoutMs: MAX_LISTING_MS * 2,
          intervalMs: 250,
        }),
      ).toEqual(users);
      const logs = await launched.app.evaluate(({ app }) => app.getPath('logs'));
      const text = await readFile(path.join(logs, 'ord.log'), 'utf8');
      measured.push(...text.split('\n').filter((line) => /Practice (started|left) in/.test(line)));
    },
    MAX_LISTING_MS * 4,
  );

  it('starts as before without a helper, with no stars', async () => {
    await launched.close();
    launched = await launchApp(undefined, ({ tempDir }) => ({
      ORD_HELPER_PATH: path.join(tempDir, 'no-helper'),
    }));
    page = launched.page;
    await page.waitForSelector('#beatmap-sets[data-state="ready"]', { timeout: 60_000 });
    const took = await practise(page);
    measured.push(`Without a helper, start as the page sees it: ${took} ms.`);
    expect(await stars()).toEqual([null, null]);
    expect(await helpers()).toEqual([]);
  }, 180_000);
});
