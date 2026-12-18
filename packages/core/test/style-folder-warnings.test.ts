/**
 * What the check of a folder of styles warns of in a style it does not refuse: the shapes of an
 * element of the HUD drawn outside the style's box, still and as they pulse with the beat.
 */
import { describe, expect, it } from 'vitest';
import { singlePreviewStyle } from '../src/style-folders/preview-styles.ts';
import { styleWarnings } from '../src/style-folders/style-warnings.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { checkedPacks } from './set-pack-states.ts';
import { packWith } from './style-pack-run-fixtures.ts';

/** The warnings of `manifest` as the check of a style folder gives them. */
function warningsOf(manifest: StylePackManifest): string[] {
  const input = singlePreviewStyle({ manifest, needs: [], sha256: '0'.repeat(64) });
  return styleWarnings(input).map((warning) => warning.message);
}

/** A line across the middle of the box (300 by 80), from edge to edge, `width` thick. */
const line = (width: number) => ({
  type: 'polygon',
  id: 'rule',
  points: [
    [0, 40],
    [300, 40],
  ],
  close: 'none',
  stroke: { width, colour: '#ffffff' },
});

describe('the warnings of a style', () => {
  it('name a line whose stroke runs half its width out of the box', () => {
    expect(warningsOf(packWith({ root: [line(4)] }))).toEqual([
      'the polygon "rule" is drawn 2 px past the left edge of the style\'s box (300 × 80) in the state "start", where it can cover what is next to it: its points are inside, but half the width of its line (2 px) lies outside them. Move it in or make it smaller by 2 px or more',
    ]);
    // Moved in by half its width, the same line is inside.
    const inside = {
      ...line(4),
      points: [
        [2, 40],
        [298, 40],
      ],
    };
    expect(warningsOf(packWith({ root: [inside] }))).toEqual([]);
  });

  it('name a shape that the beat pulse scales out of the box, at the largest it gets', () => {
    // 280 wide in the middle of a box 300 wide, pulsing 10 % larger at the start of a beat: 308
    // wide then, 4 px out on each side; 2 % larger (0.8 into the beat) still fits.
    const pulse = {
      type: 'rect',
      id: 'plate',
      x: 10,
      y: 10,
      width: 280,
      height: 60,
      origin: ['50%', '50%'],
      scale: 'beat.phase != null ? 1 + 0.1 * (1 - beat.phase) : 1',
      fill: '#ffffff',
    };
    expect(warningsOf(packWith({ root: [pulse] }))).toEqual([
      'the rect "plate" moves past the left edge of the style\'s box (300 × 80) with the beat: at its largest (scale 1.1, at the start of a beat in the state "start") it is drawn 4 px outside, where it can cover what is next to it. Make it smaller or move it in by 4 px or more, so that it stays inside at that size',
    ]);
    expect(warningsOf(packWith({ root: [{ ...pulse, scale: 1 }] }))).toEqual([]);
  });

  it('tell shapes with no id apart, and give the farthest out of those that share a name', () => {
    // Rects with no id: the first is inside, the others 3 and 5 px past the right edge.
    const rect = (x: number) => ({
      type: 'rect',
      x,
      y: 10,
      width: 100,
      height: 60,
      fill: '#ffffff',
    });
    expect(warningsOf(packWith({ root: [rect(10), rect(203), rect(205)] }))).toEqual([
      'a rect with no id (give it one to find it) is drawn 5 px past the right edge of the style\'s box (300 × 80) in the state "start", where it can cover what is next to it. Move it in or make it smaller by 5 px or more',
    ]);
  });

  it('are none for the elements of the built-in looks, but for the full health bar of Visor', () => {
    const found = checkedPacks().flatMap(({ manifest, theme }) => {
      const input = {
        ...singlePreviewStyle({ manifest, needs: [], sha256: '0'.repeat(64) }),
        theme,
      };
      return styleWarnings(input).map((warning) => `${manifest.id}: ${warning.message}`);
    });
    // At full health the dark edge of each half of the bar starts a pixel outside the box.
    expect(found).toEqual([
      'builtin:health.visor: the rect "edge-left" is drawn 1 px past the left edge of the style\'s box (1000 × 64) in the state "start", where it can cover what is next to it. Move it in or make it smaller by 1 px or more',
      'builtin:health.visor: the rect "edge-right" is drawn 1 px past the right edge of the style\'s box (1000 × 64) in the state "start", where it can cover what is next to it. Move it in or make it smaller by 1 px or more',
    ]);
  });
});
