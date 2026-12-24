// End-to-end check of the layout preset new projects start from, on a synthetic map played by
// Auto (one difficulty for each project made). Settings › Playback lists it in its first row
// (Default, the ten built-in layout presets and the user's that have tracks) and has the switch
// that follows an applied layout preset in its third, on; a choice made there with no project
// open starts the next play never opened; with the switch on a click on a layout preset's row in
// the Layouts tab changes the choice, with it off it does not; saving a layout preset and Revert
// never change it; the two rows of Video export that a layout preset's own rules make useless are
// greyed while it is chosen and free again for a built-in layout preset or Default. The Layouts
// tab marks the row new projects start from with an icon (one row at most), which moves with a
// click on another row while the switch is on, stays while it is off, and follows a change made in
// the settings without a reload.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_LAYOUT_PRESETS } from '@ord/core';
import type { StoredLayoutPreset } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { layoutPresetNamed, savedPrefs, savedProject, savedProjectWhen } from './saved.ts';
import { placeElement, selectClip } from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import {
  FOLLOW_ROW,
  FOLLOW_SWITCH,
  START_ROW,
  VERTICAL_START_ROW,
  chooseStart,
  closeSettings,
  openSettings,
  shownStart,
} from './settings-start-rows.ts';
import { saveShot } from './shots.ts';

const DIFFICULTIES = [
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
] as const;
type Difficulty = (typeof DIFFICULTIES)[number];
const file = (version: string): string =>
  `Synthetic Artist - Synthetic Song (Test Mapper) [${version}].osu`;

const START = START_ROW;
const FOLLOW = FOLLOW_ROW;
const SAVE = 'dialog[data-dialog="layout-preset-save"]';
const REASON_NAME = 'Mine';

let launched: LaunchedApp;
let page: Page;
let mine: StoredLayoutPreset;

/** Opens Auto on difficulty `version` in the player, paused, and the studio on it. */
async function openStudio(version: Difficulty): Promise<void> {
  if (await page.isVisible('.playback')) await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click(`[data-difficulty="${file(version)}"]`);
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  await page.click('[data-tab="layouts"]');
}

/** The id of the layout preset the project of the play open now was made with. */
async function projectStartedFrom(): Promise<string | null> {
  const saved = await savedProjectWhen(page, (project) => 'layoutPresetId' in project.project);
  return saved.project.layoutPresetId as string | null;
}

