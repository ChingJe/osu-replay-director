/** Where a vertical layout preset draws, and what its columns at the sides say of the play. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { IDENTITY, compose, own } from '../src/style-folders/frame-affine.ts';
import { checkTextBoxes } from '../src/style-folders/frame-text-boxes.ts';
import { TIME } from '../src/style-folders/hud-states.ts';
import { shapeBounds } from '../src/style-folders/shape-bounds.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { ONLINE, cardFrame, placed } from './card-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { contrast, over, paintedOf, pointsOf, toFrame } from './painted-frame.ts';
import type { Rgb } from './painted-frame.ts';
import { outline } from './set-pack-outline.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { VERTICAL_LOOKS as LOOKS } from './vertical-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

type Look = (typeof LOOKS)[number];
type Params = NonNullable<PackState['params']>;

const manifestOf = (id: string) =>
  BUILTIN_PACKS.find(({ manifest }) => manifest.id === id)!.manifest;
const frameOf = (look: Look, type: string, state: Partial<PackState> = {}): FrameNode[] =>
  frameIn(
    manifestOf(`builtin:${type}.${look}-vertical`),
    { name: 'sides', measurer: fontMeasurer(BUILTIN_THEMES[themeIdOfLook(look)].fonts), ...state },
    BUILTIN_THEMES[themeIdOfLook(look)],
  );
const textsOf = (nodes: readonly FrameNode[]): Map<string, string> =>
  new Map(
    placed(nodes).flatMap(({ node }) =>
      node.type === 'text' && node.text !== '' ? [[node.id!, node.text]] : [],
    ),
  );

const WIDE_NAME = 'W'.repeat(15);
const FULLEST: Record<string, Value> = {
  combo: 8888,
  'combo.max': 8888,
  pp: 8888,
  'pp.fcNow': 8888,
  accuracy: 1,
  'accuracy.text': '100.00',
  'count.ok': 8888,
  'count.meh': 8888,
  'count.miss': 8888,
  'count.sliderBreak': 8888,
  'player.name': WIDE_NAME,
  'player.globalRank': 8_888_888,
  'beatmap.title': 'W'.repeat(80),
  'beatmap.version': 'W'.repeat(60),
};
/**
 * What `type` of the vertical layout preset of `look` draws, in px of the video: its shapes, and
 * its texts with the edge round them.
 */
function inkIn(look: Look, type: string, values: Record<string, Value>) {
  const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === `builtin:${look}-vertical`)!;
  const clip = savedElementClips(preset.parts.tracks).find((found) => found.type === type)!;
  const manifest = manifestOf(clip.styleId);
  const rect = clip.transform.rect ?? { ...manifest.place!, ...manifest.box };
  const scale = rect.width / manifest.box.width;
  const measurer = fontMeasurer(BUILTIN_THEMES[themeIdOfLook(look)].fonts);
  const frame = frameIn(
    manifest,
    { name: 'ink', values, params: clip.options as Params, measurer },
    BUILTIN_THEMES[themeIdOfLook(look)],
  );
  const edge = Math.max(
    0,
    ...placed(frame).map(({ node }) => (node.type === 'text' ? (node.outline?.width ?? 0) : 0)),
  );
  const texts = checkTextBoxes(frame, manifest.box, measurer).texts.map((text) => ({
    id: text.id,
    x0: text.x0 - edge,
    x1: text.x1 + edge,
    y0: (text.glyphs ?? text).y0 - edge,
    y1: (text.glyphs ?? text).y1 + edge,
    letters: true,
  }));
  const shapes = shapeBounds(frame).map((shape) => ({ ...shape, letters: false }));
  return [...shapes, ...texts].map(({ id, x0, x1, y0, y1, letters }) => ({
    id,
    letters,
    x0: rect.x + x0 * scale,
    x1: rect.x + x1 * scale,
    y0: rect.y + y0 * scale,
    y1: rect.y + y1 * scale,
  }));
}

const ACCURACIES = [
  ['98.71', 'S'],
  ['100.00', 'SS'],
  ['100.00', 'SSH'],
] as const;
const accuracyOf = (text: string, grade: string): Record<string, Value> => ({
  accuracy: Number(text) / 100,
  'accuracy.text': text,
  grade,
});

