import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { CHARACTER_INK } from '../src/style-packs/builtin/character/ink.ts';
import { PEN_PLANE } from '../src/style-packs/builtin/character/desk.ts';
import { PEN_HOLD } from '../src/style-packs/builtin/character/ink-motion.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { PackEvent, PackPlayData, ValueTrack } from '../src/style-packs/run/play-data.ts';
import type { PackCursor } from '../src/style-packs/run/scope.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour, Value } from '../src/style-packs/run/values.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { ELEMENT_TYPE_INFO, ELEMENT_TYPES } from '../src/styles/element-types.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, framesOf, playData } from './style-pack-run-fixtures.ts';
import type { FrameInput } from './style-pack-run-fixtures.ts';

interface Press {
  key: 1 | 2;
  down: number;
  up: number;
}

interface Stance {
  time?: number;
  cursor?: readonly [number, number] | null;
  smooth?: readonly [number, number] | ((axis: 'x' | 'y', ms: number) => number);
  presses?: readonly Press[] | null;
  params?: Record<string, string>;
}

const DEFAULTS = Object.fromEntries(
  (CHARACTER_INK.params ?? []).map((param) => [param.key, String(param.default)]),
);

function playOf(presses: readonly Press[]) {
  const events: Record<string, PackEvent[]> = { 'key.down': [], 'key.up': [] };
  const tracks: Record<string, ValueTrack> = {};
  for (const key of [1, 2] as const) {
    const own = presses.filter((press) => press.key === key).sort((a, b) => a.down - b.down);
    tracks[`k${key}.count`] = {
      initial: 0,
      times: own.map((press) => press.down),
      values: own.map((_, index) => index + 1),
    };
  }
  for (const press of [...presses].sort((a, b) => a.down - b.down)) {
    events['key.down']!.push({ time: press.down, data: { key: press.key } });
    events['key.up']!.push({ time: press.up, data: { key: press.key } });
  }
  events['key.up']!.sort((a, b) => a.time - b.time);
  return playData(events, tracks);
}

function inputOf(stance: Stance, play?: PackPlayData | null): FrameInput {
  const time = stance.time ?? 0;
  const values: Record<string, Value> = { time };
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
  if (presses !== null) {
    for (const key of [1, 2] as const) {
      const own = presses.filter((press) => press.key === key);
      values[`k${key}.pressed`] = own.some((press) => press.down <= time && time < press.up);
      values[`k${key}.count`] = own.filter((press) => press.down <= time).length;
    }
  }
  const params = Object.fromEntries(
    Object.entries({ ...DEFAULTS, ...stance.params }).map(([key, hex]) => [key, colourOfHex(hex)!]),
  );
  return {
    time,
    values,
    params,
    cursor: packCursor,
    play: play !== undefined ? play : presses === null ? null : playOf(presses),
  };
}

const frame = (stance: Stance = {}): FrameNode[] => frameOf(CHARACTER_INK, inputOf(stance));

function byId(nodes: readonly FrameNode[]): Map<string, FrameNode> {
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

function node(nodes: readonly FrameNode[], id: string): FrameNode {
  const found = byId(nodes).get(id);
  if (found === undefined) throw new Error(`no node ${id}`);
  return found;
}

function polygon(nodes: readonly FrameNode[], id: string) {
  const found = node(nodes, id);
  if (found.type !== 'polygon') throw new Error(`${id} is not a polygon`);
  return found;
}

/** The length from the paw to the shoulder, and how far the elbow stands out of that line. */
function legOf(nodes: readonly FrameNode[], leg: 'pen' | 'key') {
  const { points } = polygon(nodes, `${leg}-leg-line`);
  const middle = Math.floor(points.length / 4) * 2;
  return { reach: points.at(-2)!, elbow: (points[middle + 1]! - points[1]!) * 2 };
}

const tipOf = (u: number, v: number): [number, number] => [
  PEN_PLANE.origin[0] + u * PEN_PLANE.across[0] + v * PEN_PLANE.down[0],
  PEN_PLANE.origin[1] + u * PEN_PLANE.across[1] + v * PEN_PLANE.down[1],
];

function luminance(colour: Colour): number {
  const channel = (value: number): number => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b);
}

