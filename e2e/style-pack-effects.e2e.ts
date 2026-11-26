// The text effects, the gradients and the image blur of the style pack format, and a thumbnail's
// pack, drawn by `StillPack` on a real renderer (the page of `packages/web/test/scene-pack-harness/`)
// and read back pixel by pixel. A thumbnail pack is the probe because it is the pack these are
// for: 1280 × 720, no time, the thumbnail's own values. The checks are that
//
// - an outline is as wide outside the glyphs as it says and the glyphs do not move, wherever the
//   text is aligned in its box;
// - a glow shows round the glyphs, more of it for a larger strength, and the layers keep their
//   order: the outline over the glow and the shadow, the glyphs over all of them;
// - a gradient colour is spread over the text's own lines, not over its node's box;
// - a radial gradient is round in a box that is not square, and its stops may lie past 100 %;
// - an image's blur is as wide in reference pixels at any size of the picture;
// - what the thumbnail's data says (tokens, status) reaches the pixels;
// - a thumbnail is the same picture every time it is drawn, from the page's renderer, from its
//   cache or from a new one.
//
// The pictures are kept in test-results/e2e/style-pack-effects/ to be looked at.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { thumbnailData, thumbnailValues, validateStylePack } from '@ord/core';
import type { StylePackManifest, Value } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PackShot, PixelExtent } from '../packages/web/test/scene-pack-harness/main.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { screenshotDir } from './launch.ts';

const outDir = path.join(screenshotDir, 'style-pack-effects');

const WHITE: [number, number, number] = [255, 255, 255];
const RED: [number, number, number] = [255, 0, 0];

let harness: HarnessPage;
let page: Page;

