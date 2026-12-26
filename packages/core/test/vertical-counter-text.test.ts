/** The words of the vertical combo and pp: a second number only when it says something new. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { PackEvent } from '../src/style-packs/run/play-data.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { StyleNode, StylePackManifest } from '../src/style-packs/types.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { TIME } from '../src/style-folders/hud-states.ts';
import { withBuiltinTheme } from '../src/index.ts';
import { byId, placed } from './card-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { frameIn } from './set-pack-states.ts';
import { VERTICAL_LOOKS as LOOKS, written } from './vertical-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

type Counter = 'combo' | 'pp';
type Values = Record<string, Value>;
type Params = Record<string, boolean>;

const manifestOf = (id: string): StylePackManifest =>
  BUILTIN_PACKS.find(({ manifest }) => manifest.id === id)!.manifest;
const counterOf = (look: LookId, type: Counter): StylePackManifest =>
  manifestOf(`builtin:${type}.${look}-vertical`);

const combo = (now: number, max: number): Values => ({ combo: now, 'combo.max': max });
const pp = (now: number, fc: number | null): Values => ({ pp: now, 'pp.fcNow': fc });
const UNBROKEN = combo(1173, 1173);
const BROKEN = combo(212, 1173);

/** The mark after a combo and the unit of a pp, as the look writes them. */
const marksOf = (look: LookId) => ({
  combo: look === 'block' ? 'X' : look === 'hairline' ? '×' : 'x',
  pp: look === 'block' ? ' PP' : 'pp',
});

/**
 * The look's own fonts. Tabular digits are measured as zeros by `PackTextMeasurer` and drawn as
 * they are: the wider of the two has to have room.
 */
function measurerOf(look: LookId): TextMeasurer {
  const fonts = fontMeasurer(BUILTIN_THEMES[themeIdOfLook(look)].fonts);
  return {
    measure: (run) => {
      const drawn = fonts.measure(run);
      if (!run.tabular) return drawn;
      const zeros = fonts.measure({ ...run, text: run.text.replace(/[0-9]/g, '0') });
      return zeros.width > drawn.width ? zeros : drawn;
    },
  };
}

function frameOf(
  look: LookId,
  type: Counter,
  values: Values,
  params: Params = {},
  manifest = counterOf(look, type),
): FrameNode[] {
  const measurer = measurerOf(look);
  return frameIn(
    manifest,
    { name: 'counter', values, params, measurer },
    BUILTIN_THEMES[themeIdOfLook(look)],
  );
}

const textOf = (frame: readonly FrameNode[], id: string): TextFrame | undefined =>
  byId(frame, id)?.node as TextFrame | undefined;
const second = (frame: readonly FrameNode[]): (string | undefined)[] => [
  textOf(frame, 'second-label')?.text,
  textOf(frame, 'second-value')?.text,
];

