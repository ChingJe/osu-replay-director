// End-to-end check that style packs are drawn: the three example packs (a health bar, a combo
// counter and a hit error bar) are installed and placed on a play by Auto. The preview shows what
// each draws; a frame is the same however the playhead reached it (seek elsewhere and back); an
// export of the same project draws exactly what the preview does; a parameter changed in the
// inspector changes the frame; and a pack whose font cannot be loaded is drawn in the theme's body
// font, with a warning. The pictures of the run are kept in the shots folder.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PlacedElement } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { exampleManifest, framedPack, stylePackZip } from '../test-support/style-packs.ts';
import type { Manifest } from '../test-support/style-packs.ts';
import { answerImportDialog, invoke, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewPixels,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import type { SavedProjectData } from './saved.ts';
import { saveShot } from './shots.ts';
import { selectElement } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
/** What the studio window logged as warnings. */
const warnings: string[] = [];

const HEALTH = exampleManifest('health-cpol');
const COMBO = exampleManifest('combo-pop');
const HIT_ERROR = exampleManifest('hit-error-game');

/** Installs a pack from an archive, as a user does: the file is chosen, previewed and confirmed. */
async function install(name: string, zip: Buffer): Promise<void> {
  const file = path.join(launched.tempDir, `${name}.ordstyle`);
  await writeFile(file, zip);
  await answerImportDialog(launched.app, [file]);
  const token = await invoke(page, 'stylePacks.pickFile', {});
  const preview = await invoke(page, 'stylePacks.previewInstall', { token: token! });
  if (!preview.ok) throw new Error(`${name} was refused: ${preview.errors.join('; ')}`);
  await invoke(page, 'stylePacks.install', {
    token: token!,
    sha256: preview.sha256,
    replace: false,
  });
}

/** Puts the first element of `type` in the style of `manifest`, in the box the pack places it in. */
function usePack(project: SavedProjectData, type: string, manifest: Manifest): PlacedElement {
  const element = project.layout.elements.find((entry) => entry.type === type)!;
  const params = (manifest.params ?? []) as { key: string; default: unknown }[];
  const box = manifest.box as { width: number; height: number };
  const place = manifest.place as { x: number; y: number };
  element.styleId = manifest.id;
  element.options = Object.fromEntries(params.map((param) => [param.key, param.default])) as never;
  element.rect = { x: place.x, y: place.y, width: box.width, height: box.height };
  element.visible = true;
  return element;
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  });
  await install('health', stylePackZip(HEALTH));
  await install('combo', stylePackZip(COMBO));
  await install('hit-error', stylePackZip(HIT_ERROR));
  const framed = framedPack();
  await install('framed', stylePackZip(framed.manifest, framed.files));
  await openStudioWith(
    page,
    true,
    () => undefined,
    (project) => {
      usePack(project, 'health', HEALTH);
      usePack(project, 'combo', COMBO);
      usePack(project, 'hitError', HIT_ERROR);
    },
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** The RGBA of a pixel of a 1920×1080 frame. */
function pixel(frame: Buffer, x: number, y: number): [number, number, number, number] {
  const at = (y * 1920 + x) * 4;
  return [frame[at]!, frame[at + 1]!, frame[at + 2]!, frame[at + 3]!];
}

/** How many pixels of the box are brighter than `level` in every colour. */
function bright(
  frame: Buffer,
  box: { x: number; y: number; width: number; height: number },
  level = 220,
): number {
  let count = 0;
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      const [r, g, b] = pixel(frame, x, y);
      if (r > level && g > level && b > level) count++;
    }
  }
  return count;
}

/** A moment of the play, on the frame grid. */
async function moment(after: number): Promise<number> {
  return onFrameGrid(playStart((await savedProject(page)).project.timeline) + after);
}

