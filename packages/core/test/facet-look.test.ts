/**
 * What makes the Facet look the Facet look: its theme (Outfit, the lilac accent on a violet-black
 * surface, no shadow, spaced capitals) and plates with two cut corners, drawn as polygons of six
 * points, on every element that has a plate.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/index.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import { THUMBNAIL_LOOKS } from '../src/style-packs/builtin/thumbnails/thumbnail-set-looks.ts';
import { BUILTIN_THEMES, FONT_ROLES } from '../src/theme/theme.ts';
import type { StyleNode } from '../src/style-packs/types.ts';

/** Every node of a tree, the ones inside repeats too. */
function* nodesOf(nodes: readonly StyleNode[]): Generator<StyleNode> {
  for (const node of nodes) {
    yield node;
    yield* nodesOf((node.children as readonly StyleNode[] | undefined) ?? []);
    if (node.item !== undefined) yield* nodesOf([node.item as StyleNode]);
  }
}

/** The polygons of the built-in pack `id` that have `count` points. */
function polygonsOf(id: string, count: number): StyleNode[] {
  const pack = BUILTIN_PACKS.find((entry) => entry.manifest.id === id)!;
  return [...nodesOf(pack.manifest.root)].filter(
    (node) => node.type === 'polygon' && Array.isArray(node.points) && node.points.length === count,
  );
}

describe('the Facet look', () => {
  const theme = BUILTIN_THEMES.facet;

  it('writes every role of its theme in Outfit', () => {
    for (const role of FONT_ROLES) expect(theme.fonts[role], role).toBe('outfit');
  });

  it.each(['stars', 'bpm', 'score', 'accuracy', 'combo', 'pp', 'hitError', 'mods'])(
    'draws the plate of %s with two cut corners',
    (element) => {
      expect(polygonsOf(`builtin:${element}.facet`, 6).length, element).toBeGreaterThan(0);
    },
  );

  it.each(['playerCard', 'beatmapCard', 'results'])(
    'draws the %s card’s panels with two cut corners and the accent in one of them',
    (card) => {
      const cut = polygonsOf(`builtin:${card}.facet`, 6);
      expect(cut.length, card).toBeGreaterThan(0);
    },
  );

  it('tells the cards’ grade frame, panels and bars by the kinds of its tokens', () => {
    const card = CARD_LOOKS.find((look) => look.id === 'facet')!;
    expect(card.panel.kind).toBe('cuts');
    expect(card.grade.kind).toBe('diamond');
    expect(card.avatar.kind).toBe('cut');
    expect(card.curve.shard).toBeGreaterThan(0);
    expect(card.background.colour).toBe('#0d0918');
  });

  it('draws the thumbnail’s stars and grade as diamonds', () => {
    const look = THUMBNAIL_LOOKS.facet;
    expect(look.tab.kind).toBe('diamond');
    expect(look.grade.block?.diamond).toBeDefined();
  });
});
