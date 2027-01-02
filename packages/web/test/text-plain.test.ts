/**
 * The `text.plain` style, a style pack of the application: its options, the tokens of the play
 * it fills in as the play goes, and the lines it breaks into at its box's width (with the fake
 * canvas measuring of the tests: a character is half the font size wide).
 */
import { CanvasTextMetrics, Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_STYLES,
  CLASSIC_THEME,
  defaultSkinIni,
  tokensFor,
  validateStylePack,
} from '@ord/core';
import { BOARD_DATA_KEYS, paramValues } from '@ord/core';
import type { ComponentTheme, OptionValues } from '@ord/core';
import type { ElementLook } from '@ord/core/edit';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { takeUndrawnPacks } from '../../../test-support/undrawn-packs.ts';
import { PackElement } from '../src/render/pack/pack-element.ts';
import { resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import { liveTemplates } from '../src/render/pack/pack-params.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { nextTurn } from '../../../test-support/timing.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';

fakeTextMeasuring();

const FRAME = { frame: computeLayout(1920, 1080), resolution: 1 };
const NO_TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;

const STATE = {
  score: 0,
  combo: 12,
  maxCombo: 345,
  accuracy: 0.98765,
  client: 'lazer',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: { labels: [], down: [], counts: [], presses: [] },
  hitError: { unstableRate: null, marks: [], average: 0 },
  judgements: { count300: 40, count100: 3, count50: 1, countMiss: 2 },
} as unknown as HudState;

const DEFAULTS: OptionValues = {
  text: 'New text',
  size: 40,
  colour: 'text',
  weight: 'bold',
  align: 'center',
  font: 'display',
};

function element(options: OptionValues): ElementLook {
  return { type: 'text', styleId: 'builtin:text.plain', options, theme: CLASSIC_THEME };
}

/** The element in a box of `width`×`height`, laid out, with its first frame drawn. */
async function made(
  options: OptionValues,
  box = { width: 400, height: 100 },
  theme: ComponentTheme = CLASSIC_THEME,
  state: HudState = STATE,
) {
  const resolved = resolveHudStyle(element({ ...DEFAULTS, ...options }), 'horizontal');
  if (!('style' in resolved) || resolved.style.placement !== 'fill') throw new Error('not filled');
  const part = resolved.style.create(
    {
      skin: { textures: NO_TEXTURES, ini: defaultSkinIni() },
      hitWindows: { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
      theme,
      colours: { accent: 0, judgement: { 300: 0, 100: 0, 50: 0, miss: 0 } },
      media: new AssetMedia(),
      background: () => null,
    },
    resolved.options,
  );
  part.resize(box.width, box.height);
  part.layout(FRAME);
  // The pack's resources are ready after a tick.
  await nextTurn();
  part.update(state, 0);
  return part;
}

function textOf(container: Container): Text {
  const found: Text[] = [];
  const walk = (node: Container) => {
    if (node instanceof Text) found.push(node);
    for (const child of node.children) walk(child);
  };
  walk(container);
  expect(found).toHaveLength(1);
  return found[0]!;
}

/** The text shown and the widths of its lines. */
async function lines(options: OptionValues, box?: { width: number; height: number }) {
  const part = await made(options, box);
  const node = textOf(part.display);
  const widths = part.lineBoxes!().map((line) => line.width);
  // The lines the editor frames are the lines PixiJS draws the text in.
  expect(widths).toEqual(CanvasTextMetrics.measureText(node.text, node.style).lineWidths);
  return { text: node.text, widths };
}

describe('the options of the text style', () => {
  it('are the text, its size, colour, weight, alignment and font, with their defaults', async () => {
    const style = BUILTIN_STYLES.get('builtin:text.plain')!;
    expect(style.needs).toEqual([]);
    expect(style.options).toEqual([
      {
        key: 'text',
        kind: 'template',
        label: 'Text',
        default: 'New text',
        maxLength: 2000,
        purpose: 'scene',
      },
      {
        key: 'size',
        kind: 'number',
        label: 'Text size',
        default: 40,
        min: 8,
        max: 200,
        step: 1,
        unit: 'px',
      },
      { key: 'colour', kind: 'colour', label: 'Colour', default: 'text' },
      {
        key: 'weight',
        kind: 'enum',
        label: 'Weight',
        default: 'bold',
        choices: [
          { value: 'regular', label: 'Regular' },
          { value: 'bold', label: 'Bold' },
        ],
      },
      {
        key: 'align',
        kind: 'enum',
        label: 'Align',
        default: 'center',
        choices: [
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Centre' },
          { value: 'right', label: 'Right' },
        ],
      },
      { key: 'font', kind: 'font', label: 'Font', default: 'display' },
      // A text can write the place on a leaderboard (`{rank}`), so it has the board data.
      ...BOARD_DATA_KEYS.map((key) => expect.objectContaining({ key })),
    ]);
  });
});

describe('the text the style draws', () => {
  it('fills in the tokens of the play, and keeps what is not one', async () => {
    const sources = {
      playText: { player: 'Someone', artist: 'Artist' },
      difficulty: { maxCombo: 900 },
    } as unknown as HudState['widgetSources'];
    const state = { ...STATE, widgetSources: sources } as HudState;
    const part = await made(
      { text: '{player} | {acc}% {{pp}} {unknown} {date}{beatmap_url}', align: 'right' },
      { width: 500, height: 80 },
      CLASSIC_THEME,
      state,
    );
    const node = textOf(part.display);
    expect(node.text).toBe('Someone | 98.76% {pp} {unknown} ');
    expect(node.anchor.x).toBe(1);
    expect(node.style.wordWrap).toBe(true);
    expect(node.style.wordWrapWidth).toBe(500);
    expect(node.style.fontWeight).toBe('700');
    expect(node.style.align).toBe('right');
  });

  it('fills in every token of the list, and writes nothing for one without a value', async () => {
    const scene: string[] = tokensFor('scene');
    const everyToken = scene.map((name) => `${name}=[{${name}}]`).join(' ');
    const values = Object.fromEntries(scene.map((name) => [name, `<${name}>`]));
    const sources = { playText: values } as unknown as HudState['widgetSources'];
    const box = { width: 400, height: 100 };
    const filled = await made({ text: everyToken, size: 8 }, box, CLASSIC_THEME, {
      ...STATE,
      widgetSources: sources,
    } as HudState);
    const text = textOf(filled.display).text;
    // What the frame itself knows (the play's state so far) wins over the play's text values.
    const own = { acc: '98.76', combo: '345', misses: '2', status: '2 MISSES' } as Record<
      string,
      string
    >;
    for (const name of scene) {
      expect(text, name).toContain(`${name}=[${own[name] ?? `<${name}>`}]`);
    }
    // A token with no value writes nothing; one of another purpose stays as written.
    const bare = textOf((await made({ text: `{pp}|{rank}|{range}|{date}`, size: 8 })).display);
    expect(bare.text).toBe('||{range}|');
  });

  it('takes a template without a token as it is, from the start', async () => {
    const manifest = BUILTIN_STYLES.get('builtin:text.plain')!;
    expect(manifest.options[0]!.key).toBe('text');
    const pack = { params: [{ key: 'text', kind: 'template', purpose: 'scene', default: 'x' }] };
    const asPack = pack as unknown as Parameters<typeof liveTemplates>[0];
    // No token: the value is computed once, and nothing is filled in as the play goes.
    expect(liveTemplates(asPack, { text: 'Hello {{world}}' })).toEqual([]);
    expect(paramValues(asPack, { text: 'Hello {{world}}' }, CLASSIC_THEME).get('text')).toBe(
      'Hello {world}',
    );
    // A token: filled in each frame.
    expect(liveTemplates(asPack, { text: 'Hi {player}' })).toHaveLength(1);
  });

  it('breaks lines at spaces, and inside a word longer than the box', async () => {
    // 20 px characters of 10 px: a 400 px box holds 40 of them.
    const options = { size: 20 };
    expect((await lines({ ...options, text: 'short' })).widths).toEqual([50]);
    expect(
      (await lines({ ...options, text: 'aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj' }))
        .widths,
    ).toEqual([390, 90]);
    expect((await lines({ ...options, text: 'x'.repeat(100) })).widths).toEqual([400, 400, 200]);
  });

  it('gives one empty line for no text, and breaks CJK and emoji between characters', async () => {
    expect((await lines({ text: '' })).widths).toEqual([0]);
    const cjk = await lines({ size: 20, text: '日本語'.repeat(30) });
    expect(cjk.widths).toEqual([400, 400, 100]);
    const emoji = await lines({ size: 20, text: '😀'.repeat(50) });
    expect(emoji.widths).toEqual([400, 100]);
  });

  it('keeps trailing spaces out of the width of a line it breaks', async () => {
    const { widths } = await lines({ size: 20, text: `${'a'.repeat(39)} ${'b'.repeat(10)}` });
    expect(widths).toEqual([390, 100]);
  });

  it('keeps a joined emoji whole and a double space inside a line', async () => {
    const family = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}';
    const part = await made({ size: 20, text: family.repeat(20) });
    const node = textOf(part.display);
    const shown = CanvasTextMetrics.measureText(node.text, node.style).lines;
    // No line starts with a joiner, and every one holds whole emoji.
    expect(shown.length).toBeGreaterThan(1);
    for (const line of shown) {
      expect(line.startsWith('\u200d')).toBe(false);
      expect(Array.from(line).length % 5).toBe(0);
    }
    expect(shown.join('')).toBe(family.repeat(20));
    // The double space stays in the line that holds it.
    const spaced = await lines({ size: 20, text: 'aa  bb' });
    expect(spaced.text).toBe('aa  bb');
    expect(spaced.widths).toEqual([60]);
  });

  it('fills the tokens in again every frame, and a text without one does not change', async () => {
    const live = await made({ text: 'Combo {combo}, {acc}% {{x}}' });
    const node = textOf(live.display);
    expect(node.text).toBe('Combo 345, 98.76% {x}');
    live.update({ ...STATE, maxCombo: 7, accuracy: 0.5 } as HudState, 0);
    expect(node.text).toBe('Combo 7, 50.00% {x}');
    live.update({ ...STATE, maxCombo: 1000, accuracy: 1 } as HudState, 0);
    expect(node.text).toBe('Combo 1000, 100.00% {x}');
    const fixed = await made({ text: 'Fixed {{x}}' });
    const fixedNode = textOf(fixed.display);
    fixed.update({ ...STATE, maxCombo: 7 } as HudState, 0);
    expect(fixedNode.text).toBe('Fixed {x}');
  });

  it('places the lines by the alignment, and the block in the middle of the box', async () => {
    const left = (await made({ size: 20, align: 'left', text: `${'a'.repeat(40)} bb` }))
      .lineBoxes!();
    const centre = (await made({ size: 20, align: 'center', text: `${'a'.repeat(40)} bb` }))
      .lineBoxes!();
    const right = (await made({ size: 20, align: 'right', text: `${'a'.repeat(40)} bb` }))
      .lineBoxes!();
    // Two lines in a 100 px box, the block of them in the middle; a text with a shadow is drawn
    // half the distance of the shadow higher, where PixiJS puts it.
    const grow = CLASSIC_THEME.text.shadow > 0 ? 1 : 0;
    const lift = grow / 2;
    for (const boxes of [left, centre, right]) {
      const height = boxes[0]!.height;
      expect(boxes.map((line) => line.y)).toEqual([50 - height - lift, 50 - lift]);
      expect(boxes[0]!.width).toBe(400);
    }
    // The longer line fills the box; the shorter one is at the side the alignment names, and the
    // block is moved by the share of the shadow's distance that PixiJS's anchor counts.
    expect(left.map((line) => line.x)).toEqual([0, 0]);
    expect(centre.map((line) => line.x)).toEqual([-grow / 2, 190 - grow / 2]);
    expect(right.map((line) => line.x)).toEqual([-grow, 380 - grow]);
  });

  it('takes a text of 2,000 characters, and no more', async () => {
    const part = await made({ size: 8, text: 'x'.repeat(2000) });
    expect(textOf(part.display).text).toBe('x'.repeat(2000));
    // A longer text is not an option's value: the option keeps its default.
    const over = await made({ size: 8, text: 'x'.repeat(2001) });
    expect(textOf(over.display).text).toBe('New text');
  });
});

type Json = Record<string, unknown>;

/** A pack element for a pack of `root` (a box of 200×100), with its first frame drawn. */
async function packElementOf(root: Json[], state: HudState = STATE): Promise<PackElement> {
  const result = validateStylePack(
    {
      format: 'osu-replay-director/style',
      formatVersion: 1,
      id: 'test:text.lines',
      type: 'text',
      name: 'Lines',
      version: '1.0.0',
      author: 'a',
      license: 'MIT',
      box: { width: 200, height: 100, resize: 'scale' },
      place: { x: 0, y: 0 },
      root,
    },
    ['style.json'],
  );
  if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('\n'));
  const element = new PackElement({
    pack: { sha256: null, manifest: result.pack.manifest },
    options: {},
    theme: CLASSIC_THEME,
    hitWindows: { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
    media: new AssetMedia(),
    background: () => null,
  });
  element.layout(FRAME);
  expect(element.lineBoxes()).toEqual([]);
  await nextTurn();
  element.update(state, 0);
  return element;
}

describe('the lines of a pack element', () => {
  it('are in the element, with the groups the text is in applied (a scale about the origin)', async () => {
    const element = await packElementOf([
      {
        type: 'group',
        x: 100,
        y: 50,
        width: 100,
        height: 40,
        origin: [0, 0],
        scale: 2,
        children: [
          { type: 'text', text: 'abc', size: 10, wrap: true, width: 100, height: 40 },
          { type: 'text', text: 'not wrapped', size: 10, width: 100, height: 40 },
        ],
      },
    ]);
    // One line of three 5 px characters (doubled, 30 wide), as high as twice the line height,
    // at the group's corner.
    const [line, ...rest] = element.lineBoxes();
    expect(rest).toEqual([]);
    expect(line!.x).toBe(100);
    expect(line!.y).toBe(50);
    expect(line!.width).toBe(30);
    expect(line!.height).toBe(20);
    element.destroy();
  });

  it('keep the origin of a scaled group fixed, and place a right-aligned text in it', async () => {
    const element = await packElementOf([
      {
        type: 'group',
        x: 100,
        y: 50,
        width: 100,
        height: 40,
        origin: [10, 20],
        scale: 2,
        children: [
          {
            type: 'text',
            text: 'abc',
            x: 4,
            y: 6,
            size: 10,
            align: 'right',
            wrap: true,
            width: 100,
            height: 40,
          },
        ],
      },
    ]);
    // The group's corner moves to (90, 30) so that its origin stays at (100, 50); the text's
    // corner is at (4, 6) in the group, doubled; the line is at the right of the text's 100 px
    // (15 px wide, so at 85), doubled; a line is 10 px high, doubled.
    expect(element.lineBoxes()).toEqual([{ x: 90 + 8 + 170, y: 30 + 12, width: 30, height: 20 }]);
    element.destroy();
  });

  it('are those of the frame drawn last, and none after a frame that failed', async () => {
    const measure = vi.spyOn(CanvasTextMetrics, 'measureText');
    try {
      const element = await packElementOf([
        { type: 'text', text: '{accuracy.text}', size: 10, wrap: true, width: 100, height: 40 },
      ]);
      expect(element.lineBoxes()).toHaveLength(1);
      measure.mockImplementation(() => {
        throw new Error('no fonts');
      });
      // A text not measured before, so that the measuring is called.
      element.update({ ...STATE, accuracy: 0.5 }, 0);
      expect(takeUndrawnPacks()).toEqual([
        'The style pack test:text.lines could not be drawn. Error: no fonts',
      ]);
      expect(element.lineBoxes()).toEqual([]);
      element.destroy();
    } finally {
      measure.mockRestore();
    }
  });

  it('follow a wrap that an expression gives, as the box is', async () => {
    const wrapAt = (limit: number) =>
      packElementOf([
        {
          type: 'text',
          text: 'abcd efgh ijkl',
          size: 10,
          wrap: `box.width > ${limit}`,
          width: 30,
          height: 40,
        },
      ]);
    const wrapping = await wrapAt(150);
    expect(wrapping.lineBoxes().length).toBeGreaterThan(1);
    const notWrapping = await wrapAt(250);
    expect(notWrapping.lineBoxes()).toEqual([]);
    wrapping.destroy();
    notWrapping.destroy();
  });

  it('break a wrapped text with tabular digits where the real text breaks', async () => {
    const measure = vi.spyOn(CanvasTextMetrics, 'measureText');
    try {
      const element = await packElementOf([
        { type: 'text', text: '1234 5678 9012', size: 10, tabular: true, wrap: true, width: 30 },
      ]);
      // Measured as written, not with its digits as zeros.
      expect(measure.mock.calls.some(([text]) => text === '1234 5678 9012')).toBe(true);
      expect(measure.mock.calls.every(([text]) => !/^0000/.test(text))).toBe(true);
      expect(element.lineBoxes().length).toBeGreaterThan(1);
      element.destroy();
    } finally {
      measure.mockRestore();
    }
  });
});
