/**
 * `outlineEdge`: a shape that is the edge under a thin line or a small mark, which the theme's
 * Text outline and Outline colour govern. Any pack of format version 5 may use it.
 */
import { describe, expect, it } from 'vitest';
import type { FrameNode, GroupFrame, RectFrame } from '../src/style-packs/run/frame-types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { byId, themeValues } from './builtin-pack-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, packWith } from './style-pack-run-fixtures.ts';

type Json = Record<string, unknown>;

const theme = (text: Partial<ComponentTheme['text']>): ComponentTheme => ({
  ...CLASSIC_THEME,
  text: { ...CLASSIC_THEME.text, ...text },
});

const rgb = (hex: string, a = 1) => ({
  kind: 'colour',
  r: Number.parseInt(hex.slice(1, 3), 16),
  g: Number.parseInt(hex.slice(3, 5), 16),
  b: Number.parseInt(hex.slice(5, 7), 16),
  a,
});

/** A white line 2 px high with an edge of black, at half opacity, 2 px wider each way. */
const line = (edge: Json): Json[] => [
  {
    type: 'rect',
    id: 'edge',
    x: 8,
    y: 8,
    width: 104,
    height: 6,
    fill: 'alpha(#000000, 0.5)',
    outlineEdge: edge,
  },
  { type: 'rect', id: 'line', x: 10, y: 10, width: 100, height: 2, fill: '#ffffff' },
];

function drawn(edge: Json, text: Partial<ComponentTheme['text']> = {}): FrameNode[] {
  const pack = packWith({ formatVersion: 5, root: line(edge) });
  return frameOf(pack, { theme: themeValues(theme(text)) });
}

const edgeOf = (frame: FrameNode[]) => byId(frame, 'edge') as RectFrame | undefined;

const INK = { ink: '#ffffff' };

describe('when an edge is drawn', () => {
  it('leaves it out without a width, unless the style draws it itself', () => {
    expect(edgeOf(drawn(INK))).toBeUndefined();
    expect(edgeOf(drawn({ ...INK, auto: false }))).toBeUndefined();
    expect(edgeOf(drawn({ ...INK, auto: true }))?.fill).toEqual(rgb('#000000', 0.5));
  });

  it('takes it off at a width of 0, the style drawing it or not', () => {
    expect(edgeOf(drawn({ ...INK, auto: true }, { outline: 0 }))).toBeUndefined();
    expect(edgeOf(drawn(INK, { outline: 0 }))).toBeUndefined();
  });

  it('draws it once a width is set, at the size the style wrote whatever the width', () => {
    for (const outline of [0.01, 0.12]) {
      const edge = edgeOf(drawn(INK, { outline }))!;
      expect([edge.x, edge.y, edge.width, edge.height]).toEqual([8, 8, 104, 6]);
    }
  });

  it('reads auto as an expression', () => {
    expect(edgeOf(drawn({ auto: '1 > 0' }))).toBeDefined();
    expect(edgeOf(drawn({ auto: '1 < 0' }))).toBeUndefined();
  });

  it('follows the width of all letters, not of a group of them', () => {
    const groups = { text: { width: 0 }, others: { width: 0.05 } };
    expect(edgeOf(drawn(INK, { outlineGroups: groups }))).toBeUndefined();
    expect(edgeOf(drawn({ ...INK, auto: true }, { outlineGroups: groups }))).toBeDefined();
  });

  it('leaves the line itself as it is', () => {
    for (const outline of [0, 0.06]) {
      expect((byId(drawn(INK, { outline }), 'line') as RectFrame).fill).toEqual(rgb('#ffffff'));
    }
  });
});

describe('the colour of an edge', () => {
  it('is the outline colour where one is set, at the opacity the style wrote', () => {
    const chosen = { outlineColour: '#ff8800' };
    expect(edgeOf(drawn({ ...INK, auto: true }, chosen))?.fill).toEqual(rgb('#ff8800', 0.5));
    expect(edgeOf(drawn(INK, { ...chosen, outline: 0.06 }))?.fill).toEqual(rgb('#ff8800', 0.5));
  });

  it('is the surface once a width is set and no colour, as round letters of the ink', () => {
    const surface = CLASSIC_THEME.colours.surface;
    expect(edgeOf(drawn(INK, { outline: 0.06 }))?.fill).toEqual(rgb(surface, 0.5));
    // A dark line on the dark surface takes white, which its letters would take too.
    expect(edgeOf(drawn({ ink: surface }, { outline: 0.06 }))?.fill).toEqual(rgb('#ffffff', 0.5));
  });

  it('takes theme.text for the ink where none is named', () => {
    const light: ComponentTheme = {
      ...theme({ outline: 0.06 }),
      colours: { ...CLASSIC_THEME.colours, text: '#101010', surface: '#202020' },
    };
    const pack = packWith({ formatVersion: 5, root: line({}) });
    const frame = frameOf(pack, { theme: themeValues(light) });
    expect(edgeOf(frame)?.fill).toEqual(rgb('#ffffff', 0.5));
  });

  it('recolours a stroke and every stop of a gradient', () => {
    const pack = packWith({
      formatVersion: 5,
      root: [
        {
          type: 'ellipse',
          id: 'edge',
          width: 10,
          height: 10,
          fill: 'linear-gradient(90, alpha(#000000, 0.2), alpha(#000000, 0.8))',
          stroke: { width: 3, colour: 'alpha(#000000, 0.4)' },
          outlineEdge: { auto: true },
        },
      ],
    });
    const [edge] = frameOf(pack, { theme: themeValues(theme({ outlineColour: '#00ff00' })) });
    expect(edge).toMatchObject({
      fill: { stops: [{ colour: rgb('#00ff00', 0.2) }, { colour: rgb('#00ff00', 0.8) }] },
      stroke: { colour: rgb('#00ff00', 0.4) },
    });
  });
});

