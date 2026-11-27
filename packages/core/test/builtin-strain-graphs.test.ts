/**
 * The strain graph styles that are style packs: the curve and the area under it, the part played
 * drawn again up to the position (cut where the curve crosses it), the line that marks the
 * position, and nothing without strain data. The numbers are those of the drawings the packs
 * replaced: the curve leaves 6 px above and 2 px below in the classic graph and fills the graph's
 * height in the area graph, the position moves by the half pixel.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { GroupFrame, PolygonFrame, RectFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import { CLASSIC, DIRECTOR, byId } from './builtin-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

const manifestOf = (id: string) =>
  BUILTIN_PACKS.find((entry) => entry.manifest.id === id)!.manifest;
const ACCENT = colourOfHex('#8e9aff')!;
/** The accent of the classic theme, which the classic graph draws the played part in. */
const THEME_ACCENT = colourOfHex(CLASSIC_THEME.accent)!;

/** Four sections; the aim and speed curves 0.5, 1, 0.5, 0 and 0, 0.5, 1, 0.5 of the highest. */
const STRAINS: Item[] = [
  { x: 0.125, aim: 0.5, speed: 0, total: 0.5 },
  { x: 0.375, aim: 1, speed: 0.5, total: 1 },
  { x: 0.625, aim: 0.5, speed: 1, total: 1 },
  { x: 0.875, aim: 0, speed: 0.5, total: 0.5 },
];

function classic(position: number | null, strains: Value = STRAINS, theme = CLASSIC) {
  return frameOf(manifestOf('builtin:strainGraph.classic'), {
    values: { strains, 'strains.position': position },
    theme,
  });
}

function area(
  position: number | null,
  params: Record<string, Value> = {},
  strains: Value = STRAINS,
) {
  return frameOf(manifestOf('builtin:strainGraph.area'), {
    values: { strains, 'strains.position': position },
    params: { aim: ACCENT, speed: colourOfHex('#93939d')!, progress: true, ...params },
    theme: CLASSIC,
  });
}

const known = (nodes: ReturnType<typeof classic>) => nodes[0] as GroupFrame;
const polygon = (group: GroupFrame, id: string) =>
  byId(group.children, id) as PolygonFrame | undefined;