type Box = Pick<ReturnType<typeof inkIn>[number], 'x0' | 'x1' | 'y0' | 'y1'>;

/** How far apart two boxes are, along the axis that keeps them apart; negative where they meet. */
const apart = (a: Box, b: Box): number =>
  Math.max(b.x0 - a.x1, a.x0 - b.x1, b.y0 - a.y1, a.y0 - b.y1);

describe('the brackets of visor', () => {
  const BRACKET = /-(tl|tr|bl|br)(-edge)?$/u;
  /** The two arms of every bracket, each a box of its own, in px of the frame. */
  const arms = (nodes: readonly FrameNode[]): Box[] =>
    paintedOf(nodes).flatMap(({ node, map }) => {
      if (node.type !== 'polygon' || !BRACKET.test(node.id ?? '')) return [];
      const points = pointsOf(node.points).map((point) => toFrame(map, point));
      const half = node.stroke!.width / 2;
      return points.slice(1).map((to, at) => {
        const from = points[at]!;
        return {
          x0: Math.min(from[0], to[0]) - half,
          x1: Math.max(from[0], to[0]) + half,
          y0: Math.min(from[1], to[1]) - half,
          y1: Math.max(from[1], to[1]) + half,
        };
      });
    });
  const LONG: Record<string, Value> = {
    'beatmap.title': 'The Long Way Home at Midnight',
    'beatmap.version': 'Hollow Lighthouse Extra',
    'beatmap.stars': 9.84,
    'beatmap.stars.text': '9.84',
  };

  it.each([
    ['of the usual size', LONG],
    ['that are cut short', FULLEST],
  ])('are 8 px from the letters and the star of a song with names %s', (_, values) => {
    const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === 'builtin:visor-vertical')!;
    const clip = savedElementClips(preset.parts.tracks).find((found) => found.type === 'mapInfo')!;
    const manifest = manifestOf(clip.styleId);
    const measurer = fontMeasurer(BUILTIN_THEMES.visor.fonts);
    const frame = frameIn(
      manifest,
      { name: 'brackets', values, params: clip.options as Params, measurer },
      BUILTIN_THEMES.visor,
    );
    const rect = clip.transform.rect ?? { ...manifest.place!, ...manifest.box };
    const scale = rect.width / manifest.box.width;
    const inFrame = (box: Box): Box => ({
      x0: rect.x + box.x0 * scale,
      x1: rect.x + box.x1 * scale,
      y0: rect.y + box.y0 * scale,
      y1: rect.y + box.y1 * scale,
    });
    const letters = inkIn('visor', 'mapInfo', values).filter(
      (ink) => ink.letters || ink.id?.startsWith('star'),
    );
    const found = arms(frame).map(inFrame);
    expect(letters.length).toBeGreaterThan(2);
    expect(found.length).toBeGreaterThan(8);
    expect(letters.filter((ink) => found.some((arm) => apart(ink, arm) < 8))).toEqual([]);
  });
});

describe.each(['arc', 'visor'] as const)(
  'the accuracy and the place of %s side by side',
  (look) => {
    it.each(ACCURACIES)('have 12 px between them at %s%% %s', (...shown) => {
      const values = accuracyOf(...shown);
      const [accuracy, board] = [
        inkIn(look, 'accuracy', values),
        inkIn(look, 'leaderboard', values),
      ];
      const span = (ink: typeof accuracy) => ({
        from: Math.min(...ink.map(({ x0 }) => x0)),
        to: Math.max(...ink.map(({ x1 }) => x1)),
      });
      const [left, right] = [span(accuracy), span(board)].sort((a, b) => a.from - b.from);
      expect(right!.from - left!.to).toBeGreaterThanOrEqual(12);
    });
  },
);

