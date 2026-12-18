/**
 * The marks of the mods element of a bracket set (Visor) stand round their letters as measured:
 * the same room at either side of an acronym whatever the font, a proportional one too, where
 * narrow letters (`FI`) and wide ones (`MR`) differ. Checked with the measurer of the frame tests
 * and with the one that knows the shipped fonts.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { VISOR_TOKENS } from '../src/style-packs/builtin/sets/visor.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { FONT_IDS } from '../src/theme/theme.ts';
import type { ComponentTheme, FontId } from '../src/theme/theme.ts';
import { checkedPacks, frameIn } from './set-pack-states.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';

const PACK = checkedPacks().find(({ manifest }) => manifest.id === 'builtin:mods.visor')!;
const SHAPE = VISOR_TOKENS.mods.shape;
if (SHAPE.kind !== 'bracket') throw new Error('Visor draws its mods in brackets');
const SIDE = SHAPE.side;

/** Acronyms of narrow and of wide letters. */
const MODS = ['FI', 'MR', 'HD', 'TC'];

/** A node of a mark, with where it stands in the mark. */
interface InMark {
  readonly node: FrameNode;
  readonly x: number;
}

/** The nodes under `nodes`, with their places counted from `x`. */
function inMark(nodes: readonly FrameNode[], x = 0): InMark[] {
  return nodes.flatMap((node) => [
    { node, x: x + node.x },
    ...(node.type === 'group' ? inMark(node.children, x + node.x) : []),
  ]);
}

/** Every mark of the row of marks: the groups `mod-…`, by their order in the frame. */
function marks(nodes: readonly FrameNode[]): FrameNode[] {
  return nodes.flatMap((node) =>
    /^mod-(left|center|right)-plain$/.test(node.id ?? '')
      ? [node]
      : node.type === 'group'
        ? marks(node.children)
        : [],
  );
}

function drawn(theme: Readonly<ComponentTheme>, measurer: TextMeasurer): FrameNode[] {
  return frameIn(
    PACK.manifest,
    {
      name: 'mods',
      values: {
        'play.modList': MODS.map((acronym) => ({ acronym })),
        rate: 1,
        'rate.normal': 1,
        'play.hasModIcons': false,
      },
      measurer,
    },
    theme,
  );
}

/** Visor's theme with every role in `font`. */
const inFont = (font: FontId): Readonly<ComponentTheme> => ({
  ...PACK.theme,
  fonts: { display: font, body: font, numbers: font },
});

const CASES: readonly (readonly [string, Readonly<ComponentTheme>, TextMeasurer])[] = [
  ['the frame tests’ measurer', PACK.theme, MEASURER],
  ...FONT_IDS.map(
    (font) => [`${font} as measured`, inFont(font), fontMeasurer(inFont(font).fonts)] as const,
  ),
];

describe('the bracketed mods of Visor', () => {
  it.each(CASES)(
    'stand round their letters with the same room at either side (%s)',
    (_, theme, measurer) => {
      const found = marks(drawn(theme, measurer));
      expect(found).toHaveLength(MODS.length);
      for (const [index, mark] of found.entries()) {
        const nodes = mark.type === 'group' ? inMark(mark.children) : [];
        const text = nodes.find(({ node }) => node.id?.startsWith('mod-text'));
        const frame = nodes.find(({ node }) => /^mod-frame-[a-z]+-plain$/.test(node.id ?? ''));
        expect(text, MODS[index]).toBeDefined();
        expect(frame, MODS[index]).toBeDefined();
        const letters = text!.node as TextFrame;
        expect(letters.text).toBe(MODS[index]);
        const left = text!.x;
        const right = left + letters.textWidth;
        expect(left - frame!.x, MODS[index]).toBeCloseTo(SIDE, 3);
        expect(frame!.x + frame!.node.width - right, MODS[index]).toBeCloseTo(SIDE, 3);
        // The brackets on the right stand at the right edge of the box the letters have.
        const corners = frame!.node.type === 'group' ? frame!.node.children : [];
        const rightHand = corners.filter((corner) => /-(tr|br)$/.test(corner.id ?? ''));
        expect(rightHand).toHaveLength(2);
        for (const corner of rightHand) {
          expect(corner.x + (corner.translate?.[0] ?? 0)).toBeCloseTo(frame!.node.width, 3);
        }
      }
    },
  );
});
