// End-to-end checks of the mod chips on the beatmap card and of the Hide mods row of the cards,
// in the running studio on a synthetic map played by Auto with the mods HD and NF:
//  - a beatmap card draws the chips under its stars; Show mods off takes them away, and a card
//    whose every mod is hidden is drawn as the card with Show mods off is;
//  - the Hide mods row has the twelve buttons, a click hides the mod on the card alone (the
//    other card keeps its stored fields), one undo takes it back, and the row is greyed with its
//    choice kept while Show mods is off;
//  - two cards selected together read Mixed where they differ, one click hides the mod on both,
//    and one undo takes it back from both.
// All of it shares one app launch.
import type { SceneClip } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeOnlineAnswers } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import type { LaunchedApp } from './launch.ts';
import { clearSelection, settle } from './mod-icons-wait.ts';
import { onFrameGrid, playStart, previewHash } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { clickClip } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

const ROW = '[data-studio="inspector"] [data-prop="hiddenMods"]';
const button = (mod: string): string => `${ROW} [data-hide-mod="${mod}"]`;
const MODS = ['NM', 'EZ', 'HD', 'DT', 'NC', 'HT', 'HR', 'FL', 'NF', 'SO', 'SD', 'PF'];

/** The cards of one scene on a saved time line, in time order. */
function cardsOf(timeline: EditTimeline, scene: string): SceneClip[] {
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === scene)
    .sort((a, b) => a.start - b.start);
}

async function edit(change: Record<string, unknown>): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied as never), change);
  expect(refused).toBeNull();
}

/** Selects the card `id`, adding it to the selection when `add` (a click with Ctrl on the clip). */
async function select(id: string, add = false): Promise<void> {
  if (!add) {
    await clickClip(page, id);
    await page.waitForSelector(ROW);
    return;
  }
  const clip = page.locator(`[data-clip="${id}"]`).first();
  await clip.click({ modifiers: ['Control'] });
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.querySelector('[data-hide-mod="HD"]') !== null,
    ROW,
  );
}

const pressed = (mod: string): Promise<string | null> =>
  page.getAttribute(button(mod), 'aria-pressed');