describe('the example packs in the preview', () => {
  it('draws the health bar: both bars, in the colour of the theme, with the player name', async () => {
    const frame = await previewPixels(page, await moment(3000));
    await saveShot(page, 'pack-draw-play');
    // Full health: the left bar runs from its end at the left to the middle, the bars' height
    // is 10 reference pixels at y 14 (no avatar without the osu! API, so they close up).
    const [r, , b] = pixel(frame, 700, 19);
    expect(b).toBeGreaterThan(r + 40);
    expect(pixel(frame, 1200, 19)[2]).toBeGreaterThan(r + 40);
    // Above and below the bar nothing is drawn but the playfield's black.
    expect(pixel(frame, 700, 5).slice(0, 3)).not.toEqual(pixel(frame, 700, 19).slice(0, 3));
    // The player's name, centred under the bars.
    expect(bright(frame, { x: 900, y: 26, width: 120, height: 30 })).toBeGreaterThan(20);
  });

  it('draws the combo counter: the label and the number', async () => {
    const frame = await previewPixels(page, await moment(5000));
    // The number: white text above the baseline at y 960 + 88.
    expect(bright(frame, { x: 24, y: 990, width: 220, height: 62 })).toBeGreaterThan(100);
    // The label in the accent, small, at the top of the box.
    const [r, , b] = pixel(frame, 30, 970);
    expect(r + b).toBeGreaterThan(0);
  });

  it('draws the hit error bar: the zero line, the bands, and the marks of the hits', async () => {
    const frame = await previewPixels(page, await moment(5000));
    // The zero line is white, across the whole height of the bar.
    const line = pixel(frame, 960, 1066);
    expect(line.slice(0, 3).every((channel) => channel > 230)).toBe(true);
    // Beside it, the 300 band in its colour (both clients' are blue).
    const [r, , b] = pixel(frame, 950, 1066);
    expect(b).toBeGreaterThan(200);
    expect(r).toBeLessThan(140);
  });
});

describe('the frames of a pack', () => {
  it('are the same however the playhead got there', async () => {
    const at = await moment(4000);
    const first = await previewPixels(page, at);
    for (const other of [await moment(9000), await moment(1000), await moment(5000)]) {
      await previewPixels(page, other);
    }
    const again = await previewPixels(page, at);
    expect(again.equals(first)).toBe(true);
  });
});

describeWithFfmpeg('an export of the project', () => {
  it('draws exactly what the preview draws, frame by frame', async () => {
    const from = await moment(3000);
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.inOut = { in: from, out: from + 3000 };
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const { unequal } = await comparePreviewWithExport(page, from, {
      span: 3000,
      scenarios: [
        { name: 'packs early', at: 500 },
        { name: 'packs later', at: 1500 },
        { name: 'packs at the end', at: 2500 },
      ],
    });
    expect(unequal).toEqual([]);
    expect(render.errors).toEqual([]);
    // The job carries the packs it draws.
    const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    expect(queued.job.look.stylePacks.map((pack) => pack.manifest.id).sort()).toEqual(
      [COMBO.id, HEALTH.id, HIT_ERROR.id].sort(),
    );
  }, 900_000);
});

describe('a parameter changed in the inspector', () => {
  it('changes what the pack draws', async () => {
    const element = (await savedProject(page)).project.layout.elements.find(
      (entry) => entry.type === 'combo',
    )!;
    await selectElement(page, element.id);
    const at = await moment(5000);
    const before = await previewPixels(page, at);
    await page.fill('[data-field="option-size"]', '40');
    await page.press('[data-field="option-size"]', 'Enter');
    await savedProjectWhen(page, (project) =>
      project.project.layout.elements.some(
        (entry) => entry.id === element.id && entry.options.size === 40,
      ),
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 60_000);
    const after = await previewPixels(page, at);
    expect(after.equals(before)).toBe(false);
    // A smaller number: fewer bright pixels in the box of the counter.
    const box = { x: 24, y: 990, width: 220, height: 62 };
    expect(bright(after, box)).toBeLessThan(bright(before, box));
    await saveShot(page, 'pack-draw-param');
  });
});

describe('a pack whose font cannot be loaded', () => {
  it('is drawn in the theme’s body font, with a warning', async () => {
    const framed = framedPack().manifest;
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        usePack(project, 'score', framed);
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const frame = await previewPixels(page, await moment(5000));
    // The nine-slice picture of the pack (a red square) fills the box; the score is on it.
    const [r, g, b] = pixel(frame, 20, 20);
    expect([r, g, b]).toEqual([200, 40, 40]);
    await until(
      async () =>
        warnings.filter((text) => text.includes('Test Display') || text.includes('headline')),
      (found) => found.length > 0,
      { timeoutMs: 10_000 },
    );
    expect(warnings.join('\n')).toContain('its text is drawn in the theme');
    expect(bright(frame, { x: 60, y: 30, width: 240, height: 70 })).toBeGreaterThan(20);
  });
});
