// End-to-end check of the fields of a row of scores in the inspector, on a synthetic map and its
// replay with the osu! API answered by made-up data (see fake-online.ts). A row of a leaderboard
// and a best score of a results card each list the same nine fields; the plus button of a
// leaderboard adds a row with the values the play ends on, which leaves the play's place at its
// end as it was; on the cards of the application the difficulty, the accuracy and the combo of a
// best score are greyed (disabled, with the reason, and so is their own reset) while "Reset the
// score" still clears what was typed for them; a cover typed for a best score is drawn, and the
// card is drawn as before once it is reset; and of two results cards, one given a style that
// draws the difficulty can type it while the other's stays greyed and its picture the same.
// The last test saves pictures of the two editors, for a look by eye.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cardClipsOf } from '@ord/core/edit';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { scenePackFile } from '../test-support/scene-pack.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { settledBox } from './layout.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openSyntheticReplayStudio, savedElementClips, selectClip } from './studio-elements.ts';
import { rulerBox, savedWhen, selectClipAndShow, xOfTime } from './timeline-parts.ts';
import { chooseStyleMenuItem } from './style-menu.ts';

let launched: LaunchedApp;
let page: Page;
let picture: string;
let board: string;

/** The players of the website's board (fictional), best first. */
const PLAYERS: readonly (readonly [string, number])[] = [
  ['Fake Rival A', 420],
  ['Fake Rival B', 310],
  ['Fake Rival C', 200],
  ['Fake Rival D', 95],
  ['Fake Rival E', 41],
  ['Fake Rival F', 12],
];
/** The best scores of the made-up player (fictional): a title and its pp, best first. */
const BEST: readonly (readonly [string, number])[] = [
  ['Fake Song One', 300],
  ['Fake Song Two', 200],
  ['Fake Song Three', 60],
];
const INSPECTOR = '[data-studio="inspector"]';
const ROWS = `${INSPECTOR} [data-studio="rows-list"]`;
const TOP = `${INSPECTOR} [data-studio="top-plays-list"]`;
/** The row of a field of the selected rows of a leaderboard, and of the selected best scores. */
const ROW_FIELD = (name: string): string => `${INSPECTOR} [data-prop="rows:${name}"]`;
const TOP_FIELD = (name: string): string => `${INSPECTOR} [data-prop="topPlays:${name}"]`;
const OFF_TIP = 'This clip’s style does not draw it.';
const PACK_ID = 'example:results.best';
/** The styles of a leaderboard the application has. */
const BOARD_STYLES = ['classic', 'compact', 'avatar', 'card', 'arc', 'block', 'hairline', 'arcade'];

/** Makes `edit` in the open studio as a control does; fails when it is refused. */
async function edit(change: unknown): Promise<void> {
  const refused = await page.evaluate((one) => window.__ordTestEdit!(one as never), change);
  if (refused !== null) throw new Error(`The edit was refused: ${refused}`);
}

/** The rows the saved project has for the leaderboard. */
async function rowsOf(id = board): Promise<ElementClip['rows']> {
  return (await savedElementClips(page)).find((clip) => clip.id === id)?.rows;
}

/** The results cards of the saved project, in time order. */
async function resultsCards(): Promise<SceneClip[]> {
  const { timeline } = (await savedProject(page)).project;
  return cardClipsOf(timeline).filter((card) => card.scene === 'results') as SceneClip[];
}

/** The best scores the saved results card `id` (the first when not given) has changes for. */
async function topPlaysOf(id?: string): Promise<SceneClip['topPlays']> {
  const cards = await resultsCards();
  return (id === undefined ? cards[0]! : cards.find((card) => card.id === id)!).topPlays;
}

/** The names of the fields listed under a list (`rows`, `topPlays`), top to bottom, with their labels. */
function listedFields(list: 'rows' | 'topPlays'): Promise<{ name: string; label: string }[]> {
  return page.$$eval(
    `${INSPECTOR} .studio-player-field`,
    (rows, prefix) =>
      rows
        .filter((row) => (row.getAttribute('data-prop') ?? '').startsWith(prefix))
        .map((row) => ({
          name: row.getAttribute('data-prop')!.slice(prefix.length),
          label: row.querySelector('.studio-row__label')?.textContent ?? '',
        })),
    `${list}:`,
  );
}

