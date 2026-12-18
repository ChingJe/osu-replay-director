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
    expect(card.panel.kind).toBe('outlined');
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

  /** The nodes of the built-in pack `id` whose id is `nodeId`. */
  const named = (id: string, nodeId: string): StyleNode[] => {
    const pack = BUILTIN_PACKS.find((entry) => entry.manifest.id === id)!;
    return [...nodesOf(pack.manifest.root)].filter((node) => node.id === nodeId);
  };

  it('writes the lines in the corners of the results card as typed, the other looks as captions', () => {
    for (const nodeId of ['source', 'credit']) {
      expect(named('builtin:results.facet', nodeId)[0]!.uppercase, nodeId).toBeUndefined();
      expect(named('builtin:results.block', nodeId)[0]!.uppercase, nodeId).toBeDefined();
    }
  });

  it('puts the full-combo pp under the label of a wide pp, and only in a look that says so', () => {
    const facet = named('builtin:results.facet', 'pp-fc-below');
    expect(facet).toHaveLength(1);
    expect(String(facet[0]!.visible)).toContain(" and (length(play.pp.text ?? '') > 5)");
    expect(String(named('builtin:results.facet', 'pp-fc')[0]!.visible)).toContain(
      " and not (length(play.pp.text ?? '') > 5)",
    );
    expect(named('builtin:results.block', 'pp-fc-below')).toHaveLength(0);
    expect(String(named('builtin:results.block', 'pp-fc')[0]!.visible)).not.toContain('length(');
  });

  it('gives only the row of this play a plate in the list of best scores', () => {
    const plates = ['lit', 'plain'].flatMap((row) =>
      named('builtin:results.facet', `${row}-plate`),
    );
    // The row's plate is drawn for the live row alone; Block and Hairline give every row a plate.
    expect(plates.length).toBeGreaterThan(0);
    for (const node of plates) expect(node.visible).toBe('item.live');
  });

  it('keys the two skills of the difficulty chart of the results card as one entry in one colour', () => {
    expect(named('builtin:results.facet', 'legend-speed-reading-name')).toHaveLength(1);
    expect(named('builtin:results.facet', 'legend-speed-name')).toHaveLength(0);
    expect(named('builtin:results.block', 'legend-speed-name')).toHaveLength(1);
  });

  it('names the entries of the difficulty chart’s key and colours them like the chart', () => {
    const text = (nodeId: string): unknown => named('builtin:results.facet', nodeId)[0]?.text;
    expect(text('legend-aim-name')).toBe('aim');
    expect(text('legend-speed-reading-name')).toBe('speed + reading');
    expect(text('legend-flashlight-name')).toBe('flashlight');
    // Flashlight has the colour of speed and reading too, but is listed only for a play that has it.
    const fill = (nodeId: string): unknown => named('builtin:results.facet', nodeId)[0]?.fill;
    expect(fill('legend-flashlight-diamond')).toBe(fill('legend-speed-reading-diamond'));
    expect(fill('legend-aim-diamond')).not.toBe(fill('legend-speed-reading-diamond'));
    expect(named('builtin:results.facet', 'legend-flashlight')[0]!.visible).toBe(
      'beatmap.strainCurve.flashlight',
    );
    expect(named('builtin:results.facet', 'legend-aim')[0]!.visible).toBeUndefined();
  });

  it('draws the trail of each key as chevrons of one fixed depth, whatever the length of a press', () => {
    const pack = BUILTIN_PACKS.find((entry) => entry.manifest.id === 'builtin:keys.facet')!;
    const blocks = [...nodesOf(pack.manifest.root)].filter(
      (node) => node.type === 'polygon' && String(node.visible).startsWith('item.key =='),
    );
    expect(blocks).toHaveLength(2);
    for (const block of blocks) {
      // The points hold numbers alone: the press's length moves and widens nothing but the node.
      expect(block.points, String(block.visible)).toEqual([
        [0, 0],
        [14, 10],
        [0, 20],
      ]);
      expect(block.width).toBeUndefined();
    }
  });

  it('frames the difficulty chart of the results card, and the other looks do not', () => {
    expect(named('builtin:results.facet', 'legend-frame').length).toBeGreaterThan(0);
    expect(named('builtin:results.block', 'legend-frame')).toHaveLength(0);
  });

  it('writes the unit of the thumbnail’s pp as a smaller text of its own', () => {
    const [text] = named('builtin:thumbnail.facet', 'pp-text');
    const [unit] = named('builtin:thumbnail.facet', 'pp-unit');
    expect(text!.text).toBe('{token.pp}');
    expect(unit!.text).toBe('pp');
    expect(unit!.size as number).toBeLessThan(text!.size as number);
    expect(named('builtin:thumbnail.block', 'pp-unit')).toHaveLength(0);
  });
});
