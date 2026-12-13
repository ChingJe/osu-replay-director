/**
 * The texts of some built-in styles had no room for the widest data they are drawn with: a combo's
 * `0` ran into its `x` and a long one pushed the `x` out of the box, the label of the small combo
 * left its box, a long name ran out of the classic player info, and a five-digit key count was
 * squashed beside the speed's unit. Drawn here with the widths of the shipped fonts in the states the preview of a style draws (the
 * long names and the big numbers of the extreme data set among them), none of them has anything
 * that preview would list.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { HUD_PICKED } from '../src/style-folders/preview-cases.ts';
import { previewFindings, shrinkFloors } from '../src/style-folders/preview-findings.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { READABLE_SHRINK } from '../src/style-packs/builtin/shared.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { CHECKED_SETS, PACK_STATES, appliesTo, frameIn, withinRange } from './set-pack-states.ts';

const manifestOf = (id: string): StylePackManifest =>
  BUILTIN_PACKS.find((entry) => entry.manifest.id === id)!.manifest;

const HAIRLINE = CHECKED_SETS.find(({ tokens }) => tokens.id === 'hairline')!.theme;

/** The HUD styles and the theme each is looked at in (the classic one, or its set's). */
const HUD: readonly (readonly [string, Readonly<ComponentTheme>])[] = [
  ['builtin:combo.classic', CLASSIC_THEME],
  ['builtin:combo.small', CLASSIC_THEME],
  ['builtin:playerInfo.classic', CLASSIC_THEME],
  ['builtin:keys.hairline', HAIRLINE],
];

/** The HUD states the preview draws a style in. */
const PICKED = new Set(HUD_PICKED.map(([from]) => from));

describe('the texts of the built-in styles that had no room for the widest data', () => {
  for (const [id, theme] of HUD) {
    it(`${id}: find nothing in any state, in the widths of the shipped fonts`, () => {
      const manifest = manifestOf(id);
      const measurer = fontMeasurer(theme.fonts);
      const found: string[] = [];
      const picked = PACK_STATES.filter(
        (state) => PICKED.has(state.name) && appliesTo(manifest, state),
      );
      expect(picked.length).toBe(PICKED.size);
      for (const asked of picked) {
        const state = withinRange(manifest, asked);
        const frame = frameIn(manifest, { ...state, measurer }, theme);
        const report = checkTextBoxes(frame, manifest.box, measurer, theme.fonts);
        for (const finding of previewFindings(report, false, shrinkFloors(manifest))) {
          found.push(`${state.name}: ${finding.rule}: ${finding.text}`);
        }
      }
      expect(found).toEqual([]);
    });
  }

  it('builtin:keys.hairline: a count too long for its column keeps the least readable size, and the unit ends before it', () => {
    const manifest = manifestOf('builtin:keys.hairline');
    const measurer = fontMeasurer(HAIRLINE.fonts);
    const big = PACK_STATES.find((state) => state.name === 'extreme-big-numbers')!;
    // Six digits, wider than the five of the extreme data set.
    const values = { ...big.values, 'k1.count': 999_999, 'k2.count': 999_999 };
    const frame = frameIn(manifest, { ...big, values, measurer }, HAIRLINE);
    for (const key of [1, 2]) {
      const count = find(frame, `count-${key}`);
      const unit = find(frame, `speed-unit-${key}`);
      expect(count.node.text).toBe('999999');
      expect(count.node.shrink).toBeCloseTo(READABLE_SHRINK, 9);
      const countLeft = count.x - count.node.textWidth;
      expect(unit.x + unit.node.textWidth).toBeLessThanOrEqual(countLeft - 1 + 1e-6);
    }
    // An ordinary count leaves the unit whole.
    const normal = PACK_STATES.find((state) => state.name === 'normal')!;
    const ordinary = frameIn(manifest, { ...normal, measurer }, HAIRLINE);
    for (const key of [1, 2]) {
      expect(find(ordinary, `speed-unit-${key}`).node.shrink).toBe(1);
    }
    const report = checkTextBoxes(frame, manifest.box, measurer, HAIRLINE.fonts);
    expect(previewFindings(report, false, shrinkFloors(manifest))).toEqual([]);
  });
});

/** The text `id` anywhere under `nodes`, with its anchor's place across the frame. */
function search(
  nodes: readonly FrameNode[],
  id: string,
  x: number,
): { node: TextFrame; x: number } | null {
  for (const node of nodes) {
    if (node.id === id) return { node: node as TextFrame, x: x + node.x };
    const inside = node.type === 'group' ? search(node.children, id, x + node.x) : null;
    if (inside !== null) return inside;
  }
  return null;
}

/** The text `id` of `frame`, with its anchor's place across the frame. */
function find(frame: readonly FrameNode[], id: string): { node: TextFrame; x: number } {
  const found = search(frame, id, 0);
  if (found === null) throw new Error(`No node ${id}`);
  return found;
}
