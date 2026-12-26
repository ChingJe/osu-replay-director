// Every card clip owns its look: split cards, cards selected together, and layout presets.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  applyBuiltinLayoutPreset,
  checkExportJob,
  sceneStyleTiming,
} from '@ord/core';
import type { SceneKind } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { EditTimeline, SceneClip } from '@ord/core/edit';
import { exportedJob } from './export-worker.ts';
import { waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { layoutPresetNamed, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { clickStyle } from './style-menu.ts';
import { seekTo, selectClipAndShow } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_EXPORT_WORKER: '1' }));
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openAutoStudio(launched);
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

/** The cards of the saved project, by start time. */
const cardsOf = (saved: SavedProject, scene?: SceneKind): SceneClip[] =>
  cardClipsOf(saved.project.timeline)
    .filter((card) => scene === undefined || card.scene === scene)
    .sort((a, b) => a.start - b.start);

/** The saved project once `check` takes it. */
const savedWhen = (check: (saved: SavedProject) => boolean): Promise<SavedProject> =>
  savedProjectWhen(page, check, { timeoutMs: 30_000 });

/** The project as saved now. */
const savedNow = (): Promise<SavedProject> => savedWhen(() => true);

/** Selects the card clip `id`, with the playhead inside it. */
async function showCard(id: string): Promise<void> {
  await selectClipAndShow(page, `[data-clip="${id}"]`);
  await page.waitForSelector('[data-studio="style-picker"]');
}

/** The monitor's picture hash once it is exact. */
async function monitorHash(): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
}

/** The picture of the card clip `id` at 40% of its length (the same time while the clip is not moved). */
async function pictureOf(id: string): Promise<string> {
  await showCard(id);
  return monitorHash();
}

/** Chooses `styleId` in the style picker of the selection. */
async function pickStyle(styleId: string): Promise<void> {
  await clickStyle(page, styleId);
  await page.waitForSelector(
    `[data-studio="style-picker"] [data-style="${styleId}"][aria-pressed="true"]`,
  );
}

/** Puts a card of the Media tab's Project section on the time line (the row's Add button). */
async function addFromMedia(item: string): Promise<void> {
  await page.click('[data-tab="media"]');
  await page.waitForSelector('[data-bin="media-project"]');
  await page.hover(`[data-project="${item}"]`);
  await page.click(`[data-project="${item}"] [data-project-add]`);
}

