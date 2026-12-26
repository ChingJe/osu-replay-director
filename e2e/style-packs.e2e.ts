// End-to-end check of style packs in the studio, on a synthetic map played by Auto: a pack with a
// mistake is refused with the places of its problems and nothing is installed; a sound pack is
// previewed (id, version, author, licence, what it needs), installed and used by the selected
// combo element, its options and info show in the inspector; removing it leaves the element
// drawn in the default style with a warning, and the pack is gone from the picker and the list.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SceneKind, SceneLooks } from '@ord/core';
import { cardLooksOf, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '../test-support/hashes.ts';
import { layoutPresetArchive } from '../test-support/layout-preset-archives.ts';
import {
  TINY_PNG,
  TINY_PNG_SHA256,
  layoutPresetWithPack,
  layoutPresetWithScenePack,
} from '../test-support/layout-presets.ts';
import { scenePackFile } from '../test-support/scene-pack.ts';
import { exampleManifest, stylePackZip } from '../test-support/style-packs.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  openAutoStudio,
  savedElementClip,
  savedElementClips,
  selectClip,
} from './studio-elements.ts';
import { selectClipAndShow } from './timeline-parts.ts';
import { savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { quietFor } from './timing.ts';
import { waitForInspector } from './inspector.ts';
import { chooseStyleMenuItem, setStylesOpen } from './style-menu.ts';

let launched: LaunchedApp;
let page: Page;
let comboId: string;

const PACK_ID = 'example:combo.pop';

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  const combo = (await savedElementClips(page)).find((clip) => clip.type === 'combo');
  comboId = combo!.id;
  await selectClip(page, comboId);
});

afterAll(async () => {
  await launched?.close();
});

/** Opens the file `file` through the "+" next to Style (the open dialog is answered by the test). */
async function importFile(file: string): Promise<void> {
  await answerImportDialog(launched.app, [file]);
  await chooseStyleMenuItem(page, 'import-style-pack');
}

describe('style packs', () => {
  it('changes nothing when the open dialog is cancelled', async () => {
    const before = await savedElementClips(page);
    await answerImportDialog(launched.app, []);
    await chooseStyleMenuItem(page, 'import-style-pack');
    await quietFor(500);
    expect(await page.locator('dialog[open]').count()).toBe(0);
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    expect(await savedElementClips(page)).toEqual(before);
  });

  it('refuses a pack with mistakes, listing where each is, and installs nothing', async () => {
    const manifest = exampleManifest('combo-pop');
    (manifest.params as Record<string, unknown>[])[0]!.default = 500;
    (manifest.root as Record<string, unknown>[])[0]!.x = 'nonsense';
    const file = path.join(launched.tempDir, 'broken.ordstyle');
    await writeFile(file, stylePackZip(manifest));
    await importFile(file);
    await page.waitForSelector('dialog[data-dialog="style-pack-refused"][open]');
    const lines = await page.locator('[data-field="pack-errors"] li').allTextContents();
    expect(lines).toEqual([
      'params[0].default: 500 is outside 32–90',
      'root[0].x: "nonsense" is not a value a style pack can read',
    ]);
    await saveShot(page, 'style-pack-refused');
    await page.click('dialog[data-dialog="style-pack-refused"] [data-action="cancel"]');
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    expect(await page.locator('[data-studio="pack-styles"]').count()).toBe(0);
  });

  it('shows what a sound pack holds, installs it and uses it for the element', async () => {
    const file = path.join(launched.tempDir, 'pop.ordstyle');
    await writeFile(file, stylePackZip(exampleManifest('combo-pop')));
    await importFile(file);
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    const summary = (await page.textContent('[data-field="pack-summary"]'))!;
    for (const text of [PACK_ID, '1.0.0', 'example', 'CC0-1.0', 'hits', 'combo']) {
      expect(summary).toContain(text);
    }
    await saveShot(page, 'style-pack-install');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    await savedProjectWhen(page, (project) =>
      elementClipsOf(project.project.timeline).some((clip) => clip.styleId === PACK_ID),
    );
    const element = await savedElementClip(page, comboId);
    expect(element.options).toMatchObject({ size: 64, pop: 1.2, label: true });
    expect((await invoke(page, 'stylePacks.list', {})).map((pack) => pack.manifest.id)).toEqual([
      PACK_ID,
    ]);
    // The inspector: the options of the pack; its info is the tip of its tile.
    await page.waitForSelector('[data-studio="remove-style-pack"]');
    const inspector = (await page.textContent('[data-studio="inspector"]'))!;
    for (const text of ['Text size', 'Pop scale', 'Reset options']) {
      expect(inspector).toContain(text);
    }
    const about = (await page.getAttribute(`[data-style="${PACK_ID}"]`, 'data-tip'))!;
    for (const text of ['CC0-1.0', 'Needs']) expect(about).toContain(text);
    await saveShot(page, 'style-pack-used');
  });
});

