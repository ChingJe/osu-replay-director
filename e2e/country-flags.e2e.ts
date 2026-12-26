// End-to-end check of the country shown as its flag, on a synthetic map played by Auto: `Shown as`
// stands under `Country` in the Player section and is greyed while no country is drawn, it belongs
// to the clip it is set on, and the frames an export writes have the flag of the one clip and the
// code of the other, and the preview draws them as the export does.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { elementClipsOf } from '@ord/core/edit';
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { exportFramesDir, extractFrame, runExport } from './export-run.ts';
import { waitForInspector } from './inspector.ts';
import { comparePreviewWithExport, glowTolerance, onFrameGrid } from './preview-rig.ts';
import { savedProjectWhen } from './saved.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  savedElementClips,
  openAutoStudio,
  playerJob,
  quickJob,
  frameRange,
  selectClip,
} from './studio-elements.ts';
import { markAt } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;
let first: string;
let second: string;

/** The green of the flag of Bangladesh: nothing else in the video is this colour. */
const FLAG_GREEN = [0, 106, 78] as const;

const ROW = '[data-studio="inspector"] [data-prop="option:countryAs"]';

async function addPlayerInfo(): Promise<string> {
  const known = new Set((await savedElementClips(page)).map((clip) => clip.id));
  const refused = await page.evaluate(async () => {
    const live = window.__ordTestProject!()!;
    const timeline = (
      live.project as { timeline: { video: { clips: { kind: string; start: number }[] }[] } }
    ).timeline;
    const play = timeline.video
      .flatMap((track) => track.clips)
      .find((c) => c.kind === 'playfield')!;
    return window.__ordTestEdit!({ op: 'addElement', type: 'playerInfo', at: play.start });
  });
  if (refused !== null) throw new Error(`addElement was refused: ${refused}`);
  const found = await untilValue(
    async () => (await savedElementClips(page)).filter((clip) => !known.has(clip.id)),
    (clips) => clips.length > 0,
    { timeoutMs: 30_000 },
  );
  return found[0]!.id;
}

async function edit(op: Record<string, unknown>): Promise<void> {
  const refused = await page.evaluate((given) => window.__ordTestEdit!(given as never), op);
  if (refused !== null) throw new Error(`The edit was refused: ${refused}`);
}

async function shownAs(id: string): Promise<unknown> {
  return (await savedElementClips(page)).find((clip) => clip.id === id)?.options.countryAs;
}

/** How many pixels of the frame at `seconds` of `file`, in `crop` (ffmpeg's), are the flag's green. */
function greenPixels(file: string, seconds: number, crop: string): number {
  const result = spawnSync(
    FFMPEG,
    ['-v', 'error', '-ss', String(seconds), '-i', file, '-frames:v', '1'].concat([
      '-vf',
      `crop=${crop}`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ]),
    { maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
  const frame = result.stdout;
  let count = 0;
  for (let at = 0; at + 2 < frame.length; at += 3) {
    if (
      Math.abs(frame[at]! - FLAG_GREEN[0]) < 30 &&
      Math.abs(frame[at + 1]! - FLAG_GREEN[1]) < 30 &&
      Math.abs(frame[at + 2]! - FLAG_GREEN[2]) < 30
    ) {
      count++;
    }
  }
  return count;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  first = await addPlayerInfo();
  second = await addPlayerInfo();
  // Below the first, not over it: both are drawn, and neither hides the other.
  await edit({ op: 'setProperty', clip: second, property: 'position', at: null, value: [0, 400] });
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('a country shown as its flag', () => {
  it('is greyed under Country while no country is drawn', async () => {
    await selectClip(page, first);
    await waitForInspector(page, [first]);
    // Auto has no country.
    expect(await page.locator(`${ROW}.studio-row--off`).count()).toBe(1);
    await edit({ op: 'setPlayer', clips: [first, second], field: 'country', value: 'BD' });
    await untilValue(
      () => page.locator(`${ROW}.studio-row--off`).count(),
      (count) => count === 0,
    );
    // Once, in the Player section and not among the style's options as well.
    expect(await page.locator(ROW).count()).toBe(1);
  });

  it('belongs to the clip it is set on', async () => {
    await page.locator(`${ROW} [data-value="code"]`).click();
    await untilValue(
      () => shownAs(first),
      (value) => value === 'code',
    );
    expect(await shownAs(second)).toBe('flag');
  });

  it('reaches the frames an export writes: the flag of one clip, the code of the other', async () => {
    const job = await playerJob(page);
    const clip = elementClipsOf(job.timeline).find((entry) => entry.id === second)!;
    const range = frameRange(clip.start, clip.start + 1000);
    const out = path.join(launched.tempDir, 'out');
    const mixed = await runExport(page, quickJob(job, out, 'mixed', range));
    expect(mixed.error).toBeNull();
    const flags = structuredClone(job) as ExportJob;
    const code = elementClipsOf(flags.timeline).find((entry) => entry.id === first)!;
    code.options = { ...code.options, countryAs: 'flag' };
    const both = await runExport(page, quickJob(flags, out, 'both', range));
    expect(both.error).toBeNull();

    const at = 0.5;
    const file = (item: { fileName?: string }) => path.join(out, item.fileName!);
    for (const [name, item] of [
      ['mixed', mixed],
      ['both', both],
    ] as const) {
      extractFrame(file(item), at, path.join(exportFramesDir('country-flags'), `${name}.png`));
    }
    const whole = 'iw:ih:0:0';
    const one = greenPixels(file(mixed), at, whole);
    const two = greenPixels(file(both), at, whole);
    expect(one).toBeGreaterThan(40);
    // The other flag is as large again: the clip left as it was is drawn as it was.
    expect(two).toBeGreaterThan(one * 1.8);
    expect(two).toBeLessThan(one * 2.2);
    expect(launched.consoleErrors).toEqual([]);
  });

  it('is in the preview as the export draws it', async () => {
    const clip = elementClipsOf((await playerJob(page)).timeline).find(
      (entry) => entry.id === second,
    )!;
    await markAt(page, clip.start + 1000, 'KeyI');
    await markAt(page, clip.start + 1500, 'KeyO');
    const saved = await savedProjectWhen(page, ({ project }) => {
      const { in: from, out } = project.inOut;
      return from !== null && out !== null && out > from;
    });
    const { inOut } = saved.project;
    const span = inOut.out! - inOut.in!;
    const { unequal } = await comparePreviewWithExport(page, inOut.in!, {
      scenarios: [{ name: 'a flag and a code', at: onFrameGrid(span / 2) }],
      span,
      ...glowTolerance(200),
    });
    expect(unequal).toEqual([]);
    expect(launched.consoleErrors).toEqual([]);
  });

  it('stands under the country of the thumbnail too', async () => {
    const row = '.thumb-insp [data-prop="option:countryAs"]';
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.click('.thumb-insp [data-tab="data"]');
    await page.waitForSelector(`${row}.studio-row--off`);
    await page.click('.thumb-insp [data-select="player-country"] .select__btn');
    await page.click('.thumb-insp [data-select="player-country"] [role="option"][data-value="BD"]');
    await page.waitForSelector(`${row}:not(.studio-row--off)`);
    await page.click(`${row} [data-value="code"]`);
    await savedProjectWhen(page, (saved) =>
      JSON.stringify(saved.project.thumbnail).includes('"countryAs":"code"'),
    );
    expect(launched.consoleErrors).toEqual([]);
  });
});
