// End-to-end check that style packs are drawn: the three example packs (a health bar, a combo
// counter and a hit error bar) are installed and placed on a play by Auto. The preview shows what
// each draws; a frame is the same however the playhead reached it (seek elsewhere and back); an
// export of the same project draws exactly what the preview does; a parameter changed in the
// inspector changes the frame; and a pack whose font cannot be loaded is drawn in the theme's body
// font, with a warning. A pack of the later additions to the format (a trimmed line with round
// caps and joins, italic Newsreader, a separator in thousands() and bins() of a list) is drawn
// and read back pixel by pixel; so is a pack that hugs and centres groups and draws plates and
// strokes of every alignment. The pictures of the run are kept in the shots folder.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { elementClipsOf } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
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
import { savedElementClips, selectClip } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
/** What the studio window logged as warnings. */
const warnings: string[] = [];

const HEALTH = exampleManifest('health-avatar');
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

/**
 * The element clips the play's project first had, before any pack was put in them. A project keeps
 * what a test changes in it, so a later test would draw an earlier test's packs too (the framed
 * score of the font test showed as a red box in the new-format picture): each test that uses packs
 * starts from these clips (`restoreLayout`) and puts in only its own.
 */
let pristineClips: ElementClip[] | undefined;

/** The element clips of `project`'s time line. */
function clipsOf(project: SavedProjectData): ElementClip[] {
  return elementClipsOf(project.timeline);
}

/** Puts back the look and box of the element clips the project first had, whatever earlier tests put in them. */
function restoreLayout(project: SavedProjectData): void {
  if (pristineClips === undefined) throw new Error('The first clips of the project were not kept.');
  for (const clip of clipsOf(project)) {
    const first = pristineClips.find((entry) => entry.id === clip.id);
    if (first === undefined) continue;
    const { type, styleId, options, transform, disabled } = structuredClone(first);
    Object.assign(clip, { type, styleId, options, disabled });
    clip.transform.rect = transform.rect;
  }
}

/** Puts the element clips of `type` in the style of `manifest`, in the box the pack places them in; resolves to the first. */
function usePack(project: SavedProjectData, type: string, manifest: Manifest): ElementClip {
  const clips = clipsOf(project).filter((entry) => entry.type === type);
  const params = (manifest.params ?? []) as { key: string; default: unknown }[];
  const box = manifest.box as { width: number; height: number };
  const place = manifest.place as { x: number; y: number };
  for (const clip of clips) {
    clip.styleId = manifest.id;
    clip.options = Object.fromEntries(params.map((param) => [param.key, param.default])) as never;
    clip.transform.rect = { x: place.x, y: place.y, width: box.width, height: box.height };
    clip.disabled = false;
  }
  return clips[0]!;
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
      pristineClips = structuredClone(clipsOf(project));
      usePack(project, 'health', HEALTH);
      usePack(project, 'combo', COMBO);
      usePack(project, 'hitError', HIT_ERROR);
    },
  );
  // Every test starts from this layout: without it the set-up failed and no test can be trusted.
  if (pristineClips === undefined) throw new Error('The set-up did not keep the first layout.');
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
    const { unequal, job } = await comparePreviewWithExport(page, from, {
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
    expect(job.look.stylePacks.map((pack) => pack.manifest.id).sort()).toEqual(
      [COMBO.id, HEALTH.id, HIT_ERROR.id].sort(),
    );
  }, 900_000);
});