function contrast(a: Colour, b: Colour): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

function colourOf(found: FrameNode): Colour | null {
  if (found.type === 'polygon' && found.stroke !== null && found.stroke !== undefined)
    return (found.fill as Colour | null) ?? found.stroke.colour;
  return 'fill' in found ? (found.fill as Colour | null) : null;
}

function everyNumberFinite(value: unknown, path = 'frame'): string[] {
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [path];
  if (Array.isArray(value))
    return value.flatMap((item, i) => everyNumberFinite(item, `${path}[${i}]`));
  if (value !== null && typeof value === 'object')
    return Object.entries(value).flatMap(([key, item]) =>
      everyNumberFinite(item, `${path}.${key}`),
    );
  return [];
}

describe('the character element', () => {
  it('is an info element drawn by Ink, placed at the right below the keys, in no preset', () => {
    expect(ELEMENT_TYPES).toContain('character');
    expect(ELEMENT_TYPE_INFO.character.group).toBe('info');
    expect(ELEMENT_TYPE_INFO.character.defaultStyle).toBe('builtin:character.ink');
    expect(BUILTIN_STYLES.get('builtin:character.ink')?.type).toBe('character');
    const { box, place } = CHARACTER_INK;
    expect(box).toMatchObject({ width: 380, height: 330 });
    expect(place!.x).toBeGreaterThan(1920 / 2);
    expect(place!.x + box.width).toBeLessThanOrEqual(1920);
    expect(place!.y + box.height).toBeLessThanOrEqual(1080);
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      expect(JSON.stringify(preset), preset.id).not.toContain('"character"');
    }
  });

  it('is made only of the public format: the same pack passes as a user pack', () => {
    const own = { ...CHARACTER_INK, id: 'mine:character.ink' };
    const result = validateStylePack(own, ['style.json']);
    expect(result.ok ? [] : result.errors.map(formatStylePackError)).toEqual([]);
    expect(JSON.stringify(CHARACTER_INK.root)).not.toContain('builtin:');
  });

  it('is refused by a pack of a format version before 6, naming the one it needs', () => {
    const plain = (formatVersion: number) => ({
      ...minimalPack(),
      formatVersion,
      id: 'test:character.plain',
      type: 'character',
      root: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: '#000000' }],
    });
    const problems = (pack: Record<string, unknown>) => {
      const result = validateStylePack(pack, ['style.json']);
      return result.ok ? [] : result.errors.map(formatStylePackError);
    };
    expect(problems(plain(6))).toEqual([]);
    for (const version of [1, 2, 3, 4, 5]) {
      expect(problems(plain(version))).toEqual([
        `type: needs formatVersion 6 or later (this pack says ${version})`,
      ]);
    }
  });

  it('has a colour row for each part, the cat and the desk under their own headings', () => {
    const rows = (CHARACTER_INK.params ?? []).map((param) => [
      param.group,
      param.label,
      param.kind,
    ]);
    expect(rows).toEqual([
      ['Cat', 'Body', 'colour'],
      ['Cat', 'Outline', 'colour'],
      ['Cat', 'Eyes', 'colour'],
      ['Cat', 'Paws', 'colour'],
      ['Desk', 'Desk', 'colour'],
      ['Desk', 'Tablet', 'colour'],
      ['Desk', 'Keys', 'colour'],
      ['Desk', 'Pressed key', 'colour'],
      ['Desk', 'Pen', 'colour'],
    ]);
  });
});

