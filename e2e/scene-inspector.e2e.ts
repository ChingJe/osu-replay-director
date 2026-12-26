// The inspector of a card clip, and made-up card packs imported and chosen in it.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';
import { SCENE_KINDS } from '@ord/core';
import type { SceneKind, SceneLooks } from '@ord/core';
import { cardLooksOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { solidPng } from '../test-support/images.ts';
import { scenePackFile } from '../test-support/scene-pack.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { layoutPresetNamed, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { dragTo, selectClipAndShow } from './timeline-parts.ts';
import { stillBox } from './layout.ts';
import { chooseStyleMenuItem, setStylesOpen } from './style-menu.ts';

let launched: LaunchedApp;
let page: Page;

/** What the made-up pack of a card says of itself (`scene-pack.ts`'s defaults). */
const NATURAL = 4000;
const SETTLE = 1000;
const PACK_ID = 'example:playerCard.plain';
/** The natural length of the built-in player and beatmap cards, ms. */
const BUILTIN_NATURAL = 4500;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await openAutoStudio(launched);
});

afterAll(async () => {
  await launched?.close();
});

/** The scene clip of the saved project with id `id`. */
function sceneClip(saved: SavedProject, id: string): { start: number; duration: number } {
  const timeline = saved.project.timeline as unknown as {
    video: { clips: { id: string; start: number; duration: number }[] }[];
  };
  return timeline.video.flatMap((track) => track.clips).find((clip) => clip.id === id)!;
}

/** The look of each kind of card of the saved project: that of its first card. */
const scenesOf = (saved: SavedProject) => {
  const looks = cardLooksOf(
    saved.project.timeline as unknown as EditTimeline,
    saved.project.scenes as SceneLooks,
  );
  return Object.fromEntries(
    SCENE_KINDS.map((kind) => [kind, looks[kind][0]!]),
  ) as unknown as Record<SceneKind, { styleId: string; options: Record<string, unknown> }>;
};

/** Selects the card clip with id `id` and puts the monitor on it. */
async function showCard(id: string): Promise<void> {
  await selectClipAndShow(page, `[data-clip="${id}"]`);
  await page.waitForSelector('[data-studio="style-picker"]');
}

/** Opens the file `file` through the "+" of the style section (the open dialog is answered here). */
async function importFile(file: string): Promise<void> {
  await answerImportDialog(launched.app, [file]);
  await chooseStyleMenuItem(page, 'import-style-pack');
}

/** Waits until the monitor has drawn the frame exactly, and returns its picture as RGB at `at` (fractions of the frame). */
async function monitorPixel(at: { x: number; y: number }): Promise<[number, number, number]> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  return page.evaluate(async (point) => {
    const url = window.__ordTestPreview!.png()!;
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const [r, g, b] = context.getImageData(
      Math.round(point.x * image.width),
      Math.round(point.y * image.height),
      1,
      1,
    ).data;
    return [r!, g!, b!] as [number, number, number];
  }, at);
}

/** The monitor's picture hash once it is exact. */
async function monitorHash(): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
}

/** The text of the Length row of the inspector. */
const lengthText = async (): Promise<string> =>
  (await page.textContent('[data-studio="clip-length"]'))!.replace(/\s+/g, ' ').trim();

/** The pack's bar, in the middle of the frame under the name: where red shows when the bar does. */
const BAR = { x: 0.5, y: 620 / 1080 };

