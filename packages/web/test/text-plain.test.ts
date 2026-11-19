/**
 * The `text.plain` style, a style pack of the application: its options, the tokens of the play
 * it fills in as the play goes, and the lines it breaks into at its box's width (with the fake
 * canvas measuring of the tests: a character is half the font size wide).
 */
import { CanvasTextMetrics, Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, CLASSIC_THEME, defaultSkinIni, validateStylePack } from '@ord/core';
import type { ComponentTheme, OptionValues, PlacedElement } from '@ord/core';
import { TEXT_TOKENS } from '../../core/src/text-template.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { PackElement } from '../src/render/hud/pack-element.ts';
import { resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import { liveTemplates, paramValues } from '../src/render/hud/pack/pack-params.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { sleep } from '../../../test-support/timing.ts';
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

function element(options: OptionValues): PlacedElement {
  return {
    id: 'custom-1',
    type: 'text',
    styleId: 'builtin:text.plain',
    options,
    rect: { x: 100, y: 200, width: 400, height: 100 },
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: true,
    scenes: ['gameplay'],
  };
}

/** The element in a box of `width`×`height`, laid out, with its first frame drawn. */
async function made(
  options: Partial<OptionValues>,
  box = { width: 400, height: 100 },
  theme: ComponentTheme = CLASSIC_THEME,
  state: HudState = STATE,
) {
  const resolved = resolveHudStyle(element({ ...DEFAULTS, ...options }));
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
  await sleep(0);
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
async function lines(options: Partial<OptionValues>, box?: { width: number; height: number }) {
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
    const scene = TEXT_TOKENS.filter((token) =>
      (token.purposes as readonly string[]).includes('scene'),
    ).map((token) => token.name);
    const everyToken = scene.map((name) => `${name}=[{${name}}]`).join(' ');
    const values = Object.fromEntries(scene.map((name) => [name, `<${name}>`]));
    const sources = { playText: values } as unknown as HudState['widgetSources'];
    const box = { width: 400, height: 100 };
    const filled = await made({ text: everyToken, size: 8 }, box, CLASSIC_THEME, {
      ...STATE,
      widgetSources: sources,
    });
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

  it('cuts a text at 2,000 characters', async () => {
    const part = await made({ size: 8, text: 'x'.repeat(2500) });
    // The option is cut where it is set; the frame cuts again at the limit it shows.
    expect(textOf(part.display).text.length).toBeLessThanOrEqual(2000);
  });
});

describe('the lines of a pack element', () => {
  it('are in the element, with the groups the text is in applied (a scale about the origin)', async () => {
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
        root: [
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
        ],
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
    await sleep(0);
    element.update(STATE, 0);
    // One line of three 5 px characters, as high as the font size, at the group's corner and
    // twice as large.
    const [line, ...rest] = element.lineBoxes();
    expect(rest).toEqual([]);
    expect(line!.x).toBe(100);
    expect(line!.y).toBe(50);
    // Three 5 px characters, doubled.
    expect(line!.width).toBe(30);
    expect(line!.height).toBeGreaterThan(0);
    element.destroy();
  });
});
