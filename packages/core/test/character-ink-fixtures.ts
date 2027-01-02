import { expect } from 'vitest';
import { CHARACTER_INK } from '../src/style-packs/builtin/character/ink.ts';
import { IDENTITY, compose, own } from '../src/style-folders/frame-affine.ts';
import type { Map2 } from '../src/style-folders/frame-affine.ts';
import { devicePlane } from '../src/style-packs/builtin/character/desk.ts';
import { INK_DESK } from '../src/style-packs/builtin/character/ink-desk.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { PackEvent, PackPlayData } from '../src/style-packs/run/play-data.ts';
import type { PackCursor } from '../src/style-packs/run/scope.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour, Value } from '../src/style-packs/run/values.ts';
import { frameOf, playData } from './style-pack-run-fixtures.ts';
import type { FrameInput } from './style-pack-run-fixtures.ts';

const PEN_PLANE = devicePlane(INK_DESK, 'tablet');

export interface Press {
  key: 1 | 2;
  down: number;
  up: number;
}

export interface Stance {
  time?: number;
  cursor?: readonly [number, number] | null;
  smooth?: readonly [number, number] | ((axis: 'x' | 'y', ms: number) => number);
  presses?: readonly Press[] | null;
  /** The names of the two keys, K1 and K2 when left out. */
  labels?: readonly [string, string];
  params?: Record<string, string>;
}

export const defaultsOf = (pack: StylePackManifest): Record<string, string> =>
  Object.fromEntries((pack.params ?? []).map((param) => [param.key, String(param.default)]));

export const DEFAULTS = defaultsOf(CHARACTER_INK);

export function playOf(presses: readonly Press[], clockRate = 1): PackPlayData {
  const events: Record<string, PackEvent[]> = {};
  const add = (name: string, time: number, data: PackEvent['data']): void => {
    events[name] = [...(events[name] ?? []), { time, data }];
  };
  for (const { key, down } of [...presses].sort((a, b) => a.down - b.down)) {
    add('key.down', down, { key });
    add(`k${key}.down`, down, {});
  }
  for (const { key, up } of [...presses].sort((a, b) => a.up - b.up)) {
    add('key.up', up, { key });
    add(`k${key}.up`, up, {});
  }
  return playData(events, {}, clockRate);
}

export function inputOf(
  stance: Stance,
  play?: PackPlayData | null,
  pack: StylePackManifest = CHARACTER_INK,
): FrameInput {
  const time = stance.time ?? 0;
  const [first, second] = stance.labels ?? ['K1', 'K2'];
  const values: Record<string, Value> = { time, 'k1.label': first, 'k2.label': second };
  const cursor = stance.cursor === undefined ? ([0, 0] as const) : stance.cursor;
  let packCursor: PackCursor | null = null;
  if (cursor !== null) {
    values['cursor.x'] = cursor[0];
    values['cursor.y'] = cursor[1];
    const smooth = stance.smooth ?? cursor;
    packCursor = {
      x: cursor[0],
      y: cursor[1],
      smooth: typeof smooth === 'function' ? smooth : (axis) => smooth[axis === 'x' ? 0 : 1],
    };
  }
  const presses = stance.presses === undefined ? [] : stance.presses;
  const history = play !== undefined ? play : presses === null ? null : playOf(presses);
  if (presses !== null) {
    for (const key of [1, 2] as const) {
      const own = presses.filter((press) => press.key === key);
      values[`k${key}.pressed`] = own.some((press) => press.down <= time && time < press.up);
      values[`k${key}.sinceDown`] = history?.since(`k${key}.down`, time) ?? null;
      values[`k${key}.sinceUp`] = history?.since(`k${key}.up`, time) ?? null;
    }
  }
  const params = Object.fromEntries(
    Object.entries({ ...defaultsOf(pack), ...stance.params }).map(([key, value]) => [
      key,
      colourOfHex(value) ?? value,
    ]),
  );
  return {
    time,
    values,
    params,
    cursor: packCursor,
    play: history,
  };
}

export const frame = (stance: Stance = {}, pack = CHARACTER_INK): FrameNode[] =>
  frameOf(pack, inputOf(stance, undefined, pack));

