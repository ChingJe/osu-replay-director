import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { devicePlane, keyTop } from '../src/style-packs/builtin/character/desk.ts';
import { HORNS_DESK } from '../src/style-packs/builtin/character/horns-desk.ts';
import { MOUSE as HORNS_MOUSE } from '../src/style-packs/builtin/character/horns-motion.ts';
import { CHARACTER_HORNS } from '../src/style-packs/builtin/character/horns.ts';
import { INK_DESK } from '../src/style-packs/builtin/character/ink-desk.ts';
import { MOUSE as INK_MOUSE } from '../src/style-packs/builtin/character/ink-motion.ts';
import { CHARACTER_INK } from '../src/style-packs/builtin/character/ink.ts';
import { deskOutline } from '../src/style-packs/builtin/character/projection.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { isEnabled } from '../src/style-packs/evaluate.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { resolveOptions } from '../src/styles/option-schema.ts';
import * as character from './character-ink-fixtures.ts';
import type { Place, Press, Stance } from './character-ink-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { framesOf } from './style-pack-run-fixtures.ts';

const { byId, colourOf, contrast, defaultsOf, mapped, mapsById, node, pairs, polygon } = character;

const CHARACTERS = [
  { name: 'Ink', pack: CHARACTER_INK, desk: INK_DESK, hand: INK_MOUSE.hand, paw: 'pen-leg-sock' },
  {
    name: 'Horns',
    pack: CHARACTER_HORNS,
    desk: HORNS_DESK,
    hand: HORNS_MOUSE.hand,
    paw: null,
  },
] as const;

const CORNERS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
] as const;
/** The points of the arm of Horns at which the round end of the hand begins and ends. */
const ROUND_END = [18, 34] as const;
/** The points of the top of the first button along the middle of the mouse, from its front. */
const INNER_EDGE = { first: 10, last: 16 } as const;
/** Where the mouse ends and its buttons begin, in mm in front of the sensor. */
const MOUSE_MM = { rear: -38, seam: 3, front: 34 } as const;
const BUTTONS = ['M1', 'M2'] as const;
const held = (...keys: (1 | 2)[]): Press[] => keys.map((key) => ({ key, down: 0, up: 999 }));

