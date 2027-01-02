/**
 * How large the optional styles of the sets write: no text drawn under 11 px high, the size of
 * the smallest text of Arc's HUD (the histograms of `SMALLER` go lower), in the box the built-in
 * layout preset gives the element. A text's height is its size times the scales of the groups it is
 * in and its own (the scale a pack that fills its box is drawn at is one of them), and times the
 * scale the renderer draws a pack that scales with its box at. The sets' own styles are not held to
 * it: some of their boards and mods write smaller in a crowded state, and a style that draws one of
 * them (the rank chase draws the set's board) is held only for what it adds.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { LAYOUT_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { setManifests, variantManifests } from '../src/style-packs/builtin/sets/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { isForTwoPlays } from '../src/styles/style-shape.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { CHECKED_SETS, PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';

/** The smallest text of Arc's HUD, px of the 1920 by 1080 frame. */
const SMALLEST = 11;

/** The styles whose names of the counts are smaller, px, so that a four-digit count fits beside them. */
const SMALLER: Readonly<Record<string, number>> = {
  'builtin:hitError.riso-histogram': 10,
  'builtin:hitError.arcade-histogram': 10.5,
  'builtin:hitError.visor-histogram': 10.8,
};

/** Each text of `nodes` that writes something, with the height it is drawn at. */
function textHeights(nodes: readonly FrameNode[], scale = 1): { text: string; height: number }[] {
  return nodes.flatMap((node) => {
    const here = scale * node.scaleY;
    if (node.type === 'group') return textHeights(node.children, here);
    if (node.type !== 'text' || node.text.trim() === '') return [];
    const shrunk = node.shrinkBoth === true ? node.shrink : 1;
    return [{ text: node.text, height: node.size * here * shrunk }];
  });
}

/** The texts `manifest` draws under `least` px in every state, in the preset's box. */
function smallTexts(
  manifest: StylePackManifest,
  theme: Readonly<ComponentTheme>,
  least: number,
): string[] {
  // The layout presets draw a vertical style in its own box, and have none for two plays.
  const preset =
    manifest.orientation === 'vertical' || isForTwoPlays(manifest)
      ? manifest.box
      : (LAYOUT_BOXES[manifest.type as keyof typeof LAYOUT_BOXES] ?? manifest.box);
  const box = { width: preset.width, height: preset.height };
  const fills = manifest.box.resize === 'fill';
  // A pack that scales with its box is drawn at the scale that fits it in the box.
  const drawn = fills
    ? 1
    : Math.min(box.width / manifest.box.width, box.height / manifest.box.height);
  const small: string[] = [];
  for (const state of PACK_STATES.filter((entry) => appliesTo(manifest, entry))) {
    // Each state also with no miss and no slider break, so that what a full combo shows shows.
    const clean = {
      ...state,
      values: { ...state.values, 'count.miss': 0, 'count.sliderBreak': 0 },
    };
    const real = { ...clean, measurer: fontMeasurer(theme.fonts) };
    for (const at of [state, clean, real]) {
      const nodes = frameIn(manifest, fills ? { ...at, box } : at, theme);
      for (const { text, height } of textHeights(nodes, drawn)) {
        if (height < least - 1e-6) small.push(`${state.name}: "${text}" ${height.toFixed(2)}`);
      }
    }
  }
  return small;
}

describe('the texts of the optional styles of the sets', () => {
  const variants = CHECKED_SETS.flatMap(({ tokens, theme }) =>
    variantManifests(tokens).map((manifest) => ({ manifest, theme, own: setManifests(tokens) })),
  );

  it('are there to check', () => {
    expect(variants.length).toBeGreaterThanOrEqual(3);
  });

  for (const { manifest, theme, own } of variants) {
    const least = SMALLER[manifest.id] ?? SMALLEST;
    it(`are ${least} px high or more in ${manifest.id}, but for those of the set’s own style`, () => {
      const base = own.find((entry) => entry.type === manifest.type);
      const known = base === undefined ? [] : smallTexts(base, theme, least);
      const added = smallTexts(manifest, theme, least);
      // Each small text of the set's own style is taken out of the list once.
      for (const text of known) {
        const at = added.indexOf(text);
        if (at >= 0) added.splice(at, 1);
      }
      expect(added).toEqual([]);
    });
  }
});
