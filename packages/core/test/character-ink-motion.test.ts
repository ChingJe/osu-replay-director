import { describe, expect, it } from 'vitest';
import { CHARACTER_INK } from '../src/style-packs/builtin/character/ink.ts';
import { PEN_HOLD } from '../src/style-packs/builtin/character/ink-motion.ts';
import { own } from '../src/style-folders/frame-affine.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import {
  byId,
  everyNumberFinite,
  frame,
  inputOf,
  inverted,
  legOf,
  node,
  pairs,
  playOf,
  polygon,
  tipOf,
} from './character-ink-fixtures.ts';
import type { Press, Stance } from './character-ink-fixtures.ts';
import { framesOf, programOf } from './style-pack-run-fixtures.ts';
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

  it('moves the pen, the gaze and the head as the cat facing us would: right to our left, up toward us', () => {
    const at = (x: number, y: number) => {
      const nodes = frame({ cursor: [x, y] });
      const [gazeX, gazeY] = node(nodes, 'left-eye-look').translate!;
      const [headX, headY] = node(nodes, 'eyes').translate!;
      const pen = node(nodes, 'pen');
      return { pen: [pen.x, pen.y], gaze: [gazeX, gazeY], head: [headX, headY] };
    };
    const [left, right, top, bottom] = [at(-1, 0), at(1, 0), at(0, -1), at(0, 1)];
    for (const part of ['pen', 'gaze', 'head'] as const) {
      expect(left[part][0], part).toBeGreaterThan(right[part][0]! + 20);
      expect(top[part][1], part).toBeGreaterThan(bottom[part][1]! + 5);
    }
  });

  it('has the first key at the left hand of the cat, the right one of the picture', () => {
    const paw = (key: 1 | 2) =>
      node(frame({ time: 300, presses: [{ key, down: 0, up: 999 }] }), 'key-leg-fill').x;
    const nodes = frame();
    const middle = (id: string) => {
      const across = pairs(polygon(nodes, id).points).map(([x]) => x);
      return (Math.min(...across) + Math.max(...across)) / 2;
    };
    expect(middle('key-1-top')).toBeGreaterThan(middle('key-2-top') + 80);
    expect(paw(1)).toBeGreaterThan(paw(2) + 60);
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

  /** The middle of the key paw, on every frame at 60 fps of the first `length` ms of `presses`. */
  function pawPath(presses: readonly Press[], length: number, rate = 1) {
    const play = playOf(presses, rate);
    const times = Array.from({ length: Math.floor((length * 60) / 1000) }, (_, i) => (i * 50) / 3);
    const drawn = framesOf(
      CHARACTER_INK,
      times.map((time) => inputOf({ time: time * rate, presses }, play)),
    );
    return drawn.map((nodes, i) => {
      const { x, y } = node(nodes, 'key-leg-fill');
      const from = i === 0 ? Number.NEGATIVE_INFINITY : times[i - 1]! * rate;
      const pressed = presses.some(({ down }) => down > from && down <= times[i]! * rate);
      return { time: times[i]!, x, y, pressed };
    });
  }

  /** The farthest the paw moves on a frame on which no key went down. */
  const farthestUnpressed = (path: ReturnType<typeof pawPath>): number =>
    Math.max(
      ...path.map(({ x, y, pressed }, i) =>
        i === 0 || pressed ? 0 : Math.hypot(x - path[i - 1]!.x, y - path[i - 1]!.y),
      ),
    );

  const pawAt = (time: number, presses: readonly Press[]) =>
    node(frame({ time, presses }), 'key-leg-fill');

  /** The left, right, top and bottom of a polygon that is not in a group of its own place. */
  function boundsOf(nodes: readonly FrameNode[], id: string) {
    const points = pairs(polygon(nodes, id).points);
    const [across, down] = [points.map(([x]) => x), points.map(([, y]) => y)];
    return {
      left: Math.min(...across),
      right: Math.max(...across),
      top: Math.min(...down),
      bottom: Math.max(...down),
    };
  }

  it('sinks the key held into the desk', () => {
    for (const key of [1, 2] as const) {
      const up = boundsOf(frame(), `key-${key}-top`);
      const down = boundsOf(
        frame({ time: 400, presses: [{ key, down: 0, up: 999 }] }),
        `key-${key}-down-top`,
      );
      expect(down.top - up.top, `key ${key}`).toBeGreaterThan(12);
      expect(down.left, `key ${key}`).toBeCloseTo(up.left, 6);
    }
  });

  it('draws the lines of a tap for a moment, in front of the key that was tapped', () => {
    const hits = (time: number, presses: readonly Press[]) =>
      [...byId(frame({ time, presses })).keys()].filter((id) => /^hit-[a-z]+$/.test(id));
    const tap = (key: 1 | 2): Press => ({ key, down: 0, up: 999 });
    const [first, second] = ([1, 2] as const).map((key) => {
      const group = key === 1 ? 'hit-first' : 'hit-second';
      expect(hits(20, [tap(key)]), group).toEqual([group]);
      expect(hits(150, [tap(key)]), group).toEqual([]);
      const nodes = frame({ time: 20, presses: [tap(key)] });
      const line = boundsOf(nodes, `${group}-2`);
      const top = boundsOf(nodes, `key-${key}-down-top`);
      return { left: line.left - top.left, front: line.bottom - top.bottom };
    });
    expect(first!.front).toBeGreaterThan(0);
    expect(second!.left).toBeCloseTo(first!.left, 0);
    expect(second!.front).toBeCloseTo(first!.front, 0);
    expect(hits(20, [tap(1), tap(2)])).toEqual(['hit-both']);
    expect(hits(20, [])).toEqual([]);
  });

  it('turns the shoulders with the head: each slides along one line of the body', () => {
    for (const leg of ['pen', 'key'] as const) {
      const shoulders = [-1, -0.5, 0, 0.5, 1].flatMap((x) =>
        [-1, 0, 1].map((y): readonly [number, number] => {
          const nodes = frame({ cursor: [-x, -y], smooth: [x, y] });
          const paw = node(nodes, `${leg}-leg-fill`);
          const angle = (paw.rotation * Math.PI) / 180;
          const { reach } = legOf(nodes, leg);
          const at = [paw.x + reach * Math.cos(angle), paw.y + reach * Math.sin(angle)] as const;
          return inverted(own(node(nodes, 'eyes')), at);
        }),
      );
      const [start, end] = [
        shoulders.reduce((a, b) => (b[1] < a[1] ? b : a)),
        shoulders.reduce((a, b) => (b[1] > a[1] ? b : a)),
      ];
      const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
      for (const [x, y] of shoulders) {
        const off =
          ((end[0] - start[0]) * (y - start[1]) - (end[1] - start[1]) * (x - start[0])) / length;
        expect(Math.abs(off), leg).toBeLessThan(1);
      }
    }
  });

  it('stays at the key let go of, the first or the second, and rises there', () => {
    const [first, second] = ([1, 2] as const).map((key) => {
      const presses: Press[] = [
        { key: key === 1 ? 2 : 1, down: 0, up: 100 },
        { key, down: 1000, up: 1300 },
      ];
      const held = pawAt(1299, presses);
      const justUp = pawAt(1300, presses);
      expect(Math.hypot(justUp.x - held.x, justUp.y - held.y), `key ${key}`).toBeLessThan(5);
      expect(pawAt(1360, presses).y, `key ${key}`).toBeLessThan(held.y - 5);
      expect(pawAt(1900, presses).y, `key ${key}`).toBeLessThan(held.y - 25);
      return pawAt(1360, presses).x;
    });
    expect(first! - second!).toBeGreaterThan(50);
  });

  it('lies on the key it holds', () => {
    for (const key of [1, 2] as const) {
      const nodes = frame({ time: 400, presses: [{ key, down: 0, up: 999 }] });
      const top = pairs(polygon(nodes, `key-${key}-down-top`).points);
      const middle = [0, 1].map((axis) => {
        const all = top.map((point) => point[axis]!);
        return (Math.min(...all) + Math.max(...all)) / 2;
      });
      const paw = node(nodes, 'key-leg-fill');
      expect(Math.abs(paw.x - middle[0]!), `key ${key}`).toBeLessThan(30);
      expect(middle[1]! - paw.y, `key ${key}`).toBeGreaterThan(20);
      expect(middle[1]! - paw.y, `key ${key}`).toBeLessThan(50);
    }
  });

  it('is between two keys held, and glides to the one still held when the other goes up', () => {
    for (const [kept, lifted] of [
      [1, 2],
      [2, 1],
    ] as const) {
      for (const keptFirst of [true, false]) {
        const presses: Press[] = [
          { key: kept, down: keptFirst ? 0 : 500, up: 3000 },
          { key: lifted, down: keptFirst ? 500 : 0, up: 1000 },
        ];
        const name = `key ${kept} kept, pressed ${keptFirst ? 'first' : 'last'}`;
        const alone = pawAt(2000, [{ key: kept, down: 0, up: 3000 }]).x;
        const other = pawAt(2000, [{ key: lifted, down: 0, up: 3000 }]).x;
        const between = pawAt(999, presses).x;
        expect(between, name).toBeCloseTo((alone + other) / 2, 6);
        const glide = [1000, 1020, 1040, 1060, 1080, 1100].map((time) => pawAt(time, presses).x);
        const steps = glide.map(
          (x, i) => (x - (glide[i - 1] ?? between)) * Math.sign(alone - other),
        );
        expect(Math.min(...steps), name).toBeGreaterThanOrEqual(0);
        expect(Math.max(...steps), name).toBeLessThan(Math.abs(alone - between) / 2);
        expect(glide.at(-1), name).toBeCloseTo(alone, 6);
      }
    }
  });

  /**
   * In units of the drawing, 1402 across the element's 380 px: 4.9 px. Gliding from between the
   * keys to the one still held in 90 ms takes up to 17 on a frame, the fastest the paw has to go.
   */
  const FARTHEST = 18;

  it('never jumps on a frame on which no key goes down, whatever the presses', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    let moved = 0;
    for (let play = 0; play < 12; play++) {
      const gap = 40 + random() * 260;
      const presses: Press[] = [];
      for (const key of [1, 2] as const) {
        for (let time = random() * 200; time < 4000;) {
          const up = time + 17 + random() * gap;
          presses.push({ key, down: time, up });
          time = up + 5 + random() * gap * (random() < 0.1 ? 6 : 1);
        }
      }
      const farthest = farthestUnpressed(pawPath(presses, 3400));
      expect(farthest, `play ${play}`).toBeLessThan(FARTHEST);
      moved = Math.max(moved, farthest);
    }

    expect(moved).toBeGreaterThan(8);
  });

  it('moves as fast at another speed of the play, in real time', () => {
    const presses = (rate: number): Press[] => [
      { key: 1, down: 100 * rate, up: 900 * rate },
      { key: 2, down: 400 * rate, up: 700 * rate },
    ];
    const plain = pawPath(presses(1), 1500);
    const faster = pawPath(presses(1.5), 1500, 1.5);
    faster.forEach(({ x, y }, i) => {
      expect(x, `${i}`).toBeCloseTo(plain[i]!.x, 6);
      expect(y, `${i}`).toBeCloseTo(plain[i]!.y, 6);
    });
  });

  it('reads no count of the presses, which stands still in a break', () => {
    expect([...programOf(CHARACTER_INK).values].filter((name) => /count|bpm/.test(name))).toEqual(
      [],
    );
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
      node(frame({ time: time + plain.at(-1)! + 5 }), 'eyes').translate;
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
    for (const id of ['head', 'trunk', 'pen', 'pen-leg-fill', 'key-leg-fill', 'key-1', 'key-2'])
      expect(ids.has(id), id).toBe(true);
    const pen = node(nodes, 'pen');
    expect(pen.x).toBeGreaterThan(tipOf(1, 1)[0]);
    expect(pen.x).toBeLessThan(tipOf(0, 1)[0]);
  });

  it('keeps both bones of each front leg the same length and the pen in the paw', () => {
    const corners = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const;
    const samples: [number, number, number, number][] = corners.map(([u, v]) => [
      u,
      v,
      u < 0.5 ? 1 : -1,
      v < 0.5 ? 1 : -1,
    ]);
    for (let i = 0; i < 60; i++) {
      samples.push([
        ((i * 37) % 60) / 59,
        ((i * 23) % 60) / 59,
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
        expect(Math.hypot(reach / 2, elbow), `${leg} ${i}`).toBeCloseTo(200, 0);
      }
      const paw = node(nodes, 'pen-leg-fill');
      const pen = node(nodes, 'pen');
      expect(pen.x - paw.x, `${i}`).toBeCloseTo(PEN_HOLD, 6);
      expect(pen.y - paw.y, `${i}`).toBeCloseTo(PEN_HOLD, 6);
    });
  });
});