describe('removing a pack', () => {
  it('leaves the element drawn in the default style, with a warning', async () => {
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    await page.click('[data-studio="remove-style-pack"]');
    // The element uses it: the user is asked, and told what falls back.
    await page.waitForSelector('dialog[data-dialog="style-pack-remove"][open]');
    expect(await page.textContent('dialog[data-dialog="style-pack-remove"]')).toContain(
      'will fall back to the default style',
    );
    await page.click('dialog[data-dialog="style-pack-remove"] [data-action="confirm"]');
    await page.waitForSelector('.studio-problem');
    expect(await page.textContent('.studio-problem')).toContain(PACK_ID);
    expect(await page.locator('[data-studio="pack-styles"]').count()).toBe(0);
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    // The element still names the pack: installing it again brings it back.
    expect((await savedElementClip(page, comboId)).styleId).toBe(PACK_ID);
    await saveShot(page, 'style-pack-removed');
  });
});

describe('a layout preset file that carries a pack the app does not have', () => {
  it('installs it on import and keeps the pack style on the element in the project', async () => {
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    const zip = stylePackZip(exampleManifest('combo-pop', '1.2.0'));
    const preset = layoutPresetWithPack({ id: PACK_ID, version: '1.2.0', sha256: sha256Hex(zip) });
    // Only the tracks part, so that nothing else of the player changes.
    const layoutOnly = { ...preset, parts: { tracks: preset.parts.tracks } };
    const file = path.join(launched.tempDir, 'with-pack.ordlayout');
    await writeFile(
      file,
      layoutPresetArchive(layoutOnly, new Map(), [], new Map([[sha256Hex(zip), zip]])),
    );
    await page.click('[data-tab="layouts"]');
    await answerImportDialog(launched.app, [file]);
    await page.click('[data-studio="import-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"][open]');
    const packs = (await page.textContent('[data-field="style-packs"]'))!;
    expect(packs).toContain('Pop counter');
    expect(packs).toContain('Will be installed');
    // Nothing is installed before Import.
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    await page.check('[data-field="mode-merge"]');
    await page.click('dialog[data-dialog="layout-preset-import"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"]', { state: 'detached' });
    expect((await invoke(page, 'stylePacks.list', {})).map((pack) => pack.manifest.id)).toEqual([
      PACK_ID,
    ]);
    // The page's registry had the pack when the tracks were laid: the clip keeps its style.
    await savedProjectWhen(page, (project) =>
      elementClipsOf(project.project.timeline).some(
        (clip) => clip.id === 'pack-1' && clip.styleId === PACK_ID,
      ),
    );
    expect((await savedElementClip(page, 'pack-1')).type).toBe('combo');
  });
});

