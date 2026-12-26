/**
 * The caption at the foot of each set's thumbnail stays clear of the big grade beside its row: a
 * long list of mods (the caption writes them all) is drawn smaller, not into the grade. Checked
 * with the measurer of the frame tests and with the one that knows the theme's fonts, so that it
 * holds whatever the letters' widths are.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { nodeBox } from '../src/style-packs/run/frame-fit.ts';
import type { FrameNode, GroupFrame } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { THUMBNAIL_BY_LOOK } from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { WEBSITE_VALUES, played } from './thumbnail-states.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

/** Long lists of mods: a rate of its own written after the speed mod, and eleven mods. */
const MODS = ['DT(1.37x)HRFLHDSDSO', 'HDDTHRFLSDSOEZNFTDCL'];
const GRADES = ['S', 'SS'];

interface Placed {
  readonly node: FrameNode;
  /** Where the node's parent starts, in the thumbnail's pixels. */
  readonly x: number;
}

/** Every node of `nodes` whose id passes `match`, with where its parent starts. */
function placed(nodes: readonly FrameNode[], match: (id: string) => boolean, x = 0): Placed[] {
  return nodes.flatMap((node) => [
    ...(match(node.id ?? '') ? [{ node, x }] : []),
    ...(node.type === 'group' ? placed(node.children, match, x + node.x) : []),
  ]);
}

/** The right edge of the grade as drawn: its letters, their second ink, their block or brackets. */
function gradeRight(frame: readonly FrameNode[]): number {
  const edges = placed(frame, (id) => /^grade(-|$)/.test(id)).flatMap(({ node, x }) => {
    const box = nodeBox(node);
    return box === null ? [] : [x + box.x + box.width];
  });
  expect(edges.length).toBeGreaterThan(0);
  return Math.max(...edges);
}

/** The left edge of the caption as drawn, after it is made smaller about its own origin. */
function captionLeft(frame: readonly FrameNode[]): number {
  const [found] = placed(frame, (id) => id === 'caption');
  expect(found).toBeDefined();
  const caption = found!.node as GroupFrame;
  return found!.x + caption.x + caption.originX * (1 - caption.scaleX);
}

const MEASURERS: readonly (readonly [
  string,
  (fonts: typeof BUILTIN_THEMES.arc.fonts) => TextMeasurer,
])[] = [
  ['the frame tests’ measurer', () => MEASURER],
  ['the theme’s fonts', (fonts) => fontMeasurer(fonts)],
];

describe.each(LOOK_IDS)('the caption of the %s thumbnail', (look) => {
  const theme = BUILTIN_THEMES[themeIdOfLook(look)];
  for (const [label, measuring] of MEASURERS) {
    for (const grade of GRADES) {
      it.each(MODS)(`ends right of the grade ${grade} with the mods %s (${label})`, (mods) => {
        const frame = thumbnailFrame(
          THUMBNAIL_BY_LOOK[look],
          {},
          played(0, 0, { ...WEBSITE_VALUES, mods, grade }),
          { avatar: true, background: true },
          {},
          measuring(theme.fonts),
          null,
          theme,
        );
        expect(captionLeft(frame)).toBeGreaterThan(gradeRight(frame));
      });
    }
  }
});