describe('the inspector of a card clip', () => {
  it('shows the head, the length against the natural length and the style tiles of the card', async () => {
    await showCard('player-card');
    const inspector = (await page.textContent('[data-studio="inspector"]'))!;
    expect(inspector).toContain('Card clip');
    expect(inspector).toContain('Player card');
    expect(await page.textContent('.studio-insp__kind')).toContain('playerCard');
    expect(await lengthText()).toBe(`3.0 s · animations ×${(BUILTIN_NATURAL / 3000).toFixed(2)}`);
    // The length is not typed here: it is dragged on the timeline.
    expect(await page.locator('[data-studio="clip-length"] input').count()).toBe(0);
    const tip = await page
      .locator('[data-studio="clip-length"]')
      .locator('xpath=..')
      .getAttribute('data-tip');
    expect(tip).toContain('natural length (4.5 s)');
    // The built-in styles (the looks), with none of the packs' group.
    await setStylesOpen(page, true);
    const styles = await page
      .locator('[data-studio="styles"] [data-style]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-style')));
    expect(styles).toEqual(LOOK_IDS.map((look) => `builtin:playerCard.${look}`));
    expect(await page.locator('[data-studio="fold-style-packs"]').count()).toBe(0);
    expect(
      await page.locator('[data-style="builtin:playerCard.arc"]').getAttribute('aria-pressed'),
    ).toBe('true');
    // Built-in styles have no pack to show or remove, but the Arc card has options to reset.
    expect(await page.locator('[data-studio="remove-style-pack"]').count()).toBe(0);
    expect(await page.locator('[data-studio="reset-style-options"]').count()).toBe(1);
    await saveShot(page, 'scene-inspector-player-card');
  });

  it('marks on the selected clip where the style’s entrance is done', async () => {
    const mark = page.locator('[data-clip="player-card"] .tl-settle');
    await mark.waitFor();
    const saved = await savedProjectWhen(page, () => true);
    const clip = sceneClip(saved, 'player-card');
    const px = Number(await page.locator('[data-studio="lanes"]').getAttribute('data-px-per-ms'));
    const at = Number(await mark.getAttribute('data-settle'));
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThanOrEqual(clip.duration);
    const box = await stillBox(mark);
    const clipBox = await stillBox(page.locator('[data-clip="player-card"]'));
    expect(Math.abs(box.x - clipBox.x - at * px)).toBeLessThan(2);
    expect(clip.duration).toBeLessThan(BUILTIN_NATURAL);
    // Only the selected clip has one.
    expect(await page.locator('.tl-settle').count()).toBe(1);
    await showCard('beatmap-card');
    expect(await page.locator('.tl-settle').count()).toBe(1);
    expect(await page.locator('[data-clip="beatmap-card"] .tl-settle').count()).toBe(1);
    // The Arc card has options, so it can be put back to their defaults.
    expect(await page.locator('[data-studio="reset-style-options"]').count()).toBe(1);
    await saveShot(page, 'scene-inspector-beatmap-card');
    await showCard('results');
    expect(await page.textContent('.studio-insp__kind')).toContain('results');
    // The Arc results card has options too.
    expect(await page.locator('[data-studio="reset-style-options"]').count()).toBe(1);
    await saveShot(page, 'scene-inspector-results');
    await showCard('player-card');
  });

  it('says and marks the same of a card that was cut as of the whole card', async () => {
    const whole = sceneClip(await savedProjectWhen(page, () => true), 'player-card');
    const said = (await lengthText()).split(' · ')[1]!;
    const settled = Number(
      await page.locator('[data-clip="player-card"] .tl-settle').getAttribute('data-settle'),
    );
    const half = whole.duration / 2;
    const refused = await page.evaluate(
      (at) => window.__ordTestEdit!({ op: 'split', clips: ['player-card'], at, alone: false }),
      whole.start + half,
    );
    expect(refused).toBeNull();
    const cut = await savedProjectWhen(page, (p) => sceneClip(p, 'player-card').duration === half);
    const later = (cut.project.timeline as unknown as EditTimeline).video
      .flatMap((track) => track.clips as { id: string; kind: string; start: number }[])
      .find((clip) => clip.kind === 'scene' && clip.start === whole.start + half)!;
    const marked: number[] = [];
    for (const [id, from] of [
      ['player-card', 0],
      [later.id, half],
    ] as const) {
      await showCard(id);
      expect((await lengthText()).split(' · ')[1]).toBe(said);
      for (const mark of await page.locator(`[data-clip="${id}"] .tl-settle`).all()) {
        marked.push(from + Number(await mark.getAttribute('data-settle')));
      }
    }
    expect(marked).toHaveLength(1);
    expect(marked[0]).toBeCloseTo(settled, 6);
    await page.keyboard.press('Control+KeyZ');
    await savedProjectWhen(page, (p) => sceneClip(p, 'player-card').duration === whole.duration);
    await showCard('player-card');
  });
});