describe.each(CHARACTERS)('$name with a mouse', ({ name, pack, desk, hand, paw }) => {
  const frame = (stance: Stance = {}, device = 'mouse') =>
    character.frame({ ...stance, params: { ...stance.params, device } }, pack);
  const at = (u: number, v: number, stance: Stance = {}) =>
    frame({ cursor: [u * 2 - 1, v * 2 - 1], ...stance });
  const plane = devicePlane(desk, 'mouse');
  const placeOf = (nodes: readonly FrameNode[], id: string): Place => {
    const { x, y } = node(nodes, id);
    return [x, y];
  };
  const outline = (nodes: readonly FrameNode[], id: string): Place[] =>
    pairs(polygon(nodes, id).points).map((p) => mapped(mapsById(nodes).get(id)!, p));
  /** Where the middle of the hand is, from what is drawn of it. */
  const handOf = (nodes: readonly FrameNode[]): Place => {
    if (paw !== null) return placeOf(nodes, paw);
    const arm = outline(nodes, 'pen-arm-skin-shape');
    const [a, b] = ROUND_END.map((i) => arm[i]!) as [Place, Place];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };

  it('has the sensor at the cursor of the frame, on a pad the playfield is turned about on', () => {
    for (const [u, v] of [...CORNERS, [0.3, 0.7]] as const)
      for (const smooth of [
        [-1, -1],
        [1, 1],
      ] as const) {
        const [x, y] = placeOf(at(u, v, { smooth }), 'mouse');
        const [wantX, wantY] = character.tipOf(u, v, plane);
        expect(Math.hypot(x - wantX, y - wantY), `${u},${v}`).toBeLessThan(0.01);
      }
    const [left, right] = [placeOf(at(0, 0.5), 'mouse'), placeOf(at(1, 0.5), 'mouse')];
    const [top, bottom] = [placeOf(at(0.5, 0), 'mouse'), placeOf(at(0.5, 1), 'mouse')];
    expect(left[0]).toBeGreaterThan(right[0] + 100);
    expect(top[1]).toBeGreaterThan(bottom[1] + 60);
  });

  it('stays on the pad with the whole mouse, wherever the cursor is', () => {
    const pad = deskOutline(desk, desk.pad, desk.pad.top);
    const inside = ([x, y]: Place): boolean => {
      const sides = pad.map(([ax, ay], i) => {
        const [bx, by] = pad[(i + 1) % pad.length]!;
        return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      });
      return sides.every((side) => side >= -0.01) || sides.every((side) => side <= 0.01);
    };
    for (const [u, v] of CORNERS)
      for (const point of outline(at(u, v), 'mouse-shadow'))
        expect(inside([point[0] - 9, point[1] - 13]), `${u},${v}: ${point}`).toBe(true);
  });

  it('has the hand fixed on the mouse, short of the front half of both buttons', () => {
    const from = (nodes: readonly FrameNode[]): Place => {
      const [[hx, hy], [mx, my]] = [handOf(nodes), placeOf(nodes, 'mouse')];
      return [hx - mx, hy - my];
    };
    const [x, y] = from(at(0.5, 0.5));
    for (const [u, v] of CORNERS) {
      const [cx, cy] = from(at(u, v));
      expect(Math.hypot(cx - x, cy - y), `${u},${v}`).toBeLessThan(0.1);
    }
    const nodes = at(0.5, 0.5);
    const middle = handOf(nodes);
    for (const key of [1, 2]) {
      const rows = outline(nodes, `mouse-button-${key}-top`).map(
        ([px, py]) => [py, Math.hypot(px - middle[0], py - middle[1]) > hand] as const,
      );
      const ys = rows.map(([row]) => row);
      const half = (Math.min(...ys) + Math.max(...ys)) / 2;
      const front = rows.filter(([row]) => row > half);
      expect(front.length).toBeGreaterThan(3);
      expect(
        front.every(([, clear]) => clear),
        `button ${key}`,
      ).toBe(true);
    }
  });

  it('reaches with the hand to four fifths of the mouse, from its rear', () => {
    const nodes = at(0.5, 0.5);
    const [hx, hy] = handOf(nodes);
    const edge = outline(nodes, 'mouse-button-1-top').slice(INNER_EDGE.first, INNER_EDGE.last + 1);
    const clear = edge.map(([x, y]) => Math.hypot(x - hx, y - hy) - hand).reverse();
    const beyond = clear.findIndex((distance) => distance > 0);
    expect(beyond).toBeGreaterThan(0);
    const [under, out] = [clear[beyond - 1]!, clear[beyond]!];
    const part = (beyond - 1 - under / (out - under)) / (clear.length - 1);
    const { rear, seam, front } = MOUSE_MM;
    expect((seam + (front - seam) * part - rear) / (front - rear)).toBeCloseTo(0.8, 2);
  });

  it('lies over its pad and the keys, under both hands and their sleeves', () => {
    const order = [...byId(frame({ presses: held(1), time: 40 })).keys()];
    const places = (ids: RegExp) => order.flatMap((id, i) => (ids.test(id) ? [i] : []));
    const mouse = places(/^mouse/);
    const below = places(/^(pad|key-[12])/);
    const above = places(/^(pen|key)-(leg|arm)-(?!shad)/);
    for (const found of [mouse, below, above]) expect(found.length).toBeGreaterThan(5);
    expect(Math.max(...below)).toBeLessThan(Math.min(...mouse));
    expect(Math.min(...above)).toBeGreaterThan(Math.max(...mouse));
    if (name === 'Ink') expect(order).toContain('pen-leg-sock-rim');
  });

  it('takes the keys with the other hand while the keys are not named after the mouse', () => {
    for (const key of [1, 2] as const) {
      const ids = byId(frame({ time: 40, presses: held(key) }));
      for (const each of [1, 2] as const) {
        expect(ids.has(`key-${each}-down`), `${key}`).toBe(each === key);
        expect(ids.has(`mouse-button-${each}-down`), `${key}`).toBe(false);
      }
      expect(ids.has('hit')).toBe(true);
    }
  });

  it('clicks with the buttons of the mouse, in the colour of a pressed key, in a play of clicks alone', () => {
    const params = { pressed: '#12ab34' };
    for (const keys of [[1], [2], [1, 2]] as const) {
      const ids = byId(frame({ time: 40, labels: BUTTONS, presses: held(...keys), params }));
      for (const key of [1, 2] as const) {
        const down = (keys as readonly number[]).includes(key);
        expect(ids.has(`mouse-button-${key}-down`), `${key} of ${keys}`).toBe(down);
        expect(ids.has(`mouse-button-${key}-top`), `${key} of ${keys}`).toBe(!down);
        expect(ids.has(`key-${key}-down`)).toBe(false);
        expect(ids.has(`key-${key}-top`)).toBe(true);
        if (down)
          expect(colourOf(ids.get(`mouse-button-${key}-down`)!)).toEqual(
            colourOfHex(params.pressed),
          );
      }
      expect(ids.has('hit')).toBe(false);
    }
    // The first button is at the character's left hand, which is the right side of the picture.
    const nodes = frame({ labels: BUTTONS });
    const middle = (id: string) => {
      const across = outline(nodes, id).map(([x]) => x);
      return (Math.min(...across) + Math.max(...across)) / 2;
    };
    expect(middle('mouse-button-1-top')).toBeGreaterThan(middle('mouse-button-2-top') + 20);
    expect(keyTop(desk, 0, 0)[0]).toBeGreaterThan(keyTop(desk, 1, 0)[0]);
  });

  it('presses the keys on the desk with a tablet, in a play of clicks alone too', () => {
    for (const key of [1, 2] as const) {
      const ids = byId(frame({ time: 40, labels: BUTTONS, presses: held(key) }, 'tablet'));
      for (const each of [1, 2] as const)
        expect(ids.has(`key-${each}-down`), `${each} of ${key}`).toBe(each === key);
      expect(ids.has('hit')).toBe(true);
    }
  });

  it('presses a button into the mouse, the hand with it and the mouse not', () => {
    const [up, down] = [[], held(1)].map((presses) =>
      frame({ time: 40, labels: BUTTONS, presses }),
    ) as [FrameNode[], FrameNode[]];
    expect(placeOf(down, 'mouse')).toEqual(placeOf(up, 'mouse'));
    expect(handOf(down)[1] - handOf(up)[1]).toBeCloseTo(3, 1);
    const top = (nodes: FrameNode[], id: string) =>
      Math.min(...outline(nodes, id).map(([, y]) => y));
    expect(top(down, 'mouse-button-1-down')).toBeGreaterThan(top(up, 'mouse-button-1-top') + 4);
  });

  it('leaves the other hand at rest beside the keys while the mouse clicks', () => {
    const presses: Press[] = [
      { key: 1, down: 100, up: 160 },
      { key: 2, down: 180, up: 240 },
      { key: 1, down: 260, up: 400 },
    ];
    const rest =
      name === 'Ink' ? ['key-leg-sock', 'key-leg-fill'] : ['key-arm-skin', 'key-arm-sleeve'];
    const still = frame({ time: 0, labels: BUTTONS, presses: [] });
    for (const time of [90, 130, 170, 200, 250, 300, 500]) {
      const nodes = frame({ time, labels: BUTTONS, presses });
      // The cat breathes with the clock, its shoulders too: its paw lies still.
      if (name === 'Ink')
        expect(placeOf(nodes, rest[0]!), `${time}`).toEqual(placeOf(still, rest[0]!));
      else for (const id of rest) expect(node(nodes, id), `${time}`).toEqual(node(still, id));
    }
  });

  it('draws the same after a change to the mouse and back, and changes nothing but what is held', () => {
    for (const labels of [undefined, BUTTONS]) {
      const stance = {
        time: 130,
        cursor: [0.4, -0.7],
        presses: held(2),
        ...(labels && { labels }),
      } as const;
      const tablet = frame(stance, 'tablet');
      expect(character.frame(stance, pack)).toEqual(tablet);
      expect(byId(tablet).has('mouse')).toBe(false);
      expect(byId(tablet).has('pad-place')).toBe(false);
      const mouse = byId(frame(stance));
      for (const gone of ['tablet-place', 'pen']) expect(mouse.has(gone), gone).toBe(false);
    }
    const stance = { time: 60, cursor: [0.4, -0.7], presses: held(2) } as const;
    const [tablet, mouse] = [byId(frame(stance, 'tablet')), byId(frame(stance))];
    const same =
      name === 'Ink'
        ? ['tail', 'head-lean', 'eyes', 'key-leg-fill', 'key-leg-sock']
        : ['head-back', 'body', 'head-front', 'key-arm-skin', 'key-arm-sleeve'];
    for (const id of [...same, 'desk-top', 'desk-side', 'key-1', 'key-2-down', 'hit']) {
      expect(tablet.has(id), id).toBe(true);
      expect(mouse.get(id), id).toEqual(tablet.get(id));
    }
  });

  it('fills the mouse and its pad with exactly the colours picked, each with an edge of its own', () => {
    const ids = byId(frame({ params: { mouse: '#10e0a0', pad: '#a010e0' } }));
    for (const id of ['mouse-top', 'mouse-button-1-top', 'mouse-button-2-top'])
      expect(colourOf(ids.get(id)!), id).toEqual(colourOfHex('#10e0a0'));
    expect(colourOf(character.leaf(ids.get('pad-top')!))).toEqual(colourOfHex('#a010e0'));
    for (const hex of [
      '#000000',
      '#16171c',
      '#808080',
      '#c4ced9',
      '#ffffff',
      '#ff0000',
      '#00ff00',
    ]) {
      const params = { mouse: hex, pad: hex, desk: hex, pressed: hex };
      const same = byId(frame({ time: 40, params, labels: BUTTONS, presses: held(2) }));
      for (const id of ['mouse-line', 'mouse-side', 'mouse-gap', 'mouse-wheel', 'pad-seam']) {
        const drawn = colourOf(character.leaf(same.get(id)!))!;
        expect(contrast(drawn, colourOfHex(hex)!), `${id} of ${hex}`).toBeGreaterThan(1.2);
      }
      const down = polygon([...same.values()], 'mouse-button-2-down');
      expect(contrast(down.stroke!.colour, colourOfHex(hex)!), hex).toBeGreaterThan(1.4);
    }
  });

  it('greys out the two rows the device has no use for, and keeps them in the list', () => {
    const rows = (pack.params ?? []).filter(({ group }) => group === 'Desk');
    const off = (device: string) =>
      rows
        .filter((row) => row.enabledIf !== undefined && !isEnabled(row.enabledIf, { device }))
        .map(({ label }) => label);
    expect(off('tablet')).toEqual(['Mouse pad', 'Mouse']);
    expect(off('mouse')).toEqual(['Tablet', 'Pen']);
  });

  it('draws a frame the same whether it is drawn alone or after the frames before it', () => {
    const presses: Press[] = Array.from({ length: 10 }, (_, i) => ({
      key: i % 2 === 0 ? 1 : 2,
      down: 40 + i * 85,
      up: 90 + i * 85,
    }));
    const play = character.playOf(presses);
    for (const labels of [['K1', 'K2'], BUTTONS] as const) {
      const poseAt = (time: number): Stance => ({
        time,
        labels,
        cursor: [Math.sin(time / 170) * 0.9, Math.cos(time / 230) * 0.8],
        smooth: (axis, ms) => Math.sin((time - ms) / (axis === 'x' ? 170 : 230)) * 0.7,
        presses,
        params: { device: 'mouse' },
      });
      const times = Array.from({ length: 50 }, (_, i) => i * 16);
      const played = framesOf(
        pack,
        times.map((time) => character.inputOf(poseAt(time), play, pack)),
      );
      for (const time of [times[17]!, times.at(-1)!])
        expect(played[times.indexOf(time)], `${time}`).toEqual(character.frame(poseAt(time), pack));
    }
  });

  it('draws the whole of it with no cursor and no keys', () => {
    const nodes = frame({ cursor: null, presses: null });
    expect(character.everyNumberFinite(nodes)).toEqual([]);
    for (const id of ['mouse-top', 'mouse-button-1-top', 'pad-top', 'key-1', 'key-2'])
      expect(byId(nodes).has(id), id).toBe(true);
  });
});

