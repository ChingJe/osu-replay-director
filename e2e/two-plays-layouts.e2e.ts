// The layout presets of two plays: what the Layouts tab lists for them, and a look made for two that
// is saved, taken to another computer as a file, and gives the same video there.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LOOK_IDS } from '@ord/core';
import type { LookId } from '@ord/core';
import { playOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, PlayNames, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { elementClipsOf } from '../packages/core/src/edit/element-look.ts';
import { playfieldClipsOf } from '../packages/core/src/edit/playfield-look.ts';
import { solidPng } from '../test-support/images.ts';
import { watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { settledBox } from './layout.ts';
import { addFromLibrary } from './library-window.ts';
import { answerSaveDialog } from './save-dialog.ts';
import { layoutPresetNamed, savedProject, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { importPlays } from './two-plays-library.ts';
import type { ReplayName } from './two-plays-library.ts';
import { newVideoOfTwo, openProjectOfTwo, videoOfOpenProject } from './two-plays-project.ts';
import type { MadeVideo } from './two-plays-project.ts';
import type { PairedPlay } from './two-plays-rig.ts';

const TIMEOUT = 600_000;
const PLAYERS: PlayNames = ['Fake Stable', 'Fake Lazer'];
const NAME = 'My duel look';
const MISFIT = 'This layout preset is for videos of two plays, and this project is of one.';

interface Computer {
  readonly launched: LaunchedApp;
  readonly page: Page;
  readonly plays: Record<ReplayName, PairedPlay>;
  /** A project of one play, as the studio made it. */
  readonly one: SavedProject;
  readonly render: { errors: string[] };
}

let here: Computer;
let there: Computer | null = null;
let shared: string;
let file: string;
let video: MadeVideo;

async function computer(): Promise<Computer> {
  const launched = await launchApp();
  const { page } = launched;
  const render = watchRenderWindow(launched);
  await page.setViewportSize({ width: 1600, height: 900 });
  const plays = await importPlays(launched);
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  return { launched, page, plays, one: await savedProject(page), render };
}

const newVideo = ({ stable, lazer }: Computer['plays'], look: LookId): EditTimeline =>
  newVideoOfTwo([stable, lazer], PLAYERS, { look });

const openTwo = ({ page, one, plays }: Computer, look: LookId): Promise<string> =>
  openProjectOfTwo(page, one, [plays.stable, plays.lazer], newVideo(plays, look), PLAYERS);

const namesIn = (page: Page): Promise<string[]> =>
  page.locator('.studio-layout-preset__name').allTextContents();

const timelineOf = async (page: Page): Promise<EditTimeline> =>
  (await savedProject(page)).project.timeline;

const ofSecond = (timeline: EditTimeline, type: string): ElementClip =>
  elementClipsOf(timeline).find((clip) => clip.type === type && playOf(clip) === 2)!;

async function edit(page: Page, change: TimelineEdit): Promise<void> {
  expect(await page.evaluate((applied) => window.__ordTestEdit!(applied), change)).toBeNull();
}

const moveBy = (page: Page, { id, start }: ElementClip, x: number, y: number): Promise<void> =>
  edit(page, { op: 'monitorDrag', clips: [id], at: start, drag: { kind: 'move', delta: [x, y] } });

async function layoutsShot(page: Page, name: string): Promise<void> {
  await settledBox(page.locator('[data-studio="save-layout-preset"]'));
  await saveShot(page, `two-plays-layouts-${name}`, { stable: ['.playback-stage canvas'] });
}

async function addPicture({ launched, page }: Computer): Promise<void> {
  const picture = path.join(launched.tempDir, 'badge.png');
  await writeFile(picture, solidPng(48, 48, [240, 60, 160, 255]));
  await answerImportDialog(launched.app, [picture]);
  const { sha256 } = (await invoke(page, 'dialog.pickAsset', { types: ['png'] }))!;
  await page.click('[data-tab="media"]');
  await addFromLibrary(page, [sha256]);
  await page.hover(`[data-media="${sha256}"]`);
  await page.click(`[data-media="${sha256}"] [data-media-use]`);
  await savedProjectWhen(page, ({ project }) =>
    elementClipsOf(project.timeline).some((clip) => clip.options.file === sha256),
  );
}

beforeAll(async () => {
  shared = await mkdtemp(path.join(os.tmpdir(), 'ord-two-plays-layouts-'));
  file = path.join(shared, `${NAME}.ordlayout`);
  here = await computer();
}, 300_000);

afterAll(async () => {
  await here?.launched.close();
  await there?.launched.close();
  if (shared !== undefined) await rm(shared, { recursive: true, force: true });
});

describe('a look for two plays', () => {
  it(
    'is one of the built-in ones by a click',
    async () => {
      const { page } = here;
      await openTwo(here, 'arc');
      await page.click('[data-tab="layouts"]');
      const looks = (await namesIn(page)).map((name) => name.toLowerCase());
      expect(looks.toSorted()).toEqual([...LOOK_IDS].toSorted());
      await page.click('[data-layout-preset="builtin:visor-of-two"]');
      await page.waitForSelector(
        '[data-layout-preset="builtin:visor-of-two"][aria-pressed="true"]',
      );
      const now = await timelineOf(page);
      const made = newVideo(here.plays, 'visor');
      const looksOf = (timeline: EditTimeline) =>
        elementClipsOf(timeline).map(({ id, styleId, transform }) => [id, styleId, transform.rect]);
      expect(looksOf(now).toSorted()).toEqual(looksOf(made).toSorted());
      expect(now.groups.map(({ name }) => name)).toEqual([...PLAYERS]);
      expect(await page.isVisible('[data-studio="modified"]')).toBe(false);
    },
    TIMEOUT,
  );

  it(
    'is saved with what each play has, and is the look of the project opened again',
    async () => {
      const { page } = here;
      await addPicture(here);
      const timeline = await timelineOf(page);
      const field = playfieldClipsOf(timeline).find((clip) => playOf(clip) === 2)!;
      const accuracy = ofSecond(timeline, 'accuracy');
      const sound = timeline.audio
        .flatMap((track) => track.clips)
        .find((clip) => clip.kind === 'gameplayAudio' && playOf(clip) === 2)!;
      await edit(page, {
        op: 'setClipSkin',
        clips: [field.id, sound.id],
        skinId: 'builtin:flat',
      });
      await edit(page, { op: 'setPlayfieldLook', clips: [field.id], patch: { cursorSize: 1.6 } });
      const both = elementClipsOf(timeline).filter(({ type }) => type === 'accuracy');
      const clips = both.map(({ id }) => id);
      await edit(page, { op: 'setLook', clips, styleId: 'builtin:accuracy.skin' });
      await edit(page, { op: 'resetTransform', clips });
      await edit(page, { op: 'setClipSkin', clips: [accuracy.id], skinId: 'builtin:flat' });
      await moveBy(page, accuracy, 0, -60);
      await page.click('[data-tab="layouts"]');
      await page.waitForSelector('[data-studio="modified"]');
      await page.click('[data-studio="save-as-new"]');
      await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
      await saveShot(page, 'two-plays-layouts-save');
      await page.fill('[data-field="layout-preset-name"]', NAME);
      await page.click('dialog[data-dialog="layout-preset-save"] [data-action="confirm"]');
      await page.waitForSelector('[data-layout-preset^="layoutPreset:"][aria-pressed="true"]');
      const { id, layoutPreset } = await layoutPresetNamed(page, NAME);
      expect(layoutPreset).toMatchObject({ version: 3, plays: 2 });
      expect(layoutPreset.parts.skin).toMatchObject({
        name: 'Clean',
        others: [{ play: 2, name: 'Flat', gameplay: { cursorSize: 1.6 } }],
      });
      expect(layoutPreset.assets).toHaveLength(1);
      for (const player of PLAYERS) expect(JSON.stringify(layoutPreset)).not.toContain(player);
      await layoutsShot(page, 'two');

      const { meta } = await savedProjectWhen(
        page,
        ({ project }) => project.layoutPresetId === `layoutPreset:${id}`,
      );
      await page.click('[data-tip^="Back to the"]');
      await page.click('.tabs [data-tab="projects"]');
      await page
        .locator('#project-list [data-project]', { hasText: meta.name! })
        .locator('[data-action="open-project"]')
        .click();
      await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
      await page.click('[data-tab="layouts"]');
      await page.waitForSelector(`[data-layout-preset="layoutPreset:${id}"][aria-pressed="true"]`);
      expect(await page.isVisible('[data-studio="modified"]')).toBe(false);
    },
    TIMEOUT,
  );

  it(
    'shows what is changed of one play, which changes nothing of the other, and gives it back',
    async () => {
      const { page } = here;
      const before = await timelineOf(page);
      const accuracy = ofSecond(before, 'accuracy');
      await moveBy(page, accuracy, 20, 0);
      await page.waitForSelector('[data-studio="modified"]');
      const changed = await timelineOf(page);
      const others = (timeline: EditTimeline) =>
        elementClipsOf(timeline).filter(({ id }) => id !== accuracy.id);
      expect(others(changed)).toEqual(others(before));
      await page.click('[data-studio="revert-layout-preset"]');
      await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
      expect(await timelineOf(page)).toEqual(before);
    },
    TIMEOUT,
  );

  it(
    'is no change of a video whose plays have changed sides, also of what is as large as its skin has it',
    async () => {
      const { page } = here;
      const before = await timelineOf(page);
      const accuracy = ofSecond(before, 'accuracy');
      expect(accuracy.transform.rect).toBeNull();
      await edit(page, { op: 'swapSides' });
      const swapped = await timelineOf(page);
      const movedTo = ofSecond(swapped, 'accuracy').transform;
      expect(movedTo.position.value).not.toEqual(accuracy.transform.position.value);
      await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
      await moveBy(page, accuracy, 20, 0);
      await page.waitForSelector('[data-studio="modified"]');
      await page.click('[data-studio="revert-layout-preset"]');
      await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
      expect(await timelineOf(page)).toEqual(swapped);
      await edit(page, { op: 'setClipSkin', clips: [accuracy.id], skinId: 'builtin:clean' });
      await page.waitForSelector('[data-studio="modified"]');
      await page.click('[data-studio="revert-layout-preset"]');
      await expect
        .poll(async () => ofSecond(await timelineOf(page), 'accuracy').skinId)
        .toBe('builtin:flat');
      const back = ofSecond(await timelineOf(page), 'accuracy').transform.position.value[0];
      expect(Math.abs(back - movedTo.position.value[0])).toBeLessThan(100);
      await page.waitForSelector('[data-studio="modified"]');
      await page.click('[data-studio="revert-layout-preset"]');
      await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
      expect(await timelineOf(page)).toEqual(swapped);
      await edit(page, { op: 'swapSides' });
      expect(await timelineOf(page)).toEqual(before);
    },
    TIMEOUT,
  );

  it(
    'makes the same video on a computer with nothing of it',
    async () => {
      video = await videoOfOpenProject(here.page);
      expect(here.render.errors).toEqual([]);
      const { id } = await layoutPresetNamed(here.page, NAME);
      await answerSaveDialog(here.launched.app, file);
      await here.page.click(`[data-layout-preset-menu="${id}"]`);
      await here.page.click('[data-item="export"]');
      await here.page.click('dialog[data-dialog="layout-preset-export"] [data-action="confirm"]');
      await here.page.waitForSelector('dialog[data-dialog="layout-preset-export"]', {
        state: 'detached',
      });
      await here.launched.app.close();

      there = await computer();
      const { page, launched } = there;
      await openTwo(there, 'riso');
      await page.click('[data-tab="layouts"]');
      await answerImportDialog(launched.app, [file]);
      await page.click('[data-studio="import-layout-preset"]');
      await page.waitForSelector('dialog[data-dialog="layout-preset-import"][open]');
      await saveShot(page, 'two-plays-layouts-import');
      await page.check('[data-field="import-apply"]');
      await page.click('dialog[data-dialog="layout-preset-import"] [data-action="confirm"]');
      await page.waitForSelector('dialog[data-dialog="layout-preset-import"]', {
        state: 'detached',
      });
      await page.waitForSelector('[data-layout-preset^="layoutPreset:"][aria-pressed="true"]');
      expect(await page.isVisible('[data-studio="modified"]')).toBe(false);
      const arrived = await videoOfOpenProject(page);
      expect(new Set(arrived.frames).size).toBeGreaterThan(30);
      expect(arrived.frames).toEqual(video.frames);
      expect(arrived.sound).toBe(video.sound);
      expect(there.render.errors).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'is not listed in a project of one play, nor applied to it from its file',
    async () => {
      const { page, launched, plays } = there!;
      await page.click('[data-tip^="Back to the"]');
      await page.click('.tabs [data-tab="beatmaps"]');
      await page.click(
        `#detail [data-replay="${plays.stable.replayId}"] [data-action="play-replay"]`,
      );
      await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      if (!(await page.isVisible('.playback[data-studio]'))) await page.keyboard.press('KeyE');
      await page.waitForSelector('.playback[data-studio]');
      await page.click('[data-tab="layouts"]');
      const before = await savedProject(page);
      expect(before.project.timeline.others).toBeUndefined();
      expect(await namesIn(page)).not.toContain(NAME);
      expect(await page.locator('[data-layout-preset$="-of-two"]').count()).toBe(0);
      await layoutsShot(page, 'one');
      await answerImportDialog(launched.app, [file]);
      await page.click('[data-studio="import-layout-preset"]');
      await page.waitForSelector('dialog[data-dialog="layout-preset-import"][open]');
      expect(await page.textContent('dialog[data-dialog="layout-preset-import"]')).toContain(
        MISFIT,
      );
      await saveShot(page, 'two-plays-layouts-misfit');
      await page.click('dialog[data-dialog="layout-preset-import"] [data-action="cancel"]');
      // The loudness of the video may have been measured meanwhile.
      const { loudness: _, ...after } = (await savedProject(page)).project;
      expect(after).toEqual({ ...before.project, loudness: undefined });
      expect(launched.consoleErrors).toEqual([]);
    },
    TIMEOUT,
  );
});