describe('a pack of a card', () => {
  it('is imported from the "+" of its own card, drawn as a tile and used, and the monitor draws it', async () => {
    const file = path.join(launched.tempDir, 'plain.ordstyle');
    await writeFile(file, scenePackFile('playerCard'));
    await importFile(file);
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    const summary = (await page.textContent('[data-field="pack-summary"]'))!;
    for (const text of [PACK_ID, 'Card', 'playerCard', '1.0.0', 'CC0-1.0']) {
      expect(summary).toContain(text);
    }
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    const saved = await savedProjectWhen(
      page,
      (project) => scenesOf(project).playerCard.styleId === PACK_ID,
    );
    // Every option at its default.
    expect(scenesOf(saved).playerCard.options).toEqual({ bar: true, colour: '#ff5050', size: 96 });
    expect(scenesOf(saved).beatmapCard.styleId).toBe('builtin:beatmapCard.arc');
    // The packs' group, folded away to the style in use when there are many; here it shows.
    await page.waitForSelector('[data-studio="fold-style-packs"]');
    expect(await page.locator('[data-studio="pack-styles"] [data-style]').count()).toBe(1);
    // The form of the pack and Reset options; the pack's info is the tip of its tile.
    const inspector = (await page.textContent('[data-studio="inspector"]'))!;
    for (const text of ['Bar colour', 'Text size', 'Reset options']) {
      expect(inspector).toContain(text);
    }
    const about = (await page.getAttribute(`[data-style="${PACK_ID}"]`, 'data-tip'))!;
    for (const text of [PACK_ID, 'Needs']) expect(about).toContain(text);
    // The length now reads against the pack's natural length.
    expect(await lengthText()).toBe(`3.0 s · animations ×${(NATURAL / 3000).toFixed(2)}`);
    // The tile is the picture the pack draws: the bar of the pack, red, under the name.
    const tile = await page.locator(`[data-style="${PACK_ID}"] canvas`).evaluate(async (node) => {
      const canvas = node as HTMLCanvasElement;
      const context = canvas.getContext('2d')!;
      const [r, g, b, a] = context.getImageData(160, 103, 1, 1).data;
      return { rgb: [r!, g!, b!], alpha: a!, size: [canvas.width, canvas.height] };
    });
    expect(tile.size).toEqual([320, 180]);
    expect(tile.rgb[0]).toBeGreaterThan(200);
    expect(tile.rgb[1]).toBeLessThan(120);
    expect(tile.alpha).toBe(255);
    // The monitor draws the card in the pack: a red bar under the name.
    await page.waitForSelector('[data-studio="monitor"][data-scene="Player card"]');
    const [r, g, b] = await monitorPixel(BAR);
    expect([r > 200, g < 120, b < 120]).toEqual([true, true, true]);
    await saveShot(page, 'scene-inspector-pack');
  });

  it('changes the monitor with an option, one step of the history, and Reset options is another', async () => {
    const before = await monitorHash();
    await page.click('[data-studio="inspector"] [data-switch="option-bar"]');
    await savedProjectWhen(page, (project) => scenesOf(project).playerCard.options.bar === false);
    expect(await page.getAttribute('[data-studio="undo"]', 'data-tip')).toBe(
      'Undo: Option of Player card',
    );
    await page.waitForFunction((was) => window.__ordTestPreview?.snapshot().hash !== was, before, {
      timeout: 30_000,
    });
    // No bar now: the middle of the frame under the name is not red.
    const [r] = await monitorPixel(BAR);
    expect(r).toBeLessThan(120);
    const hidden = await monitorHash();
    expect(hidden).not.toBe(before);
    // Reset options: every option at its default again, as one step.
    await page.click('[data-studio="reset-style-options"]');
    const saved = await savedProjectWhen(page, (p) => scenesOf(p).playerCard.options.bar === true);
    expect(scenesOf(saved).playerCard.options).toEqual({ bar: true, colour: '#ff5050', size: 96 });
    expect(await page.getAttribute('[data-studio="undo"]', 'data-tip')).toBe(
      'Undo: Reset options of Player card',
    );
    expect(await monitorHash()).toBe(before);
    // One undo goes back to the option, another to the style of the card.
    await page.keyboard.press('Control+KeyZ');
    await savedProjectWhen(page, (p) => scenesOf(p).playerCard.options.bar === false);
    await page.keyboard.press('Control+KeyZ');
    await savedProjectWhen(page, (p) => scenesOf(p).playerCard.options.bar === true);
    await page.keyboard.press('Control+Shift+KeyZ');
    await savedProjectWhen(page, (p) => scenesOf(p).playerCard.options.bar === false);
    await page.keyboard.press('Control+Shift+KeyZ');
    await savedProjectWhen(page, (p) => scenesOf(p).playerCard.options.bar === true);
  });

  it('says how much faster the animations run in a clip shorter than the natural length, and marks the entrance earlier', async () => {
    const px = Number(await page.locator('[data-studio="lanes"]').getAttribute('data-px-per-ms'));
    const edge = await stillBox(page.locator('[data-clip="player-card"] [data-edge="end"]'));
    await dragTo(
      page,
      edge.x + edge.width / 2,
      edge.y + edge.height / 2,
      edge.x + edge.width / 2 - 1000 * px,
    );
    const saved = await savedProjectWhen(
      page,
      (project) => sceneClip(project, 'player-card').duration < 2500,
    );
    const { duration } = sceneClip(saved, 'player-card');
    expect(duration).toBeGreaterThanOrEqual(1000);
    expect(await lengthText()).toBe(
      `${(duration / 1000).toFixed(1)} s · animations ×${(NATURAL / duration).toFixed(2)}`,
    );
    // Its entrance is done at the settle time of the pack, in proportion.
    const mark = page.locator('[data-clip="player-card"] .tl-settle');
    const at = Number(await mark.getAttribute('data-settle'));
    expect(at).toBeCloseTo(SETTLE * (duration / NATURAL), 6);
    const box = await stillBox(mark);
    const clipBox = await stillBox(page.locator('[data-clip="player-card"]'));
    expect(Math.abs(box.x - clipBox.x - at * px)).toBeLessThan(2);
    await saveShot(page, 'scene-inspector-short');
    await page.keyboard.press('Control+KeyZ');
    await savedProjectWhen(page, (project) => sceneClip(project, 'player-card').duration >= 3000);
    expect(await lengthText()).toBe(`3.0 s · animations ×${(NATURAL / 3000).toFixed(2)}`);
  });

  it('is installed but not taken from the "+" of another card, which says what it is for', async () => {
    const file = path.join(launched.tempDir, 'other.ordstyle');
    await writeFile(file, scenePackFile('beatmapCard'));
    await importFile(file);
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.locator('.toast', { hasText: 'is a style for beatmap cards' }).waitFor();
    expect(
      (await invoke(page, 'stylePacks.list', {})).map((pack) => pack.manifest.id).sort(),
    ).toEqual(['example:beatmapCard.plain', PACK_ID]);
    // The player card keeps its style, and the pack is not offered among its tiles.
    const saved = await savedProjectWhen(page, () => true);
    expect(scenesOf(saved).playerCard.styleId).toBe(PACK_ID);
    expect(await page.locator('[data-style="example:beatmapCard.plain"]').count()).toBe(0);
    // It is offered to the beatmap card.
    await showCard('beatmap-card');
    await page.waitForSelector('[data-style="example:beatmapCard.plain"]');
    await showCard('player-card');
  });

  it('asks before it is removed, and a card in it falls back to the default with a note', async () => {
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    await page.click('[data-studio="remove-style-pack"]');
    await page.waitForSelector('dialog[data-dialog="style-pack-remove"][open]');
    const text = (await page.textContent('dialog[data-dialog="style-pack-remove"]'))!;
    expect(text).toContain('Player card');
    expect(text).toContain('will fall back to the default style');
    await page.click('dialog[data-dialog="style-pack-remove"] [data-action="confirm"]');
    await page.waitForSelector('.studio-problem');
    expect(await page.textContent('.studio-problem')).toContain(PACK_ID);
    expect((await invoke(page, 'stylePacks.list', {})).map((pack) => pack.manifest.id)).toEqual([
      'example:beatmapCard.plain',
    ]);
    // Drawn in the default (the length reads against its natural length); no tile is the card's.
    expect(await lengthText()).toBe(`3.0 s · animations ×${(BUILTIN_NATURAL / 3000).toFixed(2)}`);
    expect(await page.locator('[data-studio="style-picker"] [aria-pressed="true"]').count()).toBe(
      0,
    );
    // The monitor no longer draws the pack's bar.
    const [r, g] = await monitorPixel(BAR);
    expect(r > 200 && g < 120).toBe(false);
    // The project still names the pack: installing it again brings it back.
    const saved = await savedProjectWhen(page, () => true);
    expect(scenesOf(saved).playerCard.styleId).toBe(PACK_ID);
    await saveShot(page, 'scene-inspector-removed');
  });
});

