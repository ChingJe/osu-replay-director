// The leaderboards of an app without the osu! API: one nobody chose a source for lists the
// library's replays, one of the website draws the play alone and without a rank, the rows added to
// it stand among it, and an export draws the frame the preview shows.
import type { AddedRow } from '@ord/core';
import type { ElementClip, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { waitForInspector } from './inspector.ts';
import {
  FRAME_MS,
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewHash,
  tightRange,
  waitForPreview,
} from './preview-rig.ts';
import type { Comparison } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import type { PreviewApp } from './preview-setup.ts';
import { savedClipIdsOfType, savedElementClip, selectClip } from './studio-elements.ts';
import { untilValue } from './timing.ts';

const INSPECTOR = '[data-studio="inspector"]';
const LIST = `${INSPECTOR} [data-studio="rows-list"]`;
const LISTED = `${LIST} [data-row]:not([data-row="live"])`;

/** One row above any play and one below, whether the board is by pp or by score. */
const ROWS: readonly AddedRow[] = [
  { id: 'low', name: 'Player one', score: 0, accuracy: 0.5, combo: 1, mods: '', pp: 0 },
  { id: 'high', name: 'Player two', score: 9e10, accuracy: 1, combo: 999, mods: 'HD', pp: 90_000 },
];

let app: PreviewApp;
let page: Page;
/** The frame looked at, and the marks of an export of it. */
let frameAt = 0;
let marks: { start: number; comparison: Comparison };
let first = '';
let second = '';

async function edit(...edits: TimelineEdit[]): Promise<void> {
  for (const one of edits) {
    const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied), one);
    if (refused !== null) throw new Error(`${one.op} was refused: ${refused}`);
  }
}

/** What the preview draws at the frame looked at, from the project as it is now. */
async function picture(): Promise<string> {
  await previewHash(page, frameAt + 10 * FRAME_MS);
  return previewHash(page, frameAt);
}

function listedNames(): Promise<string[]> {
  return page.$$eval(`${LISTED} .studio-rows__name`, (names) =>
    names.map((name) => (name.textContent ?? '').trim()),
  );
}

async function select(id: string): Promise<void> {
  await selectClip(page, id);
  await waitForInspector(page, [id]);
  await page.waitForSelector(LIST);
}

const rowsOf = async (id: string): Promise<ElementClip['rows']> =>
  (await savedElementClip(page, id)).rows;

beforeAll(async () => {
  app = await launchWithLongMap();
  page = app.page;
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => {
      const from = onFrameGrid(playStart(project.timeline) + 4000);
      marks = tightRange(from, { span: 2000, scenarios: [{ name: 'added rows', at: 1000 }] });
      frameAt = from + 1000;
      project.inOut = { in: marks.start, out: marks.start + marks.comparison.span };
    },
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  first = (await savedClipIdsOfType(page, 'leaderboard'))[0]!;
  await edit({
    op: 'addElement',
    type: 'leaderboard',
    at: (await savedElementClip(page, first)).start,
  });
  const ids = await untilValue(
    () => savedClipIdsOfType(page, 'leaderboard'),
    (found) => found.length === 2,
    { timeoutMs: 30_000 },
  );
  second = ids.find((id) => id !== first)!;
  await edit({ op: 'setProperty', clip: second, property: 'position', at: null, value: [900, 0] });
}, 300_000);

afterAll(async () => {
  await app?.launched.close();
});

const shownSource = (): Promise<string | null> =>
  page.getAttribute(
    `${INSPECTOR} [data-segmented="leaderboard-scores-from"] [aria-checked="true"]`,
    'data-value',
  );
const livePlace = (): Promise<string | null> =>
  page.textContent(`${LIST} [data-row="live"] .studio-rows__place`);

describe('a leaderboard without the osu! API', () => {
  it('lists the library’s replays until Website is chosen, for that clip alone', async () => {
    await select(first);
    expect(await shownSource()).toBe('local');
    expect((await savedElementClip(page, first)).options).not.toHaveProperty('scoresFrom');
    await picture();
    await expect.poll(livePlace).toBe('1');
    await page.click(
      `${INSPECTOR} [data-segmented="leaderboard-scores-from"] [data-value="osuWebsite"]`,
    );
    await untilValue(
      () => savedElementClip(page, first),
      ({ options }) => options.scoresFrom === 'osuWebsite',
    );
    await picture();
    await expect.poll(livePlace).toBe('–');
    await select(second);
    expect(await shownSource()).toBe('local');
    expect((await savedElementClip(page, second)).options).not.toHaveProperty('scoresFrom');
  });
});

describe('the rows added to a leaderboard without the osu! API', () => {
  it('are drawn for that clip alone, listed with their places and edited as any other', async () => {
    const without = await picture();
    await select(first);
    expect(await listedNames()).toEqual([]);

    await edit(...ROWS.map((row): TimelineEdit => ({ op: 'addRows', clips: [first], row })));
    await untilValue(listedNames, (names) => names.length === ROWS.length);
    const drawn = await picture();
    expect(drawn).not.toBe(without);
    await expect
      .poll(() =>
        page.$$eval(`${LIST} [data-row]`, (rows) =>
          rows.map((row) => [
            row.getAttribute('data-row'),
            row.querySelector('.studio-rows__place')!.textContent,
          ]),
        ),
      )
      .toEqual([
        ['a:high', '1'],
        ['live', '2'],
        ['a:low', '3'],
      ]);

    await select(second);
    expect(await listedNames()).toEqual([]);
    expect(await rowsOf(second)).toBeUndefined();

    await select(first);
    await page.click(`${LISTED}[data-row="a:low"] .studio-rows__name`);
    const name = `${INSPECTOR} [data-prop="rows:name"] [data-field="row-name"]`;
    await page.fill(name, 'Player three');
    await page.locator(name).blur();
    await untilValue(listedNames, (names) => names[1] === 'Player three');
    expect(await picture()).not.toBe(drawn);

    // Unticked, the rows are still listed; without them the play is alone, as before.
    for (const id of ['a:high', 'a:low']) await page.click(`${LISTED}[data-row="${id}"] input`);
    await untilValue(
      () => rowsOf(first),
      (rows) => ['a:high', 'a:low'].every((id) => rows?.edits[id]?.shown === false),
    );
    expect(await listedNames()).toHaveLength(ROWS.length);
    expect(await picture()).toBe(without);
    for (const id of ['a:high', 'a:low']) await page.click(`${LISTED}[data-row="${id}"] input`);
    await untilValue(
      () => rowsOf(first),
      (rows) => ['a:high', 'a:low'].every((id) => rows?.edits[id]?.shown === undefined),
    );
  }, 300_000);

  it('are in the export as in the preview', async () => {
    const drawn = await picture();
    const { unequal, job } = await comparePreviewWithExport(page, marks.start, marks.comparison);
    expect(job.online).toMatchObject({ beatmap: null, player: null });
    expect(unequal).toEqual([]);
    expect(app.render.errors).toEqual([]);
    // The frame compared is one the rows are in.
    await edit({ op: 'resetRows', clips: [first] });
    expect(await picture()).not.toBe(drawn);
  }, 600_000);
});