describe('the accuracy of riso on its sheet', () => {
  it.each(ACCURACIES)('has room round its letters at %s%% %s', (...shown) => {
    const ink = inkIn('riso', 'accuracy', accuracyOf(...shown));
    const sheet = ink.find(({ id }) => id === 'plate-paper')!;
    const letters = ink.filter((found) => found.letters);
    expect(Math.min(...letters.map(({ x0 }) => x0)) - sheet.x0).toBeGreaterThanOrEqual(16);
    expect(sheet.x1 - Math.max(...letters.map(({ x1 }) => x1))).toBeGreaterThanOrEqual(16);
  });

  it('writes the number as large at 100% as below it', () => {
    const [usual, full] = [ACCURACIES[0], ACCURACIES[1]].map(([text, grade]) => {
      const ink = inkIn('riso', 'accuracy', accuracyOf(text, grade));
      const value = ink.find(({ id }) => id === 'value')!;
      return value.y1 - value.y0;
    });
    expect(full).toBeCloseTo(usual!, 3);
  });
});

describe.each(LOOKS)('the numbers of %s that grow during a play', (look) => {
  it.each([
    ['combo', 'value', 4],
    ['pp', 'value', 4],
    ['judgements', 'ok-value', 3],
  ] as const)('keep one size in the %s, the %s, up to %i digits', (type, id, digits) => {
    // A combo is as large as the highest so far or under it, and each has a size of its own.
    for (const highest of [(combo: number) => combo, () => 99_999]) {
      const found = Array.from({ length: digits }, (_, at) => {
        const value = Number('8'.repeat(at + 1));
        const values = { combo: value, 'combo.max': highest(value), pp: value, 'count.ok': value };
        return new Map(sizesOf(frameOf(look, type, { values }))).get(id)!;
      });
      expect(Math.max(...found) / Math.min(...found)).toBeLessThanOrEqual(1.06);
    }
  });
});

const TOP = ['mapInfo', 'playerInfo', 'health'];
const MIDDLE = ['hitError', 'combo', 'pp', 'accuracy', 'leaderboard'];
/** The ids of what a card of a beatmap stands on. */
const CARD_GROUNDS = /^(plate-fill|plate-shadow|sheet-paper|screen|ground)$/;

describe.each(LOOKS)('the elements of the vertical layout preset of %s', (look) => {
  const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === `builtin:${look}-vertical`)!;
  const drawnIn = (types: readonly string[]) =>
    savedElementClips(preset.parts.tracks)
      .filter(({ type }) => types.includes(type))
      .flatMap(({ type, styleId, options, transform }) => {
        const manifest = manifestOf(styleId);
        const rect = transform.rect ?? { ...manifest.place!, ...manifest.box };
        const scale = rect.width / manifest.box.width;
        return [
          fontMeasurer(BUILTIN_THEMES[themeIdOfLook(look)].fonts),
          PESSIMISTIC_MEASURER,
        ].flatMap((measurer) =>
          shapeBounds(
            frameIn(
              manifest,
              { name: 'fullest', values: FULLEST, params: options as Params, measurer },
              BUILTIN_THEMES[themeIdOfLook(look)],
            ),
          ).map(({ id, x0, y0, x1, y1 }) => ({
            id: `${type} ${id}`,
            x0: rect.x + x0 * scale,
            x1: rect.x + x1 * scale,
            y0: rect.y + y0 * scale,
            y1: rect.y + y1 * scale,
          })),
        );
      });

  it('are over the playfield where a phone does not cut them off, but for blocks of colour', () => {
    const shapes = drawnIn(TOP);
    expect(shapes.length).toBeGreaterThan(20);
    const outside = shapes.filter(({ x0, x1, y0 }) => x0 < 71 || x1 > 1009 || y0 < 229);
    if (look === 'block') expect(outside.every(({ x0, x1 }) => x0 >= -11 && x1 <= 1091)).toBe(true);
    else expect(outside).toEqual([]);
  });

  it('are under it left of the buttons, whatever the play has', () => {
    const shapes = drawnIn(MIDDLE);
    expect(shapes.length).toBeGreaterThan(20);
    expect(shapes.filter(({ x0, x1, y1 }) => x0 < 199 || x1 > 881 || y1 > 1591)).toEqual([]);
  });

  it('are hidden there by the card of the beatmap', () => {
    const card = manifestOf(`builtin:beatmapCard.${look}-vertical`);
    const theme = BUILTIN_THEMES[themeIdOfLook(look)];
    const grounds = shapeBounds(
      cardFrame(card, ONLINE, {}, card.scene!.natural / 2, theme, fontMeasurer(theme.fonts)),
    ).filter(({ id }) => CARD_GROUNDS.test(id ?? ''));
    const left = Math.min(...grounds.map(({ x0 }) => x0));
    const right = Math.max(...grounds.map(({ x1 }) => x1));
    const top = Math.min(...grounds.map(({ y0 }) => y0));
    const bottom = Math.max(...grounds.map(({ y1 }) => y1));
    const seen = drawnIn(MIDDLE).filter(
      ({ x0, x1, y0, y1 }) => x0 < left || x1 > right || y0 < top || y1 > bottom,
    );
    expect(seen).toEqual([]);
  });

  it('are two columns at the sides', () => {
    for (const [type, from, to] of [
      ['judgements', 72, 176],
      ['keys', 904, 1008],
    ] as const) {
      const shapes = drawnIn([type]);
      expect(shapes.length).toBeGreaterThan(4);
      expect(
        shapes.filter(
          ({ x0, x1, y0, y1 }) => x0 < from - 1 || x1 > to + 1 || y0 < 1214 || y1 > 1591,
        ),
      ).toEqual([]);
    }
  });
});