describe('how Ink moves', () => {
  it('puts the pen tip on the cursor of the frame, whatever the smoothed cursor says', () => {
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
      [0.3, 0.7],
    ] as const) {
      for (const smooth of [
        [-1, -1],
        [1, 1],
      ] as const) {
        const pen = node(frame({ cursor: [u * 2 - 1, v * 2 - 1], smooth }), 'pen');
        const [x, y] = tipOf(u, v);
        expect(pen.x, `${u},${v}`).toBeCloseTo(x, 2);
        expect(pen.y, `${u},${v}`).toBeCloseTo(y, 2);
      }
    }
  });

  it('turns the head and the gaze with the smoothed cursor only', () => {
    const lean = (stance: Stance) => {
      const nodes = frame(stance);
      const eyes = node(nodes, 'eyes');
      const look = node(nodes, 'left-eye-look');
      return [eyes.rotation, eyes.translate, look.translate];
    };
    const still = lean({ cursor: [-0.8, -0.8], smooth: [0.4, 0.2] });
    expect(lean({ cursor: [0.8, 0.8], smooth: [0.4, 0.2] })).toEqual(still);
    expect(lean({ cursor: [-0.8, -0.8], smooth: [-0.4, 0.6] })).not.toEqual(still);
  });

  it('turns the gaze over a shorter window than the head, so the gaze leads', () => {
    const from = [-0.7, 0.6] as const;
    const to = [0.5, -0.4] as const;
    const behind = (axis: 'x' | 'y', ms: number) => {
      const i = axis === 'x' ? 0 : 1;
      return to[i] + (from[i] - to[i]) * Math.min(1, ms / 1000);
    };
    const at = (ms: number) => [behind('x', ms), behind('y', ms)] as const;
    const parts = (smooth: NonNullable<Stance['smooth']>) => {
      const nodes = frame({ cursor: to, smooth });
      const eyes = node(nodes, 'eyes');
      return {
        head: [eyes.rotation, eyes.translate],
        gaze: node(nodes, 'left-eye-look').translate,
      };
    };
    const moving = parts(behind);
    const byGaze = parts(at(255));
    const byHead = parts(at(540));
    expect(moving.gaze).toEqual(byGaze.gaze);
    expect(moving.head).toEqual(byHead.head);
    expect(moving.gaze).not.toEqual(byHead.gaze);
    expect(moving.head).not.toEqual(byGaze.head);
  });

  it('draws a key down and pressed exactly on the frames it is held', () => {
    const presses: Press[] = [
      { key: 1, down: 100, up: 103 },
      { key: 2, down: 102, up: 140 },
    ];
    for (let time = 95; time < 150; time++) {
      const ids = byId(frame({ time, presses }));
      for (const press of presses) {
        const held = press.down <= time && time < press.up;
        expect(ids.has(`key-${press.key}-down`), `key ${press.key} at ${time}`).toBe(held);
        expect(ids.has(`key-${press.key}`), `key ${press.key} at ${time}`).toBe(!held);
      }
    }
  });

  it('keeps the paw between the keys in fast alternating presses, leaning to the held one', () => {
    const slowly: Press[] = [
      { key: 1, down: 0, up: 60 },
      { key: 2, down: 1000, up: 1060 },
    ];
    const atOne = node(frame({ time: 30, presses: slowly }), 'key-leg-fill').x;
    const atTwo = node(frame({ time: 1030, presses: slowly }), 'key-leg-fill').x;
    const middle = (atOne + atTwo) / 2;
    const fast: Press[] = Array.from({ length: 20 }, (_, i) => ({
      key: i % 2 === 0 ? 1 : 2,
      down: i * 70,
      up: i * 70 + 40,
    }));
    const onOne = node(frame({ time: 10 * 70 + 10, presses: fast }), 'key-leg-fill').x;
    const onTwo = node(frame({ time: 11 * 70 + 10, presses: fast }), 'key-leg-fill').x;
    expect(Math.abs(onOne - middle)).toBeLessThan(Math.abs(atOne - middle) / 2);
    expect(Math.abs(onTwo - middle)).toBeLessThan(Math.abs(atTwo - middle) / 2);
    expect(Math.sign(onOne - onTwo)).toBe(Math.sign(atOne - atTwo));
  });

  it('forgets a press of a key 240 ms after it, so the next press of that key is timed alone', () => {
    const later: Press[] = [
      { key: 1, down: 300, up: 500 },
      { key: 2, down: 200, up: 500 },
    ];
    const paw = (presses: readonly Press[]) => {
      const nodes = frame({ time: 330, presses });
      return [node(nodes, 'key-leg-fill'), node(nodes, 'eyes')];
    };
    expect(paw([{ key: 1, down: 0, up: 100 }, ...later])).toEqual(paw(later));
  });

  it('blinks and breathes by the clock alone', () => {
    const shut = (stance: Stance): number[] => {
      const times: number[] = [];
      for (let time = 0; time < 2700; time += 5) {
        if (byId(frame({ ...stance, time })).has('left-eye-shut')) times.push(time);
      }
      return times;
    };
    const plain = shut({});
    expect(plain.length).toBe(24);
    expect(plain.at(-1)! - plain[0]!).toBe(115);
    expect(shut({ cursor: [0.9, -0.4], presses: [{ key: 1, down: 0, up: 5000 }] })).toEqual(plain);
    const body = (time: number) =>
      node(frame({ time: time + plain.at(-1)! + 5 }), 'body').translate;
    expect(body(5000)).toEqual(body(0));
    expect(body(1250)).not.toEqual(body(0));
  });

  it('draws a frame the same whether it is drawn alone or after the frames before it', () => {
    const presses: Press[] = Array.from({ length: 12 }, (_, i) => ({
      key: i % 3 === 0 ? 2 : 1,
      down: 40 + i * 85,
      up: 40 + i * 85 + 50,
    }));
    const play = playOf(presses);
    const poseAt = (time: number): Stance => ({
      time,
      cursor: [Math.sin(time / 170) * 0.9, Math.cos(time / 230) * 0.8],
      smooth: (axis, ms) => Math.sin((time - ms) / (axis === 'x' ? 170 : 230)) * 0.7,
      presses,
    });
    const times = Array.from({ length: 70 }, (_, i) => i * 16);
    const played = framesOf(
      CHARACTER_INK,
      times.map((time) => inputOf(poseAt(time), play)),
    );
    for (const at of [times[23]!, times.at(-1)!])
      expect(played[times.indexOf(at)], `${at}`).toEqual(frame(poseAt(at)));
  });

  it('draws a whole cat with no cursor and no keys', () => {
    const nodes = frame({ cursor: null, presses: null });
    expect(everyNumberFinite(nodes)).toEqual([]);
    const ids = byId(nodes);
    for (const id of ['body', 'body-rim', 'pen', 'pen-leg-fill', 'key-leg-fill', 'key-1', 'key-2'])
      expect(ids.has(id), id).toBe(true);
    const pen = node(nodes, 'pen');
    expect(pen.x).toBeGreaterThan(tipOf(0, 0)[0]);
    expect(pen.x).toBeLessThan(tipOf(1, 0)[0]);
  });

  it('keeps both bones of each front leg the same length and the pen in the paw', () => {
    const corners = [
      [-0.1, -0.1],
      [1.1, -0.1],
      [-0.1, 1.1],
      [1.1, 1.1],
    ] as const;
    const samples: [number, number, number, number][] = corners.map(([u, v]) => [
      u,
      v,
      u < 0.5 ? 1 : -1,
      v < 0.5 ? 1 : -1,
    ]);
    for (let i = 0; i < 60; i++) {
      samples.push([
        ((i * 37) % 60) / 50 - 0.1,
        ((i * 23) % 60) / 50 - 0.1,
        ((i * 11) % 60) / 30 - 1,
        ((i * 41) % 60) / 30 - 1,
      ]);
    }
    samples.forEach(([u, v, sx, sy], i) => {
      const presses: Press[] = i % 3 === 0 ? [] : [{ key: i % 3 === 1 ? 1 : 2, down: 0, up: 9999 }];
      const nodes = frame({ cursor: [u * 2 - 1, v * 2 - 1], smooth: [sx, sy], presses, time: 100 });
      for (const leg of ['pen', 'key'] as const) {
        const { reach, elbow } = legOf(nodes, leg);
        expect(reach, `${leg} ${i}`).toBeLessThan(397);
        expect(Math.hypot(reach / 2, elbow), `${leg} ${i}`).toBeCloseTo(200, 1);
      }
      const paw = node(nodes, 'pen-leg-fill');
      const pen = node(nodes, 'pen');
      expect(pen.x - paw.x, `${i}`).toBeCloseTo(PEN_HOLD, 6);
      expect(pen.y - paw.y, `${i}`).toBeCloseTo(PEN_HOLD, 6);
    });
  });
});

