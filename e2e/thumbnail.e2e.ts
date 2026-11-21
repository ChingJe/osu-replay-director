// End-to-end check of the studio's thumbnail workspace, on a synthetic map played by Auto: the
// "Thumbnail" switch shows it (the playback paused, and no key of the player reaching it, even
// from a focused button, checkbox or slider); each template applies (screenshots of each); a
// title is typed in place on the canvas; an element is dragged, and the drag undone; changes of
// a text's style made one after another all stay; a token is typed in by hand in the Data tab;
// the PNG export (through the save dialog, answered by the test) writes a 1280×720 PNG, the same
// bytes twice, also when it starts before another source's data is read; the YouTube tab fills
// in its templates with the thumbnail's data as they are typed (keys typed never reaching the
// player, a redraw never losing what is typed), inserts tokens at the caret, counts and warns,
// copies the text filled in and undoes typing as one step; and the design and the YouTube
// templates saved as a thumbnail style come back when that layout preset is applied.
// Screenshots go to test-results/e2e.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_YOUTUBE_TEMPLATES } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { nextFrames } from './layout.ts';
import { playbackSnapshot, waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import { clickTrackWav } from './synthetic-map.ts';
import { saveShot } from './shots.ts';
import { layoutPresetNamed } from './saved.ts';

/** How long the page is watched for something that must not happen (a longer time is only safer). */
const QUIET_MS = 300;

let launched: LaunchedApp;
let page: Page;

function mapFile(): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= 12_000; time += 400) {
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Thumbnail Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Short',
      BeatmapID: '777',
      BeatmapSetID: '4242',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
}

async function shot(name: string): Promise<void> {
  // The canvas is drawn once its fonts have loaded and the play's data is read.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Two frames: the canvas is drawn after the fonts, on the next one.
  await nextFrames(page);
  await saveShot(page, name);
}

/** Answers the next save dialogs with `file`, keeping the options each was shown with. */
async function answerSaveDialog(file: string): Promise<void> {
  await launched.app.evaluate(({ dialog }, target) => {
    const holder = globalThis as { __saveDialogs?: unknown[] };
    const shown = holder.__saveDialogs ?? [];
    holder.__saveDialogs = shown;
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      shown.push(args[args.length - 1]);
      return { canceled: false, filePath: target };
    }) as unknown as typeof dialog.showSaveDialog;
  }, file);
}

/** The `defaultPath` of each save dialog shown so far. */
async function shownDefaultPaths(): Promise<Array<string | undefined>> {
  return launched.app.evaluate(() =>
    ((globalThis as { __saveDialogs?: Array<{ defaultPath?: string }> }).__saveDialogs ?? []).map(
      (options) => options.defaultPath,
    ),
  );
}

/** The width and height a PNG's header gives. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

async function fieldValue(selector: string): Promise<string> {
  return page.inputValue(selector);
}

/** The playback once it has had time to react to a key (a quiet time: it must not change). */
async function settled(): Promise<PlaybackSnapshot> {
  await page.waitForTimeout(QUIET_MS);
  return (await playbackSnapshot(page))!;
}