describe.each(LOOKS)('the vertical combo and pp of %s', (look) => {
  const marks = marksOf(look);

  it('writes the highest combo only while the combo is under it', () => {
    const at = (values: Values, params?: Params) => second(frameOf(look, 'combo', values, params));
    const best = [undefined, `/ 1,173${marks.combo}`];
    const none = [undefined, undefined];
    expect(at(UNBROKEN)).toEqual(none);
    expect(at(combo(0, 1173))).toEqual(best);
    expect(at(BROKEN)).toEqual(best);
    expect(at(combo(1174, 1174))).toEqual(none);
    expect(at(combo(0, 0))).toEqual(none);
    expect(at(BROKEN, { max: false })).toEqual(none);
    expect(at(BROKEN, { max: false, labels: true })).toEqual(none);
  });

  it('writes the pp of a full combo after a slash, and none without one', () => {
    const at = (values: Values, params?: Params) => second(frameOf(look, 'pp', values, params));
    const none = [undefined, undefined];
    expect(at(pp(1434, 2105))).toEqual([undefined, `/ 2,105${marks.pp}`]);
    expect(at(pp(1434, null))).toEqual(none);
    expect(at(pp(1434, 2105), { fc: false })).toEqual(none);
    expect(at(pp(1434, null), { labels: true })).toEqual(none);
  });

  it('names the second number in place of the slash with Labels on', () => {
    for (const [type, values, label, value] of [
      ['combo', BROKEN, 'best', `1,173${marks.combo}`],
      ['pp', pp(1434, 2105), 'if fc', `2,105${marks.pp}`],
    ] as const) {
      const [name, number] = second(frameOf(look, type, values, { labels: true }));
      expect(name?.toLowerCase()).toBe(label);
      expect(number).toBe(value);
    }
    expect(second(frameOf(look, 'combo', UNBROKEN, { labels: true }))).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('has Labels on each of the two styles, off to begin with', () => {
    for (const type of ['combo', 'pp'] as const) {
      const params = counterOf(look, type).params!;
      const keys = params.map(({ key }) => key);
      expect(keys.indexOf('labels')).toBe(keys.indexOf(type === 'combo' ? 'max' : 'fc') + 1);
      expect(params.find(({ key }) => key === 'labels')).toMatchObject({
        kind: 'boolean',
        label: 'Labels',
        default: false,
        enabledIf: type === 'combo' ? 'var(--max)' : 'var(--fc)',
      });
    }
  });

  it('draws the number larger and lower when it stands alone, the second line under it', () => {
    for (const [type, alone, both] of [
      ['combo', UNBROKEN, BROKEN],
      ['pp', pp(1434, null), pp(1434, 2105)],
    ] as const) {
      const one = frameOf(look, type, alone);
      const two = frameOf(look, type, both);
      expect(textOf(one, 'value')!.size, type).toBeGreaterThanOrEqual(textOf(two, 'value')!.size);
      expect(byId(one, 'value')!.y, type).toBeGreaterThan(byId(two, 'value')!.y);
      expect(byId(two, 'second-value')!.y, type).toBeGreaterThan(byId(two, 'value')!.y);
    }
    const size = (values: Values) => textOf(frameOf(look, 'combo', values), 'value')!.size;
    // The digits of Arcade's combo already fill its slab.
    expect(size(UNBROKEN) > size(BROKEN)).toBe(look !== 'arcade');
  });

  it('is the same frame when the video goes back to it', () => {
    const plays = [UNBROKEN, combo(0, 1173), BROKEN, combo(1174, 1174), combo(0, 1174)];
    const draw = (values: Values) => JSON.stringify(frameOf(look, 'combo', values));
    const forth = plays.map(draw);
    expect(plays.toReversed().map(draw).toReversed()).toEqual(forth);
    expect(new Set(forth).size).toBe(plays.length);
  });

  it('keeps Labels to the clip it is set on', () => {
    const styleId = `builtin:combo.${look}-vertical`;
    const clip = (id: string, at: number) =>
      element(id, 'combo', at, 3000, { styleId, theme: withBuiltinTheme(themeIdOfLook(look)) });
    const base = timeline({ video: [videoTrack('clips', [clip('a', 0), clip('b', 4000)])] });
    const next = ok(base, {
      op: 'setLook',
      clips: ['a'],
      option: { key: 'labels', value: true },
    }).timeline;
    const drawn = (id: string) =>
      second(frameOf(look, 'combo', BROKEN, (clipOf(next, id) as ElementClip).options as Params));
    expect(drawn('a')[0]?.toLowerCase()).toBe('best');
    expect(drawn('b')).toEqual([undefined, `/ 1,173${marks.combo}`]);
    expect(clipOf(next, 'b')).toEqual(clipOf(base, 'b'));
  });
});

const ALONE = 1.2;

/** The number of four digits that is drawn widest in the look's counter of `type`. */
function widest(look: LookId, type: Counter): number {
  const values = type === 'combo' ? combo(8888, 8888) : pp(8888, null);
  const drawn = textOf(frameOf(look, type, values), 'value')!;
  const measurer = measurerOf(look);
  const widthOf = (n: number): number =>
    measurer.measure({ ...drawn, text: n.toLocaleString('en-US'), shadowDistance: 0 }).width;
  let found = 1000;
  for (let n = 1001; n <= 9999; n++) if (widthOf(n) > widthOf(found)) found = n;
  return found;
}

function sized(node: StyleNode, size: number): StyleNode {
  if (node.id === 'value') return { ...node, size };
  const { children } = node;
  if (!Array.isArray(children)) return node;
  return { ...node, children: (children as StyleNode[]).map((child) => sized(child, size)) };
}

describe.each(LOOKS)('the sizes of the vertical counters of %s in its own fonts', (look) => {
  const measurer = measurerOf(look);

  describe.each(['combo', 'pp'] as const)('the %s', (type) => {
    const alone = (n: number): Values => (type === 'combo' ? combo(n, n) : pp(n, null));
    const both = (n: number): Values => (type === 'combo' ? combo(n, n + 1) : pp(n, n));

    const usualWidest = widest(look, type);
    // The gem of Facet's pp leaves its figures less room, which the test below measures.
    const plate: Params = look === 'facet' && type === 'pp' ? { gemFacets: false } : {};

    it('draws the widest usual number full size, with a second number and without', () => {
      for (const values of [alone(usualWidest), both(usualWidest)]) {
        const frame = frameOf(look, type, values, plate);
        const [, drawn] = written(frame).find(([id]) => id === 'value')!;
        expect(drawn.size, drawn.text).toBeCloseTo(textOf(frame, 'value')!.size, 6);
      }
    });

    it('draws a number that is alone 1.2 times as large, or as large as they fit', () => {
      const usual = textOf(frameOf(look, type, both(5000), plate), 'value')!.size;
      const drawn = textOf(frameOf(look, type, alone(5000), plate), 'value')!.size;
      const most = Math.round(usual * ALONE);
      const off = type === 'combo' ? { max: false } : { fc: false };
      const fits = (size: number): boolean => {
        const manifest = counterOf(look, type);
        const root = (manifest.root as StyleNode[]).map((node) => sized(node, size));
        const params = { ...off, ...plate };
        const frame = frameOf(look, type, alone(usualWidest), params, { ...manifest, root });
        const [, value] = written(frame).find(([id]) => id === 'value')!;
        return value.size >= size - 1e-6;
      };
      expect(drawn).toBeLessThanOrEqual(most);
      expect(drawn).toBeGreaterThanOrEqual(usual);
      expect(fits(drawn)).toBe(true);
      if (drawn < most) expect(fits(drawn + 1)).toBe(false);
    });

    it.each([false, true])('has its small words readable and in the box (labels: %s)', (labels) => {
      const manifest = counterOf(look, type);
      for (const values of [alone(9999), both(1111), both(8888), both(9998)]) {
        const frame = frameOf(look, type, values, { labels });
        for (const [id, { size }] of written(frame))
          expect(size, `${id}`).toBeGreaterThanOrEqual(26);
        expect(checkTextBoxes(frame, manifest.box, measurer).violations).toEqual([]);
      }
      const huge = type === 'combo' ? combo(12, 99_999) : pp(99_999, 99_999);
      const { violations } = checkTextBoxes(
        frameOf(look, type, huge, { labels }),
        manifest.box,
        measurer,
      );
      expect(violations.filter(({ rule }) => rule !== 'squashed')).toEqual([]);
    });
  });
});

describe.each(LOOKS)('the pop of the vertical combo of %s', (look) => {
  const manifest = counterOf(look, 'combo');
  const measurer = measurerOf(look);
  const n = widest(look, 'combo');

  /** Where the number and its mark are drawn, at rest or at the top of the pop of a hit. */
  function drawn(values: Values, popping: boolean) {
    const events: Record<string, PackEvent[]> = popping
      ? { 'combo.increase': [{ time: TIME, data: {} }] }
      : {};
    const state = { name: 'pop', values, measurer, events };
    const frame = frameIn(manifest, state, BUILTIN_THEMES[themeIdOfLook(look)]);
    const texts = checkTextBoxes(frame, manifest.box, measurer).texts.filter(
      ({ id }) => id === 'value' || id === 'unit',
    );
    expect(texts).toHaveLength(2);
    return {
      x0: Math.min(...texts.map(({ x0 }) => x0)),
      x1: Math.max(...texts.map(({ x1 }) => x1)),
      y0: Math.min(...texts.map(({ y0 }) => y0)),
      y1: Math.max(...texts.map(({ y1 }) => y1)),
    };
  }
  const growth = (values: Values): number => {
    const [rest, popped] = [drawn(values, false), drawn(values, true)];
    return (popped.x1 - popped.x0) / (rest.x1 - rest.x0);
  };

  it('reaches no further with four digits alone than beside a second number', () => {
    const alone = drawn(combo(n, n), true);
    const [rest, popped] = [drawn(combo(n, n + 1), false), drawn(combo(n, n + 1), true)];
    expect(alone.x0).toBeGreaterThanOrEqual(Math.min(rest.x0, popped.x0) - 0.01);
    expect(alone.x1).toBeLessThanOrEqual(Math.max(rest.x1, popped.x1) + 0.01);
    expect(alone.y0).toBeGreaterThanOrEqual(0);
    expect(alone.y1).toBeLessThanOrEqual(manifest.box.height);
  });

  it('pops a shorter number as far as ever', () => {
    const full = growth(combo(n, n + 1));
    expect(full).toBeGreaterThan(1.1);
    expect(growth(combo(999, 999))).toBeCloseTo(full, 6);
    expect(growth(combo(8, 8))).toBeCloseTo(full, 6);
  });
});

describe.each(LOOKS)('the words of the vertical layout preset of %s', (look) => {
  it('have no ACCURACY among them', () => {
    const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === `builtin:${look}-vertical`)!;
    const words = savedElementClips(preset.parts.tracks).flatMap(({ styleId, options }) => {
      const pack = BUILTIN_PACKS.find(({ manifest }) => manifest.id === styleId);
      if (pack === undefined) return [];
      // The switches alone: a colour is stored as the name of the theme's, which a state is not.
      const params = Object.fromEntries(
        Object.entries(options ?? {}).filter(([, value]) => typeof value === 'boolean'),
      ) as Params;
      const frame = frameIn(
        pack.manifest,
        { name: 'words', params },
        BUILTIN_THEMES[themeIdOfLook(look)],
      );
      return placed(frame).flatMap(({ node }) => (node.type === 'text' ? [node.text] : []));
    });
    expect(words.length).toBeGreaterThan(20);
    expect(words.filter((text) => /accuracy/iu.test(text))).toEqual([]);
  });
});

describe('the pp of Facet on its gem', () => {
  it('draws the widest usual number a little smaller than on the flat plate', () => {
    const values = pp(widest('facet', 'pp'), null);
    const size = (params: Params): number =>
      written(frameOf('facet', 'pp', values, params)).find(([id]) => id === 'value')![1].size;
    const flat = size({ gemFacets: false });
    expect(size({})).toBeLessThan(flat);
    expect(size({})).toBeGreaterThanOrEqual(flat * 0.85);
  });
});