describe('the colours of Ink', () => {
  it('fills a part with exactly the colour of its row', () => {
    const picked: Record<string, [string, string]> = {
      body: ['#203040', 'body-1'],
      outline: ['#405060', 'body-1-rim'],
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

  it('keeps an edge between parts given the same colour', () => {
    for (const grey of ['#16171c', '#808080', '#f4f4f4']) {
      const all = { body: grey, eyes: grey, paws: grey, desk: grey, pressed: grey };
      const ids = byId(frame({ params: all, presses: [{ key: 1, down: 0, up: 99 }], time: 20 }));
      const same = colourOfHex(grey)!;
      for (const id of ['left-eye-edge', 'pen-leg-sock-edge', 'hit']) {
        const found = ids.get(id);
        expect(found, `${id} on ${grey}`).toBeDefined();
        const drawn =
          found!.type === 'group'
            ? colourOf((found as Extract<FrameNode, { type: 'group' }>).children[0]!)
            : colourOf(found!);
        expect(contrast(drawn!, same), `${id} on ${grey}`).toBeGreaterThan(1.3);
      }
    }
  });
});

describe('the outline of Ink', () => {
  function largestTurn(points: readonly number[]): number {
    let largest = 0;
    for (let i = 2; i + 3 < points.length; i += 2) {
      const before = Math.atan2(points[i + 1]! - points[i - 1]!, points[i]! - points[i - 2]!);
      const after = Math.atan2(points[i + 3]! - points[i + 1]!, points[i + 2]! - points[i]!);
      const turn = Math.abs(((after - before + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      largest = Math.max(largest, (turn * 180) / Math.PI);
    }
    return largest;
  }

  it('bends the tail smoothly, with no segment long enough to show as a straight piece', () => {
    const swing = (2 * Math.PI) / 0.1116;
    for (let step = 0; step < 24; step += 1) {
      const time = (step * swing) / 24;
      const { points } = polygon(frame({ time }), 'tail-fill');
      expect(largestTurn(points), `at ${time}`).toBeLessThan(8);
    }
  });
});

describe('the white paws of Ink', () => {
  it('covers the edge of the paw beneath with the white, so no dark seam rings it', () => {
    for (const leg of ['pen', 'key'] as const) {
      const nodes = frame({ presses: [{ key: 1, down: 0, up: 99 }], time: 20 });
      const paw = node(nodes, `${leg}-leg-paw`);
      if (paw.type !== 'ellipse') throw new Error('the paw is not an ellipse');
      const { points } = polygon(nodes, `${leg}-leg-sock-paw`);
      const reach = Math.max(
        ...points.flatMap((_, i) => (i % 2 ? [] : [Math.hypot(points[i]!, points[i + 1]!)])),
      );
      expect(reach, leg).toBeGreaterThan(paw.width / 2 + 1);
      expect(reach, leg).toBeLessThan(paw.width / 2 + 4);
    }
  });

  it('ends the white in a slight curve, its middle nearer the toes than its sides', () => {
    const { points } = polygon(frame({ params: { paws: DEFAULTS.body! } }), 'pen-leg-sock-edge');
    const middle = points[Math.floor(points.length / 4) * 2]!;
    expect(middle - points[0]!).toBeGreaterThan(4);
    expect(middle - points.at(-2)!).toBeGreaterThan(4);
  });
});
