// The studio's thumbnail workspace: layers, the Data and YouTube tabs, the PNG export. The checks of
// the style itself are in `thumbnail-style.e2e.ts`.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_YOUTUBE_TEMPLATES } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { answerSaveDialog, shownDefaultPaths } from './save-dialog.ts';
import { pngSize } from './png-size.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { nextFrames, stillBox } from './layout.ts';
import { playbackSnapshot, waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import { saveShot } from './shots.ts';
import { openThumbnailStudio, styleTile } from './thumbnail-setup.ts';
import { layoutPresetNamed, savedProjectWhen } from './saved.ts';
import { clickTimersLate, countOpenDialogs, pressHeld } from './press-hold.ts';
import { quietFor, untilValue } from './timing.ts';

/** How long the page is watched for something that must not happen (a longer time is only safer). */
const QUIET_MS = 300;

let launched: LaunchedApp;
let page: Page;

/** The thumbnail's own avatar picture the saved project has (undefined when it has none). */
function thumbnailAvatar(
  project: unknown,
): { asset: unknown; frame: { x: number; y: number; scale: number } } | undefined {
  return (
    project as {
      thumbnail?: {
        player?: { avatar?: { asset: unknown; frame: { x: number; y: number; scale: number } } };
      };
    }
  ).thumbnail?.player?.avatar;
}

async function shot(name: string): Promise<void> {
  // The canvas is drawn once its fonts have loaded and the play's data is read.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Two frames: the canvas is drawn after the fonts, on the next one.
  await nextFrames(page);
  await saveShot(page, name);
}

async function fieldValue(selector: string): Promise<string> {
  return page.inputValue(selector);
}

/** The playback once it has had time to react to a key (a quiet time: it must not change). */
async function afterQuietTime(): Promise<PlaybackSnapshot> {
  await quietFor(QUIET_MS);
  return (await playbackSnapshot(page))!;
}

/** Expects the playback as `still` was: paused, at the same time and speed. */
async function expectStill(still: PlaybackSnapshot, why: string): Promise<void> {
  const now = await afterQuietTime();
  expect({ playing: now.playing, time: now.time, speed: now.speed }, why).toEqual({
    playing: false,
    time: still.time,
    speed: still.speed,
  });
}

const TITLE = '[data-yt="title"]';
const DESCRIPTION = '[data-yt="description"]';

/** The text a YouTube preview (`title` or `description`) shows. */
async function preview(field: 'title' | 'description'): Promise<string> {
  return (await page.textContent(`[data-yt-preview="${field}"]`)) ?? '';
}

/**
 * The text on the clipboard of the system (the main process's), with line breaks as `\n`:
 * Windows keeps text on its clipboard with `\r\n`, and what a paste gives back is the same lines.
 */
async function clipboardText(): Promise<string> {
  const text = await launched.app.evaluate(({ clipboard }) => clipboard.readText());
  return text.replaceAll('\r\n', '\n');
}

/** Exports the thumbnail to `file` (the save dialog answered), waiting for it to be saved. */
async function exportTo(file: string): Promise<Buffer> {
  await answerSaveDialog(launched.app, file);
  await page.click('[data-thumb="export"]');
  await page.waitForSelector(`.toast >> text=/Saved ${path.basename(file).replace('.', '\\.')}/`);
  return readFile(file);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openThumbnailStudio(launched);
});

afterAll(async () => {
  await launched?.close();
});