describe('the classic strain graph', () => {
  it('draws the summed curve in an 800 by 60 box, 2 px above its bottom and 6 px below its top', () => {
    const all = polygon(known(classic(0)), 'all')!;
    // Heights 58 - total * 52 at the middle of each fifth... of the four sections.
    expect(all.points).toEqual([0, 60, 0, 32, 100, 32, 300, 6, 500, 6, 700, 32, 800, 32, 800, 60]);
    expect(all.closed).toBe(true);
    expect(all.fill).toMatchObject({ r: 255, g: 255, b: 255, a: 0.22 });
    expect(all.stroke).toMatchObject({ width: 1.5, colour: { a: 0.55 } });
  });

  it('draws the played part in the accent, cut where the curve crosses the position', () => {
    // Position 0.5 is x = 400: between (300, 6) and (500, 6) the curve is at 6.
    const played = polygon(known(classic(0.5)), 'played')!;
    expect(played.points).toEqual([0, 60, 0, 32, 100, 32, 300, 6, 400, 6, 400, 6, 400, 60]);
    expect(played.fill).toMatchObject({ ...THEME_ACCENT, a: 0.45 });
    // Between (100, 32) and (300, 6): at x = 200 the line is at 19.
    expect(polygon(known(classic(0.25)), 'played')!.points).toEqual([
      ...[0, 60, 0, 32, 100, 32, 200, 19, 200, 19, 200, 60],
    ]);
  });

  it('moves the played part and the line by the half pixel', () => {
    const group = known(classic(0.5004));
    // 0.5004 * 800 * 2 = 800.64, which is 801 half pixels: x = 400.5.
    expect(polygon(group, 'played')!.points.slice(-4)).toEqual([400.5, 6, 400.5, 60]);
    expect((byId(group.children, 'marker') as RectFrame).x).toBe(399.5);
  });

  it('marks the position with a 2 px line in the accent, only inside the graph', () => {
    const marker = byId(known(classic(0.5)).children, 'marker') as RectFrame;
    expect(marker).toMatchObject({ x: 399, y: 0, width: 2, height: 60 });
    expect(marker.fill).toMatchObject(THEME_ACCENT);
    expect(byId(known(classic(0)).children, 'marker')).toBeUndefined();
    expect(byId(known(classic(1)).children, 'marker')).toBeUndefined();
  });

  it('draws the whole curve again at the end of the play', () => {
    expect(polygon(known(classic(1)), 'played')!.points).toEqual(
      polygon(known(classic(1)), 'all')!.points,
    );
  });

  it('draws the played part as the first section\u2019s height before the first section', () => {
    // The first section is at x = 100: the curve is taken to be flat to its left.
    const lead = polygon(known(classic(0.05)), 'played-lead')!;
    expect(lead.points).toEqual([0, 60, 0, 32, 40, 32, 40, 32, 40, 60]);
    expect(lead.fill).toMatchObject({ ...THEME_ACCENT, a: 0.45 });
    // The cut curve has no point there; from the first section on the lead gives way to it.
    expect(polygon(known(classic(0.05)), 'played')).toBeUndefined();
    expect(polygon(known(classic(0.125)), 'played-lead')).toBeUndefined();
    expect(polygon(known(classic(0.125)), 'played')!.points).toEqual([
      ...[0, 60, 0, 32, 100, 32, 100, 32, 100, 32, 100, 60],
    ]);
  });

  it('draws no played part at the start', () => {
    const start = known(classic(0));
    expect(polygon(start, 'played')).toBeUndefined();
    expect(polygon(start, 'played-lead')).toBeUndefined();
  });

  it('is flat on the baseline without strain', () => {
    const flat = Array.from({ length: 2 }, (_, i) => ({ x: i, aim: 0, speed: 0, total: 0 }));
    expect(polygon(known(classic(0, flat)), 'all')!.points).toEqual([
      ...[0, 60, 0, 58, 200, 58, 600, 58, 800, 58, 800, 60],
    ]);
  });

  it('shows nothing without strain data or sections, or before the position is known', () => {
    expect(classic(null)).toEqual([]);
    expect(classic(0.5, null)).toEqual([]);
    expect(classic(0.5, [])).toEqual([]);
  });

  it('draws the same in every theme but the accent', () => {
    const director = known(classic(0.5, STRAINS, DIRECTOR));
    expect(polygon(director, 'all')!.points).toEqual(polygon(known(classic(0.5)), 'all')!.points);
    expect((byId(director.children, 'marker') as RectFrame).fill).toMatchObject(
      colourOfHex(DIRECTOR_THEME.accent)!,
    );
  });
});