describe('a parameter changed in the inspector', () => {
  it('changes what the pack draws', async () => {
    const element = (await savedElementClips(page)).find((entry) => entry.type === 'combo')!;
    await selectClip(page, element.id);
    const at = await moment(5000);
    const before = await previewPixels(page, at);
    await page.fill('[data-field="option-size"]', '40');
    await page.press('[data-field="option-size"]', 'Enter');
    await savedProjectWhen(page, (project) =>
      clipsOf(project.project).some(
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
        restoreLayout(project);
        usePack(project, 'score', framed);
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const frame = await previewPixels(page, await moment(5000));
    // The nine-slice picture of the pack (a red square) fills the box; the score is on it. The
    // probe is clear of the skin's health bar, which the play's own layout draws over the top of it.
    const [r, g, b] = pixel(frame, 290, 70);
    expect([r, g, b]).toEqual([200, 40, 40]);
    await until(
      async () =>
        warnings.filter((text) => text.includes('Test Display') || text.includes('headline')),
      (found) => found.length > 0,
      { timeoutMs: 10_000 },
    );
    expect(warnings.join('\n')).toContain('its text is drawn in the theme');
    expect(bright(frame, { x: 60, y: 55, width: 220, height: 45 })).toBeGreaterThan(20);
  });
});

/** Where the bars of the binned list sit, and how many bins the pack asks for. */
const BIN_SLOTS = 6;

/** The bar of one item of a list: as high as the start of the item says (10 to 60 px), 15 px wide. */
function barOf(left: number): Record<string, unknown> {
  return {
    type: 'rect',
    x: `index * 20 + ${left}`,
    y: '262 - (10 + mod(item.start, 1000) / 20)',
    width: 15,
    height: '10 + mod(item.start, 1000) / 20',
    fill: '#4aa3df',
  };
}

/** A pack of the additions to the format, of the type of the key overlay (its presses are the list). */
const NEW_FORMAT: Manifest = {
  format: 'osu-replay-director/style',
  formatVersion: 1,
  id: 'example:keys.new-format',
  type: 'keys',
  name: 'New format',
  version: '1.0.0',
  author: 'example',
  license: 'CC0-1.0',
  box: { width: 360, height: 270, resize: 'scale' },
  place: { x: 20, y: 520 },
  params: [
    {
      key: 'separator',
      kind: 'enum',
      label: 'Separator',
      default: 'space',
      choices: [
        { value: 'space', label: 'Space' },
        { value: 'dash', label: 'Dash' },
      ],
    },
  ],
  root: [
    {
      type: 'text',
      id: 'upright',
      text: "Hxl {thousands(1234567, var(--separator) == 'space' ? ' ' : '–')}",
      font: 'newsreader',
      size: 40,
      weight: 500,
      colour: '#ffffff',
      x: 8,
      y: 0,
    },
    {
      type: 'group',
      italic: true,
      children: [
        {
          type: 'text',
          id: 'slanted',
          text: "Hxl {thousands(1234567, var(--separator) == 'space' ? ' ' : '–')}",
          font: 'newsreader',
          size: 40,
          weight: 500,
          colour: '#ffffff',
          x: 8,
          y: 56,
        },
      ],
    },
    {
      type: 'polygon',
      id: 'line',
      close: 'none',
      points: [
        [10, 140],
        [110, 140],
        [110, 190],
        [210, 190],
        [210, 140],
        [310, 140],
      ],
      trimStart: 0.1,
      trimEnd: 0.7,
      stroke: { width: 14, colour: '#ffd200', cap: 'round', join: 'round' },
    },
    {
      type: 'repeat',
      id: 'bins',
      each: 'bins(keys.presses, 6)',
      max: 6,
      item: barOf(10),
    },
    {
      // The same bars of the list as it is, to tell a merge from a list passed through.
      type: 'repeat',
      id: 'plain',
      each: 'keys.presses',
      max: 6,
      item: barOf(190),
    },
  ],
};

/** Saves the preview's frame as the screenshot `name`, as the 1920×1080 picture the video has. */
async function saveFrame(name: string): Promise<void> {
  const url = await page.evaluate(() => window.__ordTestPreview!.png());
  const png = Buffer.from(url!.split(',')[1]!, 'base64');
  const folder = process.env.ORD_E2E_SHOTS_DIR;
  if (folder) {
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, `${name}.png`), png);
  }
}

/** The horizontal middle of the white pixels in the rows `y0` up to `y1` of the box at (`x`, `y`). */
function whiteCentre(frame: Buffer, x: number, y: number, y0: number, y1: number): number {
  let sum = 0;
  let count = 0;
  for (let row = y + y0; row < y + y1; row++) {
    for (let column = x; column < x + 360; column++) {
      const [r, g, b] = pixel(frame, column, row);
      if (r > 200 && g > 200 && b > 200) {
        sum += column;
        count++;
      }
    }
  }
  return count === 0 ? Number.NaN : sum / count;
}

