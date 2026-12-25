// End-to-end checks of the skin of the mod icons, in the running studio on a synthetic map played
// by Auto with the mods HD and NF, and two skins made at test time (one has the icon of HD, drawn
// with transparent edges; the other has no mod icon at all). Three places draw mod icons:
//  - a leaderboard clip in the Arc look has a Mod icons row, as one in the Classic look does
//    (every built-in leaderboard draws its rows' mods); the clip split in two: choosing a skin for the first half changes its picture and
//    leaves the second half's picture and stored fields as they were (the other half is another
//    clip), and the gameplay clip's skin is not followed; a skin with no mod icon says so and
//    draws the text badges; both halves selected: the row reads Mixed when they differ, and a
//    choice goes to both; the application's own lists (library, inspector's rows) never read a
//    skin's mod icons; an export of the same frames draws the icons as the preview does, bit for
//    bit;
//  - a results card has the same row and the same rules, and a leaderboard clip and a results
//    card selected together read Mixed when they differ, one choice goes to both, and one undo
//    takes it back from both;
//  - the thumbnail has a Mod icons choice after its Accent, which starts at Text badges, is one
//    step of the project's history and is the thumbnail's own; the skin's icon changes the
//    picture of the canvas and the exported PNG, which is the same bytes each time; the Mods size
//    of the style is in its Properties, a new thumbnail has 72, Reset options gives 52, and a
//    change of it changes the picture.
// The clips and the cards share one app launch: the library and the two skins are made once, and
// the project is put back as the play first made it before the cards are looked at. The thumbnail
// has its own launch, on its own beatmap.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { ThumbnailDesign } from '@ord/core';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { ICON_SKIN, PLAIN_SKIN, importIconSkins } from './mod-icons-skins.ts';
import {
  waitForModIcons,
  clearSelection as clearSelectionOf,
  settle as settleOf,
} from './mod-icons-wait.ts';
import { comparePreviewWithExport, onFrameGrid, playStart, previewHash } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import type { SavedProject, SavedProjectData } from './saved.ts';
import { saveShot, writeResult } from './shots.ts';
import { clickClip } from './studio-elements.ts';
import { exportThumbnail, openThumbnailWorkspace } from './thumbnail-sets-rig.ts';
import { openThumbnailStudio, styleTile } from './thumbnail-setup.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
/** Where the exported range starts, ms: the first frame of the clip or card looked at. */
let from = 0;
/** The first half of the clip or card is this long, ms. */
let cutMs = 2000;
/** The part of the video that is exported, ms. */
let spanMs = 4000;
/** What the application asked for that names a mod icon of a skin. */
const iconRequests: string[] = [];

const ROW = '[data-studio="inspector"] [data-prop="modIcons"]';
const SELECT = `${ROW} [data-select="clip-mod-icons"]`;
const NOTE = `${ROW} [data-hint="mod-icons"]`;
const BACK = '[data-tip="Back to the library"]';
const ROWS_LIST = '[data-studio="inspector"] [data-studio="rows-list"]';

/**
 * Opens what the application lists besides the video: the library's replay and beatmap lists and
 * the online leaderboard tab of a difficulty. None of them draws a skin's mod icon.
 */
async function visitLibraryLists(): Promise<void> {
  await page.click('[data-tab="replays"]');
  await page.waitForSelector('#replay-table');
  await page.click('[data-tab="beatmaps"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#beatmap-sets [data-set-id]');
  await page.click('[data-subtab="online"]');
  await page.waitForSelector('#online-leaderboard');
  await page.click('[data-subtab="auto"]');
}

/** The leaderboard clips of a saved time line, in time order. */
function boards(timeline: EditTimeline): ElementClip[] {
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is ElementClip => clip.kind === 'element' && clip.type === 'leaderboard')
    .sort((a, b) => a.start - b.start);
}

/** The results cards of a saved time line, in time order. */
function cards(timeline: EditTimeline): SceneClip[] {
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results')
    .sort((a, b) => a.start - b.start);
}

async function skinIdOf(name: string): Promise<string> {
  const skins = await invoke(page, 'library.listSkins', {});
  return skins.find((skin) => skin.name === name)!.id;
}