/** Expects the playback as `still` was: paused, at the same time and speed. */
async function expectStill(still: PlaybackSnapshot, why: string): Promise<void> {
  const now = await settled();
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
  await answerSaveDialog(file);
  await page.click('[data-thumb="export"]');
  await page.waitForSelector(`.toast >> text=/Saved ${path.basename(file).replace('.', '\\.')}/`);
  return readFile(file);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Thumbnail Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: 'Synthetic Artist - Thumbnail Song (Test Mapper) [Short].osu', data: mapFile() },
      { name: 'click.wav', data: clickTrackWav(16_000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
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
    const still = await settled();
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

  it('says in one line, and in a "?", how to edit while no layer is selected', async () => {
    await page.click('.thumb-insp [data-tab="properties"]');
    await page.waitForSelector('[data-thumb-empty]');
    expect(await page.textContent('[data-thumb-empty] p')).toBe('Select a layer to edit it');
    // The how-to lines and the note on tokens and CJK text are in the popover, not on the panel.
    expect(await page.locator('[data-thumb-empty] li').count()).toBe(0);
    await page.hover('[data-thumb-empty] [data-help="thumbnail-editing"]');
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

  it('applies each template', async () => {
    for (const id of ['minimal', 'stats-panel', 'bold']) {
      await page.click(`[data-thumb-template="${id}"]`);
      await page.waitForSelector(`[data-thumb-template="${id}"][aria-pressed="true"]`);
      await shot(`thumbnail-${id}`);
    }
  });

  it('types a title in place, moves an element and undoes the move', async () => {
    await page.click('[data-thumb="layers"] [data-layer="title"]');
    await page.waitForSelector('[data-thumb="selection"]:not([hidden])');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-thumb="inline"]');
    await page.fill('[data-thumb="inline"]', 'Typed {pp}pp');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-thumb="inline"]', { state: 'detached' });
    // The panel is drawn again on the next frame.
    await expect.poll(() => fieldValue('[data-thumb-field="text"]')).toBe('Typed {pp}pp');

    const x = Number(await fieldValue('[data-thumb="panel"] [data-field="x"]'));
    const box = (await page.locator('[data-thumb="selection"]').boundingBox())!;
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
    await page.click('[data-thumb="layers"] [data-layer="title"]');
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
    const still = await settled();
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
    await page.uncheck('[data-thumb-from-source="player"]');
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

  it('exports a 1280×720 PNG, the same bytes each time', async () => {
    const folder = path.join(launched.tempDir, 'thumbs');
    await mkdir(folder, { recursive: true });
    const a = await exportTo(path.join(folder, 'first.png'));
    const b = await exportTo(path.join(folder, 'second.png'));
    expect(pngSize(a)).toEqual({ width: 1280, height: 720 });
    expect(a.length).toBeGreaterThan(10_000);
    expect(b.equals(a)).toBe(true);
    // The first dialog offers only a name; the second starts in the folder the first ended in.
    const [first, second] = await shownDefaultPaths();
    expect(path.dirname(first!)).toBe('.');
    expect(path.dirname(second!)).toBe(folder);
    expect(path.basename(second!)).toBe(first);
    const remembered = JSON.parse(
      await readFile(path.join(launched.tempDir, 'user-data', 'dialog-folders.json'), 'utf8'),
    ) as { folders: Record<string, string> };
    expect(remembered.folders['export-thumbnail']).toBe(folder);
  });

  it('waits for the data of a source just chosen before it exports', async () => {
    const folder = path.join(launched.tempDir, 'thumbs');
    await page.click('.thumb-insp [data-tab="data"]');
    await page.click('[data-select="thumbnail-source"] .select__btn');
    await page.click('[data-select="thumbnail-source"] [role="option"][data-value="beatmap"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-source"] [data-thumb-pick-item]');
    // Chosen, and the YouTube tab shown as soon as the data starts being read (it is read over
    // IPC, never within the task that starts it): its text cannot be copied until it is read.
    const reading = await page.evaluate(async () => {
      const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;
      find('dialog[data-dialog="thumbnail-source"] [data-thumb-pick-item]').click();
      // The source is set once the dialog has closed.
      for (let i = 0; i < 500; i++) {
        if (find('[data-thumb="data-strip"]').textContent?.includes('Reading')) break;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      find('.thumb-insp [data-tab="youtube"]').click();
      const status = find('[data-yt="status"]');
      return {
        status: status.hidden ? null : status.textContent,
        copy: (find('[data-yt-copy="title"]') as HTMLButtonElement).disabled,
      };
    });
    expect(reading).toEqual({ status: 'Reading the thumbnail’s data…', copy: true });
    // At once, while the beatmap's data is read.
    const early = await exportTo(path.join(folder, 'early.png'));
    await page.waitForFunction(() =>
      document.querySelector('[data-thumb="data-strip"]')?.textContent?.startsWith('Synthetic'),
    );
    await page.waitForSelector('[data-yt="status"]', { state: 'hidden' });
    expect(await page.isEnabled('[data-yt-copy="title"]')).toBe(true);
    expect(await preview('title')).toContain('Synthetic Artist - Thumbnail Song [Short]');
    await page.click('.thumb-insp [data-tab="data"]');
    const later = await exportTo(path.join(folder, 'later.png'));
    expect(early.equals(later)).toBe(true);
    // Another of the same kind is chosen with the button beside the list.
    await page.click('[data-thumb="choose-source"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-source"][open]');
    await page.click('dialog[data-dialog="thumbnail-source"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-source"]', { state: 'detached' });
    // Back to the project's own play.
    await page.click('[data-select="thumbnail-source"] .select__btn');
    await page.click('[data-select="thumbnail-source"] [role="option"][data-value="project"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-thumb="data-strip"]')?.textContent?.startsWith('Auto'),
    );
  });

  it('fills in the YouTube text with the thumbnail’s data as it is typed', async () => {
    await page.click('.thumb-insp [data-tab="youtube"]');
    await page.waitForSelector(TITLE);
    expect(await fieldValue(TITLE)).toBe(DEFAULT_YOUTUBE_TEMPLATES.title);
    expect(await fieldValue(DESCRIPTION)).toBe(DEFAULT_YOUTUBE_TEMPLATES.description);
    // The thumbnail's values, with the player typed in the Data tab.
    expect(await preview('title')).toMatch(
      /^Hand Typed \| Synthetic Artist - Thumbnail Song \[Short\] \+\S+ [\d.]+% \d*pp FC$/,
    );
    expect((await preview('description')).split('\n').at(-1)).toBe(
      'Rendered locally with osu-replay-director.',
    );
    await page.waitForSelector('[data-yt="brackets"]', { state: 'hidden' });
    await shot('thumbnail-youtube');

    // Keys typed in the fields are theirs: the playback stays paused, the studio open.
    const still = await settled();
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
    expect(await clipboardText()).toContain('Rendered locally with osu-replay-director.');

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
    expect(thumb.templateId).toBe('bold');
    expect(thumb.fields.player).toEqual({ kind: 'manual', value: 'Hand Typed' });
    expect(thumb.elements.find((element) => element.id === 'title')).toMatchObject({
      text: 'Typed {pp}pp',
    });

    // Another design and title meanwhile; the layout preset, applied, brings the saved ones back.
    await page.click('[data-thumb-template="stats-panel"]');
    await page.waitForSelector('[data-thumb-template="stats-panel"][aria-pressed="true"]');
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
    await page.waitForSelector('[data-thumb-template="bold"][aria-pressed="true"]');
    await page.click('[data-thumb="layers"] [data-layer="title"]');
    expect(await fieldValue('[data-thumb-field="text"]')).toBe('Typed {pp}pp');
    await page.click('.thumb-insp [data-tab="youtube"]');
    expect(await fieldValue(TITLE)).toBe('Copy {title} {acc}% typed');

    // A title changed from the layout preset's makes the look "edited"; applied again, it is back.
    await page.fill(TITLE, 'Changed again');
    await page.press(TITLE, 'Tab');
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${stored.id}"][aria-pressed="true"] .studio-edited`,
    );
    await page.click(`[data-layout-preset="layoutPreset:${stored.id}"]`);
    await page.waitForSelector(`[data-layout-preset="layoutPreset:${stored.id}"] .studio-edited`, {
      state: 'detached',
    });
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.click('.thumb-insp [data-tab="youtube"]');
    expect(await fieldValue(TITLE)).toBe('Copy {title} {acc}% typed');
  });
});