/** Moves the pointer onto the middle of `selector` and reads the tip that shows. */
async function tipOf(selector: string): Promise<string> {
  const box = await settledBox(page.locator(selector));
  await page.mouse.move(box.x - 40, box.y - 40);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  const tip = page.locator('.tooltip.is-open');
  await tip.waitFor({ timeout: 5000 });
  return (await tip.textContent()) ?? '';
}

/** The monitor's picture hash once it is exact. */
async function monitorHash(): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
}

/** The monitor's hash once it is other than `before` (a change is drawn on a frame after it). */
function hashOtherThan(before: string): Promise<string> {
  return untilValue(monitorHash, (hash) => hash !== before, { timeoutMs: 30_000 });
}

/** Selects the leaderboard `id` and has its Rows list drawn, with the website's scores. */
async function showBoard(id = board): Promise<void> {
  await selectClip(page, id);
  await waitForInspector(page, [id]);
  await page.waitForSelector(ROWS);
  await untilValue(
    () => page.locator(`${ROWS} [data-row^="s:"]`).count(),
    (count) => count === PLAYERS.length,
  );
}

/** Selects the results card `selector` and has its Top plays list and its picture drawn. */
async function showCard(selector = '[data-clip="results"]'): Promise<void> {
  await selectClipAndShow(page, selector);
  await waitForInspector(page);
  await page.waitForSelector(TOP);
  await page.waitForSelector('[data-studio="monitor"][data-scene="Results"]');
  await untilValue(
    () => page.locator(`${TOP} [data-row^="s:"]`).count(),
    (count) => count === BEST.length,
  );
}

/** Puts the playhead at video time `ms` with a click on the ruler. */
async function seek(ms: number): Promise<void> {
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
}