/** Clicks the row of a layout preset and waits until the status line names it. */
async function clickRow(id: string, name: string): Promise<void> {
  await page.click(`[data-layout-preset="${id}"]`);
  await page.waitForSelector(`[data-layout-preset="${id}"][aria-pressed="true"]`);
  await untilValue(
    () => page.textContent('[data-studio="status"]'),
    (text) => text?.includes(name) === true,
  );
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      ...DIFFICULTIES.map((version) => ({
        name: file(version),
        data: syntheticOsuFile('click.wav', version),
      })),
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describe('the layout preset new projects start from', () => {
  it('lists Default, the built-in layout presets and the user’s with tracks, and saving one chooses none', async () => {
    await openStudio('One');
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector(`${SAVE}[open]`);
    await page.fill(`${SAVE} [data-field="layout-preset-name"]`, REASON_NAME);
    await page.click(`${SAVE} [data-action="confirm"]`);
    await page.waitForSelector(SAVE, { state: 'detached' });
    mine = await layoutPresetNamed(page, REASON_NAME);
    expect(mine.layoutPreset.parts.timeline).toBeDefined();
    // A layout preset of a thumbnail's style alone: no look to start a project from.
    const { tracks: _tracks, ...withoutTracks } = mine.layoutPreset.parts;
    await invoke(page, 'layoutPresets.save', {
      id: null,
      layoutPreset: {
        ...mine.layoutPreset,
        manifest: { ...mine.layoutPreset.manifest, name: 'Thumbnail only' },
        parts: withoutTracks,
      },
    });
    await layoutPresetNamed(page, 'Thumbnail only');
    await openSettings(page, 'playback');
    const rows = await page.$$eval('[data-setting]', (nodes) =>
      nodes.slice(0, 3).map((node) => node.getAttribute('data-setting')),
    );
    expect(rows).toEqual([
      'start-layout-preset',
      'start-vertical-layout-preset',
      'follow-applied-layout-preset',
    ]);
    expect(await page.textContent(`${START} .setting__label, ${START} .setting__text`)).toContain(
      'New projects start from',
    );
    expect(await shownStart(page)).toBe('Default');
    // The layout presets are read when the category opens: the list is final once they are there.
    await page.waitForSelector(`${START} [role="option"][data-value="layoutPreset:${mine.id}"]`, {
      state: 'attached',
    });
    const options = await page.$$eval(`${START} [role="option"]`, (nodes) =>
      nodes.map((node) => node.textContent?.trim()),
    );
    expect(options).toEqual([
      'Default',
      ...BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === undefined).map(({ name }) => name),
      REASON_NAME,
    ]);
    await saveShot(page, 'settings-start-rows');
  });

  it('has the switch on until it is changed, and stores nothing for it then', async () => {
    expect(await page.textContent(`${FOLLOW} .setting__text`)).toContain(
      'Follow the last applied layout preset',
    );
    expect(await page.getAttribute(FOLLOW_SWITCH, 'aria-checked')).toBe('true');
    expect(await savedPrefs(page)).not.toHaveProperty('followAppliedLayoutPreset');
  });

  it('greys the two rows of Video export while a layout preset with rules of its own is chosen', async () => {
    await chooseStart(page, `layoutPreset:${mine.id}`);
    await closeSettings(page);
    await openSettings(page, 'video');
    const intro = '[data-setting="intro-music"]';
    const loudness = '[data-setting="loudness"]';
    for (const row of [intro, loudness]) {
      const control = row === intro ? `${row} [data-segmented] button` : `${row} [data-switch]`;
      expect(await page.locator(control).first().isDisabled(), row).toBe(true);
    }
    expect(await page.getAttribute(`${intro} .setting__label`, 'data-tip')).toBe(
      `“${REASON_NAME}” has its own value. Change it in a project and save the layout preset.`,
    );
    expect(await page.getAttribute(`${loudness} .setting__label`, 'data-tip')).toContain(
      `“${REASON_NAME}” has its own value.`,
    );
    // The values stay as they were.
    expect(await page.getAttribute(`${intro} [data-value="none"]`, 'aria-checked')).toBe('true');
    expect(await page.getAttribute(`${loudness} [data-switch]`, 'aria-checked')).toBe('true');
    await saveShot(page, 'settings-video-greyed');
  });

  it('greys the eight rows a skin part gives new projects, and Default Auto cursor for a cursor part', async () => {
    const parts = mine.layoutPreset.parts;
    expect(parts.skin, 'the saved layout preset has a skin part').toBeDefined();
    expect(parts.cursor, 'the saved layout preset has a cursor part').toBeDefined();
    const skinRows = [
      'skin',
      'show-hit300',
      'cursor-size',
      'automatic-cursor-size',
      'skip-intro',
      'ignore-beatmap-colours',
      'ignore-beatmap-skin',
      'ignore-beatmap-hitsounds',
    ];
    const never = ['background-dim', 'beatmap-video'];
    const save = async (name: string, part: Record<string, unknown>) => {
      await invoke(page, 'layoutPresets.save', {
        id: null,
        layoutPreset: {
          ...mine.layoutPreset,
          manifest: { ...mine.layoutPreset.manifest, name },
          parts: part,
        },
      });
      return layoutPresetNamed(page, name);
    };
    const skinOnly = await save('Skin only', { tracks: parts.tracks, skin: parts.skin });
    const cursorOnly = await save('Cursor only', { tracks: parts.tracks, cursor: parts.cursor });
    /** How many controls of the row there are (the items of an open list left out) and how many are disabled. */
    const controls = (row: string) =>
      page.$$eval(
        `[data-setting="${row}"] .setting__control button, [data-setting="${row}"] .setting__control input`,
        (nodes) => {
          const own = nodes.filter((node) => node.closest('.menu') === null);
          return {
            all: own.length,
            off: own.filter((node) => (node as HTMLButtonElement | HTMLInputElement).disabled)
              .length,
          };
        },
      );
    const reason = (name: string) =>
      `“${name}” has its own value. Change it in a project and save the layout preset.`;

    await openSettings(page, 'playback');
    await chooseStart(page, `layoutPreset:${skinOnly.id}`);
    for (const row of skinRows) {
      const found = await controls(row);
      expect(found.all, row).toBeGreaterThan(0);
      expect(found.off, row).toBe(found.all);
      expect(
        await page.getAttribute(`[data-setting="${row}"] .setting__label`, 'data-tip'),
        row,
      ).toBe(reason('Skin only'));
      expect(await page.locator(`[data-setting="${row}"]`).getAttribute('class'), row).toContain(
        'setting--off',
      );
    }
    for (const row of ['auto-cursor', ...never]) {
      const found = await controls(row);
      expect(found.off, row).toBe(0);
    }
    await saveShot(page, 'settings-playback-skin-part-greyed');

    await chooseStart(page, `layoutPreset:${cursorOnly.id}`);
    const cursor = await controls('auto-cursor');
    expect(cursor.all).toBeGreaterThan(0);
    expect(cursor.off).toBe(cursor.all);
    expect(
      await page.getAttribute('[data-setting="auto-cursor"] .setting__label', 'data-tip'),
    ).toBe(reason('Cursor only'));
    for (const row of [...skinRows, ...never]) {
      expect((await controls(row)).off, row).toBe(0);
    }
    await chooseStart(page, 'default');
    for (const row of [...skinRows, 'auto-cursor', ...never]) {
      expect((await controls(row)).off, row).toBe(0);
    }
    await closeSettings(page);
  });

  it('frees them for a built-in layout preset and for Default', async () => {
    for (const value of ['builtin:showcase', 'default']) {
      await openSettings(page, 'playback');
      await chooseStart(page, value);
      await openSettings(page, 'video');
      expect(
        await page
          .locator('[data-setting="intro-music"] [data-segmented] button')
          .first()
          .isDisabled(),
        value,
      ).toBe(false);
      expect(
        await page.locator('[data-setting="loudness"] [data-switch]').isDisabled(),
        value,
      ).toBe(false);
    }
  });

  it('starts a play never opened from the layout preset chosen with no project open', async () => {
    await openSettings(page, 'playback');
    await chooseStart(page, `layoutPreset:${mine.id}`);
    await closeSettings(page);
    await page.click('[data-tip="Back to the library"]');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    // Chosen in the library's own settings, with no play open at all.
    await openSettings(page, 'playback');
    expect(await shownStart(page)).toBe(REASON_NAME);
    await chooseStart(page, 'builtin:stable-plus');
    await chooseStart(page, `layoutPreset:${mine.id}`);
    await closeSettings(page);
    await openStudio('Two');
    expect(await projectStartedFrom()).toBe(`layoutPreset:${mine.id}`);
  });

  it('shows the layout preset applied by a click on its row, with the switch on', async () => {
    await clickRow('builtin:no-hud', 'No HUD');
    await openSettings(page, 'playback');
    expect(await shownStart(page)).toBe('No HUD');
    await closeSettings(page);
  });

  it('keeps the choice when a layout preset is applied with the switch off', async () => {
    await openSettings(page, 'playback');
    await page.click(FOLLOW_SWITCH);
    expect(await page.getAttribute(FOLLOW_SWITCH, 'aria-checked')).toBe('false');
    await chooseStart(page, 'builtin:showcase');
    await closeSettings(page);
    await clickRow('builtin:stable-plus', 'Stable+');
    await openSettings(page, 'playback');
    expect(await shownStart(page)).toBe('Showcase');
    // Stored, as false, only now that it is off.
    expect((await savedPrefs(page)).followAppliedLayoutPreset).toBe(false);
    await closeSettings(page);
  });

  it('starts a play never opened from the choice, not from the layout preset applied to another project', async () => {
    await openStudio('Three');
    expect(await projectStartedFrom()).toBe('builtin:showcase');
  });

  it('is not changed by saving a layout preset or by Revert, with the switch on', async () => {
    await openSettings(page, 'playback');
    await page.click(FOLLOW_SWITCH);
    expect(await page.getAttribute(FOLLOW_SWITCH, 'aria-checked')).toBe('true');
    expect(await savedPrefs(page)).not.toHaveProperty('followAppliedLayoutPreset');
    await chooseStart(page, 'builtin:no-hud');
    await closeSettings(page);
    // Save the look as another layout preset: the choice stays, and so does the next project.
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector(`${SAVE}[open]`);
    await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'Saved as');
    await page.click(`${SAVE} [data-action="confirm"]`);
    await page.waitForSelector(SAVE, { state: 'detached' });
    const saved = await layoutPresetNamed(page, 'Saved as');
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${saved.id}"][aria-pressed="true"]`,
    );
    // A change to take back with Revert: an element with a box of its own moved.
    const box = elementClipsOf((await savedProject(page)).project.timeline).find(
      (clip) => clip.transform.rect !== null,
    );
    await selectClip(page, box!.id);
    await placeElement(page, box!.id, 120, 90);
    await page.waitForSelector('[data-studio="modified"]');
    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="revert-layout-preset"]');
    await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
    await openSettings(page, 'playback');
    expect(await shownStart(page)).toBe('No HUD');
    await closeSettings(page);
    await openStudio('Four');
    expect(await projectStartedFrom()).toBe('builtin:no-hud');
  });

  it('is not changed by Revert of a project made with a built-in layout preset', async () => {
    // A project made from Showcase, while new projects start from No HUD.
    await openSettings(page, 'playback');
    await chooseStart(page, 'builtin:showcase');
    await closeSettings(page);
    await openStudio('Six');
    expect(await projectStartedFrom()).toBe('builtin:showcase');
    await openSettings(page, 'playback');
    await chooseStart(page, 'builtin:no-hud');
    await closeSettings(page);
    await page.click('[data-tab="layouts"]');
    const moved = elementClipsOf((await savedProject(page)).project.timeline).find(
      (clip) => clip.transform.rect !== null,
    );
    await selectClip(page, moved!.id);
    await placeElement(page, moved!.id, 140, 100);
    await page.waitForSelector('[data-studio="modified"]');
    await page.click('[data-studio="revert-layout-preset"]');
    await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
    await openSettings(page, 'playback');
    expect(await shownStart(page)).toBe('No HUD');
    await closeSettings(page);
  });

  it('keeps a layout preset with a very long name inside its rows and in the tip of the greyed rows', async () => {
    // 80 characters, wide letters and CJK ones.
    const long = `${'W'.repeat(15)}${'日本語のレイアウト'.repeat(8)}`.slice(0, 80);
    await invoke(page, 'layoutPresets.save', {
      id: null,
      layoutPreset: {
        ...mine.layoutPreset,
        manifest: { ...mine.layoutPreset.manifest, name: long },
      },
    });
    const wide = await layoutPresetNamed(page, long);
    await openSettings(page, 'playback');
    await chooseStart(page, `layoutPreset:${wide.id}`);
    const inside = () =>
      page.evaluate((rowSelector) => {
        const row = document.querySelector<HTMLElement>(rowSelector)!;
        const content = document.querySelector<HTMLElement>('.settings__content')!;
        const rowBox = row.getBoundingClientRect();
        const buttonBox = row.querySelector('.select__btn')!.getBoundingClientRect();
        // The row's name keeps its line: it is not squeezed into a column of a word each.
        const label = row.querySelector<HTMLElement>('.setting__label')!.getBoundingClientRect();
        return {
          buttonInRow: buttonBox.right <= rowBox.right + 0.5 && buttonBox.left >= rowBox.left,
          noSidewaysScroll: content.scrollWidth <= content.clientWidth,
          nameOnOneLine: label.height < 30,
        };
      }, START);
    expect(await inside()).toEqual({
      buttonInRow: true,
      noSidewaysScroll: true,
      nameOnOneLine: true,
    });
    // And in the smallest window the app supports.
    await page.setViewportSize({ width: 1280, height: 720 });
    expect(await inside()).toEqual({
      buttonInRow: true,
      noSidewaysScroll: true,
      nameOnOneLine: true,
    });
    await page.setViewportSize({ width: 1600, height: 900 });
    // The name cut short in the button shows whole on hover.
    await page.hover(`${START} .select__btn`);
    await page.waitForSelector('.tooltip.is-open');
    expect(await page.textContent('.tooltip.is-open')).toBe(long);
    await saveShot(page, 'settings-start-long-name');
    await openSettings(page, 'video');
    const label = page.locator('[data-setting="intro-music"] .setting__label');
    expect(await label.getAttribute('data-tip')).toContain(long);
    await label.hover();
    await page.waitForSelector('.tooltip.is-open');
    const tip = await page.locator('.tooltip.is-open').boundingBox();
    const size = page.viewportSize()!;
    expect(tip!.x).toBeGreaterThanOrEqual(0);
    expect(tip!.x + tip!.width).toBeLessThanOrEqual(size.width);
    await saveShot(page, 'settings-video-greyed-long-name');
    await openSettings(page, 'playback');
    await chooseStart(page, `layoutPreset:${mine.id}`);
    await closeSettings(page);
    await invoke(page, 'layoutPresets.delete', { id: wide.id });
  });

  it('shows Default once the layout preset chosen is deleted, and says so once to the next project', async () => {
    await openSettings(page, 'playback');
    await chooseStart(page, `layoutPreset:${mine.id}`);
    await closeSettings(page);
    await invoke(page, 'layoutPresets.delete', { id: mine.id });
    await openSettings(page, 'playback');
    await untilValue(
      () => shownStart(page),
      (text) => text === 'Default',
    );
    await closeSettings(page);
    await openStudio('Five');
    expect(await projectStartedFrom()).toBeNull();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.toast')].some((toast) =>
        toast.textContent?.includes('is not available (deleted or unreadable)'),
      ),
    );
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('the mark of the layout preset new projects start from, in the Layouts tab', () => {
  const MARK = '[data-layout-preset] .studio-layout-preset__start';
  const TIP = 'New projects start from this layout preset. Change it in Settings › Playback.';

  /** The `data-layout-preset` of every row that has the mark. */
  const markedRows = (): Promise<(string | null)[]> =>
    page.$$eval(MARK, (nodes) =>
      nodes.map((node) => node.closest('[data-layout-preset]')!.getAttribute('data-layout-preset')),
    );

  it('is on the row applied by a click, with the switch on', async () => {
    await openSettings(page, 'playback');
    expect(await page.getAttribute(FOLLOW_SWITCH, 'aria-checked')).toBe('true');
    await closeSettings(page);
    await clickRow('builtin:no-hud', 'No HUD');
    await untilValue(markedRows, (rows) => rows.length === 1 && rows[0] === 'builtin:no-hud');
    await clickRow('builtin:showcase', 'Showcase');
    await untilValue(markedRows, (rows) => rows.length === 1 && rows[0] === 'builtin:showcase');
    expect(await page.getAttribute(MARK, 'aria-label')).toBe(TIP);
    expect(await page.getAttribute(MARK, 'data-tip')).toBe(TIP);
    expect(await page.$$(`${MARK} svg[data-icon="file-plus"]`)).toHaveLength(1);
    await saveShot(page, 'layouts-start-mark');
  });

  it('stays on its row when another is applied with the switch off', async () => {
    await openSettings(page, 'playback');
    await page.click(FOLLOW_SWITCH);
    expect(await page.getAttribute(FOLLOW_SWITCH, 'aria-checked')).toBe('false');
    await closeSettings(page);
    await clickRow('builtin:stable-plus', 'Stable+');
    expect(await markedRows()).toEqual(['builtin:showcase']);
  });

  it('follows a change made in the settings, without a reload', async () => {
    await openSettings(page, 'playback');
    await chooseStart(page, 'builtin:no-hud');
    await closeSettings(page);
    await untilValue(markedRows, (rows) => rows.length === 1 && rows[0] === 'builtin:no-hud');
    // Default is not in the list, so no row has the mark.
    await openSettings(page, 'playback');
    await chooseStart(page, 'default');
    await closeSettings(page);
    await untilValue(markedRows, (rows) => rows.length === 0);
    await openSettings(page, 'playback');
    await page.click(FOLLOW_SWITCH);
    await closeSettings(page);
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('the layout preset new vertical versions start from', () => {
  const VERTICAL_MARK = '[data-layout-preset] .studio-layout-preset__start';
  const CHOICE = '.menu.is-open [data-item="vertical-start"]';
  const SHRINK = 'Shrink this layout';
  const NAME = 'Tall sample';
  const SIDE = '[data-studio="shape"] [data-shape="vertical"]';

  async function offered(): Promise<string[]> {
    await page.click(SIDE);
    await page.waitForSelector(CHOICE);
    return page.locator(CHOICE).allTextContents();
  }

  async function makeFromFirst(): Promise<void> {
    await page.locator(CHOICE).first().click();
    await page.waitForSelector(`${SIDE}[aria-pressed="true"]`, { timeout: 60_000 });
    await page.waitForSelector('[data-studio="shape"]:not([aria-busy])');
    await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  }

  const verticalMarks = (): Promise<(string | null)[]> =>
    page.$$eval(VERTICAL_MARK, (nodes) =>
      nodes
        .filter((node) => node.getAttribute('data-tip')?.startsWith('New vertical versions'))
        .map((node) => node.closest('[data-layout-preset]')!.getAttribute('data-layout-preset')),
    );

  let tall: StoredLayoutPreset;

  it('is the look of the 16:9 project until a vertical one is applied to a 9:16 project', async () => {
    await openSettings(page, 'playback');
    expect(await page.getAttribute(FOLLOW_SWITCH, 'aria-checked')).toBe('true');
    expect(await shownStart(page, VERTICAL_START_ROW)).toBe('The look of the 16:9 project');
    const before = await shownStart(page);
    await closeSettings(page);
    await openStudio('Seven');
    expect(await offered()).toEqual(['Arc Vertical', SHRINK]);
    await makeFromFirst();
    expect(await verticalMarks()).toEqual([]);
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector(`${SAVE}[open]`);
    await page.fill(`${SAVE} [data-field="layout-preset-name"]`, NAME);
    await page.click(`${SAVE} [data-action="confirm"]`);
    await page.waitForSelector(SAVE, { state: 'detached' });
    tall = await layoutPresetNamed(page, NAME);
    expect(await verticalMarks()).toEqual([]);
    const id = `layoutPreset:${tall.id}`;
    await page.click(`[data-layout-preset="${id}"]`);
    await untilValue(verticalMarks, (rows) => rows.length === 1 && rows[0] === id);
    await saveShot(page, 'layouts-vertical-start-mark');
    await openSettings(page, 'playback');
    await untilValue(
      () => shownStart(page, VERTICAL_START_ROW),
      (shown) => shown === NAME,
    );
    expect(await shownStart(page)).toBe(before);
    await saveShot(page, 'settings-vertical-start-row');
    await closeSettings(page);
  }, 180_000);

  it('is the first choice of the next 9:16, and what that version is made of', async () => {
    await openStudio('Eight');
    expect(await offered()).toEqual([NAME, SHRINK]);
    await saveShot(page, 'vertical-start-own');
    await makeFromFirst();
    const saved = await savedProjectWhen(
      page,
      ({ project }) => project.timeline.shape === 'vertical',
    );
    expect(saved.project.layoutPresetId).toBe(`layoutPreset:${tall.id}`);
  }, 180_000);

  it('is said to be gone once it was deleted, and the look of the project is offered', async () => {
    await openStudio('Nine');
    await invoke(page, 'layoutPresets.delete', { id: tall.id });
    expect(await offered()).toEqual(['Arc Vertical', SHRINK]);
    await page.waitForSelector(`.toast:has-text("‘${NAME}’ is not available")`);
    await page.keyboard.press('Escape');
    await openSettings(page, 'playback');
    await untilValue(
      () => shownStart(page, VERTICAL_START_ROW),
      (shown) => shown === 'The look of the 16:9 project',
    );
    await closeSettings(page);
    expect(launched.consoleErrors).toEqual([]);
  }, 180_000);

  it('makes a version with nothing marked as modified, until an element of it is moved', async () => {
    const modified = '[data-studio="modified"]';
    await openStudio('Ten');
    await clickRow('builtin:visor', 'Visor');
    await offered();
    await makeFromFirst();
    const saved = await savedProjectWhen(
      page,
      ({ project }) => project.timeline.shape === 'vertical',
    );
    const combo = elementClipsOf(saved.project.timeline).find((clip) => clip.type === 'combo');
    if (combo === undefined) throw new Error('The version has no combo');
    const [x, y] = combo.transform.position.value;
    const moveTo = (to: readonly [number, number]) =>
      page.evaluate(
        ({ clip, value }) =>
          window.__ordTestEdit!({
            op: 'setProperty',
            clip,
            property: 'position',
            at: null,
            value,
          }),
        { clip: combo.id, value: [...to] as [number, number] },
      );
    expect(await moveTo([x + 40, y])).toBeNull();
    // The box has come up, so the comparison is being made: its absence means something.
    await page.waitForSelector(modified);
    expect(await page.textContent(modified)).toContain('1 track changed');
    await saveShot(page, 'vertical-start-modified');
    expect(await moveTo([x, y])).toBeNull();
    await page.waitForSelector(modified, { state: 'detached' });
    expect(await page.locator('[data-studio="status"] .studio-modified-badge').count()).toBe(0);
    expect(launched.consoleErrors).toEqual([]);
  }, 180_000);
});