describe('the thumbnail workspace', () => {
  it('shows over the studio, the playback paused', async () => {
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    await waitForPlayback(page, (now) => !now.playing);
    // The play's own data (Auto's) is read for the canvas.
    await page.waitForFunction(() =>
      document.querySelector('[data-thumb="data-strip"]')?.textContent?.includes('Thumbnail Song'),
    );
    const still = await afterQuietTime();
    expect(still.playing).toBe(false);
    // Space is not the player's while the workspace shows.
    await page.focus('[data-thumb="canvas"]');
    await page.keyboard.press('Space');
    await expectStill(still, 'Space on the canvas');
    // A focused control acts on its keys itself; they never reach the player.
    await page.focus('.thumb-insp [data-tab="data"]');
    await page.keyboard.press('Space');
    await page.waitForSelector('.thumb-insp [data-tab="data"][aria-selected="true"]');
    await expectStill(still, 'Space on a button');
    const box = '[data-thumb-from-source="artist"]';
    await page.focus(box);
    for (const key of ['ArrowRight', 'ArrowLeft', 'Digit2', 'KeyH', 'Comma', 'Period']) {
      await page.keyboard.press(key);
    }
    expect(await page.isChecked(box)).toBe(true);
    await expectStill(still, 'keys on a checkbox');
    await page.focus('[data-thumb="accent"]');
    await page.keyboard.press('Digit3');
    await expectStill(still, 'a digit on the colour input');
    await page.click('.thumb-insp [data-tab="properties"]');
  });

  it('explains how to edit in a "?" on the style\'s Properties, which is shown while no layer is', async () => {
    await page.click('.thumb-insp [data-tab="properties"]');
    await page.waitForSelector('[data-thumb="layers"] [data-layer="style"][aria-selected="true"]');
    await page.waitForSelector('.thumb-props__head [data-help="thumbnail-editing"]');
    // The how-to lines and the note on tokens and CJK text are in the popover, not on the panel.
    expect(await page.locator('.thumb-props__head li').count()).toBe(0);
    await page.hover('.thumb-props__head [data-help="thumbnail-editing"]');
    await page.waitForSelector('.popover.is-open');
    expect(await page.locator('.popover.is-open li').count()).toBe(4);
    const text = await page.textContent('.popover.is-open');
    expect(text).toContain('Editing a thumbnail');
    expect(text).toContain('{player}, {pp} and {acc}');
    expect(text).toContain('Chinese, Japanese and Korean text');
    await shot('thumbnail-properties-empty');
    // "View in the manual" opens the in-app manual at the topic (the panel is not in a dialog).
    await page.click('.popover.is-open [data-help-manual="thumbnail-editing"]');
    await page.waitForSelector('section[data-topic="thumbnail-editing"]');
    expect(await page.isVisible('section[data-topic="thumbnail-editing"]')).toBe(true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-manual="drawer"]', { state: 'hidden' });
  });

  it('draws the Arc style under the layers, and has its row at the bottom of the layers', async () => {
    await page.waitForSelector(
      '[data-thumb="styles"] [data-style="builtin:thumbnail.arc"][aria-pressed="true"]',
    );
    // The style's own row is the only one: locked, and selected at first.
    expect(await page.locator('[data-thumb="layers"] [data-layer]').count()).toBe(1);
    await page.waitForSelector('[data-thumb="layers"] [data-layer="style"][aria-selected="true"]');
    expect(await page.textContent('[data-thumb="layers"] [data-layer="style"]')).toContain(
      'Style · Arc',
    );
    await shot('thumbnail-arc');
  });

  it('types a title in place, moves a layer and undoes the move', async () => {
    await page.click('[data-thumb-add="text"]');
    await page.waitForSelector('[data-thumb="layers"] [data-layer="user-1"][aria-selected="true"]');
    // The new layer is above the style's row.
    expect(
      await page
        .locator('[data-thumb="layers"] [data-layer]')
        .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-layer'))),
    ).toEqual(['user-1', 'style']);
    // Focus leaves the button (Enter would press it again): the row of the layer takes it.
    await page.click('[data-thumb="layers"] [data-layer="user-1"]');
    await page.waitForSelector('[data-thumb="selection"]:not([hidden])');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-thumb="inline"]');
    await page.fill('[data-thumb="inline"]', 'Typed {pp}pp');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-thumb="inline"]', { state: 'detached' });
    // The panel is drawn again on the next frame.
    await expect.poll(() => fieldValue('[data-thumb-field="text"]')).toBe('Typed {pp}pp');

    const x = Number(await fieldValue('[data-thumb="panel"] [data-field="x"]'));
    const box = await stillBox(page.locator('[data-thumb="selection"]'));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(
      (before) =>
        Number(
          (document.querySelector('[data-thumb="panel"] [data-field="x"]') as HTMLInputElement)
            .value,
        ) !== before,
      x,
    );
    await shot('thumbnail-edited');
    await page.click('[data-thumb="undo"]');
    await page.waitForFunction(
      (before) =>
        Number(
          (document.querySelector('[data-thumb="panel"] [data-field="x"]') as HTMLInputElement)
            .value,
        ) === before,
      x,
    );
    // The text typed is kept.
    expect(await fieldValue('[data-thumb-field="text"]')).toBe('Typed {pp}pp');
  });

  it('keeps every change of a text’s style made one after another', async () => {
    await page.click('[data-thumb="layers"] [data-layer="user-1"]');
    const size = '[data-thumb="panel"] [data-field="Size"]';
    const weight = (value: string) =>
      `[data-thumb="panel"] [data-segmented="Font weight"] [data-value="${value}"]`;
    // A size typed, then a weight chosen at once.
    await page.fill(size, '100');
    await page.click(weight('400'));
    // The panel is drawn again on the next frame, from what the project keeps.
    await expect.poll(() => page.isChecked(weight('400'))).toBe(true);
    await expect.poll(() => fieldValue(size)).toBe('100');
    // A size moved with the keyboard on the slider (the key is the slider's, not the player's),
    // then another weight.
    const still = await afterQuietTime();
    await page.focus('[data-thumb-slider="Size"]');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expectStill(still, 'arrows on a slider');
    await page.click(weight('900'));
    await expect.poll(() => fieldValue(size)).toBe('102');
    expect(await page.isChecked(weight('900'))).toBe(true);
  });

  it('takes a value typed by hand in the Data tab', async () => {
    await page.click('.thumb-insp [data-tab="data"]');
    await page.waitForSelector('[data-thumb-manual="player"]');
    await page.fill('[data-thumb-manual="player"]', 'Hand Typed');
    await page.press('[data-thumb-manual="player"]', 'Tab');
    await page.waitForFunction(() =>
      document.querySelector('[data-thumb="data-strip"]')?.textContent?.includes('Hand Typed'),
    );
    // The values listed are those drawn: the status as worked out, the page by the .osu's ids.
    const row = (token: string) => `[data-thumb-from-source="${token}"] ~ .thumb-field__value`;
    expect(await page.textContent(row('status'))).toBe('FC');
    expect(await page.textContent(row('beatmap_url'))).toBe(
      'https://osu.ppy.sh/beatmapsets/4242#osu/777',
    );
    await page.uncheck('[data-thumb-from-source="status"]');
    expect(await fieldValue('[data-thumb-manual="status"]')).toBe('FC');
    await page.check('[data-thumb-from-source="status"]');
    await shot('thumbnail-data');
  });

  it('keeps a refused number marked when the Data panel is drawn again', async () => {
    const field = '.thumb-insp input[data-thumb-manual="rank"]';
    await page.fill(field, 'abc');
    await page.press(field, 'Enter');
    await untilValue(
      () => page.getAttribute(field, 'aria-invalid'),
      (invalid) => invalid === 'true',
    );
    const drawn = (await page.$(field))!;
    await page.uncheck('[data-thumb-from-source="status"]');
    await untilValue(
      () => drawn.evaluate((input) => input.isConnected),
      (connected) => !connected,
    );
    expect(await page.getAttribute(field, 'aria-invalid')).toBe('true');
    await saveShot(page.locator('.thumb-insp'), 'thumbnail-refused-field');
    await page.check('[data-thumb-from-source="status"]');
  });

  it('draws the field of a token taken off its source on the next frame, on a busy page too', async () => {
    await page.click('.thumb-insp [data-tab="data"]');
    const box = '[data-thumb-from-source="artist"]';
    const field = '[data-thumb-manual="artist"]';
    await page.waitForSelector(box);
    expect(await page.isChecked(box)).toBe(true);
    // The timer that ends the hold of the press runs after the next frame: the box's own change
    // ends it, so that frame draws the field.
    expect(await clickTimersLate(page, box, field)).toBe(true);
    expect(await page.isChecked(box)).toBe(false);
    await page.check(box);
    await page.waitForSelector(field, { state: 'detached' });
  });

  it('takes the choice made by the click that leaves a field typed in, and keeps what was typed', async () => {
    await page.click('.thumb-insp [data-tab="properties"]');
    await page.click('[data-thumb-add="badge"]');
    const text = '[data-thumb-field="badge-text"]';
    await page.click('[data-thumb-badge="custom"]');
    await page.waitForSelector(text);
    // The press leaves the field, which commits; the panel is to be drawn again for it, and the
    // press holds that back past the frames it lasts. The radio pressed must still be the one
    // that takes the click.
    await page.fill(text, 'Typed Then Chosen');
    await pressHeld(page, '[data-thumb-badge="miss"]', async () => {});
    await page.waitForSelector(text, { state: 'detached' });
    expect(await page.isChecked('[data-thumb-badge="miss"]')).toBe(true);
    await page.click('[data-thumb-badge="custom"]');
    await expect.poll(() => fieldValue(text)).toBe('Typed Then Chosen');
  });

  it('shows where a badge the data does not support would be, and why it is not drawn', async () => {
    await page.click('.thumb-insp [data-tab="properties"]');
    await page.click('[data-thumb-add="badge"]');
    const row =
      '[data-thumb="layers"] [data-layer][aria-selected="true"]:not([data-layer="style"])';
    await page.waitForSelector(row);
    const id = (await page.getAttribute(row, 'data-layer'))!;
    const frame = `[data-thumb="undrawn"][data-layer="${id}"]`;
    const reason = '[data-thumb="undrawn-reason"]';
    // An automatic badge says FC here: it is drawn, and nothing marks it.
    await nextFrames(page);
    expect(await page.locator(frame).count()).toBe(0);
    expect(await page.locator(reason).count()).toBe(0);
    expect(await page.locator(`${row}[data-undrawn]`).count()).toBe(0);

    // "#1 on the map" says nothing for a play whose place is not #1: the badge is not drawn.
    await page.click('[data-thumb-badge="first"]');
    await page.waitForSelector(frame);
    expect(await page.textContent(frame)).toBe('#1');
    await page.waitForSelector(`${row}[data-undrawn="true"] .studio-layer__undrawn`);
    const why = await page.textContent(reason);
    expect(why).toMatch(/^Not drawn: .*(leaderboard|not known)/);
    expect(await page.getAttribute(`${row} .studio-layer__undrawn`, 'data-tip')).toBe(why);
    expect(await page.getAttribute(reason, 'data-tip')).toBe(
      'Shown only while editing: the exported PNG leaves this badge out.',
    );
    await expect
      .poll(() => page.textContent('[data-thumb="selection"] .studio-sel__tag'))
      .toMatch(/ · not drawn$/);
    // The frame is where the badge would be: the selection is as big as it, and it can be picked.
    const framed = await stillBox(page.locator(frame));
    const selected = await stillBox(page.locator('[data-thumb="selection"]'));
    expect(selected.width).toBeCloseTo(framed.width, 0);
    expect(selected.height).toBeCloseTo(framed.height, 0);
    await shot('thumbnail-badge-not-drawn');
    await page.click('[data-thumb="layers"] [data-layer="style"]');
    await page.waitForSelector('[data-thumb="selection"][data-kind="style"]');
    await page.mouse.click(framed.x + framed.width / 2, framed.y + framed.height / 2);
    await page.waitForSelector(`${row}[data-layer="${id}"]`);

    // The export preview hides the frame and the selection: the picture as exported.
    await page.click('[data-switch="thumb-export-preview"]');
    await expect.poll(() => page.locator(frame).isVisible()).toBe(false);
    expect(await page.locator('[data-thumb="selection"]').isVisible()).toBe(false);
    await shot('thumbnail-export-preview');
    await page.click('[data-switch="thumb-export-preview"]');
    await page.waitForSelector(frame);

    // Hiding the layer is the user's choice, not a fact of the data: no frame, no hint.
    await page.click(`[data-layer="${id}"] [data-toggle="visible"]`);
    await expect.poll(() => page.locator(frame).count()).toBe(0);
    expect(await page.locator(reason).count()).toBe(0);
    expect(await page.locator(`[data-layer="${id}"][data-undrawn]`).count()).toBe(0);
    await page.click('[data-thumb="undo"]');
    await page.waitForSelector(frame);
    // The layer goes again, as it was before this check.
    await page.click(`[data-layer="${id}"]`);
    await page.click('[data-thumb-action="delete"]');
    await expect.poll(() => page.locator(`[data-layer="${id}"]`).count()).toBe(0);
    expect(await page.locator(frame).count()).toBe(0);
  });

  it('exports a 1280×720 PNG, the same bytes each time', async () => {
    const folder = path.join(launched.tempDir, 'thumbs');
    await mkdir(folder, { recursive: true });
    const a = await exportTo(path.join(folder, 'first.png'));
    const b = await exportTo(path.join(folder, 'second.png'));
    expect(pngSize(a)).toEqual({ width: 1280, height: 720 });
    expect(a.length).toBeGreaterThan(10_000);
    expect(b.equals(a)).toBe(true);
    // The first dialog starts in the folder videos go to; the second starts in the folder the
    // first ended in.
    const [first, second] = await shownDefaultPaths(launched.app);
    expect(path.dirname(first!)).toBe(path.join(launched.tempDir, 'videos'));
    expect(path.dirname(second!)).toBe(folder);
    expect(path.basename(second!)).toBe(path.basename(first!));
    const remembered = JSON.parse(
      await readFile(path.join(launched.tempDir, 'user-data', 'dialog-folders.json'), 'utf8'),
    ) as { folders: Record<string, string> };
    expect(remembered.folders['export-thumbnail']).toBe(folder);
  });

  it('fills in the YouTube text with the thumbnail’s data as it is typed', async () => {
    await page.click('.thumb-insp [data-tab="youtube"]');
    await page.waitForSelector(TITLE);
    expect(await fieldValue(TITLE)).toBe(DEFAULT_YOUTUBE_TEMPLATES.title);
    expect(await fieldValue(DESCRIPTION)).toBe(DEFAULT_YOUTUBE_TEMPLATES.description);
    // The thumbnail's values, with the player typed in the Data tab.
    expect(await preview('title')).toMatch(
      /^Hand Typed \| Synthetic Artist - Thumbnail Song \[Short\] \+\S+ [\d.]+%(?: \d+pp)? FC$/,
    );
    expect((await preview('description')).split('\n').at(-1)).toBe(
      'Made with osu-replay-director: https://github.com/ChingJe/osu-replay-director',
    );
    await page.waitForSelector('[data-yt="brackets"]', { state: 'hidden' });
    await shot('thumbnail-youtube');

    // Keys typed in the fields are theirs: the playback stays paused, the studio open.
    const still = await afterQuietTime();
    for (const field of [TITLE, DESCRIPTION]) {
      await page.focus(field);
      for (const key of ['Space', 'KeyE', 'KeyH', 'Digit2', 'ArrowLeft', 'ArrowRight', 'Comma']) {
        await page.keyboard.press(key);
      }
      await expectStill(still, `keys in ${field}`);
    }
    await page.waitForSelector('.playback[data-workspace="thumbnail"][data-studio]');
    expect(await fieldValue(TITLE)).toContain(' eh2,');
    expect(await fieldValue(DESCRIPTION)).toContain(' eh2,');
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Delete');
    expect(await fieldValue(DESCRIPTION)).toBe('');
    // Ctrl+Z in a field is the field's own undo, not the studio's (which would take back the
    // title kept when its field was left).
    await page.keyboard.press('Control+Z');
    expect(await fieldValue(DESCRIPTION)).toContain(' eh2,');
    expect(await fieldValue(TITLE)).toContain(' eh2,');
    await page.fill(DESCRIPTION, DEFAULT_YOUTUBE_TEMPLATES.description);

    // The preview follows the typing before the field is left.
    await page.fill(TITLE, 'My {title}');
    expect(await preview('title')).toBe('My Thumbnail Song');
    // A token goes in at the caret; the field keeps the focus, and what is typed next follows
    // it (the redraw of the token kept left the field as it was).
    await page.click('[data-yt-token="pp"]');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-yt'))).toBe(
      'title',
    );
    await page.keyboard.type(' pp');
    expect(await fieldValue(TITLE)).toBe('My {title}{pp} pp');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.click('[data-yt-token="mods"]');
    expect(await fieldValue(TITLE)).toBe('My{mods} {title}{pp} pp');
    expect(await preview('title')).not.toContain('{');
    // Typed in the description meanwhile: both are kept.
    await page.click('[data-yt-token="player"]');
    await page.focus(DESCRIPTION);
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\nMore');
    await page.click('[data-yt-token="skin"]');
    await page.focus(TITLE);
    expect(await fieldValue(DESCRIPTION)).toBe(
      `${DEFAULT_YOUTUBE_TEMPLATES.description}\nMore{skin}`,
    );
    expect(await fieldValue(TITLE)).toBe('My{mods}{player} {title}{pp} pp');
    await page.press(TITLE, 'Tab');
    await page.click('.thumb-insp [data-tab="properties"]');
    await page.click('.thumb-insp [data-tab="youtube"]');
    expect(await fieldValue(TITLE)).toBe('My{mods}{player} {title}{pp} pp');
    expect(await fieldValue(DESCRIPTION)).toBe(
      `${DEFAULT_YOUTUBE_TEMPLATES.description}\nMore{skin}`,
    );
    await shot('thumbnail-youtube-edited');
  });

  it('counts YouTube’s limits in characters, and warns of what YouTube refuses', async () => {
    const counter = '[data-yt-count="title"]';
    await page.fill(TITLE, '🎵'.repeat(100));
    expect(await page.textContent(counter)).toBe('100 / 100 characters');
    await page.waitForSelector('[data-yt-over="title"]', { state: 'hidden' });
    await page.fill(TITLE, '🎵'.repeat(100) + '東');
    expect(await page.textContent(counter)).toBe('101 / 100 characters');
    await page.waitForSelector('[data-yt-over="title"]:visible');
    expect(await page.textContent('[data-yt-over="title"]')).toContain('100-character limit');
    // A token counts as its value.
    await page.fill(TITLE, `${'x'.repeat(90)}{title}`);
    await page.waitForSelector('[data-yt-over="title"]:visible');
    await page.fill(TITLE, 'I <3 {title} {plaeyr}');
    await page.waitForSelector('[data-yt="brackets"]:visible');
    expect(await page.textContent('[data-yt-unknown="title"]')).toBe(
      'Unknown token {plaeyr}: left as written.',
    );
    await page.fill(TITLE, `I <3 {title} {plaeyr} ${'x'.repeat(90)}`);
    await shot('thumbnail-youtube-warnings');
    await page.fill(TITLE, 'Fine');
    await page.waitForSelector('[data-yt="brackets"]', { state: 'hidden' });
    await page.waitForSelector('[data-yt-unknown="title"]', { state: 'hidden' });
    await page.press(TITLE, 'Tab');
  });

  it('copies the text filled in, and undoes typing as one step', async () => {
    await page.fill(TITLE, 'Copy {title} {acc}%');
    await page.click('[data-yt-copy="title"]');
    await page.waitForSelector('.toast >> text=Title copied');
    const title = await clipboardText();
    expect(title).toMatch(/^Copy Thumbnail Song [\d.]+%$/);
    expect(title).toBe(await preview('title'));
    await page.click('[data-yt-copy="description"]');
    await page.waitForSelector('.toast >> text=Description copied');
    expect(await clipboardText()).toBe(await preview('description'));
    expect(await clipboardText()).toContain(
      'Made with osu-replay-director: https://github.com/ChingJe/osu-replay-director',
    );

    // Characters typed one by one are one step of the history.
    await page.focus(TITLE);
    await page.keyboard.press('End');
    await page.keyboard.type(' typed');
    await page.press(TITLE, 'Tab');
    expect(await fieldValue(TITLE)).toBe('Copy {title} {acc}% typed');
    await page.click('[data-thumb="undo"]');
    await expect.poll(() => fieldValue(TITLE)).toBe('Copy {title} {acc}%');
    await page.click('[data-thumb="undo"]');
    await expect.poll(() => fieldValue(TITLE)).toBe('Fine');
    await page.click('[data-thumb="redo"]');
    await page.click('[data-thumb="redo"]');
    await expect.poll(() => fieldValue(TITLE)).toBe('Copy {title} {acc}% typed');
  });

  it('keeps every edit of a field, and what is typed while the project changes', async () => {
    // Typed after a token was inserted (which kept the field), then taken back to what the
    // field had when it was focused: leaving the field keeps that too.
    await page.fill(TITLE, 'Two');
    await page.press(TITLE, 'Tab');
    await page.focus(TITLE);
    await page.keyboard.press('End');
    await page.keyboard.type('X');
    await page.click('[data-yt-token="pp"]');
    expect(await fieldValue(TITLE)).toBe('TwoX{pp}');
    for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace');
    expect(await fieldValue(TITLE)).toBe('Two');
    await page.keyboard.press('Tab');
    await page.click('.thumb-insp [data-tab="properties"]');
    await page.click('.thumb-insp [data-tab="youtube"]');
    expect(await fieldValue(TITLE)).toBe('Two');
    // Enter keeps a title without leaving it.
    await page.focus(TITLE);
    await page.keyboard.type('!');
    await page.keyboard.press('Enter');
    await page.click('[data-thumb="undo"]');
    await expect.poll(() => fieldValue(TITLE)).toBe('Two');
    await page.click('[data-thumb="redo"]');
    await expect.poll(() => fieldValue(TITLE)).toBe('Two!');

    // A line break pasted into the title becomes a space: a title is one line.
    await launched.app.evaluate(({ clipboard }) => clipboard.writeText('Line one\nline two'));
    await page.focus(TITLE);
    await page.keyboard.press('End');
    await page.keyboard.press('Control+V');
    expect(await fieldValue(TITLE)).toBe('Two!Line one line two');
    await page.press(TITLE, 'Tab');

    // The project changes under a field being typed in (an undo, here from a click that leaves
    // the focus where it is): the field keeps its text and caret, the other shows the change.
    await page.fill(DESCRIPTION, 'Short description');
    await page.press(DESCRIPTION, 'Tab');
    await page.focus(TITLE);
    await page.keyboard.press('End');
    await page.keyboard.type(' unsaved');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-thumb="undo"]')!.click());
    await page.waitForSelector('.toast >> text=Undid: YouTube description');
    // The fields are drawn again on the next frame.
    await expect
      .poll(() => fieldValue(DESCRIPTION))
      .toBe(`${DEFAULT_YOUTUBE_TEMPLATES.description}\nMore{skin}`);
    expect(await fieldValue(TITLE)).toBe('Two!Line one line two unsaved');
    expect(
      await page.evaluate(() => {
        const field = document.querySelector<HTMLInputElement>('[data-yt="title"]')!;
        return { focused: document.activeElement === field, caret: field.selectionStart };
      }),
    ).toEqual({ focused: true, caret: 'Two!Line one line two unsaved'.length - 3 });
    await page.keyboard.type('X');
    expect(await fieldValue(TITLE)).toBe('Two!Line one line two unsaXved');
    await page.press(TITLE, 'Tab');

    // Back to the text the next steps expect.
    await page.fill(TITLE, 'Copy {title} {acc}% typed');
    await page.press(TITLE, 'Tab');
  });

  it('saves the design as a thumbnail style, and the layout preset brings it back', async () => {
    await page.click('[data-thumb="save-style"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-style"][open]');
    await page.fill('[data-field="style-name"]', 'Thumb look');
    await page.click('dialog[data-dialog="thumbnail-style"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-style"]', { state: 'detached' });
    const stored = await layoutPresetNamed(page, 'Thumb look');
    expect(Object.keys(stored.layoutPreset.parts)).toEqual(['thumb', 'youtube']);
    expect(stored.layoutPreset.parts.youtube).toEqual({
      title: 'Copy {title} {acc}% typed',
      description: `${DEFAULT_YOUTUBE_TEMPLATES.description}\nMore{skin}`,
    });
    const thumb = stored.layoutPreset.parts.thumb!;
    expect(thumb.styleId).toBe('builtin:thumbnail.arc');
    // The value typed in the Data tab belongs to this video: the style does not carry it.
    expect(thumb.fields).toEqual({});
    expect(thumb.layers.find((layer) => layer.id === 'user-1')).toMatchObject({
      text: 'Typed {pp}pp',
    });
    // The built-in style is not a pack: nothing to carry with the layout preset.
    expect(stored.layoutPreset.stylePacks).toEqual([]);

    // Another design and title meanwhile (the style hidden, the layer gone); the layout preset,
    // applied, brings the saved ones back.
    await page.click('[data-thumb="layers"] [data-layer="style"] [data-toggle="visible"]');
    await page.waitForSelector('[data-thumb="layers"] [data-layer="style"][data-hidden="true"]');
    await page.click('[data-thumb="layers"] [data-layer="user-1"]');
    await page.click('[data-thumb-action="delete"]');
    await page.waitForSelector('[data-thumb="layers"] [data-layer="user-1"]', {
      state: 'detached',
    });
    await page.click('.thumb-insp [data-tab="youtube"]');
    await page.fill(TITLE, 'Another title');
    await page.press(TITLE, 'Tab');
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('.playback[data-workspace="video"]');
    await page.click('[data-tab="layouts"]');
    await page.click(`[data-layout-preset="layoutPreset:${stored.id}"]`);
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${stored.id}"][aria-pressed="true"]`,
    );
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('[data-thumb="layers"] [data-layer="user-1"]');
    await page.waitForSelector('[data-thumb="layers"] [data-layer="style"][data-hidden="false"]');
    await page.click('[data-thumb="layers"] [data-layer="user-1"]');
    expect(await fieldValue('[data-thumb-field="text"]')).toBe('Typed {pp}pp');
    await page.click('.thumb-insp [data-tab="youtube"]');
    expect(await fieldValue(TITLE)).toBe('Copy {title} {acc}% typed');
    // The project keeps the value it has typed.
    await page.click('.thumb-insp [data-tab="data"]');
    await page.waitForSelector('[data-thumb-manual="player"]');
    expect(await fieldValue('[data-thumb-manual="player"]')).toBe('Hand Typed');
    await page.click('.thumb-insp [data-tab="youtube"]');

    // A title changed from the layout preset's makes the look "Modified"; applied again, it is back.
    await page.fill(TITLE, 'Changed again');
    await page.press(TITLE, 'Tab');
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${stored.id}"][aria-pressed="true"] .studio-modified-badge`,
    );
    await page.click(`[data-layout-preset="layoutPreset:${stored.id}"]`);
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${stored.id}"] .studio-modified-badge`,
      {
        state: 'detached',
      },
    );
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.click('.thumb-insp [data-tab="youtube"]');
    expect(await fieldValue(TITLE)).toBe('Copy {title} {acc}% typed');
  });
  it('opens the dialog on the first click of the avatar’s Choose… right after a value was typed', async () => {
    await page.click('.thumb-insp [data-tab="data"]');
    const asked = await countOpenDialogs(launched.app);
    const typed = '[data-thumb-manual="player"]';
    const reset = '[data-studio="thumb-player-reset-player"]';
    const visibility = (): Promise<string> =>
      page.locator(reset).evaluate((button) => getComputedStyle(button).visibility);
    // Start from a field with nothing typed in it.
    await page.fill(typed, '');
    await page.locator(typed).blur();
    await untilValue(visibility, (shown) => shown === 'hidden');
    // The value is typed and the field is not left: pressing the button is what leaves it.
    await page.fill(typed, 'Typed Again');
    await pressHeld(page, '[data-prop="player:avatar"] [data-asset-pick="avatar"]', async () => {
      await savedProjectWhen(page, (saved) =>
        JSON.stringify(saved.project).includes('Typed Again'),
      );
      // The panel is not drawn again under the press (its Reset button would show now).
      expect(await visibility()).toBe('hidden');
    });
    // It is, once the press is let go.
    await untilValue(visibility, (shown) => shown === 'visible');
    await untilValue(asked, (count) => count === 1);
    await page.fill(typed, '');
    await page.locator(typed).blur();
    await savedProjectWhen(page, (saved) => !JSON.stringify(saved.project).includes('Typed Again'));
  });
  it('keeps the focus on the list that Tab went to from a value just typed', async () => {
    await page.click('.thumb-insp [data-tab="data"]');
    const typed = '[data-thumb-manual="player"]';
    await page.fill(typed, 'Typed With Keys');
    // The panel is drawn again for the value stored as the field is left, before Enter.
    await page.keyboard.press('Tab');
    await savedProjectWhen(page, (saved) =>
      JSON.stringify(saved.project).includes('Typed With Keys'),
    );
    await nextFrames(page, 6);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.thumb-insp .menu--listbox.is-open');
    await page.keyboard.press('Escape');
    await page.fill(typed, '');
    await page.locator(typed).blur();
    await savedProjectWhen(
      page,
      (saved) => !JSON.stringify(saved.project).includes('Typed With Keys'),
    );
  });
  it('keeps the focus on the box that Shift+Tab went to from its field just typed in', async () => {
    await page.click('.thumb-insp [data-tab="data"]');
    const box = '[data-thumb-from-source="status"]';
    const typed = '[data-thumb-manual="status"]';
    await page.uncheck(box);
    await page.fill(typed, 'Typed Status');
    await page.keyboard.press('Shift+Tab');
    await savedProjectWhen(page, (saved) => JSON.stringify(saved.project).includes('Typed Status'));
    await nextFrames(page, 6);
    expect(
      await page.evaluate(() => document.activeElement?.getAttribute('data-thumb-from-source')),
    ).toBe('status');
    await page.keyboard.press('Space');
    await savedProjectWhen(
      page,
      (saved) => !JSON.stringify(saved.project).includes('Typed Status'),
    );
    expect(await page.isChecked(box)).toBe(true);
  });
  it('frames the avatar’s own picture on the canvas: the wheel zooms it and Shift+drag moves it', async () => {
    const folder = path.join(launched.tempDir, 'pictures');
    await mkdir(folder, { recursive: true });
    const file = path.join(folder, 'Face.png');
    await writeFile(file, solidPng(96, 96, [255, 0, 255, 255]));
    await answerImportDialog(launched.app, [file]);
    // A picture layer that shows the player's avatar.
    await page.click('.thumb-insp [data-tab="properties"]');
    await page.click('[data-thumb-add="image"]');
    await page.click('.thumb-insp button:has-text("Use avatar")');
    await page.click('.thumb-insp [data-tab="data"]');
    const plainTile = await untilValue(
      () => styleTile(page),
      (tile) => tile !== null,
    );
    await page.click('[data-prop="player:avatar"] [data-asset-pick="avatar"]');
    const frameOf = async () =>
      (
        await savedProjectWhen(page, (saved) => thumbnailAvatar(saved.project) !== undefined, {
          timeoutMs: 30_000,
        })
      ).project;
    await frameOf();
    const centre = async () => {
      const box = (await page.locator('[data-thumb="selection"]').boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    // A square picture fills the square layer: it can only be moved once it is zoomed.
    const at = await centre();
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, -400);
    const zoomed = await savedProjectWhen(
      page,
      (saved) => (thumbnailAvatar(saved.project)?.frame.scale ?? 1) > 1.2,
    );
    expect(thumbnailAvatar(zoomed.project)!.frame.x).toBe(0);
    await page.keyboard.down('Shift');
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 15, at.y + 10, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    const moved = await savedProjectWhen(
      page,
      (saved) => (thumbnailAvatar(saved.project)?.frame.x ?? 0) < 0,
    );
    expect(thumbnailAvatar(moved.project)!.frame.scale).toBe(
      thumbnailAvatar(zoomed.project)!.frame.scale,
    );
    // Shift+drag moved the picture, not the layer.
    const layer = (project: unknown) =>
      (
        project as { thumbnail: { layers: { source: unknown; x: number; y: number }[] } }
      ).thumbnail.layers.find((entry) => entry.source === 'avatar');
    expect(layer(moved.project)).toMatchObject({
      x: layer(zoomed.project)!.x,
      y: layer(zoomed.project)!.y,
    });
    // The style's tile follows the avatar: with the picture, and again without it.
    await untilValue(
      () => styleTile(page),
      (tile) => tile !== null && tile !== plainTile,
    );
    await page.click('.thumb-insp [data-tab="data"]');
    await page.click('[data-studio="thumb-player-reset-avatar"]');
    await expect.poll(() => styleTile(page)).toBe(plainTile);
  });
});
