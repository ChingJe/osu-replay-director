import { describe, expect, it } from 'vitest';
import { CHARACTER_INK } from '../src/style-packs/builtin/character/ink.ts';
import { compose, own } from '../src/style-folders/frame-affine.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import {
  DEFAULTS,
  byId,
  colourOf,
  contrast,
  frame,
  leaf,
  legEdges,
  mapped,
  mapsById,
  node,
  pairs,
  polygon,
} from './character-ink-fixtures.ts';
import type { Place, Stance } from './character-ink-fixtures.ts';
describe('the colours of Ink', () => {
  it('fills a part with exactly the colour of its row', () => {
    const picked: Record<string, [string, string]> = {
      body: ['#203040', 'trunk-shape'],
      outline: ['#405060', 'trunk-rim-shape'],
      eyes: ['#607080', 'left-eye-white'],
      paws: ['#8090a0', 'pen-leg-sock-paw'],
      desk: ['#a0b0c0', 'desk'],
      tablet: ['#c0d0e0', 'tablet'],
      keys: ['#e0f0a0', 'key-1-top'],
      pen: ['#123456', 'pen-body'],
    };
    const params = Object.fromEntries(Object.entries(picked).map(([key, [hex]]) => [key, hex]));
    const ids = byId(frame({ params }));
    for (const [key, [hex, id]] of Object.entries(picked)) {
      const found = ids.get(id) ?? ids.get(`${id}-top`);
      expect(found, id).toBeDefined();
      expect(colourOf(found!), key).toEqual(colourOfHex(hex));
    }
    const down = byId(
      frame({ params: { pressed: '#fedcba' }, presses: [{ key: 1, down: 0, up: 99 }] }),
    );
    expect(colourOf(down.get('key-1-down-top')!)).toEqual(colourOfHex('#fedcba'));
  });

  it('paints the paw on the keys as the one with the pen', () => {
    const ids = byId(frame({ params: { paws: '#8090a0' } }));
    for (const leg of ['pen', 'key'])
      expect(colourOf(ids.get(`${leg}-leg-sock-paw`)!), leg).toEqual(colourOfHex('#8090a0'));
  });

  it('shades a key in its own colour, the pressed one in that of the pressed key', () => {
    const params = { keys: '#c02020', pressed: '#2020c0' };
    const ids = byId(frame({ params, presses: [{ key: 1, down: 0, up: 99 }], time: 20 }));
    for (const part of ['side', 'dish', 'rim']) {
      const down = colourOf(ids.get(`key-1-down-${part}`)!)!;
      const up = colourOf(ids.get(`key-2-${part}`)!)!;
      expect(down.b, part).toBeGreaterThan(down.r + 40);
      expect(up.r, part).toBeGreaterThan(up.b + 40);
    }
  });

  const PICKED = [
    ...['#000000', '#16171c', '#465163', '#808080', '#c4ced9', '#ffffff'],
    ...['#ff0000', '#00ff00', '#0000ff', '#ff00ff', '#00aa55', '#f5c542', '#ff7a3d', '#8040c0'],
  ];

  it('lets the shadow of a key fall under the key beside it, not across it', () => {
    for (const presses of [
      [],
      [{ key: 1, down: 0, up: 999 }],
      [{ key: 2, down: 0, up: 999 }],
    ] as const) {
      const order = [...byId(frame({ time: 300, presses })).keys()];
      const first = (id: string) => order.findIndex((each) => each.startsWith(id));
      expect(first('key-2')).toBeLessThan(first('key-1'));
    }
  });

  it('draws the edges and the marks of the desk and the pen apart from any colour picked', () => {
    for (const hex of PICKED) {
      const params = Object.fromEntries(
        ['desk', 'tablet', 'keys', 'pressed', 'pen'].map((key) => [key, hex]),
      );
      const ids = byId(frame({ params, presses: [{ key: 1, down: 0, up: 99 }], time: 20 }));
      const drawn = (id: string) => colourOf(leaf(ids.get(id)!))!;
      for (const [id, on] of [
        ['desk-rim', 'desk-top'],
        ['desk-edge-line', 'desk-top'],
        ['tablet-rim', 'tablet-top'],
        ['button-1', 'tablet-top'],
        ['corner-1', 'area'],
        ['key-2-rim', 'key-2-top'],
        ['key-1-down-rim', 'key-1-down-top'],
        ['pen-edge', 'pen-body'],
      ] as const) {
        expect(contrast(drawn(id), drawn(on)), `${id} of ${hex}`).toBeGreaterThan(1.4);
      }
    }
  });

  it('draws the pupils apart from any colour of the eyes', () => {
    for (const eyes of PICKED) {
      const ids = byId(frame({ params: { eyes } }));
      const pupil = colourOf(ids.get('left-pupil')!)!;
      expect(contrast(pupil, colourOfHex(eyes)!), eyes).toBeGreaterThan(2);
      expect(contrast(colourOf(ids.get('left-glint')!)!, pupil), eyes).toBeGreaterThan(2);
    }
  });

  it('keeps an edge between parts given the same colour', () => {
    for (const grey of ['#16171c', '#808080', '#f4f4f4']) {
      const all = { body: grey, eyes: grey, paws: grey, desk: grey, pressed: grey };
      const ids = byId(frame({ params: all, presses: [{ key: 1, down: 0, up: 99 }], time: 20 }));
      const same = colourOfHex(grey)!;
      for (const id of ['left-eye-edge', 'pen-leg-sock-edge', 'hit']) {
        const found = ids.get(id);
        expect(found, `${id} on ${grey}`).toBeDefined();
        const drawn = colourOf(leaf(found!));
        expect(contrast(drawn!, same), `${id} on ${grey}`).toBeGreaterThan(1.3);
      }
    }
  });
});