describe('the area strain graph', () => {
  const graph = (nodes: ReturnType<typeof area>) =>
    byId((nodes[0] as GroupFrame).children, 'graph') as GroupFrame;
  const part = (nodes: ReturnType<typeof area>, name: string) =>
    byId(graph(nodes).children, name) as GroupFrame;

  it('draws the graph 12 px in, 32 px below the top and 14 px above the bottom', () => {
    const nodes = area(0);
    expect(graph(nodes)).toMatchObject({ x: 12, y: 32, width: 296, height: 154 });
  });

  it('scales the aim and speed curves by the highest of the two to the graph height', () => {
    const ahead = part(area(0), 'ahead');
    const aim = byId(ahead.children, 'ahead-aim') as PolygonFrame;
    // x at the middle of each quarter of 296; y = 154 - value * 154.
    expect(aim.points).toEqual([37, 77, 111, 0, 185, 77, 259, 154]);
    expect(aim.closed).toBe(false);
    expect(aim.stroke).toMatchObject({ width: 1.5, colour: ACCENT });
    const speed = byId(ahead.children, 'ahead-speed') as PolygonFrame;
    expect(speed.points).toEqual([37, 154, 111, 77, 185, 0, 259, 77]);
    expect(speed.stroke).toMatchObject({ width: 1.5, colour: { r: 0x93, g: 0x93, b: 0x9d } });
  });

  it('fills the area under the aim curve', () => {
    const fill = byId(part(area(0), 'ahead').children, 'ahead-area') as PolygonFrame;
    expect(fill.points).toEqual([
      0, 154, 0, 77, 37, 77, 111, 0, 185, 77, 259, 154, 296, 154, 296, 154,
    ]);
    expect(fill.closed).toBe(true);
    expect(fill.fill).toMatchObject({ ...ACCENT, a: 0.18 });
  });

  it('dims the part not played yet, and draws the played part cut at the position', () => {
    const nodes = area(0.5);
    expect(part(nodes, 'ahead').opacity).toBe(0.35);
    // Position 0.5 is x = 148: between (111, 0) and (185, 77) the aim curve is at 38.5.
    const aim = byId(part(nodes, 'played').children, 'played-aim') as PolygonFrame;
    expect(aim.points).toEqual([37, 77, 111, 0, 148, 38.5]);
    expect(aim.stroke).toMatchObject({ width: 2 });
    const fill = byId(part(nodes, 'played').children, 'played-area') as PolygonFrame;
    expect(fill.points).toEqual([0, 154, 0, 77, 37, 77, 111, 0, 148, 38.5, 148, 38.5, 148, 154]);
    expect(fill.fill).toMatchObject({ a: 0.28 });
    const marker = byId(graph(nodes).children, 'marker') as RectFrame;
    expect(marker).toMatchObject({ x: 147, y: -4, width: 2, height: 162 });
  });

  it('draws the played area before the aim curve starts, and no marker at the ends', () => {
    // Position 0.1 is x = 29.6 -> 29.5, before the first section at x = 37: the area is the
    // height of the first section, the lines are not there yet.
    const nodes = area(0.1);
    expect(byId(part(nodes, 'played').children, 'played-aim')).toBeUndefined();
    const lead = byId(part(nodes, 'played').children, 'played-lead') as PolygonFrame;
    expect(lead.points).toEqual([0, 154, 0, 77, 29.5, 77, 29.5, 77, 29.5, 154]);
    expect(byId(part(area(0), 'played').children, 'played-lead')).toBeUndefined();
    expect(byId(graph(area(0)).children, 'marker')).toBeUndefined();
    expect(byId(graph(area(1)).children, 'marker')).toBeUndefined();
  });

  it('without the played portion draws the curves alone, brighter, and no position', () => {
    const nodes = area(0.5, { progress: false });
    expect(part(nodes, 'ahead').opacity).toBe(1);
    const fill = byId(part(nodes, 'ahead').children, 'ahead-area') as PolygonFrame;
    expect(fill.fill).toMatchObject({ a: 0.28 });
    expect(part(nodes, 'played')).toBeUndefined();
    expect(byId(graph(nodes).children, 'marker')).toBeUndefined();
  });

  it('draws the aim and speed in the colours of the options, in the legend too', () => {
    const nodes = area(0.5, { aim: colourOfHex('#ff0000')!, speed: colourOfHex('#00ff00')! });
    const group = nodes[0] as GroupFrame;
    expect((byId(group.children, 'aim-key') as RectFrame).fill).toMatchObject({
      r: 255,
      g: 0,
      b: 0,
    });
    expect((byId(group.children, 'speed-key') as RectFrame).fill).toMatchObject({
      r: 0,
      g: 255,
      b: 0,
    });
    const aim = byId(part(nodes, 'ahead').children, 'ahead-aim') as PolygonFrame;
    expect(aim.stroke!.colour).toMatchObject({ r: 255, g: 0, b: 0 });
  });

  it('shows nothing without sections; the played part starts at the left without a position', () => {
    expect(area(0.5, {}, null)).toEqual([]);
    expect(area(0.5, {}, [])).toEqual([]);
    expect(area(null).length).toBe(1);
  });
});