describe('a pack of the later additions to the format', () => {
  let frame: Buffer;
  const { x: boxX, y: boxY } = NEW_FORMAT.place as { x: number; y: number };

  beforeAll(async () => {
    await install('new-format', stylePackZip(NEW_FORMAT));
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        restoreLayout(project);
        usePack(project, 'keys', NEW_FORMAT);
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    frame = await previewPixels(page, await moment(5000));
    await saveFrame('ss1-new-format');
    await saveShot(page, 'pack-draw-new-format');
  }, 300_000);

  it('has no pack of an earlier test in the project', async () => {
    const packs = (await savedElementClips(page))
      .filter((clip) => clip.styleId.startsWith('example:'))
      .map((clip) => clip.styleId);
    expect(packs).toEqual([NEW_FORMAT.id]);
  });

  it('loads Newsreader, upright and italic, and Nunito, before it draws', async () => {
    const faces = await page.evaluate(() =>
      [...document.fonts]
        .filter((face) => ['Newsreader', 'Nunito'].includes(face.family.replace(/["']/g, '')))
        .map((face) => `${face.family.replace(/["']/g, '')}/${face.style}/${face.status}`)
        .sort(),
    );
    expect(faces).toEqual([
      'Newsreader/italic/loaded',
      'Newsreader/italic/loaded',
      'Newsreader/normal/loaded',
      'Newsreader/normal/loaded',
      'Nunito/normal/loaded',
      'Nunito/normal/loaded',
    ]);
  });

  it('draws the text in italic: the top of its letters leans right of the bottom', () => {
    // The two texts are the same words; the italic one's ink is further right at the top.
    const lean = (y: number): number => {
      const top = whiteCentre(frame, boxX, boxY, y + 4, y + 16);
      const bottom = whiteCentre(frame, boxX, boxY, y + 28, y + 40);
      return top - bottom;
    };
    const upright = lean(0);
    const slanted = lean(56);
    expect(Number.isNaN(upright) || Number.isNaN(slanted)).toBe(false);
    expect(slanted).toBeGreaterThan(upright + 1.5);
  });

  it('writes the thousands with the separator asked for', async () => {
    // A space leaves the gap between the groups empty; a dash puts ink there.
    // Ink is the summed brightness of the text's area, not a count of pixels over a threshold: how
    // many edge pixels cross a threshold depends on the platform's text antialiasing, the summed
    // brightness does not.
    const ink = (picture: Buffer): number => {
      let sum = 0;
      for (let row = boxY + 4; row < boxY + 44; row++) {
        for (let column = boxX; column < boxX + 360; column++) {
          const [r, g, b] = pixel(picture, column, row);
          sum += Math.min(r, g, b) / 255;
        }
      }
      return sum;
    };
    const spaced = ink(frame);
    expect(spaced).toBeGreaterThan(300);
    const element = (await savedElementClips(page)).find(
      (entry) => entry.styleId === NEW_FORMAT.id,
    )!;
    await selectClip(page, element.id);
    const choose = async (value: string): Promise<void> => {
      await page.click(`[data-segmented="option-separator"] [data-value="${value}"]`);
      await savedProjectWhen(page, (project) =>
        clipsOf(project.project).some(
          (entry) => entry.id === element.id && entry.options.separator === value,
        ),
      );
      await waitForPreview(page, (now) => now.ready && now.exact, 60_000);
    };
    await choose('dash');
    const dashed = ink(await previewPixels(page, await moment(5000)));
    expect(dashed).toBeGreaterThan(spaced + 25);
    await choose('space');
    expect(ink(await previewPixels(page, await moment(5000)))).toBe(spaced);
  });

  it('draws the line trimmed to 10–70 % of its length, with round caps and joins', () => {
    const yellow = (x: number, y: number): boolean => {
      const [r, g, b] = pixel(frame, boxX + x, boxY + y);
      return r > 220 && g > 170 && b < 80;
    };
    // The line is 400 long: it is drawn from 40 (x 50 on the first run) to 280 (y 160 going up the
    // fourth run, that is 30 above its start at (210, 190)).
    expect(yellow(80, 140)).toBe(true);
    expect(yellow(110, 165)).toBe(true);
    expect(yellow(160, 190)).toBe(true);
    expect(yellow(210, 175)).toBe(true);
    // Before the start (x 50, its round cap reaches back to x 43) and after the end (y 160).
    expect(yellow(30, 140)).toBe(false);
    expect(yellow(210, 145)).toBe(false);
    expect(yellow(260, 140)).toBe(false);
    // The round cap goes 7 px beyond the end; a butt cap would stop at the cut.
    expect(yellow(210, 156)).toBe(true);
    expect(yellow(210, 150)).toBe(false);
    // The round join at the corner (110, 140) has no corner: a mitre would fill (116, 134).
    expect(yellow(113, 137)).toBe(true);
    expect(yellow(116, 134)).toBe(false);
    // The start's cap (x 43 to 50) is round too: no pixel beyond its radius above the cut.
    expect(yellow(46, 140)).toBe(true);
    expect(yellow(44, 134)).toBe(false);
  });

  it('draws a bar for each of the bins of the list, and no more', () => {
    const height = (left: number, slot: number): number => {
      let rows = 0;
      for (let y = boxY + 261; y > boxY + 150; y--) {
        const [r, , b] = pixel(frame, boxX + left + slot * 20 + 7, y);
        if (b > 180 && r < 120) rows++;
        else break;
      }
      return rows;
    };
    const binned = Array.from({ length: BIN_SLOTS + 1 }, (_, slot) => height(10, slot));
    for (let slot = 0; slot < BIN_SLOTS; slot++)
      expect(binned[slot], `bin ${slot}`).toBeGreaterThan(9);
    expect(binned[BIN_SLOTS]).toBe(0);
    // More presses than bins: a merge picks other items than the first ones a pass-through keeps.
    const plain = Array.from({ length: BIN_SLOTS }, (_, slot) => height(190, slot));
    expect(plain.every((rows) => rows > 9)).toBe(true);
    expect(binned.slice(0, BIN_SLOTS)).not.toEqual(plain);
  });
});

/** A pack that uses what the frame can now do to fit a group to its children and to draw them. */
const FITTING: Manifest = {
  format: 'osu-replay-director/style',
  formatVersion: 3,
  id: 'example:keys.fitting',
  type: 'keys',
  name: 'Fitting',
  version: '1.0.0',
  author: 'example',
  license: 'CC0-1.0',
  box: { width: 360, height: 440, resize: 'scale' },
  place: { x: 20, y: 520 },
  root: [
    {
      // A group that hugs: the red backdrop (shares of the box) wraps the green rectangle with
      // 6 px of padding; the backdrop is the box of the green one grown by it, at (24, 24).
      type: 'group',
      id: 'hug',
      x: 10,
      y: 10,
      hug: true,
      padding: [6, 6, 6, 6],
      children: [
        { type: 'rect', width: '100%', height: '100%', fill: '#c83232' },
        { type: 'rect', x: 20, y: 20, width: 40, height: 20, fill: '#32c832' },
      ],
    },
    // Three boxes 30 px wide with a stroke of 8 px: inside, on the edge, outside.
    ...(['inside', 'center', 'outside'] as const).map((align, index) => ({
      type: 'rect',
      id: `stroke-${align}`,
      x: 20 + index * 70,
      y: 80,
      width: 30,
      height: 30,
      fill: '#ffffff',
      stroke: { width: 8, colour: '#3264dc', align },
    })),
    // The same three, on boxes whose fill is clear and whose stroke is half clear: the stroke
    // must be drawn once, not once for the path a fill would have used and once more.
    ...(['inside', 'center', 'outside'] as const).map((align, index) => ({
      type: 'rect',
      id: `stroke-${align}-clear`,
      x: 150 + index * 70,
      y: 30,
      width: 30,
      height: 30,
      fill: 'alpha(#ffffff, 0)',
      stroke: { width: 8, colour: 'alpha(#3264dc, 0.5)', align },
    })),
    // The renderer's own inward stroke, on a filled box and on one whose fill is clear.
    {
      type: 'rect',
      id: 'stroke-inward',
      x: 230,
      y: 80,
      width: 30,
      height: 30,
      fill: '#ffffff',
      stroke: { width: 8, colour: '#3264dc', align: 'inward' },
    },
    {
      type: 'rect',
      id: 'stroke-inward-clear',
      x: 290,
      y: 80,
      width: 30,
      height: 30,
      fill: 'alpha(#ffffff, 0)',
      stroke: { width: 8, colour: 'alpha(#3264dc, 0.5)', align: 'inward' },
    },
    {
      // A text on a plate: the plate reaches 12 px left of the text and 6 px above it.
      type: 'text',
      id: 'plated',
      text: 'Hxl',
      x: 20,
      y: 130,
      size: 40,
      weight: 600,
      colour: '#ffffff',
      plate: { fill: '#f0c814', padding: [12, 6] },
    },
    {
      // Drawn 60 px right and 40 down from its box (200, 10), which stays empty.
      type: 'rect',
      id: 'moved',
      x: 200,
      y: 10,
      width: 20,
      height: 20,
      fill: '#dc32dc',
      translate: [60, 40],
    },
    { type: 'ellipse', id: 'round', x: 300, y: 100, width: 40, height: 40, fill: '#f08c14' },
    {
      // A plate under a right-aligned text at the bottom of its box: the text block ends at the
      // box's bottom (190), the plate 6 px lower, and 12 px right of the text's right edge (270).
      type: 'text',
      id: 'plated-right',
      text: 'Hxl',
      x: 150,
      y: 140,
      width: 120,
      height: 50,
      align: 'right',
      valign: 'bottom',
      size: 40,
      weight: 600,
      colour: '#ffffff',
      plate: { fill: '#f0c814', padding: [12, 6] },
    },
    // Two lines of a blue text on a plate each, 0.8 sizes apart (less than the font's height):
    // at the bottom of a box 130 high, and in the middle of one.
    ...(['bottom', 'middle'] as const).map((valign, index) => ({
      type: 'text',
      id: `lines-${valign}`,
      text: 'H H',
      x: 20 + index * 80,
      y: 260,
      width: 60,
      height: 130,
      wrap: true,
      lineHeight: 0.8,
      valign,
      size: 60,
      weight: 700,
      colour: '#0000ff',
      plate: { fill: '#f0c814', padding: [2, 0] },
    })),
    {
      // The first baseline of lines 1.6 sizes apart (more than the font's height) sits on the
      // bottom edge of the box (310), which is where the blue H ends.
      type: 'text',
      id: 'lines-baseline',
      text: 'H H',
      x: 180,
      y: 260,
      width: 60,
      height: 50,
      wrap: true,
      lineHeight: 1.6,
      valign: 'baseline',
      size: 60,
      weight: 700,
      colour: '#0000ff',
    },
    {
      // A text inside a group that hugs it, with 6 px of padding and a red backdrop.
      type: 'group',
      id: 'hug-text',
      x: 250,
      y: 268,
      hug: true,
      padding: [6, 6, 6, 6],
      children: [
        { type: 'rect', width: '100%', height: '100%', fill: '#c83232' },
        { type: 'text', text: 'Hxl', size: 30, weight: 600, colour: '#ffffff' },
      ],
    },
    // The same wide text of 100 px at most: shrunk in both directions, and squeezed in width.
    {
      type: 'text',
      id: 'shrink-both',
      text: 'HHHHHHHH',
      x: 250,
      y: 340,
      size: 40,
      weight: 600,
      colour: '#00ff00',
      maxWidth: 100,
      shrink: 'both',
    },
    {
      type: 'text',
      id: 'shrink-x',
      text: 'HHHHHHHH',
      x: 250,
      y: 390,
      size: 40,
      weight: 600,
      colour: '#00ff00',
      maxWidth: 100,
    },
    // The same word with no spacing, and with letters spaced 20 px apart that say their room was
    // left for none: the second is made smaller to the first's width.
    {
      type: 'text',
      id: 'spaced-reference',
      text: 'HHHH',
      x: 10,
      y: 340,
      size: 36,
      weight: 600,
      colour: '#00ff00',
    },
    {
      type: 'text',
      id: 'spaced-fitted',
      text: 'HHHH',
      x: 10,
      y: 390,
      size: 36,
      weight: 600,
      letterSpacing: 20,
      fitSpacing: 0,
      colour: '#00ff00',
    },
    {
      // Centred on x: the two rectangles cover 10–100 (their middle 55) and are moved to the
      // middle of the group's 360, 125 px right, with the gap between them as it was.
      type: 'group',
      id: 'centred',
      y: 210,
      width: 360,
      centerX: true,
      children: [
        { type: 'rect', x: 10, y: 0, width: 40, height: 20, fill: '#32dcdc' },
        { type: 'rect', x: 80, y: 0, width: 20, height: 20, fill: '#32dcdc' },
      ],
    },
  ],
};

describe('a pack that fits groups, and draws plates and strokes of every alignment', () => {
  let frame: Buffer;
  const { x: boxX, y: boxY } = FITTING.place as { x: number; y: number };
  const at = (x: number, y: number): [number, number, number] =>
    pixel(frame, boxX + x, boxY + y).slice(0, 3) as [number, number, number];
  const near = (found: [number, number, number], wanted: [number, number, number]): boolean =>
    found.every((channel, index) => Math.abs(channel - wanted[index]!) <= 6);
  const RED: [number, number, number] = [0xc8, 0x32, 0x32];
  const GREEN: [number, number, number] = [0x32, 0xc8, 0x32];
  const BLUE: [number, number, number] = [0x32, 0x64, 0xdc];
  const WHITE: [number, number, number] = [255, 255, 255];
  const YELLOW: [number, number, number] = [0xf0, 0xc8, 0x14];
  const MAGENTA: [number, number, number] = [0xdc, 0x32, 0xdc];
  const ORANGE: [number, number, number] = [0xf0, 0x8c, 0x14];
  const CYAN: [number, number, number] = [0x32, 0xdc, 0xdc];
  const isBlue = (r: number, g: number, b: number): boolean => b > 200 && r < 70 && g < 70;
  const isGreen = (r: number, g: number, b: number): boolean => g > 200 && r < 70 && b < 70;
  /**
   * The pixels of the box (pack coordinates, ends included) that `match` accepts: where they
   * start and end; null when there are none.
   */
  const extent = (
    left: number,
    right: number,
    top: number,
    bottom: number,
    match: (r: number, g: number, b: number) => boolean,
  ): {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
  } | null => {
    let found: { left: number; right: number; top: number; bottom: number } | null = null;
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const [r, g, b] = at(x, y);
        if (!match(r, g, b)) continue;
        found =
          found === null
            ? { left: x, right: x, top: y, bottom: y }
            : {
                left: Math.min(found.left, x),
                right: Math.max(found.right, x),
                top: Math.min(found.top, y),
                bottom: Math.max(found.bottom, y),
              };
      }
    }
    return found === null
      ? null
      : { ...found, width: found.right - found.left + 1, height: found.bottom - found.top + 1 };
  };

  beforeAll(async () => {
    await install('fitting', stylePackZip(FITTING));
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        restoreLayout(project);
        usePack(project, 'keys', FITTING);
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    frame = await previewPixels(page, await moment(5000));
    await saveShot(page, 'pack-draw-fitting');
  }, 300_000);

  it('wraps the green rectangle in the red backdrop of the hugged box and no more', () => {
    // The box is (24, 24)–(76, 56): the green one is 40 × 20 and the padding 6 all round.
    expect(near(at(26, 26), RED)).toBe(true);
    expect(near(at(74, 54), RED)).toBe(true);
    expect(near(at(50, 40), GREEN)).toBe(true);
    expect(near(at(22, 40), RED)).toBe(false);
    expect(near(at(78, 40), RED)).toBe(false);
    expect(near(at(50, 22), RED)).toBe(false);
    expect(near(at(50, 58), RED)).toBe(false);
  });

  it('draws a stroke inside, on the edge of and outside a box', () => {
    // The boxes start at x 20, 90 and 160, 80 down, and are 30 square: the white fill.
    const blue = (x: number): boolean => near(at(x, 95), BLUE);
    const white = (x: number): boolean => near(at(x, 95), WHITE);
    // Inside: the stroke is the first 8 px of the box.
    expect(blue(24)).toBe(true);
    expect(blue(16)).toBe(false);
    expect(white(34)).toBe(true);
    // On the edge: 4 px either side of x 90.
    expect(blue(88)).toBe(true);
    expect(blue(92)).toBe(true);
    expect(blue(84)).toBe(false);
    expect(white(96)).toBe(true);
    // Outside: the 8 px before x 160, the fill untouched.
    expect(blue(156)).toBe(true);
    expect(blue(164)).toBe(false);
    expect(white(164)).toBe(true);
  });

  it('draws the stroke of a box with a clear fill once, whatever its alignment', () => {
    // Half of the blue over what is behind the pack (its colour 12 px left of the box), not
    // three quarters of it, which is what two strokes make.
    const cases: [string, number, number][] = [
      ['inside', 150, 154],
      ['center', 220, 222],
      ['outside', 290, 288],
    ];
    for (const [align, left, where] of cases) {
      const behind = at(left - 12, 45);
      const stroke = at(where, 45);
      stroke.forEach((channel, index) => {
        const half = (BLUE[index]! + behind[index]!) / 2;
        expect(Math.abs(channel - half), `${align}, channel ${index}`).toBeLessThanOrEqual(7);
      });
    }
  });

  it('draws an inward stroke within the box, once, whatever the fill', () => {
    expect(near(at(234, 95), BLUE)).toBe(true);
    expect(near(at(226, 95), BLUE)).toBe(false);
    expect(near(at(246, 95), WHITE)).toBe(true);
    // Half of the blue over what is behind the pack (its colour just left of the box), not
    // three quarters of it, which is what two strokes make.
    const behind = at(286, 95);
    const stroke = at(294, 95);
    stroke.forEach((channel, index) => {
      const half = (BLUE[index]! + behind[index]!) / 2;
      expect(Math.abs(channel - half), `channel ${index}`).toBeLessThanOrEqual(7);
    });
  });

  it('draws the plate under the text, wider than the text by its padding', () => {
    // The text starts at x 20, y 130: the plate is 12 px wider to the left and 6 above.
    expect(near(at(12, 150), YELLOW)).toBe(true);
    expect(near(at(30, 126), YELLOW)).toBe(true);
    expect(near(at(6, 150), YELLOW)).toBe(false);
    expect(near(at(30, 120), YELLOW)).toBe(false);
    // The text is on it: white ink in the box of the letters.
    expect(
      bright(frame, { x: boxX + 20, y: boxY + 132, width: 60, height: 36 }, 240),
    ).toBeGreaterThan(40);
  });

  it('draws the plate of a right-aligned text up to the text’s right and bottom edges', () => {
    expect(near(at(279, 165), YELLOW)).toBe(true);
    expect(near(at(286, 165), YELLOW)).toBe(false);
    expect(near(at(210, 194), YELLOW)).toBe(true);
    expect(near(at(210, 200), YELLOW)).toBe(false);
  });

  it('puts the lines of a line height below the font’s inside their plate', () => {
    for (const x of [20, 100]) {
      const plate = extent(x - 8, x + 70, 235, 460, (r, g, b) => near([r, g, b], YELLOW));
      const ink = extent(x - 8, x + 70, 235, 460, isBlue);
      // The glyphs of every line are on the plate, not above or below it.
      expect(plate).not.toBeNull();
      expect(ink).not.toBeNull();
      expect(ink!.top).toBeGreaterThanOrEqual(plate!.top - 1);
      expect(ink!.bottom).toBeLessThanOrEqual(plate!.bottom + 1);
    }
  });

  it('sits the first baseline of lines spaced wider than the font on the box’s bottom edge', () => {
    // The H of the first line ends on the baseline, at the box's bottom (260 + 50 = 310): the
    // second line starts a line (96 px) below, so the first ink is the first H alone.
    const first = extent(180, 240, 200, 340, isBlue);
    expect(first).not.toBeNull();
    expect(Math.abs(first!.bottom + 1 - 310)).toBeLessThanOrEqual(2);
  });

  it('wraps a text in the backdrop of the group that hugs it', () => {
    // The padding is 6 px round the text, from (244, 262): red there, and none outside it.
    expect(near(at(246, 280), RED)).toBe(true);
    expect(near(at(241, 280), RED)).toBe(false);
    expect(near(at(262, 264), RED)).toBe(true);
    expect(near(at(262, 259), RED)).toBe(false);
    const backdrop = extent(236, 340, 255, 330, (r, g, b) => near([r, g, b], RED));
    const ink = extent(236, 340, 266, 320, (r, g, b) => r > 235 && g > 235 && b > 235);
    expect(backdrop).not.toBeNull();
    expect(ink).not.toBeNull();
    expect(backdrop!.left).toBe(244);
    // The padding is the same at the right, and below the text (as high as the font is).
    expect(backdrop!.right - ink!.right).toBeGreaterThanOrEqual(5);
    expect(backdrop!.right - ink!.right).toBeLessThanOrEqual(12);
    expect(backdrop!.bottom - ink!.bottom).toBeGreaterThanOrEqual(5);
  });

  it('shrinks a text in both directions, where without it only the width shrinks', () => {
    const both = extent(250, 360, 330, 385, isGreen);
    const squeezed = extent(250, 360, 385, 440, isGreen);
    expect(both).not.toBeNull();
    expect(squeezed).not.toBeNull();
    // Both are 100 wide at most; the one shrunk in both directions is that much lower too.
    expect(both!.width).toBeLessThanOrEqual(102);
    expect(squeezed!.width).toBeLessThanOrEqual(102);
    expect(both!.width).toBeGreaterThan(80);
    expect(both!.height / squeezed!.height).toBeLessThan(0.7);
    expect(both!.height / squeezed!.height).toBeGreaterThan(0.25);
  });

  it('makes a text smaller to the width it has at its fitSpacing when its letters are spaced wider', () => {
    const reference = extent(0, 240, 335, 385, isGreen);
    const fitted = extent(0, 240, 386, 439, isGreen);
    expect(reference).not.toBeNull();
    expect(fitted).not.toBeNull();
    // Unscaled, the four letters at 20 px apart would be 60 px wider than the reference.
    expect(fitted!.width).toBeLessThanOrEqual(reference!.width + 2);
    expect(fitted!.width).toBeGreaterThan(reference!.width * 0.75);
    expect(fitted!.height / reference!.height).toBeLessThan(0.75);
    expect(fitted!.height / reference!.height).toBeGreaterThan(0.45);
    // Both start at the left edge they are held by.
    expect(Math.abs(fitted!.left - reference!.left)).toBeLessThanOrEqual(3);
  });

  it('draws a translated node at its translation, and not where its box is', () => {
    expect(near(at(270, 60), MAGENTA)).toBe(true);
    expect(near(at(210, 20), MAGENTA)).toBe(false);
  });

  it('draws a round ellipse as a disc', () => {
    expect(near(at(320, 120), ORANGE)).toBe(true);
    expect(near(at(302, 102), ORANGE)).toBe(false);
    expect(near(at(338, 138), ORANGE)).toBe(false);
  });

  it('centres the two rectangles together and keeps the gap between them', () => {
    // 135–175 and 205–225, 210 down.
    expect(near(at(155, 220), CYAN)).toBe(true);
    expect(near(at(215, 220), CYAN)).toBe(true);
    expect(near(at(190, 220), CYAN)).toBe(false);
    expect(near(at(20, 220), CYAN)).toBe(false);
  });
});