async function edit(change: Record<string, unknown>): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

/** Chooses the option `value` ('' is Text badges) of the Mod icons row, opening the menu again if the panel drew over it. */
async function chooseModIcons(value: string): Promise<void> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    await waitForInspector(page);
    try {
      await page.click(`${SELECT} .select__btn`, { timeout: 5000 });
      await page.click(`${SELECT} [role="option"][data-value="${value}"]`, { timeout: 5000 });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`Mod icons ${value} could not be chosen`, { cause: lastError });
}

/**
 * Selects the clip `id` with a click at a place of it that is free: a transition covers the start
 * or the end of a card, and the ruler's header can cover the clip of a track scrolled under it.
 * `modifiers` are held for the click.
 */
async function clickFreeSpot(id: string, modifiers: ('Control' | 'Shift')[] = []): Promise<void> {
  const clip = page.locator(`[data-clip="${id}"]`).first();
  const box = (await clip.boundingBox())!;
  let lastError: unknown = null;
  for (const share of [0.5, 0.3, 0.7, 0.15, 0.85]) {
    const position = { x: Math.max(2, box.width * share), y: box.height / 2 };
    try {
      await clip.click({ modifiers, position, trial: true, timeout: 2000 });
      await clip.click({ modifiers, position });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`No free place to click the clip ${id}`, { cause: lastError });
}

const THUMB_CONTROL = '[data-thumb="mod-icons"]';
const THUMB_SELECT = `${THUMB_CONTROL} [data-select="thumb-mod-icons"]`;
const THUMB_SIZE = '[data-thumb="panel"] [data-field="option-modsSize"]';

const thumbnailOf = (saved: SavedProject): ThumbnailDesign =>
  saved.project.thumbnail as unknown as ThumbnailDesign;

/** The canvas of the thumbnail as a base64 PNG: what the page draws, to tell pictures apart. */
const canvasPicture = (): Promise<string> =>
  page.evaluate(() =>
    document.querySelector<HTMLCanvasElement>('.thumb-canvas')!.toDataURL('image/png'),
  );

/** Waits until the canvas shows a picture other than `before`, and returns it (settled). */
async function changedFrom(before: string): Promise<string> {
  await expect.poll(async () => (await canvasPicture()) !== before).toBe(true);
  let now = await canvasPicture();
  // The icons arrive after the choice: the picture is settled when two reads agree.
  await expect
    .poll(async () => {
      const again = await canvasPicture();
      const same = again === now;
      now = again;
      return same;
    })
    .toBe(true);
  return now;
}

/** Chooses the option `value` ('' is Text badges) of the Mod icons choice. */
async function choose(value: string): Promise<void> {
  await page.click(`${THUMB_SELECT} .select__btn`);
  await page.click(`${THUMB_SELECT} [role="option"][data-value="${value}"]`);
}

const clearSelection = (): Promise<void> => clearSelectionOf(page);
const settle = (): Promise<unknown> => settleOf(page);

describe('mod icons of the clips and the cards', () => {
  /** The project as the play first made it, before any clip had a skin. */
  let firstSaved: SavedProjectData;

  beforeAll(async () => {
    ({ launched, page, render } = await launchWithLongMap());
    await fakeOnlineAnswers(launched, {});
    page.on('request', (request) => {
      if (/selection-mod/i.test(decodeURIComponent(request.url()))) {
        iconRequests.push(request.url());
      }
    });
    // The play is Auto's, with HD and NF: the player's row of the leaderboard lists them.
    await page.click('[data-subtab="auto"]');
    await page.click('[data-auto-mod="HD"]');
    await page.click('[data-auto-mod="NF"]');
    await importIconSkins(launched);
    // Before any clip has a skin: the lists of the library read no icon.
    await visitLibraryLists();
    expect(iconRequests).toEqual([]);
    await openStudioWith(
      page,
      true,
      () => undefined,
      () => {},
    );
    firstSaved = structuredClone((await savedProject(page)).project);
    from = onFrameGrid(playStart(firstSaved.timeline));
    // The range of the export is marked in the project, so the studio is opened again on it.
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.inOut = { in: from, out: from + spanMs };
      },
    );
    await page.setViewportSize({ width: 1920, height: 1080 });
    await settle();
  }, 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  /** Puts the project back as the play first made it, with the range of the export on the first results card. */
  async function openFirstCard(): Promise<void> {
    cutMs = 1000;
    spanMs = 2000;
    const [card] = cards(firstSaved.timeline);
    if (card === undefined) throw new Error('The project has no results card');
    expect(card.duration).toBeGreaterThan(spanMs + 200);
    from = onFrameGrid(card.start);
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        for (const key of Object.keys(project)) delete (project as Record<string, unknown>)[key];
        Object.assign(project, structuredClone(firstSaved), {
          inOut: { in: from, out: from + spanMs },
        });
      },
    );
    await settle();
  }

  describe('the Mod icons row of a leaderboard clip', () => {
    let first: ElementClip;
    let second: ElementClip;
    let inFirst = 0;
    let inSecond = 0;

    it('is there for the Arc look and for the Classic look', async () => {
      const [board] = boards(await savedTimeline(page));
      await edit({ op: 'setLook', clips: [board!.id], styleId: 'builtin:leaderboard.classic' });
      await clickClip(page, board!.id);
      await waitForInspector(page, [board!.id]);
      await page.waitForSelector(ROW);
      await edit({ op: 'setLook', clips: [board!.id], styleId: 'builtin:leaderboard.arc' });
      await waitForInspector(page, [board!.id]);
      await page.waitForSelector(ROW);
      expect(await page.getAttribute(ROW, 'data-tip')).toBe(
        'Draw each mod with the icon of this skin. A mod the skin has no icon for keeps its text badge. This is the clip’s own choice: changing the gameplay clip’s skin does not change it.',
      );
      expect(await page.textContent(`${SELECT} .select__btn`)).toContain('Text badges');
      expect(await page.isVisible(NOTE)).toBe(false);
      // The Rows list of the Inspector reads none of a skin's mod icons either.
      await page.waitForSelector(ROWS_LIST);
      // The application's own screens read none of a skin's mod icons.
      expect(iconRequests).toEqual([]);
    });

    it('draws the chosen skin’s icons in that clip alone, and no other clip follows it', async () => {
      const [board] = boards(await savedTimeline(page));
      await edit({ op: 'split', clips: [board!.id], at: from + cutMs, alone: false });
      [first, second] = boards(await savedWhen(page, (t) => boards(t).length === 2)) as [
        ElementClip,
        ElementClip,
      ];
      inFirst = from + cutMs / 2;
      inSecond = from + cutMs + cutMs / 2;
      await clearSelection();
      await settle();
      const firstBadges = await previewHash(page, inFirst);
      const secondBadges = await previewHash(page, inSecond);
      const iconSkin = await skinIdOf(ICON_SKIN);

      await clickClip(page, first.id);
      await waitForInspector(page, [first.id]);
      await chooseModIcons(iconSkin);
      // The skin's icons are read before the picture is looked at.
      await waitForModIcons(page, 'some');
      const after = boards(await savedWhen(page, (t) => boards(t)[0]!.skinId === iconSkin));
      // The other clip keeps its stored fields: it has no skin at all.
      expect(Object.hasOwn(after[1]!, 'skinId')).toBe(false);
      expect(JSON.stringify(after[1])).toBe(JSON.stringify(second));
      await clearSelection();
      await settle();
      expect(await previewHash(page, inSecond)).toBe(secondBadges);
      // The icons are loaded as they are used: the picture settles on them.
      await settle();
      expect(await previewHash(page, inFirst)).not.toBe(firstBadges);
      // The picture, for a look at the icons (test-results/e2e).
      const shown = await page.evaluate(() => window.__ordTestPreview!.png());
      await writeResult('mod-icons-first-half.png', Buffer.from(shown!.split(',')[1]!, 'base64'));
      // The skin is the clip's own choice: the application read the one icon the skin has for it.
      expect(iconRequests.length).toBeGreaterThan(0);
      expect(iconRequests.every((url) => url.includes('selection-mod-hidden'))).toBe(true);

      // The gameplay clip's skin is another setting: changing it changes no clip's icons.
      const play = (await savedTimeline(page)).video
        .flatMap((track) => track.clips)
        .find((clip) => clip.kind === 'playfield')!;
      await edit({ op: 'setPlayfieldLook', clips: [play.id], patch: { skinId: 'builtin:flat' } });
      const kept = boards(await savedWhen(page, (t) => boards(t).length === 2));
      expect(kept.map((clip) => clip.skinId)).toEqual([iconSkin, undefined]);
    });

    it('says so when the skin has no mod icon, and draws the text badges', async () => {
      const [firstNow] = boards(await savedTimeline(page));
      await edit({ op: 'setModIcons', clips: [firstNow!.id], skinId: null });
      await clickClip(page, firstNow!.id);
      await waitForInspector(page, [firstNow!.id]);
      await waitForModIcons(page, 'text');
      await clearSelection();
      await settle();
      const badges = await previewHash(page, inFirst);
      await clickClip(page, firstNow!.id);
      await waitForInspector(page, [firstNow!.id]);
      await chooseModIcons(await skinIdOf(PLAIN_SKIN));
      // The skin's files are read: it has no icon, and the badges stay the text ones.
      await waitForModIcons(page, 'none');
      await page.waitForSelector(NOTE, { state: 'visible', timeout: 30_000 });
      expect(await page.isVisible(NOTE)).toBe(true);
      expect(await page.getAttribute(NOTE, 'data-tip')).toBe(
        'This skin has no mod icons, so the mods are drawn as text badges.',
      );
      // A notice, not an error: beside the list, and no red box.
      expect(await page.locator('[data-studio="inspector"] .studio-problem').count()).toBe(0);
      await clearSelection();
      await settle();
      expect(await previewHash(page, inFirst)).toBe(badges);
    });

    it('reads Mixed for two clips that differ, and a choice goes to both', async () => {
      await clickClip(page, second.id);
      await page
        .locator(`[data-clip="${first.id}"]`)
        .first()
        .click({ modifiers: ['Control'] });
      await page.waitForSelector(ROW);
      expect(await page.getAttribute(ROW, 'data-mixed')).toBe('true');
      expect(await page.textContent(`${SELECT} .select__btn`)).toContain('Mixed');
      const iconSkin = await skinIdOf(ICON_SKIN);
      await chooseModIcons(iconSkin);
      const both = boards(
        await savedWhen(page, (t) => boards(t).every((c) => c.skinId === iconSkin)),
      );
      expect(both.map((clip) => clip.skinId)).toEqual([iconSkin, iconSkin]);
      // One undo gives both clips their earlier choice back.
      await page.keyboard.press('Control+KeyZ');
      const undone = boards(await savedWhen(page, (t) => boards(t)[1]!.skinId === undefined));
      expect(undone.map((clip) => clip.skinId)).toEqual([await skinIdOf(PLAIN_SKIN), undefined]);
    });
  });

  describeWithFfmpeg('the icons in an export', () => {
    it('are drawn as the preview draws them, bit for bit, in both clips', async () => {
      const iconSkin = await skinIdOf(ICON_SKIN);
      const [one, two] = boards(await savedTimeline(page));
      await edit({ op: 'setModIcons', clips: [one!.id, two!.id], skinId: iconSkin });
      // Both clips draw from one skin: once the selected clip's row says it is read, both can draw it.
      await clickClip(page, one!.id);
      await waitForInspector(page, [one!.id]);
      await waitForModIcons(page, 'some');
      await clearSelection();
      await settle();
      const { unequal, identical } = await comparePreviewWithExport(page, from, {
        span: spanMs,
        scenarios: [
          { name: 'first clip', at: cutMs / 2 },
          { name: 'second clip', at: cutMs + cutMs / 2 },
        ],
      });
      expect(unequal).toEqual([]);
      expect(identical).toBe(2);
      expect(render.errors).toEqual([]);
    }, 900_000);

    it('logged no console errors', () => {
      expect(launched.consoleErrors).toEqual([]);
    });
  });

  describe('the application’s own lists, with clips that have a skin', () => {
    it('read no icon: the Inspector’s Rows and the library’s lists', async () => {
      const iconSkin = await skinIdOf(ICON_SKIN);
      const [one, two] = boards(await savedTimeline(page));
      await edit({ op: 'setModIcons', clips: [one!.id, two!.id], skinId: iconSkin });
      await clickClip(page, one!.id);
      await waitForInspector(page, [one!.id]);
      await waitForModIcons(page, 'some');
      await clearSelection();
      await settle();
      // The video drew the icons, and the icons are in the store: the requests so far are its own.
      const drawn = iconRequests.length;
      expect(drawn).toBeGreaterThan(0);
      await clickClip(page, one!.id);
      await waitForInspector(page, [one!.id]);
      await page.waitForSelector(ROWS_LIST);
      await page.click(BACK);
      await page.waitForSelector('#beatmap-sets[data-state="ready"]');
      await visitLibraryLists();
      expect(iconRequests.length).toBe(drawn);
      expect(iconRequests.every((url) => url.includes('selection-mod-hidden'))).toBe(true);
    });

    it('logged no console errors', () => {
      expect(launched.consoleErrors).toEqual([]);
    });
  });

  describe('results cards', () => {
    beforeAll(openFirstCard, 300_000);
    describe('the Mod icons row of a results card', () => {
      let first: SceneClip;
      let second: SceneClip;
      let inFirst = 0;
      let inSecond = 0;

      it('is there, with the clip’s own tooltip, and says Text badges until a skin is chosen', async () => {
        const [card] = cards(await savedTimeline(page));
        await clickClip(page, card!.id);
        await waitForInspector(page, [card!.id]);
        await page.waitForSelector(ROW);
        expect(await page.getAttribute(ROW, 'data-tip')).toBe(
          'Draw each mod with the icon of this skin. A mod the skin has no icon for keeps its text badge. This is the clip’s own choice: changing the gameplay clip’s skin does not change it.',
        );
        expect(await page.textContent(`${SELECT} .select__btn`)).toContain('Text badges');
      });

      it('draws the chosen skin’s icons in that card alone, and no other card follows it', async () => {
        const [card] = cards(await savedTimeline(page));
        await edit({ op: 'split', clips: [card!.id], at: from + cutMs, alone: false });
        [first, second] = cards(await savedWhen(page, (t) => cards(t).length === 2)) as [
          SceneClip,
          SceneClip,
        ];
        inFirst = from + cutMs / 2;
        inSecond = from + cutMs + cutMs / 2;
        await clearSelection();
        await settle();
        const firstBadges = await previewHash(page, inFirst);
        const secondBadges = await previewHash(page, inSecond);
        const iconSkin = await skinIdOf(ICON_SKIN);

        await clickFreeSpot(first.id);
        await waitForInspector(page, [first.id]);
        await chooseModIcons(iconSkin);
        // The skin's icons are read before the picture is looked at.
        await waitForModIcons(page, 'some');
        const after = cards(await savedWhen(page, (t) => cards(t)[0]!.skinId === iconSkin));
        // The other card keeps its stored fields: it has no skin at all.
        expect(Object.hasOwn(after[1]!, 'skinId')).toBe(false);
        expect(JSON.stringify(after[1])).toBe(JSON.stringify(second));
        await clearSelection();
        await settle();
        expect(await previewHash(page, inSecond)).toBe(secondBadges);
        // The icons are loaded as they are used: the picture settles on them.
        await settle();
        expect(await previewHash(page, inFirst)).not.toBe(firstBadges);
        const shown = await page.evaluate(() => window.__ordTestPreview!.png());
        await writeResult(
          'mod-icons-results-first-half.png',
          Buffer.from(shown!.split(',')[1]!, 'base64'),
        );
      });

      it('draws the text badges, as with no skin, for a skin with no mod icon', async () => {
        const [firstNow] = cards(await savedTimeline(page));
        await edit({ op: 'setModIcons', clips: [firstNow!.id], skinId: null });
        await clickFreeSpot(firstNow!.id);
        await waitForInspector(page, [firstNow!.id]);
        await waitForModIcons(page, 'text');
        await clearSelection();
        await settle();
        const badges = await previewHash(page, inFirst);
        await clickFreeSpot(firstNow!.id);
        await waitForInspector(page, [firstNow!.id]);
        await edit({
          op: 'setModIcons',
          clips: [firstNow!.id],
          skinId: await skinIdOf(PLAIN_SKIN),
        });
        // The skin's files are read: it has no icon, and the badges stay the text ones.
        await waitForModIcons(page, 'none');
        await clearSelection();
        await settle();
        expect(await previewHash(page, inFirst)).toBe(badges);
      });

      it('reads Mixed for a leaderboard clip and a card that differ, one choice goes to both, one undo takes it back', async () => {
        const [board] = boards(await savedTimeline(page));
        await edit({ op: 'setLook', clips: [board!.id], styleId: 'builtin:leaderboard.arc' });
        const iconSkin = await skinIdOf(ICON_SKIN);
        const plain = await skinIdOf(PLAIN_SKIN);
        await edit({ op: 'setModIcons', clips: [board!.id], skinId: plain });
        await edit({ op: 'setModIcons', clips: [second.id], skinId: iconSkin });
        await clickClip(page, board!.id);
        await waitForInspector(page, [board!.id]);
        await clickFreeSpot(second.id, ['Control']);
        await page.waitForSelector(ROW);
        expect(await page.getAttribute(ROW, 'data-mixed')).toBe('true');
        expect(await page.textContent(`${SELECT} .select__btn`)).toContain('Mixed');
        await chooseModIcons(iconSkin);
        const both = await savedWhen(
          page,
          (t) =>
            boards(t)[0]!.skinId === iconSkin &&
            cards(t).every((c, i) => i === 0 || c.skinId === iconSkin),
        );
        expect(boards(both)[0]!.skinId).toBe(iconSkin);
        expect(cards(both)[1]!.skinId).toBe(iconSkin);
        await page.keyboard.press('Control+KeyZ');
        const undone = await savedWhen(page, (t) => boards(t)[0]!.skinId === plain);
        expect(cards(undone)[1]!.skinId).toBe(iconSkin);
        expect(boards(undone)[0]!.skinId).toBe(plain);
      });
    });

    describeWithFfmpeg('the icons of a card in an export', () => {
      it('are drawn as the preview draws them, bit for bit, in both cards', async () => {
        const iconSkin = await skinIdOf(ICON_SKIN);
        const [one, two] = cards(await savedTimeline(page));
        await edit({ op: 'setModIcons', clips: [one!.id, two!.id], skinId: iconSkin });
        // Both cards draw from one skin: once the selected card's row says it is read, both can draw it.
        await clickFreeSpot(one!.id);
        await waitForInspector(page, [one!.id]);
        await waitForModIcons(page, 'some');
        await clearSelection();
        await settle();
        const { unequal, identical } = await comparePreviewWithExport(page, from, {
          span: spanMs,
          scenarios: [
            { name: 'first card', at: cutMs / 2 },
            { name: 'second card', at: cutMs + cutMs / 2 },
          ],
        });
        expect(unequal).toEqual([]);
        expect(identical).toBe(2);
        expect(render.errors).toEqual([]);
      }, 900_000);

      it('logged no console errors', () => {
        expect(launched.consoleErrors).toEqual([]);
      });
    });
  });
});

