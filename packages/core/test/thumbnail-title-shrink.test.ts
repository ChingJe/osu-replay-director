/**
 * The title of a thumbnail is never shrunk below the least its style allows: a title that does not
 * fit at that size is ended with an ellipsis instead. (A title can be shrunk further than the text
 * box checker's own watch level, 0.55; that is the style's choice, not the renderer going past it.)
 */
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { BUILTIN_THEMES, FONT_IDS } from '../src/theme/theme.ts';
import {
  THUMBNAIL_ARC,
  THUMBNAIL_ARCADE,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
} from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import type { StyleNode, StylePackManifest } from '../src/style-packs/types.ts';
import { lookCases } from './look-cases.ts';

const SETS = {
  arc: THUMBNAIL_ARC,
  block: THUMBNAIL_BLOCK,
  hairline: THUMBNAIL_HAIRLINE,
  arcade: THUMBNAIL_ARCADE,
} as const;

/** The `minShrink` the style gives its title node, read from the style. */
function titleLeast(set: StylePackManifest): number {
  const walk = (nodes: readonly StyleNode[]): number | undefined => {
    for (const node of nodes) {
      if (node.id === 'title') return (node as { minShrink?: number }).minShrink;
      const inside = 'children' in node ? walk(node.children as StyleNode[]) : undefined;
      if (inside !== undefined) return inside;
    }
    return undefined;
  };
  const least = walk(set.root);
  if (least === undefined) throw new Error(`${set.id} has no title with a least shrink`);
  return least;
}

describe('the title of a thumbnail', () => {
  it.each(['arc', 'block', 'hairline', 'arcade'] as const)(
    'in %s is shrunk to the style’s least at most, in every font',
    (look) => {
      const least = titleLeast(SETS[look]);
      expect(least).toBeGreaterThan(0);
      const own = { ...BUILTIN_THEMES[look].fonts };
      let seen = 0;
      for (const display of FONT_IDS) {
        const fonts = { ...own, display };
        const cases = lookCases((theme) => ({ ...theme, fonts })).filter(
          (found) => found.surface === 'thumbnail' && found.look === look,
        );
        for (const found of cases) {
          const frame = found.frame(fontMeasurer(fonts), found.moments[0]!);
          const title = checkTextBoxes(frame, found.box).texts.find((box) => box.id === 'title');
          if (title === undefined) continue;
          seen += 1;
          expect(title.shrink, `${display}: ${found.where}`).toBeGreaterThanOrEqual(least - 1e-9);
        }
      }
      expect(seen).toBeGreaterThan(0);
    },
  );
});