describe.each(LOOKS)('the counts at the side of %s', (look) => {
  it('are the 100s, the 50s, the misses and the slider breaks of the play, one under the other', () => {
    const values = {
      'count.ok': 1234,
      'count.meh': 56,
      'count.miss': 7,
      'count.sliderBreak': 0,
    };
    const frame = frameOf(look, 'judgements', { values });
    const texts = textsOf(frame);
    const cells = ['ok', 'meh', 'miss', 'break'];
    expect(cells.map((id) => texts.get(`${id}-label`)!.toLowerCase())).toEqual([
      '100',
      '50',
      'miss',
      'sb',
    ]);
    expect(cells.map((id) => texts.get(`${id}-value`))).toEqual(['1234', '56', '7', '0']);
    const tops = cells.map((id) => placed(frame).find(({ node }) => node.id === `${id}-value`)!.y);
    expect(tops).toEqual(tops.toSorted((a, b) => a - b));
  });
});

const KEYS = [
  { key: 1, label: 'K1' },
  { key: 2, label: 'K2' },
  { key: 3, label: 'M1' },
  { key: 4, label: 'M2' },
];
const press = (lane: number, ago: number, held: number) => ({
  lane,
  start: TIME - ago,
  end: TIME - ago + held,
  beatmapStart: TIME - ago,
  beatmapEnd: TIME - ago + held,
});
/** The second key is down. */
const keysOf = (count: number): Record<string, Value> => ({
  rate: 1,
  'keys.used': KEYS.slice(0, count).map((key, index) => ({ ...key, pressed: index === 1 })),
  'keys.usedPresses': [press(count, 500, 200), press(1, 300, 100), press(2, 100, 100)],
});