describe('the thumbnail’s mod icons', () => {
  let folder: string;

  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await importIconSkins(launched);
    await openThumbnailStudio(launched, ['HD', 'NF']);
    await openThumbnailWorkspace(page, 'Thumbnail Song');
    folder = path.join(launched.tempDir, 'mod-icon-thumbs');
    await mkdir(folder, { recursive: true });
  }, 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  describe('the thumbnail’s Mod icons', () => {
    it('is after the Accent, says Text badges, and has the thumbnail’s own tooltip', async () => {
      await page.waitForSelector(THUMB_CONTROL);
      expect(await page.getAttribute(THUMB_CONTROL, 'data-tip')).toBe(
        'Draw each mod of this thumbnail with the icon of this skin. A mod the skin has no icon for keeps its text badge. This is the thumbnail’s own choice.',
      );
      expect(await page.textContent(`${THUMB_SELECT} .select__btn`)).toContain('Text badges');
      const order = await page
        .locator('.thumb-head > *')
        .evaluateAll((nodes) =>
          nodes.slice(0, 2).map((node) => (node as HTMLElement).dataset.thumb ?? node.className),
        );
      expect(order[1]).toBe('mod-icons');
    });

    it('draws the skin’s icons on the canvas and in the exported PNG, the same bytes each time', async () => {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const badges = await canvasPicture();
      const badgesPng = await exportThumbnail(launched, path.join(folder, 'badges.png'));
      const iconSkin = await skinIdOf(ICON_SKIN);
      const clipsBefore = JSON.stringify(
        (await savedProjectWhen(page, () => true)).project.timeline,
      );
      const badgesTile = await untilValue(
        () => styleTile(page),
        (tile) => tile !== null,
      );
      await choose(iconSkin);
      const saved = await savedProjectWhen(page, (s) => thumbnailOf(s).skinId === iconSkin);
      expect(thumbnailOf(saved).skinId).toBe(iconSkin);
      await page.waitForSelector(`${THUMB_CONTROL}[data-icons="some"]`);
      // The style's tile shows the icons too.
      await untilValue(
        () => styleTile(page),
        (tile) => tile !== null && tile !== badgesTile,
      );
      // The video's clips are as they were: the thumbnail's skin is not one of theirs.
      expect(JSON.stringify(saved.project.timeline)).toBe(clipsBefore);
      const icons = await changedFrom(badges);
      await saveShot(page, 'thumbnail-mod-icons');
      const first = await exportThumbnail(launched, path.join(folder, 'icons-a.png'));
      const second = await exportThumbnail(launched, path.join(folder, 'icons-b.png'));
      expect(second.equals(first)).toBe(true);
      expect(first.equals(badgesPng)).toBe(false);
      // One step of the history: undone, the text badges are back, exactly.
      await page.click('[data-thumb="undo"]');
      await page.waitForSelector('.toast >> text=Undid: Mod icons of Thumbnail');
      await savedProjectWhen(page, (s) => thumbnailOf(s).skinId === undefined);
      await expect.poll(canvasPicture).toBe(badges);
      await expect.poll(() => styleTile(page)).toBe(badgesTile);
      await page.click('[data-thumb="redo"]');
      await savedProjectWhen(page, (s) => thumbnailOf(s).skinId === iconSkin);
      await expect.poll(canvasPicture).toBe(icons);
    });

    it('draws the text badges for a skin with no mod icon', async () => {
      await choose('');
      await savedProjectWhen(page, (s) => thumbnailOf(s).skinId === undefined);
      await expect.poll(async () => (await canvasPicture()).length).toBeGreaterThan(0);
      const badges = await canvasPicture();
      await choose(await skinIdOf(PLAIN_SKIN));
      await savedProjectWhen(page, (s) => thumbnailOf(s).skinId !== undefined);
      // The skin's files are read (it has no icon): only then is the picture compared.
      await page.waitForSelector(`${THUMB_CONTROL}[data-icons="none"]`);
      await expect.poll(canvasPicture).toBe(badges);
      await choose('');
    });
  });

  describe('the thumbnail’s Mods size', () => {
    it('is 72 in a new thumbnail, changes the picture, and is 52 after Reset options', async () => {
      const saved = await savedProjectWhen(page, (s) => thumbnailOf(s).options !== undefined);
      expect(thumbnailOf(saved).options.modsSize).toBe(72);
      await page.click('[data-thumb="layers"] [data-layer="style"]');
      const before = await canvasPicture();
      await page.waitForSelector(THUMB_SIZE);
      await page.fill(THUMB_SIZE, '90');
      await page.press(THUMB_SIZE, 'Tab');
      await savedProjectWhen(page, (s) => thumbnailOf(s).options.modsSize === 90);
      await changedFrom(before);
      await page.click('[data-studio="reset-style-options"]');
      await savedProjectWhen(page, (s) => thumbnailOf(s).options.modsSize === 52);
      expect(await page.inputValue(THUMB_SIZE)).toBe('52');
    });
  });

  describe('the console', () => {
    it('logged no errors', () => {
      expect(launched.consoleErrors).toEqual([]);
    });
  });
});