describe('mod chips and hidden mods on the cards', () => {
  let beatmap: SceneClip;
  let results: SceneClip;
  /** A moment in which the beatmap card is settled. */
  let at = 0;

  beforeAll(async () => {
    ({ launched, page } = await launchWithLongMap());
    await fakeOnlineAnswers(launched, {});
    await page.click('[data-subtab="auto"]');
    await page.click('[data-auto-mod="HD"]');
    await page.click('[data-auto-mod="NF"]');
    await openStudioWith(
      page,
      true,
      () => undefined,
      () => {},
    );
    const saved = (await savedProject(page)).project.timeline;
    [beatmap] = cardsOf(saved, 'beatmapCard') as [SceneClip];
    [results] = cardsOf(saved, 'results') as [SceneClip];
    at = onFrameGrid(beatmap.start + 2400);
    expect(playStart(saved)).toBeGreaterThan(0);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await settle(page);
  }, 300_000);

  afterAll(async () => {
    await launched?.close();
  });

  it('draws the chips of the play under the stars, and nothing of them with Show mods off', async () => {
    await clearSelection(page);
    await settle(page);
    const withChips = await previewHash(page, at);
    await edit({
      op: 'setLook',
      clips: [beatmap.id],
      option: { key: 'showMods', value: false },
    });
    await settle(page);
    const without = await previewHash(page, at);
    expect(without).not.toBe(withChips);
    await edit({ op: 'setLook', clips: [beatmap.id], option: { key: 'showMods', value: true } });
    await settle(page);
    expect(await previewHash(page, at)).toBe(withChips);
  });

  it('has the twelve buttons, none pressed, and the tip of the row', async () => {
    await select(beatmap.id);
    const found = await page.$$eval(`${ROW} [data-hide-mod]`, (nodes) =>
      nodes.map((node) => node.getAttribute('data-hide-mod')),
    );
    expect(found).toEqual(MODS);
    for (const mod of MODS) expect(await pressed(mod)).toBe('false');
    expect(await page.getAttribute(ROW, 'data-tip')).toBe(
      'Mods this clip does not draw, whatever the play. NM is drawn for a play without mods. When every mod of the play is hidden, none is drawn.',
    );
  });

  it('hides a mod on the card alone, and one undo takes it back', async () => {
    await clearSelection(page);
    await settle(page);
    const before = await previewHash(page, at);
    await select(beatmap.id);
    await page.click(button('HD'));
    const after = await savedWhen(
      page,
      (t) => cardsOf(t, 'beatmapCard')[0]!.hiddenMods?.[0] === 'HD',
    );
    expect(cardsOf(after, 'beatmapCard')[0]!.hiddenMods).toEqual(['HD']);
    // The other card has no field at all.
    expect(Object.hasOwn(cardsOf(after, 'results')[0]!, 'hiddenMods')).toBe(false);
    await page.waitForSelector(`${button('HD')}[aria-pressed="true"]`);
    await clearSelection(page);
    await settle(page);
    expect(await previewHash(page, at)).not.toBe(before);
    await select(beatmap.id);
    await page.keyboard.press('Control+KeyZ');
    const undone = await savedWhen(
      page,
      (t) => cardsOf(t, 'beatmapCard')[0]!.hiddenMods === undefined,
    );
    expect(Object.hasOwn(cardsOf(undone, 'beatmapCard')[0]!, 'hiddenMods')).toBe(false);
    await clearSelection(page);
    await settle(page);
    expect(await previewHash(page, at)).toBe(before);
  });

  it('draws a card whose every mod is hidden as the card with Show mods off', async () => {
    await clearSelection(page);
    await edit({ op: 'setHiddenMods', clips: [beatmap.id], mods: ['HD', 'NF'], hidden: true });
    await settle(page);
    const allHidden = await previewHash(page, at);
    await edit({ op: 'setHiddenMods', clips: [beatmap.id], mods: ['HD', 'NF'], hidden: false });
    await edit({ op: 'setLook', clips: [beatmap.id], option: { key: 'showMods', value: false } });
    await settle(page);
    expect(await previewHash(page, at)).toBe(allHidden);
    await edit({ op: 'setLook', clips: [beatmap.id], option: { key: 'showMods', value: true } });
  });

  it('greys the row with its choice kept while Show mods is off', async () => {
    await edit({ op: 'setHiddenMods', clips: [beatmap.id], mods: ['HR'], hidden: true });
    await edit({ op: 'setLook', clips: [beatmap.id], option: { key: 'showMods', value: false } });
    await select(beatmap.id);
    await page.waitForSelector(`${ROW}[data-greyed="true"]`);
    expect(await page.isDisabled(button('HR'))).toBe(true);
    expect(await pressed('HR')).toBe('true');
    const kept = cardsOf(await savedTimeline(page), 'beatmapCard')[0]!;
    expect(kept.hiddenMods).toEqual(['HR']);
    await edit({ op: 'setLook', clips: [beatmap.id], option: { key: 'showMods', value: true } });
    await page.waitForSelector(`${ROW}:not([data-greyed])`);
    expect(await page.isDisabled(button('HR'))).toBe(false);
    await edit({ op: 'setHiddenMods', clips: [beatmap.id], mods: ['HR'], hidden: false });
  });

  it('reads Mixed for cards that differ, one click hides the mod on both, one undo takes it back', async () => {
    await edit({ op: 'setHiddenMods', clips: [beatmap.id], mods: ['DT'], hidden: true });
    await select(beatmap.id);
    await select(results.id, true);
    await waitForInspector(page, [beatmap.id, results.id]);
    await page.waitForSelector(`${button('DT')}[aria-pressed="mixed"]`);
    expect(await pressed('HD')).toBe('false');
    await page.click(button('DT'));
    const both = await savedWhen(
      page,
      (t) =>
        cardsOf(t, 'beatmapCard')[0]!.hiddenMods?.includes('DT') === true &&
        cardsOf(t, 'results')[0]!.hiddenMods?.includes('DT') === true,
    );
    expect(cardsOf(both, 'results')[0]!.hiddenMods).toEqual(['DT']);
    await page.waitForSelector(`${button('DT')}[aria-pressed="true"]`);
    await page.keyboard.press('Control+KeyZ');
    const undone = await savedWhen(page, (t) => cardsOf(t, 'results')[0]!.hiddenMods === undefined);
    expect(cardsOf(undone, 'beatmapCard')[0]!.hiddenMods).toEqual(['DT']);
  });
});