/** What the replay's own row of the Rows list says now: its place and its value. */
async function liveRow(): Promise<{ place: string; value: string }> {
  // Both are read from one draw of the line: the place and the value change together.
  return page.$eval(`${ROWS} [data-row="live"]`, (line) => ({
    place: line.querySelector('.studio-rows__place')?.textContent ?? '',
    value: line.querySelector('.studio-rows__value')?.textContent ?? '',
  }));
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  const folder = path.join(launched.tempDir, 'pictures');
  await mkdir(folder, { recursive: true });
  picture = path.join(folder, 'Cover.png');
  await writeFile(picture, solidPng(160, 90, [255, 0, 255, 255]));
  await fakeOnlineAnswers(launched, { players: PLAYERS, topPlays: BEST });
  await openSyntheticReplayStudio(launched);
  board = (await savedElementClips(page)).find((clip) => clip.type === 'leaderboard')!.id;
  // Arc draws every value of a row.
  await edit({ op: 'setLook', clips: [board], styleId: 'builtin:leaderboard.arc' });
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describe('the fields of a row of a leaderboard clip', () => {
  it('are nine, the same for every row', async () => {
    await showBoard();
    await page.click(`${ROWS} [data-row="s:1"] .studio-rows__name`);
    await page.waitForSelector(`${ROW_FIELD('name')} [data-field="row-name"]`);
    expect(await listedFields('rows')).toEqual([
      { name: 'name', label: 'Name' },
      { name: 'avatar', label: 'Picture' },
      { name: 'grade', label: 'Grade' },
      { name: 'mods', label: 'Mods' },
      { name: 'accuracy', label: 'Accuracy' },
      { name: 'combo', label: 'Combo' },
      { name: 'misses', label: 'Misses' },
      { name: 'pp', label: 'pp' },
      { name: 'score', label: 'Score' },
    ]);
    // The numbers are written as the lists write them; a row of the website cannot be deleted.
    const shows = async (name: string): Promise<string | null> =>
      page.getAttribute(`${ROW_FIELD(name)} [data-field="row-${name}"]`, 'placeholder');
    expect(await shows('accuracy')).toMatch(/^\d+\.\d\d%$/);
    expect(await shows('combo')).toMatch(/^[\d,]+x$/);
    expect(await shows('score')).toMatch(/^\d{1,3}(,\d{3})+$/);
    expect(await shows('mods')).toBe('NM');
    const remove = page.locator(`${INSPECTOR} [data-studio="rows-delete"]`);
    expect(await remove.isDisabled()).toBe(true);
    expect(await remove.getAttribute('data-tip')).toBe(
      'Only a row you added can be deleted; untick a row to leave it off',
    );
    // A grade and a number of misses are typed and written on the clip.
    await page.click(`${ROW_FIELD('grade')} .select__btn`);
    await page.click(`${ROW_FIELD('grade')} [role="option"][data-value="A"]`);
    await untilValue(rowsOf, (rows) => rows?.edits['s:1']?.grade === 'A');
    await waitForInspector(page);
    await page.fill(`${ROW_FIELD('misses')} [data-field="row-misses"]`, '7');
    await page.locator(`${ROW_FIELD('misses')} [data-field="row-misses"]`).blur();
    await untilValue(rowsOf, (rows) => rows?.edits['s:1']?.misses === 7);
    expect((await rowsOf())!.edits['s:1']).toEqual({ grade: 'A', misses: 7 });
    await page.click(`${INSPECTOR} [data-studio="rows-reset-row"]`);
    await untilValue(rowsOf, (rows) => rows === undefined);
  });

  it('adds a row with the values the play ends on, which leaves the place of the play at its end as it was', async () => {
    await showBoard();
    const clip = (await savedElementClips(page)).find((entry) => entry.id === board)!;
    const end = clip.start + clip.duration - 100;
    // Early in the play its value is still low.
    await seek(clip.start + 300);
    const early = await untilValue(liveRow, (row) => row.value !== '' && row.value !== '—');
    await page.click(`${INSPECTOR} [data-studio="rows-add"]`);
    // What is said of the place is read at once: a notice goes away by itself.
    const notice = await page.textContent('.toast .msg:has-text("Added.")');
    const rows = await untilValue(rowsOf, (own) => own?.added.length === 1);
    const added = rows!.added[0]!;
    expect(added.name).toBe('New player');
    expect(added.pp).toBeGreaterThan(Number(early.value));
    expect(added.grade).toBeDefined();
    expect(added.misses).toBeDefined();
    // At the end of the play the play shows the very value the row was added with, and stands
    // right above the row.
    await seek(end);
    const withRow = await untilValue(liveRow, (row) => row.value === added.pp!.toFixed(1), {
      timeoutMs: 30_000,
    });
    const order = await page.$$eval(`${ROWS} [data-row]`, (lines) =>
      lines.map((line) => line.getAttribute('data-row')),
    );
    expect(order[order.indexOf('live') + 1]).toBe(`a:${added.id}`);
    // What was said when the row was added, early in the play, is the place at its end.
    expect(notice).toBe(`Added. The player’s place at the end stays #${withRow.place}.`);
    // The row added can be deleted.
    expect(await page.isEnabled(`${INSPECTOR} [data-studio="rows-delete"]`)).toBe(true);
    // Without the row the play has the same place there.
    await page.click(`${INSPECTOR} [data-studio="rows-reset"]`);
    await untilValue(rowsOf, (own) => own === undefined);
    await untilValue(
      () => page.locator(`${ROWS} [data-row^="a:"]`).count(),
      (count) => count === 0,
    );
    const without = await untilValue(liveRow, (row) => row.value === withRow.value);
    expect(Number(withRow.place)).toBeGreaterThan(1);
    expect(withRow.place).toBe(without.place);
  });
});

describe('the fields of a best score of a results card clip', () => {
  let card = '';
  let plain = '';

  it('are nine, the same for every score', async () => {
    await showCard();
    card = (await resultsCards())[0]!.id;
    plain = await monitorHash();
    await page.click(`${TOP} [data-row="s:9000"] .studio-rows__name`);
    await page.waitForSelector(`${TOP_FIELD('title')} [data-field="top-title"]`);
    expect(await listedFields('topPlays')).toEqual([
      { name: 'title', label: 'Beatmap' },
      { name: 'version', label: 'Difficulty' },
      { name: 'cover', label: 'Cover' },
      { name: 'grade', label: 'Grade' },
      { name: 'mods', label: 'Mods' },
      { name: 'accuracy', label: 'Accuracy' },
      { name: 'combo', label: 'Combo' },
      { name: 'pp', label: 'pp' },
      { name: 'date', label: 'Date' },
    ]);
  });

  it('has the difficulty, the accuracy and the combo greyed on a card of the application, with the reason', async () => {
    for (const name of ['version', 'accuracy', 'combo']) {
      expect(await page.isDisabled(`${TOP_FIELD(name)} [data-field="top-${name}"]`), name).toBe(
        true,
      );
      expect(await tipOf(TOP_FIELD(name)), name).toBe(OFF_TIP);
    }
    for (const name of ['title', 'mods', 'pp', 'date']) {
      expect(await page.isDisabled(`${TOP_FIELD(name)} [data-field="top-${name}"]`), name).toBe(
        false,
      );
    }
    expect(await page.isDisabled(`${TOP_FIELD('grade')} .select__btn`)).toBe(false);
    expect(await page.isDisabled(`${TOP_FIELD('cover')} [data-asset-pick="cover"]`)).toBe(false);
  });

  it('has the reset of a greyed field off, and clears what was typed for it with the reset of the score', async () => {
    // A value typed while a style drew it (written here as an edit: the field cannot be typed in).
    await edit({
      op: 'setTopPlays',
      changes: [{ clip: card, row: 's:9000', set: { accuracy: 0.5, title: 'Typed Song' } }],
    });
    await untilValue(topPlaysOf, (own) => own?.edits['s:9000']?.accuracy === 0.5);
    await waitForInspector(page);
    const field = `${TOP_FIELD('accuracy')} [data-field="top-accuracy"]`;
    await untilValue(
      () => page.inputValue(field),
      (value) => value === '50.00%',
    );
    expect(await page.isDisabled(field)).toBe(true);
    expect(await page.isDisabled(`${INSPECTOR} [data-studio="top-plays-reset-accuracy"]`)).toBe(
      true,
    );
    // The reset of a typed field the card draws is on.
    expect(await page.isDisabled(`${INSPECTOR} [data-studio="top-plays-reset-title"]`)).toBe(false);
    expect(await page.isVisible(`${INSPECTOR} [data-studio="top-plays-reset-title"]`)).toBe(true);
    await page.click(`${INSPECTOR} [data-studio="top-plays-reset-row"]`);
    await untilValue(topPlaysOf, (own) => own === undefined);
    await untilValue(monitorHash, (hash) => hash === plain, { timeoutMs: 30_000 });
  });

  it('draws a cover typed for a score, and the card as it was once the cover is reset', async () => {
    await answerImportDialog(launched.app, [picture]);
    await page.click(`${TOP_FIELD('cover')} [data-asset-pick="cover"]`);
    await untilValue(
      topPlaysOf,
      (own) => own?.edits['s:9000']?.cover?.asset?.name === 'Cover.png',
      {
        timeoutMs: 30_000,
      },
    );
    await hashOtherThan(plain);
    // The framing of the cover has room in the panel: its button ends inside the field's row.
    const field = await settledBox(page.locator(TOP_FIELD('cover')));
    const reframe = await settledBox(
      page.locator(`${TOP_FIELD('cover')} [data-studio="player-reframe-cover"]`),
    );
    expect(reframe.x + reframe.width).toBeLessThanOrEqual(field.x + field.width);
    await saveShot(page, 'score-row-cover');
    await page.click(`${INSPECTOR} [data-studio="top-plays-reset-cover"]`);
    await untilValue(topPlaysOf, (own) => own === undefined);
    await untilValue(monitorHash, (hash) => hash === plain, { timeoutMs: 30_000 });
  });

  it('frames the covers of two scores selected together: one number into both, the other values kept', async () => {
    const coverOf = async (row: string) => (await topPlaysOf())?.edits[row]?.cover?.frame;
    const field = (part: 'x' | 'y' | 'scale') =>
      `${TOP_FIELD('cover')} [data-field="player-${part}-cover"]`;
    const typeInto = async (selector: string, text: string): Promise<void> => {
      await page.fill(selector, text);
      await page.locator(selector).blur();
    };
    await page.click(`${TOP} [data-row="s:9000"] .studio-rows__name`);
    await page
      .locator(`${TOP} [data-row="s:9001"] .studio-rows__name`)
      .click({ modifiers: ['Control'] });
    await waitForInspector(page);
    await answerImportDialog(launched.app, [picture]);
    await page.click(`${TOP_FIELD('cover')} [data-asset-pick="cover"]`);
    for (const row of ['s:9000', 's:9001']) {
      await untilValue(
        () => coverOf(row),
        (frame) => frame !== undefined,
        { timeoutMs: 30_000 },
      );
    }
    // Zoom one of them alone: the two scores now differ in their scale.
    await page.click(`${TOP} [data-row="s:9001"] .studio-rows__name`);
    await waitForInspector(page);
    await typeInto(field('scale'), '200');
    await untilValue(
      () => coverOf('s:9001'),
      (frame) => frame?.scale === 2,
    );
    await page.click(`${TOP} [data-row="s:9000"] .studio-rows__name`);
    await page
      .locator(`${TOP} [data-row="s:9001"] .studio-rows__name`)
      .click({ modifiers: ['Control'] });
    await waitForInspector(page);
    await page.waitForSelector(field('y'));
    expect(await page.getAttribute(field('scale'), 'placeholder')).toBe('Mixed');
    await typeInto(field('y'), '40');
    await untilValue(
      () => coverOf('s:9000'),
      (frame) => frame?.y === 0.4,
    );
    expect(await coverOf('s:9000')).toEqual({ x: 0, y: 0.4, scale: 1 });
    expect(await coverOf('s:9001')).toEqual({ x: 0, y: 0.4, scale: 2 });
    await saveShot(page, 'score-row-cover-two-scores');
    await page.click(`${INSPECTOR} [data-studio="top-plays-reset-cover"]`);
    await untilValue(topPlaysOf, (own) => own === undefined);
  });

  it('is judged for each card alone: a card whose style draws the difficulty types it, the other’s stays greyed and its picture the same', async () => {
    await page.keyboard.press('Control+KeyK');
    const split = await savedWhen(
      page,
      (timeline) => cardClipsOf(timeline).filter((entry) => entry.scene === 'results').length === 2,
    );
    const [first, second] = cardClipsOf(split)
      .filter((entry) => entry.scene === 'results')
      .map((entry) => entry.id) as [string, string];
    await showCard(`[data-clip="${second}"]`);
    const secondBefore = await monitorHash();
    // The first card takes a style that draws the difficulty of a best score.
    await showCard(`[data-clip="${first}"]`);
    const file = path.join(launched.tempDir, 'best.ordstyle');
    await writeFile(file, scenePackFile('results', { name: 'best', topPlays: true }));
    await answerImportDialog(launched.app, [file]);
    await chooseStyleMenuItem(page, 'import-style-pack');
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    const cards = await resultsCards();
    expect(cards.find((entry) => entry.id === first)!.styleId).toBe(PACK_ID);
    expect(cards.find((entry) => entry.id === second)!.styleId).not.toBe(PACK_ID);
    const firstBefore = await monitorHash();
    await page.click(`${TOP} [data-row="s:9000"] .studio-rows__name`);
    const field = `${TOP_FIELD('version')} [data-field="top-version"]`;
    await page.waitForSelector(field);
    expect(await page.isDisabled(field)).toBe(false);
    await page.fill(field, 'Typed Difficulty');
    await page.locator(field).blur();
    await untilValue(
      () => topPlaysOf(first),
      (own) => own?.edits['s:9000']?.version === 'Typed Difficulty',
    );
    // The card that draws the difficulty is drawn with the one typed.
    await hashOtherThan(firstBefore);
    expect(await topPlaysOf(second)).toBeUndefined();
    // The other card: the field is greyed as before, and its picture is the one it had.
    await showCard(`[data-clip="${second}"]`);
    await page.click(`${TOP} [data-row="s:9000"] .studio-rows__name`);
    await page.waitForSelector(field);
    expect(await page.isDisabled(field)).toBe(true);
    expect(await tipOf(TOP_FIELD('version'))).toBe(OFF_TIP);
    await untilValue(monitorHash, (hash) => hash === secondBefore, { timeoutMs: 30_000 });
    expect(await topPlaysOf(second)).toBeUndefined();
  });
});

describe('the look of the fields', () => {
  /** A picture of the inspector with the fields of the selected rows in view. */
  async function shot(name: string, last: string): Promise<void> {
    await page.locator(last).scrollIntoViewIfNeeded();
    // The pointer is off the panel, so that no tooltip covers a field.
    await page.mouse.move(2, 2);
    await page.locator('.tooltip.is-open').waitFor({ state: 'detached' });
    await saveShot(page.locator(INSPECTOR), name, { stable: [last] });
  }

  it('is saved for every style of leaderboard, for two leaderboards at once and for a results card', async () => {
    // Tall enough for the list and the nine fields under it.
    await page.setViewportSize({ width: 1600, height: 1500 });
    // The playhead is in the leaderboard, so that the list has the places the board draws.
    const shown = (await savedElementClips(page)).find((entry) => entry.id === board)!;
    await seek(shown.start + shown.duration * 0.6);
    for (const style of BOARD_STYLES) {
      await edit({ op: 'setLook', clips: [board], styleId: `builtin:leaderboard.${style}` });
      await showBoard();
      await page.click(`${ROWS} [data-row="s:1"] .studio-rows__name`);
      await page.waitForSelector(ROW_FIELD('score'));
      await shot(`score-rows-board-${style}`, ROW_FIELD('score'));
    }
    // What a greyed field says under the pointer (the last style draws no picture).
    expect(await tipOf(ROW_FIELD('avatar'))).toBe(OFF_TIP);
    await saveShot(page.locator(INSPECTOR), 'score-rows-board-greyed-tip');
    // A second leaderboard of another style: both selected, two rows that differ selected.
    const clip = (await savedElementClips(page)).find((entry) => entry.id === board)!;
    const at = Math.round((clip.start + clip.duration / 2) / (1000 / 60)) * (1000 / 60);
    await edit({ op: 'split', clips: [board], at, alone: true });
    const boards = (await savedElementClips(page))
      .filter((entry) => entry.type === 'leaderboard')
      .map((entry) => entry.id);
    expect(boards).toHaveLength(2);
    await edit({ op: 'setLook', clips: [boards[0]!], styleId: 'builtin:leaderboard.classic' });
    await edit({ op: 'setLook', clips: [boards[1]!], styleId: 'builtin:leaderboard.card' });
    await selectClip(page, boards[0]!);
    await page
      .locator(`[data-clip="${boards[1]!}"]`)
      .first()
      .click({ modifiers: ['Control'] });
    await waitForInspector(page, boards);
    await page.waitForSelector(ROWS);
    await page.click(`${ROWS} [data-row="s:1"] .studio-rows__name`);
    await page
      .locator(`${ROWS} [data-row="s:2"] .studio-rows__name`)
      .click({ modifiers: ['Control'] });
    await page.waitForSelector(ROW_FIELD('score'));
    // Card draws the accuracy and Classic does not: it can be typed, and is written to both.
    const accuracy = `${ROW_FIELD('accuracy')} [data-field="row-accuracy"]`;
    expect(await page.isDisabled(accuracy)).toBe(false);
    expect(
      await page.getAttribute(`${ROW_FIELD('name')} [data-field="row-name"]`, 'placeholder'),
    ).toBe('Mixed');
    // Neither draws the combo.
    expect(await page.isDisabled(`${ROW_FIELD('combo')} [data-field="row-combo"]`)).toBe(true);
    await shot('score-rows-board-two-clips', ROW_FIELD('score'));
    await page.fill(accuracy, '91.5');
    await page.locator(accuracy).blur();
    for (const id of boards) {
      await untilValue(
        () => rowsOf(id),
        (rows) => rows?.edits['s:1']?.accuracy === 0.915 && rows.edits['s:2']?.accuracy === 0.915,
      );
    }

    // A results card of the application: a typed value in a greyed field, and the date being typed.
    const cards = await resultsCards();
    const plainCard = cards.find((entry) => entry.styleId !== PACK_ID)!;
    await edit({
      op: 'setTopPlays',
      changes: [{ clip: plainCard.id, row: 's:9001', set: { accuracy: 0.5, grade: 'A' } }],
    });
    await showCard(`[data-clip="${plainCard.id}"]`);
    await page.click(`${TOP} [data-row="s:9001"] .studio-rows__name`);
    const date = `${TOP_FIELD('date')} [data-field="top-date"]`;
    await page.waitForSelector(date);
    await page.click(date);
    await page.keyboard.type('2024-02-');
    await shot('score-rows-top-plays-date', TOP_FIELD('date'));
    await page.keyboard.type('29');
    await page.locator(date).blur();
    await untilValue(
      () => topPlaysOf(plainCard.id),
      (own) => own?.edits['s:9001']?.date === Date.UTC(2024, 1, 29),
    );
    await shot('score-rows-top-plays', TOP_FIELD('date'));
    // The card of the made-up style, which draws the beatmap and the difficulty of a score only.
    const packCard = cards.find((entry) => entry.styleId === PACK_ID)!;
    await showCard(`[data-clip="${packCard.id}"]`);
    await page.click(`${TOP} [data-row="s:9000"] .studio-rows__name`);
    await page.waitForSelector(date);
    await shot('score-rows-top-plays-pack', TOP_FIELD('date'));
    expect(launched.consoleErrors).toEqual([]);
  });
});
