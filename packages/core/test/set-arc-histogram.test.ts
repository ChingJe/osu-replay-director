/**
 * What Arc's Histogram draws for the hit error: a bar for each bin of `hitError.bins` coloured by
 * its window, the newest hit's bar lit, the mean line and the counts, which two options leave out;
 * at a steady play, right after a miss and once the play has recovered; and that nothing of it
 * reaches up into the title row.
 */
import { describe, expect, it } from 'vitest';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';
import { VARIANT_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import {
  fullBins,
  emptyBins,
  moundBins,
  sampleBins,
} from '../src/style-folders/hit-bins-sample.ts';
import { HIT_ERROR_BINS } from '../src/hud/hit-bins.ts';
import type { FrameNode, GroupFrame, RectFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { LAYOUT_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { find, state, text } from './set-pack-draw.ts';
import { widest } from './look-spacing.ts';
import { outline } from './set-pack-outline.ts';
import { PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

const HISTOGRAM = VARIANT_MANIFESTS.find(
  (manifest) => manifest.id === 'builtin:hitError.arc-histogram',
)!;

/** The bars' left edge, width and base, and the top of the title row's clear space, px. */
const LEFT = 12;
const WIDTH = 264;
const BASE = 34;
const TALLEST = 11;
/** Nothing but the title row's own texts and arrows may be above this. */
const TITLE_BAND = 20;
/** The title row's text ends by this, px (3 px of the band are left under the glyphs). */
const TITLE_TEXT_END = 17;

const GREAT = colourOfHex(ARC_THEME.colours.judgement.great);
const OK = colourOfHex(ARC_THEME.colours.judgement.ok);
const MEH = colourOfHex(ARC_THEME.colours.judgement.meh);

/** A play whose hit error has `bins`, and `more` over it. */
function play(
  bins: readonly Item[],
  values: Record<string, Value> = {},
  more: Partial<PackState> = {},
): PackState {
  return state('normal', {
    ...more,
    values: { 'hitError.bins': bins as unknown as Value, ...values },
    params: { ...more.params },
  });
}

const draw = (at: PackState): FrameNode[] => frameIn(HISTOGRAM, at, ARC_THEME);

/** The bar groups of a frame, early to late. */
const binsOf = (nodes: FrameNode[]): GroupFrame[] =>
  (find<GroupFrame>(nodes, 'bins')?.children ?? []) as GroupFrame[];
const barOf = (group: GroupFrame): RectFrame | undefined =>
  group.children.find((child) => child.id === 'bar' && child.opacity > 0) as RectFrame | undefined;
const litOf = (group: GroupFrame): RectFrame | undefined =>
  group.children.find((child) => child.id === 'lit') as RectFrame | undefined;

describe('the Arc histogram', () => {
  it('is Arc: Histogram, listed with Arc’s other optional styles for the hit error', () => {
    expect(HISTOGRAM.name).toBe('Arc: Histogram');
    expect(HISTOGRAM.type).toBe('hitError');
    expect(
      (HISTOGRAM.params ?? []).map((param) => [param.key, param.label, param.default]),
    ).toEqual([
      ['meanLine', 'Mean line', true],
      ['counts', 'Counts', true],
    ]);
    expect(ARC_TOKENS.variants?.histogram?.shape.kind).toBe('plain');
  });

  it('draws a bar for each bin that has hits, as high as its height, at least 2 px, coloured by its window', () => {
    const nodes = draw(play(moundBins()));
    const groups = binsOf(nodes);
    expect(groups).toHaveLength(HIT_ERROR_BINS);
    const bins = moundBins();
    groups.forEach((group, index) => {
      const bin = bins[index]!;
      const bar = barOf(group);
      if ((bin.count as number) === 0) {
        expect(bar, `bin ${index}`).toBeUndefined();
        return;
      }
      const height = Math.max(2, (bin.height as number) * TALLEST);
      expect(bar!.height, `bin ${index}`).toBeCloseTo(height, 5);
      expect(bar!.y + bar!.height, `bin ${index}`).toBeCloseTo(BASE, 5);
      expect(group.x + bar!.x, `bin ${index}`).toBeCloseTo(
        LEFT + (index * WIDTH) / HIT_ERROR_BINS + 0.8,
        5,
      );
      const result = bin.result as number;
      expect(bar!.fill, `bin ${index}`).toEqual(result === 300 ? GREAT : result === 100 ? OK : MEH);
    });
    // The fullest bin stands as high as the bars go, and a bin of one hit is not a hair.
    expect(Math.max(...groups.map((group) => barOf(group)?.height ?? 0))).toBeCloseTo(TALLEST, 5);
    const single = play(sampleBins([1, ...new Array<number>(20).fill(0)]));
    expect(barOf(binsOf(draw(single))[0]!)!.height).toBeCloseTo(Math.max(2, (1 / 4) * TALLEST), 5);
  });

  it('lights the top of the newest hit’s bar by its lit, and no other', () => {
    const lit = (amount: number) =>
      binsOf(
        draw(play(sampleBins([0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 6, 2], { bin: 10, amount }))),
      ).flatMap((group, index) => {
        const cap = litOf(group);
        return cap !== undefined && cap.opacity > 0
          ? [[index, cap.opacity, cap.height] as const]
          : [];
      });
    expect(lit(1)).toEqual([[10, 1, 2]]);
    expect(lit(0.5)).toEqual([[10, 0.5, 2]]);
    expect(lit(0)).toEqual([]);
  });

  it('draws the mean line where the mean error is, and the counts under it, and leaves each out when it is off', () => {
    const at = play(moundBins(), {
      'hitError.average': 30,
      'hitWindow.meh': 120,
      'count.ok': 4,
      'count.meh': 2,
      'count.miss': 1,
      'count.sliderBreak': 3,
    });
    const nodes = draw(at);
    const mean = find<RectFrame>(nodes, 'mean')!;
    expect(mean.x + mean.width / 2).toBeCloseTo(LEFT + WIDTH / 2 + (WIDTH / 2) * (30 / 120), 5);
    expect(mean.y).toBe(TITLE_BAND);
    expect(mean.fill).toEqual(colourOfHex(ARC_TOKENS.palette.mean));
    expect(
      ['ok-value', 'meh-value', 'miss-value', 'break-value'].map((id) => text(nodes, id)),
    ).toEqual(['4', '2', '1', '3']);

    const off = draw({ ...at, params: { meanLine: false, counts: false } });
    expect(find(off, 'mean')).toBeUndefined();
    expect(find(off, 'counts')).toBeUndefined();
    expect(find(off, 'ok-value')).toBeUndefined();
    // Neither takes the bars, the windows or the unstable rate with it.
    expect(binsOf(off).length).toBe(HIT_ERROR_BINS);
    expect(find(off, 'band-300')).toBeDefined();
    expect(find(off, 'ur-value')).toBeDefined();
    // With no mean yet there is no line.
    expect(find(draw(play(moundBins(), { 'hitError.average': null })), 'mean')).toBeUndefined();
  });

  it('draws a steady play, right after a late hit and a miss, and once it has recovered, as in its snapshot', async () => {
    const MOUND = [0, 0, 1, 1, 2, 4, 7, 12, 19, 27, 31, 26, 18, 11, 6, 3, 2, 1, 0, 0, 0];
    // Steady: the mound. Then a late outlier (bin 19) and a miss. Then more hits on the mound.
    const steady = play(sampleBins(MOUND, { bin: 12, amount: 0.5 }), {
      'hitError.unstableRate': 90,
      'hitError.average': 6,
      'count.miss': 0,
    });
    const missed = play(
      sampleBins(
        MOUND.map((count, bin) => (bin === 19 ? 1 : count)),
        { bin: 19, amount: 1 },
      ),
      { 'hitError.unstableRate': 97, 'hitError.average': 8, 'count.miss': 1 },
    );
    const recovered = play(
      sampleBins(
        MOUND.map((count, bin) => (bin === 19 ? 1 : count + (bin >= 7 && bin <= 13 ? 9 : 0))),
        { bin: 9, amount: 0.2 },
      ),
      { 'hitError.unstableRate': 84, 'hitError.average': 4, 'count.miss': 1 },
    );
    const moments = [
      ['steady', steady],
      ['after a late hit and a miss', missed],
      ['recovered', recovered],
    ] as const;
    await expect(
      moments.map(([name, at]) => `## ${name}\n${outline(draw(at))}`).join('\n'),
    ).toMatchFileSnapshot('__snapshots__/arc-histogram-moments.txt');
    const heights = (at: PackState) => binsOf(draw(at)).map((group) => barOf(group)?.height ?? 0);
    expect(heights(missed)[19]).toBeGreaterThan(0);
    expect(heights(steady)[19]).toBe(0);
    expect(text(draw(steady), 'miss-value')).toBe('0');
    expect(text(draw(missed), 'miss-value')).toBe('1');
    expect(text(draw(recovered), 'ur-value')).toBe('84');
    expect(heights(recovered)).not.toEqual(heights(steady));
  });

  it('draws 21 empty places for a play with no hit, and as many bars as can be for the biggest counts', () => {
    const none = draw(play(emptyBins()));
    expect(binsOf(none)).toHaveLength(HIT_ERROR_BINS);
    expect(binsOf(none).every((group) => barOf(group) === undefined)).toBe(true);
    const full = binsOf(draw(play(fullBins())));
    expect(full.every((group) => barOf(group)!.height === TALLEST)).toBe(true);
    // No list at all (the play has no record): nothing is drawn for the bars and nothing fails.
    expect(binsOf(draw(state('normal', { values: { 'hitError.bins': null } })))).toHaveLength(0);
  });

  it('keeps everything under the title row: bars, windows and the mean line start at 20, the title’s text ends by 17, no text is under 11 px', () => {
    const real: PackState['measurer'] = fontMeasurer(ARC_THEME.fonts);
    const box = LAYOUT_BOXES.hitError;
    const crowded = {
      'hitError.average': -40,
      'hitError.unstableRate': 1234.5,
      'count.ok': 99_999,
      'count.meh': 99_999,
      'count.miss': 99_999,
      'count.sliderBreak': 99_999,
    };
    // The standard states the style applies to (the one with the panel off is for styles that have a panel), and the bars at their highest and lowest.
    const empty = play(emptyBins(), crowded);
    const states = [
      ...PACK_STATES.filter((entry) => entry.extreme !== true && appliesTo(HISTOGRAM, entry)),
      play(fullBins(), crowded),
      empty,
    ];
    expect(states.length).toBeGreaterThanOrEqual(8);
    // A name is never squeezed to fit its room at Arc's own spacing, and at the widest spacing a
    // theme can ask for (0.5 em, capitals) the count names squeeze to no less than two thirds;
    // the title's texts never squeeze. A number may squeeze, as the biggest need.
    for (const [spacing, least] of [
      [ARC_THEME, 1],
      [widest(ARC_THEME), 0.66],
    ] as const) {
      for (const at of states) {
        const report = checkTextBoxes(
          frameIn(HISTOGRAM, { ...at, box, measurer: real }, spacing),
          box,
          real,
          ARC_THEME.fonts,
        );
        for (const drawn of report.texts.filter((entry) => !/-value$/.test(entry.id ?? ''))) {
          const squeeze = ['early', 'late', 'ur-label'].includes(drawn.id ?? '') ? 1 : least;
          expect(drawn.shrink * drawn.fitScale, `${drawn.id} ${drawn.text}`).toBeGreaterThanOrEqual(
            squeeze,
          );
        }
      }
    }
    for (const at of states) {
      const nodes = draw({ ...at, box, measurer: real });
      let bars = 0;
      for (const group of binsOf(nodes)) {
        for (const child of group.children as RectFrame[]) {
          if (child.opacity <= 0) continue;
          bars++;
          expect(group.y + child.y).toBeGreaterThanOrEqual(TITLE_BAND);
        }
      }
      expect(bars > 0 || at === empty).toBe(true);
      for (const id of ['band-50', 'band-100', 'band-300', 'mean']) {
        const node = find<RectFrame>(nodes, id);
        if (node !== undefined) expect(node.y, id).toBeGreaterThanOrEqual(TITLE_BAND);
      }
      const report = checkTextBoxes(nodes, box, real, ARC_THEME.fonts);
      for (const drawn of report.texts) expect(drawn.size, drawn.text).toBeGreaterThanOrEqual(11);
      for (const id of ['early', 'late', 'ur-label', 'ur-value']) {
        const title = report.texts.find((drawn) => drawn.id === id)!;
        // Digits and capitals are measured by their glyphs; the font's box reaches lower.
        expect(title.glyphs, id).toBeDefined();
        expect(title.glyphs!.y1, id).toBeLessThanOrEqual(TITLE_TEXT_END);
      }
    }
  });

  it('has no text overlapping another or leaving the box, at the real fonts, in every state', () => {
    const measurer = fontMeasurer(ARC_THEME.fonts);
    const box = LAYOUT_BOXES.hitError;
    const states = [
      play(moundBins(), {
        'hitError.average': 3.4,
        'hitError.unstableRate': 137.7,
        'count.ok': 4,
        'count.meh': 2,
        'count.miss': 1,
        'count.sliderBreak': 3,
      }),
      play(fullBins(), {
        'hitError.average': -120,
        'hitError.unstableRate': 99_999,
        'count.ok': 99_999,
        'count.meh': 99_999,
        'count.miss': 99_999,
        'count.sliderBreak': 99_999,
      }),
      play(emptyBins(), { 'hitError.average': null, 'hitError.unstableRate': null }),
    ];
    for (const at of states) {
      const nodes = frameIn(HISTOGRAM, { ...at, box, measurer }, ARC_THEME);
      const report = checkTextBoxes(nodes, box, measurer, ARC_THEME.fonts);
      expect(
        report.violations.map(
          (violation) => `${violation.rule} ${violation.a} ${violation.detail}`,
        ),
      ).toEqual([]);
    }
  });
});