describe('the room an edge takes', () => {
  const group = (kind: Json): Json => ({
    type: 'group',
    id: 'held',
    width: 200,
    height: 40,
    ...kind,
    children: [
      {
        type: 'rect',
        id: 'edge',
        x: 17,
        y: 7,
        width: 30,
        height: 20,
        fill: '#000000',
        outlineEdge: { auto: true },
      },
      { type: 'rect', id: 'mark', x: 20, y: 10, width: 20, height: 10, fill: '#ffffff' },
    ],
  });

  const held = (kind: Json, text: Partial<ComponentTheme['text']>): GroupFrame => {
    const pack = packWith({ formatVersion: 5, root: [group(kind)] });
    return frameOf(pack, { theme: themeValues(theme(text)) })[0] as GroupFrame;
  };

  it.each([{ hug: true }, { centerX: true, centerY: true }])(
    'is none in a group with %o: the mark stands where it stands without the edge',
    (kind) => {
      const [without, edged] = [held(kind, { outline: 0 }), held(kind, {})];
      expect(byId(edged.children, 'mark')).toEqual(byId(without.children, 'mark'));
      expect([edged.x, edged.y, edged.width, edged.height]).toEqual([
        without.x,
        without.y,
        without.width,
        without.height,
      ]);
      // It moves with what it is under.
      const [edge, mark] = edged.children as RectFrame[];
      expect([mark!.x - edge!.x, mark!.y - edge!.y]).toEqual([3, 3]);
    },
  );
});

describe('the checks of an outlineEdge', () => {
  const errors = (parts: Json): string[] => {
    const json = { ...minimalPack(), id: 'test:score.run', formatVersion: 5, ...parts };
    const result = validateStylePack(json, ['style.json']);
    return result.ok ? [] : result.errors.map(formatStylePackError);
  };
  const edged = { type: 'rect', width: 4, height: 4, outlineEdge: {} };

  it('needs format version 5', () => {
    expect(errors({ formatVersion: 4, root: [edged] }).join()).toMatch(/formatVersion 5/);
    expect(errors({ root: [edged] })).toEqual([]);
  });

  it('is no node a text can end before', () => {
    const text = { type: 'text', id: 'name', text: 'A name', size: 40, x: 0 };
    const before = (node: Json) => {
      const children = [node, { ...text, endBefore: { node: 'end' } }];
      return errors({ root: [{ type: 'group', width: 200, height: 40, children }] });
    };
    const end = { type: 'rect', id: 'end', x: 60, width: 4, height: 4 };
    expect(before({ ...edged, ...end })).toEqual([
      'root[0].children[1].endBefore.node: "end" is an outline edge, which takes no room: name what it is under',
    ]);
    expect(before(end)).toEqual([]);
    const repeated = (item: Json) => ({ type: 'repeat', id: 'end', count: 2, max: 2, item });
    expect(before(repeated({ ...edged, x: 60 }))).toEqual([
      expect.stringContaining('is an outline edge'),
    ]);
    expect(before(repeated({ type: 'rect', x: 60, width: 4, height: 4 }))).toEqual([]);
  });

  it('needs format version 5 for opacity(), which makes an edge as faint as its line', () => {
    const faint = {
      type: 'rect',
      width: 4,
      height: 4,
      fill: 'alpha(#000000, opacity(theme.muted))',
    };
    expect(errors({ formatVersion: 4, root: [faint] })).toEqual([
      'formatVersion: reads opacity(), which needs formatVersion 5 or later (this pack says 4)',
    ]);
    expect(errors({ root: [faint] })).toEqual([]);
  });

  it('refuses what is no ink or auto', () => {
    const bad = { type: 'rect', outlineEdge: { width: 2, ink: 4, auto: 'theme.text' } };
    const found = errors({ root: [bad] });
    expect(found).toHaveLength(3);
    expect(found.join()).toMatch(/outlineEdge\.width.*not a property of an outline edge/);
    expect(errors({ root: [{ type: 'rect', outlineEdge: true }] }).join()).toMatch(/ink, auto/);
  });

  it('is for rectangles, ellipses and polygons', () => {
    expect(errors({ root: [{ type: 'text', text: 'a', outlineEdge: {} }] }).join()).toMatch(
      /not a property of a text node/,
    );
  });

  it('is not one of the shapes a frame may draw, and is counted against a limit of its own', () => {
    const shape = { type: 'rect', width: 4, height: 4 };
    const rows = (items: object[]) => ({
      root: [{ type: 'repeat', count: 200, max: 200, item: { type: 'group', children: items } }],
    });
    const tenOf = (node: object) => Array.from({ length: 10 }, () => node);
    expect(errors(rows([...tenOf(shape), ...tenOf(edged)]))).toEqual([]);
    expect(errors(rows([...tenOf(shape), shape])).join()).toMatch(/2200 shapes/);
    expect(errors(rows([...tenOf(edged), edged])).join()).toMatch(/2200 edges/);
  });

  it('refuses an edge a row or a column would give room to', () => {
    const layout = { direction: 'row', gap: 4 };
    const inGroup = { type: 'group', layout, children: [edged] };
    const repeated = { type: 'repeat', count: 2, max: 2, layout, item: edged };
    for (const node of [inGroup, repeated]) {
      expect(errors({ root: [node] }).join()).toMatch(/row or column layout/);
    }
    const wrapped = { type: 'group', layout, children: [{ type: 'group', children: [edged] }] };
    expect(errors({ root: [wrapped] })).toEqual([]);
  });
});