describe('folding the style picker', () => {
  const tiles = '[data-studio="style-picker"] [data-style]';
  const folded = (): Promise<string | null> =>
    page.getAttribute('[data-studio="fold-style"]', 'aria-expanded');
  const only = (count: number) =>
    page.waitForFunction(
      ([selector, wanted]) => document.querySelectorAll(selector as string).length === wanted,
      [tiles, count] as const,
    );

  // The layout preset above left two combo clips: the Showcase's in a built-in style and "pack-1"
  // in the pack's. The pp counter is an element of another type with several styles to fold.
  it('starts folded to the style in use, and is open or folded for every element and card', async () => {
    const clips = await savedElementClips(page);
    const plain = clips.find((clip) => clip.type === 'combo' && clip.styleId !== PACK_ID)!;
    const other = clips.find((clip) => clip.type === 'pp')!;
    await selectClip(page, 'pack-1');
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    await only(1);
    expect(await folded()).toBe('false');
    expect(await page.getAttribute(tiles, 'data-style')).toBe(PACK_ID);
    await saveShot(page, 'style-picker-folded');
    for (const clip of [plain, other]) {
      await selectClip(page, clip.id);
      await waitForInspector(page, clip.id);
      await only(1);
      expect(await folded()).toBe('false');
      expect(await page.getAttribute(tiles, 'data-style')).toBe(clip.styleId);
    }
    // Opened for one element, it is open for another type and for a card.
    await setStylesOpen(page, true);
    expect(await page.locator(tiles).count()).toBeGreaterThan(1);
    await selectClipAndShow(page, '[data-clip="results"]');
    await waitForInspector(page, 'results');
    expect(await folded()).toBe('true');
    await setStylesOpen(page, false);
    await selectClip(page, plain.id);
    await waitForInspector(page, plain.id);
    expect(await folded()).toBe('false');
    await setStylesOpen(page, true);
    await selectClip(page, 'pack-1');
    await waitForInspector(page, 'pack-1');
    expect(await folded()).toBe('true');
  });

  it('folds the group of installed packs, which keeps showing the pack in use', async () => {
    const group = '[data-studio="fold-style-packs"]';
    expect(await page.getAttribute(group, 'aria-expanded')).toBe('true');
    await page.click(group);
    expect(await page.getAttribute(group, 'aria-expanded')).toBe('false');
    expect(await page.getAttribute('[data-studio="pack-styles"] [data-style]', 'data-style')).toBe(
      PACK_ID,
    );
    await page.click(group);
    expect(await page.getAttribute(group, 'aria-expanded')).toBe('true');
  });
});

/** The look of the first card of scene `kind` of a saved project: its style and options. */
const sceneOf = (saved: SavedProject, kind: SceneKind) =>
  cardLooksOf(
    saved.project.timeline as unknown as EditTimeline,
    saved.project.scenes as SceneLooks,
  )[kind][0]!;

describe('a layout preset file that carries the pack of a card', () => {
  const CARD_PACK_ID = 'example:results.plain';

  it('installs it on import and keeps the card in the pack, with the options the preset has', async () => {
    const zip = scenePackFile('results');
    const preset = layoutPresetWithScenePack(
      { id: CARD_PACK_ID, version: '1.0.0', sha256: sha256Hex(zip) },
      { bar: false, colour: '#00ff00', size: 40 },
    );
    // Only the scenes part, so that nothing else of the player changes.
    const scenesOnly = { ...preset, parts: { scenes: preset.parts.scenes! } };
    const file = path.join(launched.tempDir, 'with-card-pack.ordlayout');
    await writeFile(
      file,
      layoutPresetArchive(scenesOnly, new Map(), [], new Map([[sha256Hex(zip), zip]])),
    );
    await page.click('[data-tab="layouts"]');
    await answerImportDialog(launched.app, [file]);
    await page.click('[data-studio="import-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"][open]');
    const packs = (await page.textContent('[data-field="style-packs"]'))!;
    expect(packs).toContain('Plain plain');
    expect(packs).toContain('Will be installed');
    expect((await invoke(page, 'stylePacks.list', {})).map((pack) => pack.manifest.id)).toEqual([
      PACK_ID,
    ]);
    await page.check('[data-field="mode-merge"]');
    await page.click('dialog[data-dialog="layout-preset-import"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"]', { state: 'detached' });
    expect(
      (await invoke(page, 'stylePacks.list', {})).map((pack) => pack.manifest.id).sort(),
    ).toEqual([PACK_ID, CARD_PACK_ID]);
    const saved = await savedProjectWhen(
      page,
      (project) => sceneOf(project, 'results').styleId === CARD_PACK_ID,
    );
    expect(sceneOf(saved, 'results').options).toEqual({ bar: false, colour: '#00ff00', size: 40 });
    // The other cards are the preset's too (the Arc cards of the preset it is made from).
    expect(sceneOf(saved, 'playerCard').styleId).toBe('builtin:playerCard.arc');
    // The card clip's panel shows the pack in use, with the options the preset gave.
    await selectClipAndShow(page, '[data-clip="results"]');
    await page.waitForSelector(`[data-style="${CARD_PACK_ID}"][aria-pressed="true"]`);
    expect(await page.locator('[data-switch="option-bar"]').getAttribute('aria-checked')).toBe(
      'false',
    );
    await saveShot(page, 'scene-pack-layout-preset');
  });
});