describe('a card clip owns its look', () => {
  let firstHalf = '';
  let secondHalf = '';

  it('splits the results card; restyling the second half leaves the first half’s picture alone', async () => {
    await showCard('results');
    await saveShot(page, 'card-looks-one-card');
    const whole = cardsOf(await savedNow(), 'results')[0]!;
    const cut = whole.start + Math.round(whole.duration * 0.7);
    const nearCut = async (): Promise<string> => {
      await seekTo(page, cut - 200);
      return monitorHash();
    };
    const uncut = await nearCut();
    await seekTo(page, cut);
    await page.keyboard.press('Control+KeyK');
    const split = await savedWhen((saved) => cardsOf(saved, 'results').length === 2);
    // A card that leaves by itself does not leave at the cut: the later half goes on with it.
    expect(whole.options.exit).not.toBe('fade');
    expect(await nearCut()).toBe(uncut);
    [firstHalf, secondHalf] = cardsOf(split, 'results').map((card) => card.id) as [string, string];
    const [a, b] = cardsOf(split, 'results');
    // Each half has its own copy of the look, whatever the other looks like later.
    expect(a!.styleId).toBe(b!.styleId);
    expect(a!.options).toEqual(b!.options);
    const firstBefore = await pictureOf(firstHalf);
    const secondBefore = await pictureOf(secondHalf);
    await pickStyle('builtin:results.block');
    const saved = await savedWhen(
      (now) => cardsOf(now, 'results')[1]?.styleId.endsWith('block') === true,
    );
    expect(cardsOf(saved, 'results').map((card) => card.styleId)).toEqual([
      'builtin:results.arc',
      'builtin:results.block',
    ]);
    // The first half is drawn as before; the second is not.
    expect(await pictureOf(firstHalf)).toBe(firstBefore);
    expect(await pictureOf(secondHalf)).not.toBe(secondBefore);
    // The job carries the look of each half, resolved, and passes the checks of a job.
    const job = await exportedJob(page, launched.app);
    expect(checkExportJob(job)).toBeNull();
    const exported = cardClipsOf(job.timeline).filter((card) => card.scene === 'results');
    expect(exported.map((card) => [card.id, card.styleId])).toEqual([
      [firstHalf, 'builtin:results.arc'],
      [secondHalf, 'builtin:results.block'],
    ]);
    expect(job.look).not.toHaveProperty('scenes');
  });

  it('changes the style of two cards of one kind in one step, and one undo restores both', async () => {
    // A third results card from the Media tab: it takes the look of the first (Arc).
    await showCard(firstHalf);
    await addFromMedia('results');
    const placed = await savedWhen((saved) => cardsOf(saved, 'results').length === 3);
    const added = cardsOf(placed, 'results').find(
      (card) => card.id !== firstHalf && card.id !== secondHalf,
    )!;
    expect(added.styleId).toBe('builtin:results.arc');
    // Select the first half and the new card together: no tile is lit when styles differ, here
    // both are Arc, so one is.
    // Alt picks the one clip (a click on a card selects what is linked to it too).
    await page.locator(`[data-clip="${firstHalf}"]`).click({ modifiers: ['Alt'] });
    await page.locator(`[data-clip="${added.id}"]`).click({ modifiers: ['Control', 'Alt'] });
    await waitForInspector(page);
    await page.waitForSelector('[data-studio="style-picker"]');
    expect(await page.textContent('[data-studio="inspector"]')).toContain('2 items');
    await saveShot(page, 'card-looks-two-cards');
    const before = JSON.stringify(cardsOf(placed, 'results'));
    await pickStyle('builtin:results.hairline');
    const changed = await savedWhen((saved) =>
      cardsOf(saved, 'results').some(
        (card) => card.id === added.id && card.styleId.endsWith('hairline'),
      ),
    );
    expect(
      Object.fromEntries(cardsOf(changed, 'results').map((card) => [card.id, card.styleId])),
    ).toEqual({
      [firstHalf]: 'builtin:results.hairline',
      [secondHalf]: 'builtin:results.block',
      [added.id]: 'builtin:results.hairline',
    });
    await page.keyboard.press('Control+KeyZ');
    const undone = await savedWhen((saved) => JSON.stringify(cardsOf(saved, 'results')) === before);
    expect(
      Object.fromEntries(cardsOf(undone, 'results').map((card) => [card.id, card.styleId])),
    ).toEqual({
      [firstHalf]: 'builtin:results.arc',
      [secondHalf]: 'builtin:results.block',
      [added.id]: 'builtin:results.arc',
    });
  });

  it('puts a card from the Media tab in the look of the first card of its kind', async () => {
    await showCard('player-card');
    await pickStyle('builtin:playerCard.block');
    const restyled = await savedWhen(
      (saved) => cardsOf(saved, 'playerCard')[0]?.styleId.endsWith('block') === true,
    );
    const kept = restyled.project.scenes as Record<string, { styleId: string }[]>;
    await addFromMedia('playerCard');
    const placed = await savedWhen((saved) => cardsOf(saved, 'playerCard').length === 2);
    const [first, second] = cardsOf(placed, 'playerCard');
    expect(first!.id).toBe('player-card');
    expect(second!.styleId).toBe('builtin:playerCard.block');
    expect(second!.options).toEqual(first!.options);
    // The look kept for new cards is not touched by it (it changes when a layout preset is
    // applied or saved).
    expect((placed.project.scenes as Record<string, { styleId: string }[]>).playerCard).toEqual(
      kept.playerCard,
    );
  });

  it('gives every card of a kind the look of a layout preset when it is applied, in one step', async () => {
    const showcase = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:showcase')!;
    const scenes = applyBuiltinLayoutPreset(showcase, BUILTIN_STYLES).scenes;
    const before = await savedNow();
    const timesBefore = Object.fromEntries(
      cardsOf(before).map((card) => [card.id, [card.start, card.duration, card.inPoint]]),
    );
    await page.click('[data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:showcase"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    const applied = await savedWhen((saved) => saved.project.layoutPresetId === 'builtin:showcase');
    for (const card of cardsOf(applied)) {
      expect(card.styleId, card.id).toBe(scenes[card.scene][0]!.styleId);
    }
    // Times and cuts stay where they were.
    expect(
      Object.fromEntries(
        cardsOf(applied).map((card) => [card.id, [card.start, card.duration, card.inPoint]]),
      ),
    ).toEqual(timesBefore);
    // The background under each card is what its new style starts with.
    const timeline = applied.project.timeline as EditTimeline;
    const pictures = timeline.video.find((track) => track.id === 'background')!.clips;
    let checked = 0;
    for (const card of cardsOf(applied)) {
      const own = pictures.find(
        (clip) =>
          clip.kind === 'background' &&
          Math.abs(clip.start - card.start) < 1 &&
          Math.abs(clip.duration - card.duration) < 1,
      );
      const wanted = sceneStyleTiming(card.styleId, [])!.background;
      // A card put in from the Media tab has no background clip of its own.
      if (own === undefined) continue;
      expect(own, card.id).toMatchObject({ dim: wanted.dim, blur: wanted.blur });
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(3);
    // One step: an undo gives back the cards' looks and everything else.
    await page.keyboard.press('Control+KeyZ');
    const undone = await savedWhen((saved) => saved.project.layoutPresetId !== 'builtin:showcase');
    expect(JSON.stringify(cardsOf(undone))).toBe(JSON.stringify(cardsOf(before)));
    expect(JSON.stringify(undone.project.scenes)).toBe(JSON.stringify(before.project.scenes));
  });

  it('saves the cards’ look in a layout preset, which then shows no change', async () => {
    // Showcase again (a redo), so that every card of a kind has one look.
    await page.keyboard.press('Control+Shift+KeyZ');
    await savedWhen((saved) => saved.project.layoutPresetId === 'builtin:showcase');
    const showcase = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:showcase')!;
    const scenes = applyBuiltinLayoutPreset(showcase, BUILTIN_STYLES).scenes;
    const wanted =
      scenes.playerCard[0]!.styleId === 'builtin:playerCard.hairline'
        ? 'builtin:playerCard.arcade'
        : 'builtin:playerCard.hairline';
    // Both player cards together, to another style.
    const players = cardsOf(await savedNow(), 'playerCard');
    await page.locator(`[data-clip="${players[0]!.id}"]`).click({ modifiers: ['Alt'] });
    await page.locator(`[data-clip="${players[1]!.id}"]`).click({ modifiers: ['Control', 'Alt'] });
    await waitForInspector(page);
    await page.waitForSelector('[data-studio="style-picker"]');
    await pickStyle(wanted);
    await savedWhen((saved) =>
      cardsOf(saved, 'playerCard').every((card) => card.styleId === wanted),
    );
    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
    await page.fill('[data-field="layout-preset-name"]', 'Cards look');
    await page.click('dialog[data-dialog="layout-preset-save"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"]', { state: 'detached' });
    const stored = await layoutPresetNamed(page, 'Cards look');
    expect(stored.layoutPreset.parts.scenes!.playerCard[0]!.styleId).toBe(wanted);
    expect(stored.layoutPreset.parts.scenes!.results[0]!.styleId).toBe(scenes.results[0]!.styleId);
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${stored.id}"][aria-pressed="true"]`,
    );
    // The project follows what was saved: the look of new cards is the saved one, and the
    // Layouts tab shows nothing changed.
    const saved = await savedWhen(
      (now) => now.project.layoutPresetId === `layoutPreset:${stored.id}`,
    );
    expect(
      (saved.project.scenes as Record<string, { styleId: string }[]>).playerCard![0]!.styleId,
    ).toBe(wanted);
    expect(await page.locator('[data-studio="status"] .studio-modified-badge').count()).toBe(0);
  });

  it('changes how one of two results cards leaves, and only that one looks otherwise', async () => {
    const [first, second] = cardsOf(await savedNow(), 'results');
    /** The card's picture while its own way out is under way and a fade has not begun. */
    const leaving = async (card: SceneClip): Promise<string> => {
      await showCard(card.id);
      await seekTo(page, card.start + card.duration - 800);
      return monitorHash();
    };
    const firstBefore = await leaving(first!);
    const secondBefore = await leaving(second!);
    expect(second!.options.exit).not.toBe('fade');
    const menu = page.locator('[data-select="option-exit"]');
    if ((await menu.count()) > 0) {
      await menu.locator('.select__btn').click();
      await menu.locator('[role="option"][data-value="fade"]').click();
    } else await page.click('[data-segmented="option-exit"] [data-value="fade"]');
    const saved = await savedWhen((now) => cardsOf(now, 'results')[1]?.options.exit === 'fade');
    expect(cardsOf(saved, 'results')[0]!.options).toEqual(first!.options);
    expect(await leaving(first!)).toBe(firstBefore);
    expect(await leaving(second!)).not.toBe(secondBefore);
    await page.keyboard.press('Control+KeyZ');
    await savedWhen((now) => cardsOf(now, 'results')[1]?.options.exit === second!.options.exit);
    expect(await leaving(second!)).toBe(secondBefore);
  });
});