describe('a card pack with a picture of the library', () => {
  const PHOTO_ID = 'example:playerCard.photo';
  const NAME = 'card-picture.png';
  const COLOUR = [32, 96, 255] as const;
  /** The middle of the picture the pack draws (760–1160 × 180–405 of 1920 × 1080). */
  const PICTURE_AT = { x: 0.5, y: 292 / 1080 };
  const isPicture = ([r, g, b]: readonly number[]): boolean =>
    Math.abs(r! - COLOUR[0]) < 8 && Math.abs(g! - COLOUR[1]) < 8 && Math.abs(b! - COLOUR[2]) < 8;
  let hash = '';

  it('draws the file chosen for its option on the monitor, as one step of the history', async () => {
    const pack = path.join(launched.tempDir, 'photo.ordstyle');
    await writeFile(pack, scenePackFile('playerCard', { name: 'photo', picture: true }));
    await importFile(pack);
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector(`[data-style="${PHOTO_ID}"][aria-pressed="true"]`);
    // No file chosen yet: the card draws no picture.
    expect(isPicture(await monitorPixel(PICTURE_AT))).toBe(false);
    const file = path.join(launched.tempDir, NAME);
    await writeFile(file, solidPng(8, 8, [...COLOUR, 255]));
    await answerImportDialog(launched.app, [file]);
    await page.click('[data-asset-pick="picture"]');
    await page.waitForFunction(
      (shown) =>
        document.querySelector('[data-field="option-picture-name"]')?.textContent === shown,
      NAME,
    );
    const saved = await savedProjectWhen(
      page,
      (project) =>
        scenesOf(project).playerCard.options.picture !== undefined &&
        scenesOf(project).playerCard.options.picture !== '',
    );
    hash = String(scenesOf(saved).playerCard.options.picture);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await page.getAttribute('[data-studio="undo"]', 'data-tip')).toBe(
      'Undo: Option of Player card',
    );
    // The picture is loaded from the library and shows on the monitor.
    await expect
      .poll(async () => isPicture(await monitorPixel(PICTURE_AT)), { timeout: 30_000 })
      .toBe(true);
    await saveShot(page, 'scene-inspector-picture');
  });

  it('is packed with the card when the studio saves a layout preset', async () => {
    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
    await page.fill('[data-field="layout-preset-name"]', 'Card with a picture');
    await page.click('dialog[data-dialog="layout-preset-save"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"]', { state: 'detached' });
    const { layoutPreset } = await layoutPresetNamed(page, 'Card with a picture');
    expect(layoutPreset.assets.map((asset) => [asset.sha256, asset.packed])).toEqual([
      [hash, true],
    ]);
    expect(layoutPreset.stylePacks.map((pack) => pack.id)).toContain(PHOTO_ID);
    expect(layoutPreset.parts.scenes?.playerCard[0]?.options.picture).toBe(hash);
  });
});