beforeAll(async () => {
  harness = await openHarness('scene-pack-harness', 'window.__scenePackHarness !== undefined');
  page = harness.page;
  await mkdir(outDir, { recursive: true });
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

type Json = Record<string, unknown>;

/** How many packs were made: a pack without a hash is known by its id alone, so each has its own. */
let made = 0;

/** A pack of a thumbnail: the whole 1280 × 720 picture with `root`. */
function thumbnail(root: Json[], extra: Json = {}): StylePackManifest {
  const json = {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: `test:thumbnail.probe-${made++}`,
    type: 'thumbnail',
    name: 'Probe',
    version: '1.0.0',
    author: 'tester',
    license: 'CC0-1.0',
    box: { width: 1280, height: 720, resize: 'scale' },
    place: { x: 0, y: 0 },
    root,
    ...extra,
  };
  const checked = validateStylePack(JSON.parse(JSON.stringify(json)), []);
  if (!checked.ok) throw new Error(checked.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  return json as unknown as StylePackManifest;
}

interface Drawn {
  readonly shared: string;
  readonly cached: string;
  readonly fresh: string;
}

function drawAll(shot: PackShot): Promise<Drawn> {
  return page.evaluate((s) => window.__scenePackHarness!.pack(s), shot);
}

async function draw(
  manifest: StylePackManifest,
  extra: Partial<PackShot> = {},
  name?: string,
): Promise<string> {
  const { shared } = await drawAll({ manifest, values: {}, width: 1280, height: 720, ...extra });
  if (name !== undefined) await save(name, shared);
  return shared;
}

function sample(picture: string, points: [number, number][]): Promise<[number, number, number][]> {
  return page.evaluate(([p, at]) => window.__scenePackHarness!.sample(p, at), [picture, points] as [
    string,
    [number, number][],
  ]);
}

function extent(
  picture: string,
  colour: [number, number, number],
  tolerance = 40,
  box?: { x: number; y: number; width: number; height: number },
): Promise<PixelExtent | null> {
  return page.evaluate(([p, match, area]) => window.__scenePackHarness!.extent(p, match, area), [
    picture,
    { colour, tolerance },
    box,
  ] as [string, { colour: [number, number, number]; tolerance: number }, typeof box]);
}

async function save(name: string, dataUrl: string): Promise<void> {
  const data = dataUrl.slice(dataUrl.indexOf(',') + 1);
  await writeFile(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
}

const near = (found: number, wanted: number, by = 2): void => {
  expect(Math.abs(found - wanted), `${found} is ${wanted} within ${by}`).toBeLessThanOrEqual(by);
};

/** A big, heavy text in a box of its own: where its glyphs are is the alignment's to say. */
function word(change: Json = {}): Json {
  return {
    type: 'text',
    text: 'MMMM',
    x: 100,
    y: 100,
    width: 1080,
    height: 520,
    size: 200,
    weight: 900,
    font: 'inter',
    align: 'center',
    valign: 'middle',
    colour: '#ffffff',
    ...change,
  };
}

const ALIGNMENTS = [
  ['left', 'top'],
  ['center', 'middle'],
  ['right', 'bottom'],
] as const;

describe('the outline of a text', () => {
  it.each(ALIGNMENTS)(
    'is as wide outside the glyphs as it says, which stay put (%s, %s)',
    async (align, valign) => {
      const plain = await draw(thumbnail([word({ align, valign })]));
      const outlined = await draw(
        thumbnail([word({ align, valign, outline: { width: 12, colour: '#ff0000' } })]),
        {},
        `outline-${align}-${valign}`,
      );
      const glyphs = (await extent(plain, WHITE))!;
      const kept = (await extent(outlined, WHITE))!;
      expect(glyphs).not.toBeNull();
      near(kept.left, glyphs.left, 1);
      near(kept.right, glyphs.right, 1);
      near(kept.top, glyphs.top, 1);
      near(kept.bottom, glyphs.bottom, 1);
      const band = (await extent(outlined, RED, 60))!;
      near(band.left, glyphs.left - 12);
      near(band.right, glyphs.right + 12);
      near(band.top, glyphs.top - 12);
      near(band.bottom, glyphs.bottom + 12);
    },
  );

  it('has the colour it says, drawn under the glyphs', async () => {
    const outlined = await draw(thumbnail([word({ outline: { width: 12, colour: '#ff0000' } })]));
    const plain = await draw(thumbnail([word()]));
    const glyphs = (await extent(plain, WHITE))!;
    const middle = Math.round((glyphs.top + glyphs.bottom) / 2);
    const [outside, far] = await sample(outlined, [
      [glyphs.left - 6, middle],
      [glyphs.left - 20, middle],
    ]);
    expect(outside![0]).toBeGreaterThan(200);
    expect(outside![1]).toBeLessThan(40);
    expect(far).toEqual([0, 0, 0]);
  });
});

describe('the glow of a text', () => {
  const glowing = (strength: number) =>
    thumbnail([word({ glow: { blur: 24, colour: '#00ff00', strength } })]);

  it('shows round the glyphs without moving them, and fades out', async () => {
    const plain = await draw(thumbnail([word()]));
    const glowed = await draw(glowing(2), {}, 'glow');
    const glyphs = (await extent(plain, WHITE))!;
    const kept = (await extent(glowed, WHITE))!;
    near(kept.left, glyphs.left, 1);
    near(kept.right, glyphs.right, 1);
    near(kept.top, glyphs.top, 1);
    near(kept.bottom, glyphs.bottom, 1);
    const middle = Math.round((glyphs.top + glyphs.bottom) / 2);
    const [near1, near2, far] = await sample(glowed, [
      [glyphs.left - 3, middle],
      [glyphs.left - 14, middle],
      [glyphs.left - 80, middle],
    ]);
    expect(near1![1]).toBeGreaterThan(60);
    expect(near1![0]).toBeLessThan(40);
    // Fainter the further from the glyphs, and gone well beyond the blur.
    expect(near2![1]).toBeLessThan(near1![1]);
    expect(far).toEqual([0, 0, 0]);
  });

  it('is stronger with more layers', async () => {
    const plain = await draw(thumbnail([word()]));
    const glyphs = (await extent(plain, WHITE))!;
    const middle = Math.round((glyphs.top + glyphs.bottom) / 2);
    const at: [number, number][] = [[glyphs.left - 8, middle]];
    const [one] = await sample(await draw(glowing(1)), at);
    const [two] = await sample(await draw(glowing(2)), at);
    const [three] = await sample(await draw(glowing(3)), at);
    expect(two![1]).toBeGreaterThan(one![1]! + 8);
    expect(three![1]).toBeGreaterThan(two![1]! + 8);
  });
});

describe('the layers of a text', () => {
  it('are, from the back, the shadow, the glow, the outline and the glyphs', async () => {
    const stacked = await draw(
      thumbnail([
        word({
          shadow: { x: 0, y: 0, blur: 0, colour: '#0000ff' },
          glow: { blur: 30, colour: '#00ff00', strength: 3 },
          outline: { width: 10, colour: '#ff0000' },
        }),
      ]),
      {},
      'layers',
    );
    const plain = await draw(thumbnail([word()]));
    const glyphs = (await extent(plain, WHITE))!;
    const kept = (await extent(stacked, WHITE))!;
    near(kept.left, glyphs.left, 1);
    near(kept.top, glyphs.top, 1);
    const middle = Math.round((glyphs.top + glyphs.bottom) / 2);
    // Over the glyphs' edge: the outline, red, over the glow and the shadow under it.
    const [outline, glow] = await sample(stacked, [
      [glyphs.left - 5, middle],
      [glyphs.left - 18, middle],
    ]);
    expect(outline![0]).toBeGreaterThan(200);
    expect(outline![1]).toBeLessThan(60);
    // Beyond the outline: the glow, green.
    expect(glow![1]).toBeGreaterThan(glow![0]! + 20);
  });
});

describe('the gradient colour of a text', () => {
  const gradient = (colour: string, change: Json = {}) => thumbnail([word({ colour, ...change })]);

  it.each(ALIGNMENTS)(
    'is spread over the text itself, not the box it sits in (%s, %s)',
    async (align, valign) => {
      const plain = await draw(thumbnail([word({ align, valign })]));
      const glyphs = (await extent(plain, WHITE))!;
      const painted = await draw(
        gradient('linear-gradient(90deg, #ff0000, #0000ff)', { align, valign }),
        {},
        `gradient-${align}-${valign}`,
      );
      const middle = Math.round((glyphs.top + glyphs.bottom) / 2);
      const [left, right] = await sample(painted, [
        [glyphs.left + 6, middle],
        [glyphs.right - 6, middle],
      ]);
      // The edges of the glyphs are the ends of the gradient: nearly pure, not the colours the
      // box (a third as wide again) would have given there.
      expect(left![0]).toBeGreaterThan(215);
      expect(left![2]).toBeLessThan(40);
      expect(right![2]).toBeGreaterThan(215);
      expect(right![0]).toBeLessThan(40);
    },
  );

  it('is spread over a text that wraps as one block', async () => {
    const wrapped = (colour: string) =>
      thumbnail([
        word({
          colour,
          text: 'MMMM MMMM',
          size: 150,
          width: 600,
          x: 340,
          wrap: true,
          lineHeight: 1.1,
        }),
      ]);
    const plain = await draw(wrapped('#ffffff'));
    const glyphs = (await extent(plain, WHITE))!;
    const painted = await draw(wrapped('linear-gradient(180deg, #ff0000, #0000ff)'), {}, 'wrapped');
    // A point inside a glyph of each of the two lines: the first pixel of the plain picture's
    // glyphs on a row near the top and one near the bottom of the block, moved a little inwards.
    // (A fixed point can fall between the strokes of a letter, which differ from font to font.)
    const inside = async (y: number): Promise<[number, number]> => {
      const row = await extent(plain, WHITE, 40, { x: 0, y, width: 1280, height: 1 });
      if (!row) throw new Error(`no glyph pixel on row ${y} of the plain picture`);
      return [row.left + 3, y];
    };
    // The start of the second line: the first glyph row below the middle of the block, which
    // falls in the gap between the two lines.
    const middle = Math.round((glyphs.top + glyphs.bottom) / 2);
    const lower = await extent(plain, WHITE, 40, {
      x: 0,
      y: middle,
      width: 1280,
      height: glyphs.bottom - middle + 1,
    });
    if (!lower) throw new Error('no glyph pixel below the middle of the plain picture');
    expect(lower.top, 'the text wraps into two lines').toBeGreaterThan(middle);
    const [top, second, bottom] = await sample(painted, [
      await inside(glyphs.top + 8),
      await inside(lower.top + 4),
      await inside(glyphs.bottom - 8),
    ]);
    expect(top![0]).toBeGreaterThan(top![2]! + 100);
    expect(bottom![2]).toBeGreaterThan(bottom![0]! + 100);
    // One gradient over the block: the second line starts part of the way through it, so it is
    // neither the first colour nor the last. A gradient restarted per line would be red here.
    expect(second![0], 'second line is not pure red').toBeLessThan(215);
    expect(second![2], 'second line is not pure blue').toBeLessThan(215);
    expect(second![2], 'second line has moved towards blue').toBeGreaterThan(second![0]! + 10);
  });

  it('may be round, and keeps the glyphs where they are', async () => {
    const plain = await draw(thumbnail([word()]));
    const glyphs = (await extent(plain, WHITE))!;
    const round = await draw(
      gradient('radial-gradient(circle, #ffffff, #ff0000)'),
      {},
      'gradient-radial',
    );
    const middle = Math.round((glyphs.top + glyphs.bottom) / 2);
    const [edge] = await sample(round, [[glyphs.left + 6, middle]]);
    // Far from the middle of the text: the last colour.
    expect(edge![0]).toBeGreaterThan(215);
    expect(edge![1]).toBeLessThan(80);
    const kept = (await extent(round, [255, 128, 128], 130))!;
    near(kept.left, glyphs.left, 1);
    near(kept.right, glyphs.right, 1);
  });

  it('is multiplied by a tint', async () => {
    const painted = await draw(
      gradient('linear-gradient(90deg, #ffffff, #ffffff)', { tint: '#ff0000' }),
    );
    const plain = await draw(thumbnail([word()]));
    const glyphs = (await extent(plain, WHITE))!;
    const middle = Math.round((glyphs.top + glyphs.bottom) / 2);
    const [at] = await sample(painted, [[glyphs.left + 6, middle]]);
    expect(at![0]).toBeGreaterThan(215);
    expect(at![1]).toBeLessThan(40);
  });
});

describe('a radial gradient fill', () => {
  /** A white frame under a vignette: clear to 55 % of the radius, 70 % black at 130 %. */
  const vignette = thumbnail([
    { type: 'rect', x: 0, y: 0, width: 1280, height: 720, fill: '#ffffff' },
    {
      type: 'rect',
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
      fill: 'radial-gradient(circle, #00000000 55%, #000000b3 130%)',
    },
  ]);

  it('is clear in the middle and darkest at the corners, as far as the farthest corner and beyond', async () => {
    const picture = await draw(vignette, {}, 'vignette');
    const radius = Math.hypot(640, 360);
    const [centre, corner, inside] = await sample(picture, [
      [640, 360],
      [2, 2],
      [640 + Math.round(radius * 0.5), 360],
    ]);
    expect(centre).toEqual([255, 255, 255]);
    expect(inside![0]).toBeGreaterThan(250);
    // At the corner the position is 100 %: (100 - 55) / (130 - 55) = 60 % of 70 % black.
    near(corner![0]!, Math.round(255 * (1 - 0.6 * (0xb3 / 255))), 8);
  });

  it('is round: points the same distance from the middle are the same shade', async () => {
    const picture = await draw(vignette);
    // 560 px from the middle (past the 55 % of the radius where it starts to darken), along the
    // row and at 30 degrees either side of it: the box is not tall enough for more than that.
    const aside = Math.round(560 * Math.cos(Math.PI / 6));
    const up = Math.round(560 * Math.sin(Math.PI / 6));
    const [across, below, above] = await sample(picture, [
      [640 + 560, 360],
      [640 + aside, 360 + up],
      [640 + aside, 360 - up],
    ]);
    near(across![0]!, below![0]!, 3);
    near(across![0]!, above![0]!, 3);
    // Darkened, and not by the whole of it: 560 / 734 of the radius is 76 %.
    expect(across![0]).toBeLessThan(230);
    expect(across![0]).toBeGreaterThan(150);
  });
});

describe('the blur of an image', () => {
  const picture = (blur: number) =>
    thumbnail([
      {
        type: 'image',
        src: 'beatmap.background',
        x: 0,
        y: 0,
        width: 1280,
        height: 720,
        fit: 'fill',
        blur,
      },
    ]);
  const values: Record<string, Value> = {
    'beatmap.background': { kind: 'image', source: 'beatmap', id: 'background' },
  };

  /** How many pixels wide the soft edge is at the middle row: from the last pure red to the first pure blue. */
  async function edgeWidth(blur: number, width: number): Promise<number> {
    const scale = width / 1280;
    const shown = await draw(picture(blur), {
      values,
      background: 'split',
      width,
      height: Math.round(720 * scale),
    });
    const row = Math.round(360 * scale);
    const points: [number, number][] = [];
    for (let x = Math.round(440 * scale); x <= Math.round(840 * scale); x++) points.push([x, row]);
    const colours = await sample(shown, points);
    const reds = colours.map(([r, , b]) => r! > 245 && b! < 10);
    const blues = colours.map(([r, , b]) => b! > 245 && r! < 10);
    const lastRed = reds.lastIndexOf(true);
    const firstBlue = blues.indexOf(true);
    return firstBlue - lastRed - 1;
  }

  it('has a hard edge without a blur, and a soft one with', async () => {
    // Without a blur the edge is the picture's own, a pixel or two where it is drawn larger.
    const hard = await edgeWidth(0, 1280);
    expect(hard).toBeLessThanOrEqual(2);
    expect(await edgeWidth(12, 1280)).toBeGreaterThan(hard + 12);
  });

  it('is wider for a larger blur', async () => {
    const small = await edgeWidth(8, 1280);
    const large = await edgeWidth(24, 1280);
    expect(large).toBeGreaterThan(small * 2);
  });

  it('is as wide in the pack’s pixels at any size of the picture', async () => {
    const natural = await edgeWidth(14, 1280);
    const doubled = await edgeWidth(14, 2560);
    // Twice the pixels for the same softness (the filter's kernel is whole pixels, so not exactly).
    expect(doubled / natural).toBeGreaterThan(1.7);
    expect(doubled / natural).toBeLessThan(2.3);
    const half = await edgeWidth(14, 640);
    expect(natural / half).toBeGreaterThan(1.6);
    expect(natural / half).toBeLessThan(2.4);
  });
});

describe('a thumbnail drawn with the thumbnail’s data', () => {
  const labels = thumbnail([
    word({ text: '{token.player}', y: 100, height: 200, size: 160 }),
    word({ text: '{token.artist}', y: 400, height: 200, size: 160 }),
  ]);

  function valuesOf(tokens: Record<string, string>): Record<string, Value> {
    const data = thumbnailData(
      { values: tokens, status: { rank: null, topPlay: null, misses: null, sliderBreaks: null } },
      {},
    );
    return Object.fromEntries(thumbnailValues(data));
  }

  it('writes the tokens that have a value, and nothing for one that has none', async () => {
    const shown = await draw(labels, { values: valuesOf({ player: 'Example' }) }, 'tokens');
    expect(
      await extent(shown, WHITE, 40, { x: 0, y: 100, width: 1280, height: 200 }),
    ).not.toBeNull();
    // The artist has no value: no text, not an empty one.
    expect(await extent(shown, WHITE, 40, { x: 0, y: 400, width: 1280, height: 200 })).toBeNull();
    const both = await draw(labels, { values: valuesOf({ player: 'Example', artist: 'Band' }) });
    expect(
      await extent(both, WHITE, 40, { x: 0, y: 400, width: 1280, height: 200 }),
    ).not.toBeNull();
  });

  it('follows what was typed in place of the source’s', async () => {
    const typed = (value: string) =>
      Object.fromEntries(
        thumbnailValues(
          thumbnailData(
            {
              values: { player: 'Example' },
              status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
            },
            { player: { kind: 'manual', value } },
          ),
        ),
      );
    const sourced = await draw(labels, { values: valuesOf({ player: 'Example' }) });
    const changed = await draw(labels, { values: typed('A much longer typed name') });
    const wide = (await extent(changed, WHITE))!;
    const narrow = (await extent(sourced, WHITE))!;
    expect(wide.right - wide.left).toBeGreaterThan(narrow.right - narrow.left);
  });
});

describe('a thumbnail as StillPack draws it', () => {
  const effects = thumbnail([
    { type: 'rect', x: 0, y: 0, width: 1280, height: 720, fill: '#223344' },
    word({
      colour: 'linear-gradient(90deg, #ffffff, #ffcc00)',
      outline: { width: 8, colour: '#000000' },
      glow: { blur: 20, colour: '#ffcc00', strength: 2 },
      shadow: { x: 0, y: 6, blur: 12, colour: '#00000099' },
    }),
  ]);

  it('is the same picture from the shared renderer, from its cache and from a new one', async () => {
    const { shared, cached, fresh } = await drawAll({
      manifest: effects,
      values: {},
      width: 1280,
      height: 720,
    });
    await save('thumbnail', shared);
    expect(cached).toBe(shared);
    expect(fresh).toBe(shared);
  });

  it('is another picture at another size, and again the same at that size', async () => {
    const base = await draw(effects);
    const small = await drawAll({ manifest: effects, values: {}, width: 640, height: 360 });
    expect(small.shared).not.toBe(base);
    expect(small.cached).toBe(small.shared);
    expect(small.fresh).toBe(small.shared);
  });
});

describe('the harness', () => {
  it('logs no error', () => {
    expect(harness.errors).toEqual([]);
  });
});