export function byId(nodes: readonly FrameNode[]): Map<string, FrameNode> {
  const found = new Map<string, FrameNode>();
  const walk = (list: readonly FrameNode[]): void => {
    for (const node of list) {
      if (node.id !== null) found.set(node.id, node);
      if (node.type === 'group') walk(node.children);
    }
  };
  walk(nodes);
  return found;
}

export function node(nodes: readonly FrameNode[], id: string): FrameNode {
  const found = byId(nodes).get(id);
  if (found === undefined) throw new Error(`no node ${id}`);
  return found;
}

export function polygon(nodes: readonly FrameNode[], id: string) {
  const found = node(nodes, id);
  if (found.type !== 'polygon') throw new Error(`${id} is not a polygon`);
  return found;
}

export type Place = readonly [number, number];

export const pairs = (points: readonly number[]): Place[] =>
  Array.from({ length: points.length / 2 }, (_, i) => [points[2 * i]!, points[2 * i + 1]!]);

export const mapped = (map: Map2, [x, y]: Place): Place => [
  map.a * x + map.c * y + map.e,
  map.b * x + map.d * y + map.f,
];

/** The place `map` puts at `at`. */
export function inverted(map: Map2, [x, y]: Place): Place {
  const area = map.a * map.d - map.b * map.c;
  const [dx, dy] = [x - map.e, y - map.f];
  return [(map.d * dx - map.c * dy) / area, (map.a * dy - map.b * dx) / area];
}

/** The map from the coordinates of each node's own points to those of the drawing. */
export function mapsById(nodes: readonly FrameNode[]): Map<string, Map2> {
  const found = new Map<string, Map2>();
  const walk = (list: readonly FrameNode[], outer: Map2): void => {
    for (const each of list) {
      const map = compose(outer, own(each));
      if (each.id !== null) found.set(each.id, map);
      if (each.type === 'group') walk(each.children, map);
    }
  };
  walk((node(nodes, 'drawing') as Extract<FrameNode, { type: 'group' }>).children, IDENTITY);
  return found;
}

/** The leg's points in its order: up the outer edge (13), down the inner one (10), round the paw. */
export function legEdges(nodes: readonly FrameNode[], leg: 'pen' | 'key') {
  const points = pairs(polygon(nodes, `${leg}-leg-fill-shape`).points);
  return { outer: points.slice(0, 13), inner: points.slice(13, 23) };
}

/** The leg's length from paw to shoulder and how far its elbow stands out, from its two edges. */
export function legOf(nodes: readonly FrameNode[], leg: 'pen' | 'key') {
  const { outer, inner } = legEdges(nodes, leg);
  const share = 0.19;
  const [a, b] = [outer[7]!, inner.at(-5)!];
  expect(a[0]).toBeCloseTo(b[0], 6);
  return { reach: a[0] / share, elbow: Math.abs((a[1] + b[1]) / 4 / (share * (1 - share))) };
}

/** Where the pen's tip belongs for the playfield point (`u`, `v`): the tablet faces who holds it. */
export const tipOf = (u: number, v: number, plane = PEN_PLANE): [number, number] => [
  plane.origin[0] + (1 - u) * plane.across[0] + (1 - v) * plane.down[0],
  plane.origin[1] + (1 - u) * plane.across[1] + (1 - v) * plane.down[1],
];

function luminance(colour: Colour): number {
  const channel = (value: number): number => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b);
}

export function contrast(a: Colour, b: Colour): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

export function colourOf(found: FrameNode): Colour | null {
  if (found.type === 'polygon' && found.stroke !== null && found.stroke !== undefined)
    return (found.fill as Colour | null) ?? found.stroke.colour;
  return 'fill' in found ? (found.fill as Colour | null) : null;
}

export const leaf = (found: FrameNode): FrameNode =>
  found.type === 'group' ? leaf(found.children[0]!) : found;

export function everyNumberFinite(value: unknown, path = 'frame'): string[] {
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [path];
  if (Array.isArray(value))
    return value.flatMap((item, i) => everyNumberFinite(item, `${path}[${i}]`));
  if (value !== null && typeof value === 'object')
    return Object.entries(value).flatMap(([key, item]) =>
      everyNumberFinite(item, `${path}.${key}`),
    );
  return [];
}