describe('the outline of Ink', () => {
  /** How far the line turns at each point but its ends, degrees. */
  function turns(points: readonly Place[]): number[] {
    return points.slice(1, -1).map((p, i) => {
      const [a, b] = [points[i]!, points[i + 2]!];
      const turn = Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]);
      return Math.abs((((((turn * 180) / Math.PI + 540) % 360) + 360) % 360) - 180);
    });
  }

  const places = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
  /** The cursor on a 9 by 9 grid, the head with it or at the far side, and each way of pressing. */
  const stances: Stance[] = places.flatMap((x) =>
    places.flatMap((y) =>
      [1, -1].flatMap((lag) =>
        [[], [1], [2], [1, 2]].map((held) => ({
          time: 300,
          cursor: [x, y] as const,
          smooth: [x * lag, y * lag] as const,
          presses: held.map((key) => ({ key: key as 1 | 2, down: 0, up: 999 })),
        })),
      ),
    ),
  );
  const named = (stance: Stance) =>
    `${stance.cursor} head ${stance.smooth} keys ${stance.presses!.map((press) => press.key)}`;

  it('runs from the head to the paws with no corner, wherever the paws are', () => {
    for (const stance of stances) {
      const nodes = frame(stance);
      const trunk = pairs(polygon(nodes, 'trunk-shape').points);
      const half = trunk.length / 2;
      const { outer: pen, inner: penInner } = legEdges(nodes, 'pen');
      const { outer: key, inner: keyInner } = legEdges(nodes, 'key');
      const lines = {
        left: trunk.slice(0, half),
        right: trunk.slice(half),
        pen,
        penInner,
        key,
        keyInner,
      };
      for (const [name, line] of Object.entries(lines))
        expect(Math.max(...turns(line)), `${name} at ${named(stance)}`).toBeLessThan(11);
    }
  });

  it('never lets a leg stand out of the trunk above the desk, nor meet it in a step at its edge', () => {
    for (const stance of stances) {
      const nodes = frame(stance);
      const maps = mapsById(nodes);
      const trunk = pairs(polygon(nodes, 'trunk-shape').points).map((p) =>
        mapped(maps.get('trunk-shape')!, p),
      );
      const half = trunk.length / 2;
      const back = (x: number) => 1056 + (x - 1000) * Math.tan((12 * Math.PI) / 180);
      for (const [leg, side, line] of [
        ['pen', -1, trunk.slice(0, half)],
        ['key', 1, trunk.slice(half).reverse()],
      ] as const) {
        const outer = legEdges(nodes, leg).outer.map((p) =>
          mapped(maps.get(`${leg}-leg-fill-shape`)!, p),
        );
        const crossing = outer.findIndex(([x, y]) => y < back(x));
        const [from, to] = [outer[crossing - 1]!, outer[crossing]!];
        const over = [from, to].map(([x, y]) => y - back(x)) as [number, number];
        const legEnd = from[0] + ((to[0] - from[0]) * over[0]) / (over[0] - over[1]);
        const bodyEnd = line.at(-1)![0];
        expect(Math.abs(legEnd - bodyEnd), `${leg}, edge at ${named(stance)}`).toBeLessThan(4);
        for (const [x, y] of outer.filter(([px, py]) => py < back(px))) {
          const below = line.findIndex((p) => p[1] >= y);
          const [a, b] =
            below < 1 ? [line.at(-2)!, line.at(-1)!] : [line[below - 1]!, line[below]!];
          const across = a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
          expect(side * (x - across), `${leg} at ${named(stance)}`).toBeLessThan(1.5);
        }
      }
    }
  });

  it('keeps the body behind the desk: only legs, pen, tablet and keys lie on it', () => {
    const order = (node(frame(), 'drawing') as Extract<FrameNode, { type: 'group' }>).children;
    const place = (id: string) => order.findIndex((each) => each.id === id);
    for (const id of ['tail', 'head-lean', 'trunk-rim'])
      expect(place(id), id).toBeLessThan(place('desk-side'));
    for (const stance of stances) {
      const rows = pairs(polygon(frame(stance), 'trunk-shape').points).map(([, row]) => row);
      expect(Math.max(...rows)).toBeLessThanOrEqual(0);
    }
  });

  it('bends the tail smoothly, with no piece that shows as a straight one, inside the box', () => {
    const period = 360 / 0.1116;
    for (let step = 0; step < 24; step += 1) {
      const nodes = frame({ time: (step * period) / 24 });
      const maps = mapsById(nodes);
      const view = own(node(nodes, 'ink'));
      const place = compose(view, own(node(nodes, 'drawing')));
      for (const id of ['tail-1', 'tail-2', 'tail-3']) {
        const points = pairs(polygon(nodes, id).points);
        const side = points.length / 2;
        for (const line of [points.slice(0, side - 3), points.slice(side + 3)])
          expect(Math.max(...turns(line)), `${id} at ${step}`).toBeLessThan(12);
        const { stroke } = polygon(nodes, `${id}-rim`);
        for (const point of points) {
          const [x, y] = mapped(place, mapped(maps.get(id)!, point));
          const rim = (stroke!.width / 2) * view.a;
          expect(x + rim, `${id} at ${step}`).toBeLessThan(CHARACTER_INK.box.width);
          expect(y - rim, `${id} at ${step}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('draws no polygon of more points than a style may, and leaves variables for more parts', () => {
    const points: number[] = [];
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value !== null && typeof value === 'object') {
        if ('points' in value && Array.isArray(value.points)) points.push(value.points.length);
        Object.values(value).forEach(walk);
      }
    };
    walk(CHARACTER_INK.root);
    expect(Math.max(...points)).toBeLessThanOrEqual(64);
    expect(Object.keys(CHARACTER_INK.vars ?? {}).length).toBeLessThanOrEqual(60);
  });
});

describe('the white paws of Ink', () => {
  it('covers the edge of the paw beneath with the white, so no dark seam rings it', () => {
    for (const leg of ['pen', 'key'] as const) {
      const nodes = frame({ presses: [{ key: 1, down: 0, up: 99 }], time: 20 });
      const cap = pairs(polygon(nodes, `${leg}-leg-fill-shape`).points).slice(23);
      const paw = Math.max(...cap.map(([x, y]) => Math.hypot(x, y)));
      const { points } = polygon(nodes, `${leg}-leg-sock-paw`);
      const reach = Math.max(
        ...points.flatMap((_, i) => (i % 2 ? [] : [Math.hypot(points[i]!, points[i + 1]!)])),
      );
      expect(reach, leg).toBeGreaterThan(paw + 1);
      expect(reach, leg).toBeLessThan(paw + 4);
    }
  });

  it('ends the white in a slight curve, its middle nearer the toes than its sides', () => {
    const { points } = polygon(frame({ params: { paws: DEFAULTS.body! } }), 'pen-leg-sock-edge');
    const middle = points[Math.floor(points.length / 4) * 2]!;
    expect(middle - points[0]!).toBeGreaterThan(4);
    expect(middle - points.at(-2)!).toBeGreaterThan(4);
  });
});