describe('strain graphs in other boxes and at odd positions', () => {
  const at = (id: string, position: number | null, box: { width: number; height: number }) =>
    frameOf(manifestOf(id), {
      values: { strains: STRAINS, 'strains.position': position },
      params: { aim: ACCENT, speed: ACCENT, progress: true },
      theme: CLASSIC,
      box,
    });

  it('draws the classic graph in the box it is given', () => {
    const group = at('builtin:strainGraph.classic', 0.5, {
      width: 400,
      height: 100,
    })[0] as GroupFrame;
    // Heights 98 - total * 92; sections at 50, 150, 250, 350.
    expect(polygon(group, 'all')!.points).toEqual([
      ...[0, 100, 0, 52, 50, 52, 150, 6, 250, 6, 350, 52, 400, 52, 400, 100],
    ]);
    expect(polygon(group, 'played')!.points.slice(-4)).toEqual([200, 6, 200, 100]);
  });

  it('draws the area graph in the box it is given', () => {
    const nodes = at('builtin:strainGraph.area', 0.5, { width: 500, height: 300 });
    const graph = byId((nodes[0] as GroupFrame).children, 'graph') as GroupFrame;
    expect(graph).toMatchObject({ width: 476, height: 254 });
    const ahead = byId(graph.children, 'ahead') as GroupFrame;
    const aim = byId(ahead.children, 'ahead-aim') as PolygonFrame;
    expect(aim.points).toEqual([59.5, 127, 178.5, 0, 297.5, 127, 416.5, 254]);
  });

  it('keeps the line of a single section to one point, which the renderer does not draw', () => {
    const one = [{ x: 0.5, aim: 1, speed: 1, total: 1 }];
    const nodes = frameOf(manifestOf('builtin:strainGraph.area'), {
      values: { strains: one, 'strains.position': 1 },
      params: { aim: ACCENT, speed: ACCENT, progress: true },
      theme: CLASSIC,
    });
    const ahead = byId(
      ((nodes[0] as GroupFrame).children.at(-1) as GroupFrame).children,
      'ahead',
    ) as GroupFrame;
    // The line is one point: the renderer draws a polygon of fewer than two points as nothing.
    expect((byId(ahead.children, 'ahead-aim') as PolygonFrame).points).toHaveLength(2);
  });

  it('draws no played part for a position before the start or one that is not a number', () => {
    for (const position of [-0.5, Number.NaN]) {
      const group = at('builtin:strainGraph.classic', position, {
        width: 800,
        height: 60,
      })[0] as GroupFrame;
      expect(polygon(group, 'played'), String(position)).toBeUndefined();
      expect(polygon(group, 'played-lead'), String(position)).toBeUndefined();
      const area = at('builtin:strainGraph.area', position, { width: 320, height: 200 });
      const played = byId(
        (byId((area[0] as GroupFrame).children, 'graph') as GroupFrame).children,
        'played',
      ) as GroupFrame;
      expect(played.children, String(position)).toEqual([]);
    }
  });

  it('cuts the curve as the drawing it replaces did, at every half pixel', () => {
    // The old outline: along the baseline, up the left edge, over the curve, down at `right`.
    const curve = STRAINS.map((item, i) => ({
      x: ((i + 0.5) * 800) / 4,
      y: 58 - (item.total as number) * 52,
    }));
    const outline = (right: number): number[] => {
      const out = [0, 60, 0, curve[0]!.y];
      let previous = { x: 0, y: curve[0]!.y };
      for (const point of curve) {
        if (point.x >= right) {
          const t = point.x === previous.x ? 0 : (right - previous.x) / (point.x - previous.x);
          return [...out, right, previous.y + (point.y - previous.y) * t, right, 60];
        }
        out.push(point.x, point.y);
        previous = point;
      }
      return [...out, right, previous.y, right, 60];
    };
    const unique = (points: readonly number[]): number[] => {
      const kept: number[] = [];
      for (let i = 0; i < points.length; i += 2) {
        if (kept.length >= 2 && kept.at(-2) === points[i] && kept.at(-1) === points[i + 1])
          continue;
        kept.push(points[i]!, points[i + 1]!);
      }
      return kept;
    };
    for (let right = 0.5; right <= 800; right += 0.5) {
      const group = known(classic(right / 800));
      const drawn = polygon(group, 'played') ?? polygon(group, 'played-lead');
      expect(unique(drawn!.points), String(right)).toEqual(unique(outline(right)));
    }
  });
});
