/**
 * Two plays laid out in one picture: each on its side, nothing over anything else, and in a
 * vertical video all within y 131 to 1738, with the longest values a play can have.
 */
import { describe, expect, it } from 'vitest';
import { arrangedJob } from '../../../test-support/arranged-plays.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { sampleTwoPlayJob } from '../../../test-support/two-play-job.ts';
import { TWO_PLAY_LOOKS } from '../../../test-support/two-play-looks.ts';
import { playOf } from '../src/edit/plays.ts';
import { arrangeTwoPlays } from '../src/edit/two-plays-arrangement.ts';
import type { TwoPlaysArrangement } from '../src/edit/two-plays-arrangement.ts';
import { shapeBounds } from '../src/style-folders/shape-bounds.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { REFERENCE_FRAMES } from '../src/styles/reference-frame.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { paramValues } from '../src/style-packs/run/param-values.ts';
import { frameIn } from './set-pack-states.ts';

const SHAPES = ['horizontal', 'vertical'] as const;
type Shape = (typeof SHAPES)[number];
type Arranged = TwoPlaysArrangement['elements'][number];

const themeOf = (look: LookId) => BUILTIN_THEMES[themeIdOfLook(look)];
const measurers = new Map<LookId, ReturnType<typeof fontMeasurer>>();

function measurerOf(look: LookId) {
  const measurer = measurers.get(look) ?? fontMeasurer(themeOf(look).fonts);
  measurers.set(look, measurer);
  return measurer;
}

/** The plates and lines of a look that go across the whole of a vertical picture. */
const ACROSS: Partial<Record<LookId, RegExp>> = {
  block: / (?:band|(?:left|right)-fill|rule-(?:top|bottom)(?:-edge)?)$/u,
  hairline: /^comparison {2}line(?:-edge)?$/u,
  arcade: /^comparison {2}line(?:-edge|-shadow)?$/u,
  facet: /^comparison {2}line-(?:before|after)(?:-core)?$/u,
  visor: /^comparison {2}line-(?:before|after)(?:-tick-\d+)?(?:-edge)?$/u,
  riso: /^comparison {2}(?:strip|line-(?:above|below)|(?:left|right)-run|core-(?:under|over))$/u,
};
/** The scale of Visor, which stands between what a platform cuts off and the playfields. */
const SCALE = /^comparison {2}scale-/u;
const LOOKS = [...new Set(TWO_PLAY_LOOKS.map(({ look }) => look))];