describe('clips of a character with a device', () => {
  const both = timeline({
    video: ['a', 'b'].map((id) =>
      videoTrack(`track-${id}`, [
        element(id, 'character', 0, 1000, { styleId: 'builtin:character.ink' }),
      ]),
    ),
  });
  const set = (line: EditTimeline, clips: string[], key: string, value: string) =>
    ok(line, { op: 'setLook', clips, option: { key, value } }).timeline;
  const optionsOf = (line: EditTimeline, id: string) =>
    (clipOf(line, id) as ElementClip).options as Record<string, string>;
  const drawn = (line: EditTimeline, id: string) =>
    character.frame({ params: optionsOf(line, id) });

  it('have a device of their own: a mouse for one leaves the other, and its picture, as they were', () => {
    const edited = set(both, ['a'], 'device', 'mouse');
    expect(clipOf(edited, 'b')).toEqual(clipOf(both, 'b'));
    expect(drawn(edited, 'b')).toEqual(drawn(both, 'b'));
    expect(byId(drawn(edited, 'a')).has('mouse')).toBe(true);
    const { device, ...others } = optionsOf(edited, 'a');
    expect(device).toBe('mouse');
    expect(others).toEqual(
      Object.fromEntries(Object.entries(optionsOf(both, 'a')).filter(([key]) => key !== 'device')),
    );
    for (const id of ['a', 'b'])
      expect(optionsOf(set(both, ['a', 'b'], 'device', 'mouse'), id).device).toBe('mouse');
  });

  it('keep the colours of both devices, whichever is held', () => {
    const colours = { tablet: '#102030', pen: '#405060', pad: '#708090', mouse: '#a0b0c0' };
    const painted = Object.entries({ ...colours, device: 'tablet' }).reduce(
      (line, [key, value]) => set(line, ['a'], key, value),
      both,
    );
    const back = set(set(painted, ['a'], 'device', 'mouse'), ['a'], 'device', 'tablet');
    expect(optionsOf(back, 'a')).toEqual(optionsOf(painted, 'a'));
    expect(optionsOf(back, 'a')).toMatchObject(colours);
    expect(drawn(back, 'a')).toEqual(drawn(painted, 'a'));
  });

  it('hold the pen when they were stored before there was a device', () => {
    for (const { pack } of CHARACTERS) {
      const stored = Object.fromEntries(
        Object.entries(defaultsOf(pack)).filter(
          ([key]) => !['device', 'pad', 'mouse'].includes(key),
        ),
      );
      const style = BUILTIN_STYLES.get(pack.id)!;
      const { values, issues } = resolveOptions(style.options, stored);
      expect(issues).toEqual([]);
      expect(values).toEqual(defaultsOf(pack));
    }
  });
});