describe.each(LOOKS)('the keys at the side of %s', (look) => {
  it.each([1, 2, 3, 4])('have a lane for each of the %i keys the play uses', (count) => {
    const frame = frameOf(look, 'keys', { values: keysOf(count) });
    const names = placed(frame).filter(({ node }) => node.type === 'text');
    const said = names.map(({ node }) => (node as { text: string }).text).join('');
    expect(said).toBe(
      KEYS.slice(0, count)
        .map(({ label }) => label)
        .join(''),
    );
  });

  it.each([1, 1.5])('let each press rise from its key as long ago as it was, at %f×', (rate) => {
    const speed = 400;
    /** How far a press gets in `ms` of the beatmap. */
    const risen = (ms: number) => ((ms / rate) * speed) / 1000;
    const frame = frameOf(look, 'keys', { values: { ...keysOf(3), rate }, params: { speed } });
    const presses = placed(frame)
      .filter(({ node }) => node.id === 'press')
      .map(({ node, y }) => ({ y, x: (node as { x: number }).x }));
    expect(presses).toHaveLength(3);
    const [first, second, held] = presses;
    // The top of a bar is where the press began, 200 ms after the one before.
    expect(held!.y - second!.y).toBeCloseTo(risen(200), 3);
    expect(second!.y - first!.y).toBeCloseTo(risen(200), 3);
    const lengths = shapeBounds(frame)
      .filter(({ id }) => id === 'press-bar')
      .map(({ y0, y1 }) => y1 - y0);
    expect(lengths).toHaveLength(3);
    for (const [at, ms] of [200, 100, 100].entries()) expect(lengths[at]).toBeCloseTo(risen(ms), 3);
    expect(new Set(presses.map(({ x }) => x)).size).toBe(3);
    expect(first!.x).toBeGreaterThan(held!.x);
    expect(held!.x).toBeGreaterThan(second!.x);
  });

  it('have nothing bright, as a phone draws white buttons over them', () => {
    const white: Rgb = [255, 255, 255];
    const seen = [2, 4].flatMap((count) =>
      paintedOf(frameOf(look, 'keys', { values: keysOf(count) })).filter(
        ({ node }) => node.type === 'rect' || node.type === 'polygon' || node.type === 'ellipse',
      ),
    );
    expect(seen.length).toBeGreaterThan(8);
    for (const { node, opacity } of seen) {
      if (node.type !== 'rect' && node.type !== 'polygon' && node.type !== 'ellipse') continue;
      const paint = node.fill ?? node.stroke?.colour;
      if (paint === undefined || paint === null) continue;
      const drawn = over([0, 0, 0], paint, opacity);
      expect(contrast(white, drawn), `${node.id}`).toBeGreaterThanOrEqual(3);
    }
  });
});

/** The size every text of a frame is drawn at, with its id. */
const sizesOf = (nodes: readonly FrameNode[], outer = IDENTITY): [string | null, number][] =>
  nodes.flatMap((node): [string | null, number][] => {
    const map = compose(outer, own(node));
    if (node.type === 'group') return sizesOf(node.children, map);
    if (node.type !== 'text' || node.text === '') return [];
    const scale = Math.sqrt(Math.abs(map.a * map.d - map.b * map.c));
    return [[node.id, node.size * node.shrink * scale]];
  });

describe.each(LOOKS)('the texts at the sides of %s', (look) => {
  const sizes = (nodes: readonly FrameNode[]) => sizesOf(nodes).map(([, size]) => size);

  it('are read on a phone: no count under 28 px, four digits included', () => {
    const found = sizes(frameOf(look, 'judgements', { values: FULLEST }));
    expect(found).toHaveLength(8);
    expect(Math.min(...found)).toBeGreaterThanOrEqual(28);
  });

  it.each([
    [2, 26],
    [3, 23.5],
    [4, 23.5],
  ])('no name of %i keys under %i px', (count, least) => {
    const found = sizes(frameOf(look, 'keys', { values: keysOf(count) }));
    expect(Math.min(...found)).toBeGreaterThanOrEqual(least);
  });
});

describe.each(LOOKS)('two elements at the sides of %s', (look) => {
  it.each([
    ['judgements', { op: 'setThemeItem', item: 'text', value: '#12ab34' }],
    ['keys', { op: 'setLook', option: { key: 'speed', value: 900 } }],
    ['hitError', { op: 'setLook', option: { key: 'ur', value: false } }],
  ] as const)('are each their own: editing one of the %s leaves the other', (type, edit) => {
    const styleId = `builtin:${type}.${look}-vertical`;
    const theme = BUILTIN_THEMES[themeIdOfLook(look)];
    const both = timeline({
      video: ['a', 'b'].map((id) =>
        videoTrack(`track-${id}`, [element(id, type, 0, 1000, { styleId, theme })]),
      ),
    });
    const drawn = (clip: ElementClip) =>
      outline(
        frameIn(
          manifestOf(styleId),
          { name: 'two', values: keysOf(2), params: clip.options as Params },
          clip.theme,
        ),
      );
    const before = clipOf(both, 'b') as ElementClip;
    const after = ok(both, { ...edit, clips: ['a'] }).timeline;
    expect(clipOf(after, 'b')).toEqual(before);
    expect(drawn(clipOf(after, 'b') as ElementClip)).toBe(drawn(before));
    expect(drawn(clipOf(after, 'a') as ElementClip)).not.toBe(drawn(before));
  });
});