interface Box {
  readonly what: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const HARD = ['HD', 'HR', 'DT', 'FL'].map((acronym) => ({ acronym }));
const SONG = {
  'beatmap.title': 'A Very Long Song Title That Goes On And On (Extended Mix)',
  'beatmap.difficulty': 'An Unreasonably Long Difficulty Name',
  'beatmap.stars': 10.42,
  'beatmap.stars.text': '10.42',
};
const PLAIN: Readonly<Record<string, Value>> = {
  'player.name': 'Made Up',
  'left.pp': 346,
  'right.pp': 336,
};

const STATES: Readonly<Record<string, Readonly<Record<string, Value>>>> = {
  plain: PLAIN,
  'long name, four mods, a combo of five digits': {
    ...SONG,
    'player.name': 'WWMadeUpNamesWW',
    'play.modList': HARD,
    combo: 12_345,
    'count.miss': 1234,
    'accuracy.text': '100.00',
    grade: 'SS',
    'left.pp': 1500,
    'right.pp': 9,
  },
  'four mods and a speed of its own': {
    ...PLAIN,
    'player.name': 'FifteenLettersX',
    'play.modList': HARD,
    rate: 1.65,
    'rate.normal': 1.5,
  },
  'far behind': { ...PLAIN, 'left.pp': 9, 'right.pp': 21_500 },
  tie: { ...PLAIN, 'left.pp': 812, 'right.pp': 812 },
  'nothing yet': { ...PLAIN, combo: 0, grade: null, 'left.pp': 0, 'right.pp': 0 },
};

function boxesOf(element: Arranged, values: Readonly<Record<string, Value>>, look: LookId) {
  const measurer = measurerOf(look);
  const { manifest } = BUILTIN_PACKS.find((pack) => pack.manifest.id === element.styleId)!;
  // As the program reads the element's options: a colour is given by a role's name.
  const params = Object.fromEntries(paramValues(manifest, element.options, themeOf(look)));
  const state = { name: 'arranged', values, params, measurer };
  const frame = frameIn(manifest, state, themeOf(look));
  const { texts, violations } = checkTextBoxes(frame, manifest.box, measurer);
  const scale = element.rect.width / manifest.box.width;
  const at = (what: string, box: Omit<Box, 'what'>): Box => ({
    what: `${element.type} ${element.play ?? ''} ${what}`,
    x0: element.rect.x + box.x0 * scale,
    y0: element.rect.y + box.y0 * scale,
    x1: element.rect.x + box.x1 * scale,
    y1: element.rect.y + box.y1 * scale,
  });
  return {
    violations,
    sizes: texts.map(({ size, shrink }) => size * shrink * scale),
    texts: texts.map((text) => {
      const inset = (text.y1 - text.y0) * 0.15;
      return at(text.text, {
        ...text,
        ...(text.glyphs ?? { y0: text.y0 + inset, y1: text.y1 - inset }),
      });
    }),
    shapes: shapeBounds(frame).map((shape) => at(String(shape.id), shape)),
  };
}

const over = (a: Box, b: Box): boolean =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1 &&
  Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1;

const CASES = LOOKS.flatMap((look) =>
  SHAPES.flatMap((shape) => Object.keys(STATES).map((state) => [look, shape, state] as const)),
);
const VERTICAL_CASES = CASES.flatMap(([look, shape, state]) =>
  shape === 'vertical' ? [[look, state] as const] : [],
);

describe('the arrangement of two plays', () => {
  it.each(SHAPES)('keeps each playfield on its side of a %s picture', (shape) => {
    const frame = REFERENCE_FRAMES[shape];
    const [one, two] = arrangeTwoPlays(shape).playfields;
    expect([one!.play, two!.play]).toEqual([1, 2]);
    const left = ({ rect, crop }: typeof one & object) => ({
      x0: Math.max(rect.x, crop[0] * frame.width),
      y0: Math.max(rect.y, crop[1] * frame.height),
      x1: Math.min(rect.x + rect.width, (1 - crop[2]) * frame.width),
      y1: Math.min(rect.y + rect.height, (1 - crop[3]) * frame.height),
    });
    for (const field of [one!, two!]) {
      expect(field.rect.width / field.rect.height).toBeCloseTo(4 / 3, 9);
      // The crop leaves the whole playfield, and what flies out of it ends where the other begins.
      expect(left(field)).toEqual({
        x0: field.rect.x,
        y0: field.rect.y,
        x1: field.rect.x + field.rect.width,
        y1: field.rect.y + field.rect.height,
      });
    }
    const along = shape === 'vertical' ? 3 : 2;
    expect(one!.crop[along]! + two!.crop[along - 2]!).toBeCloseTo(1, 12);
    expect([...one!.crop, ...two!.crop].filter((side) => side > 0)).toHaveLength(2);
  });

  it('stands in a vertical picture as large as it was chosen, in even steps', () => {
    const { playfields, elements } = arrangeTwoPlays('vertical');
    for (const { rect } of playfields) {
      expect([rect.width, rect.height]).toEqual([(607 * 4) / 3, 607]);
      expect(rect.x + rect.width / 2).toBeCloseTo(540, 9);
    }
    expect(playfields.map(({ rect }) => rect.y)).toEqual([291.7, 1030.7]);
    expect((1 - playfields[0]!.crop[3]) * 1920).toBeCloseTo(964.7, 9);
    const tops = elements.map(({ type, rect }) => [type, Math.round(rect.y * 1000) / 1000]);
    expect(tops).toEqual([
      ['comparison', 889.7],
      ['mapInfo', 131],
      ['playerInfo', 197],
      ['playerInfo', 1681.7],
      ['accuracy', 249],
      ['accuracy', 1640.7],
    ]);
  });

  it.each(SHAPES)('turns the sides of a %s picture with the plays', (shape) => {
    const [usual, turned] = [arrangeTwoPlays(shape, 1), arrangeTwoPlays(shape, 2)];
    const swap = (play: number | null) => (play === null ? null : 3 - play);
    expect(turned.playfields).toEqual(
      usual.playfields.map((field) => ({ ...field, play: swap(field.play) })),
    );
    const sideOf = ({ elements }: TwoPlaysArrangement, type: string) =>
      elements.filter((element) => element.type === type).map(({ play }) => play);
    for (const type of ['playerInfo', 'accuracy']) {
      expect(sideOf(usual, type)).toEqual([1, 2]);
      expect(sideOf(turned, type)).toEqual([2, 1]);
    }
    const versus = ({ elements }: TwoPlaysArrangement) =>
      elements.find(({ type }) => type === 'comparison')!;
    expect(versus(usual).options).toMatchObject({ 'left-play': 'first' });
    expect(versus(turned).options).toMatchObject({ 'left-play': 'second' });
    expect(versus(turned).rect).toEqual(versus(usual).rect);
  });

  it.each(SHAPES)('has styles of a %s video with every option they have', (shape) => {
    for (const { styleId, options, rect } of LOOKS.flatMap(
      (look) => arrangeTwoPlays(shape, 1, look).elements,
    )) {
      const style = BUILTIN_STYLES.get(styleId)!;
      expect(style.orientation ?? 'horizontal').toBe(shape);
      expect(Object.keys(options)).toEqual(Object.keys(defaultOptions(style.options)));
      const { box } = BUILTIN_PACKS.find(({ manifest }) => manifest.id === styleId)!.manifest;
      expect([rect.width, rect.height]).toEqual([box.width, box.height]);
    }
  });

  it.each(LOOKS)('mirrors the right play of %s in a horizontal picture', (look) => {
    const { elements } = arrangeTwoPlays('horizontal', 1, look);
    for (const type of ['playerInfo', 'accuracy'] as const) {
      const [left, right] = elements
        .filter((element) => element.type === type)
        .map((element) => {
          const { texts, shapes } = boxesOf(element, PLAIN, look);
          return [...texts, ...shapes];
        });
      expect(left!.length).toBeGreaterThan(2);
      const margin = Math.min(...left!.map(({ x0 }) => x0));
      expect(margin).toBeGreaterThanOrEqual(24);
      expect(Math.max(...right!.map(({ x1 }) => x1))).toBeCloseTo(1920 - margin, 0);
      const widest = (boxes: readonly Box[]) =>
        Math.max(...boxes.map(({ x1 }) => x1)) - Math.min(...boxes.map(({ x0 }) => x0));
      expect(widest(right!)).toBeCloseTo(widest(left!), 6);
    }
  });

  it.each(CASES)('%s %s: nothing is cut or over anything else, %s', (look, shape, state) => {
    const drawn = arrangeTwoPlays(shape, 1, look).elements.map((element) =>
      boxesOf(element, STATES[state]!, look),
    );
    expect(drawn.flatMap(({ violations }) => violations)).toEqual([]);
    const pairs = drawn.flatMap((one, index) =>
      drawn
        .slice(index + 1)
        .flatMap((other) =>
          [...one.texts, ...one.shapes].flatMap((a) =>
            [...other.texts, ...other.shapes]
              .filter((b) => over(a, b))
              .map((b) => `${a.what} / ${b.what}`),
          ),
        ),
    );
    expect(pairs).toEqual([]);
  });

  it.each(VERTICAL_CASES)(
    '%s vertical: within y 131 to 1738, the sides kept free, and large enough, %s',
    (look, state) => {
      const drawn = arrangeTwoPlays('vertical', 1, look).elements.map((element) =>
        boxesOf(element, STATES[state]!, look),
      );
      for (const { sizes, texts, shapes } of drawn) {
        for (const [i, size] of sizes.entries())
          expect(size, texts[i]!.what).toBeGreaterThanOrEqual(27.99);
        for (const { what, x0, y0, x1, y1 } of [...texts, ...shapes]) {
          const edge = /-(?:bar|bed)/u.test(what) ? 2 : 0.5;
          const [from, to] = SCALE.test(what) ? [60, 135] : y1 <= 790 ? [72, 1008] : [200, 880];
          if (ACROSS[look]?.test(what) !== true) {
            expect(x0, what).toBeGreaterThanOrEqual(from - edge);
            expect(x1, what).toBeLessThanOrEqual(to + edge);
          }
          expect(y0, what).toBeGreaterThanOrEqual(131);
          expect(y1, what).toBeLessThanOrEqual(1738);
        }
      }
    },
  );

  it('makes a job that can be exported', () => {
    for (const shape of SHAPES as readonly Shape[]) {
      const sample = sampleTwoPlayJob();
      if (shape === 'vertical') {
        sample.timeline.shape = 'vertical';
        sample.video = { ...sample.video, width: 1080, height: 1920 };
      }
      const job = arrangedJob(sample, arrangeTwoPlays(shape), themeOf('arc'));
      const elements = job.timeline.video.flatMap(({ clips }) =>
        clips.filter((clip) => clip.kind === 'element'),
      );
      expect(elements.map((clip) => [clip.styleId, playOf(clip)])).toEqual(
        arrangeTwoPlays(shape).elements.map(({ styleId, play }) => [styleId, play ?? 1]),
      );
    }
  });
});