describe('a layout preset file that carries the picture a card pack shows', () => {
  const PHOTO_ID = 'example:results.photo';

  it('puts the picture in the library on import and keeps it in the card’s option', async () => {
    const zip = scenePackFile('results', { name: 'photo', picture: true });
    const preset = layoutPresetWithScenePack(
      { id: PHOTO_ID, version: '1.0.0', sha256: sha256Hex(zip) },
      { bar: true, colour: '#ff5050', size: 96, picture: TINY_PNG_SHA256 },
    );
    preset.assets = [
      {
        sha256: TINY_PNG_SHA256,
        type: 'png',
        name: 'card.png',
        bytes: TINY_PNG.length,
        packed: true,
      },
    ];
    // Only the scenes part, so that nothing else of the player changes.
    const scenesOnly = { ...preset, parts: { scenes: preset.parts.scenes! } };
    const file = path.join(launched.tempDir, 'with-card-picture.ordlayout');
    await writeFile(
      file,
      layoutPresetArchive(
        scenesOnly,
        new Map([[TINY_PNG_SHA256, TINY_PNG]]),
        [],
        new Map([[sha256Hex(zip), zip]]),
      ),
    );
    expect((await invoke(page, 'assets.list', {})).map((asset) => asset.sha256)).not.toContain(
      TINY_PNG_SHA256,
    );
    await page.click('[data-tab="layouts"]');
    await answerImportDialog(launched.app, [file]);
    await page.click('[data-studio="import-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"][open]');
    await page.check('[data-field="mode-merge"]');
    await page.click('dialog[data-dialog="layout-preset-import"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"]', { state: 'detached' });
    const saved = await savedProjectWhen(
      page,
      (project) => sceneOf(project, 'results').styleId === PHOTO_ID,
    );
    expect(sceneOf(saved, 'results').options).toEqual({
      bar: true,
      colour: '#ff5050',
      size: 96,
      picture: TINY_PNG_SHA256,
    });
    expect((await invoke(page, 'assets.list', {})).map((asset) => asset.sha256)).toContain(
      TINY_PNG_SHA256,
    );
  });
});

/**
 * The combo pack with 200 rectangles that, from a combo of 5 on, read more text than one frame
 * may.
 */
function heavyPack(): ReturnType<typeof exampleManifest> {
  const manifest = exampleManifest('combo-pop');
  manifest.id = 'example:combo.heavy';
  manifest.formatVersion = 5;
  manifest.vars = {
    u: `'${'1 '.repeat(50)}'`,
    t: Array.from({ length: 20 }, () => 'var(--u)').join(' + '),
  };
  const read = `combo >= 5 ? ${Array.from({ length: 8 }, () => 'length(var(--t))').join(' + ')} : 0`;
  const rect = { type: 'rect', fill: '#ffffff', x: read, y: read, width: read, height: read };
  (manifest.root as unknown[]).push(...Array.from({ length: 200 }, () => rect));
  return manifest;
}

describe('a pack that draws too much once the combo has grown', () => {
  const problem = '[data-studio="inspector"] .studio-problem';

  it('says so in the Style section of that element, until another style is picked', async () => {
    // The layout presets above replaced the combo clips: one is left in a built-in style.
    const element = (await savedElementClips(page)).find(
      (clip) => clip.type === 'combo' && clip.styleId !== PACK_ID,
    )!;
    await selectClip(page, element.id);
    await waitForInspector(page, element.id);
    const file = path.join(launched.tempDir, 'heavy.ordstyle');
    await writeFile(file, stylePackZip(heavyPack()));
    await importFile(file);
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector('[data-style="example:combo.heavy"][aria-pressed="true"]');
    // Far into the play, where the combo is long past 5.
    await page.evaluate(
      (ms) => {
        const preview = window.__ordTestPreview!;
        preview.seekFrame(Math.round((ms * preview.status().rate) / 1000));
      },
      element.start + element.duration * 0.6,
    );
    await page.waitForSelector(problem);
    expect(await page.textContent(problem)).toMatch(
      /^Not drawn at \d+:\d\d: this style draws too much in one frame\.$/,
    );
    await saveShot(page, 'style-pack-not-drawn');

    await setStylesOpen(page, true);
    await page.click(`[data-studio="style-picker"] [data-style="${element.styleId}"]`);
    await page.waitForSelector(problem, { state: 'detached' });
  });
});
