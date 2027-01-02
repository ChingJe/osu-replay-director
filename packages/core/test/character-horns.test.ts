import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { own } from '../src/style-folders/frame-affine.ts';
import { devicePlane } from '../src/style-packs/builtin/character/desk.ts';
import { HORNS_DESK } from '../src/style-packs/builtin/character/horns-desk.ts';
import { FORE, PEN_HOLD, UPPER } from '../src/style-packs/builtin/character/horns-motion.ts';
import { CHARACTER_HORNS } from '../src/style-packs/builtin/character/horns.ts';
import { CHARACTER_INK } from '../src/style-packs/builtin/character/ink.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import * as character from './character-ink-fixtures.ts';
import type { Press, Stance } from './character-ink-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { filesOfPack } from './style-pack-fixtures.ts';
import { framesOf } from './style-pack-run-fixtures.ts';

const { byId, contrast, everyNumberFinite, node, playOf } = character;
const frame = (stance: Stance = {}) => character.frame(stance, CHARACTER_HORNS);
const PLANE = devicePlane(HORNS_DESK, 'tablet');

function picture(nodes: readonly FrameNode[], id: string) {
  const found = node(nodes, id);
  if (found.type !== 'image') throw new Error(`${id} is not a picture`);
  return found;
}

const colour = (hex: string): Colour => colourOfHex(hex)!;

describe('the style Horns', () => {
  it('is made only of the public format: the same pack passes as a user pack', () => {
    const mine = { ...CHARACTER_HORNS, id: 'mine:character.horns' };
    const result = validateStylePack(mine, filesOfPack(mine));
    expect(result.ok ? [] : result.errors.map(formatStylePackError)).toEqual([]);
    expect(JSON.stringify(CHARACTER_HORNS.root)).not.toContain('builtin:');
  });

  it('has a colour row for each part of the girl, and the rows of the desk the cat has', () => {
    const rows = CHARACTER_HORNS.params ?? [];
    expect(rows.filter((row) => row.group === 'Girl').map((row) => row.label)).toEqual([
      'Hair',
      'Hair inside',
      'Eyes',
      'Jacket',
      'Horns',
    ]);
    const desk = (pack: typeof CHARACTER_INK) => pack.params?.filter((row) => row.group === 'Desk');
    expect(desk(CHARACTER_HORNS)).toEqual(desk(CHARACTER_INK));
    expect(rows).toHaveLength(13);
  });

  it('draws every picture it has, all on one canvas', () => {
    const drawn = new Set<string>();
    const sizes = new Set<string>();
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value !== null && typeof value === 'object') {
        const { type, src, width, height } = value as Record<string, unknown>;
        if (type === 'image') {
          drawn.add(String(src));
          sizes.add(`${String(width)} by ${String(height)}`);
        }
        Object.values(value).forEach(walk);
      }
    };
    walk(CHARACTER_HORNS.root);
    expect([...drawn].sort()).toEqual(Object.keys(CHARACTER_HORNS.assets!).sort());
    expect(sizes.size).toBe(1);
  });

  it('stays within what a style may have, with room for more parts', () => {
    const points: number[] = [];
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value !== null && typeof value === 'object') {
        if ('points' in value && Array.isArray(value.points)) points.push(value.points.length);
        Object.values(value).forEach(walk);
      }
    };
    walk(CHARACTER_HORNS.root);
    expect(Math.max(...points)).toBeLessThanOrEqual(60);
    expect(Object.keys(CHARACTER_HORNS.vars ?? {}).length).toBeLessThanOrEqual(59);
  });
});

describe('the colours of Horns', () => {
  const ROWS = {
    hair: ['back-hair', 'front-hair'],
    inside: ['back-inside', 'front-inside', 'body-inside'],
    eyes: ['iris-eyes'],
    jacket: ['body-jacket', 'body-behind-jacket'],
    horns: ['front-horns'],
  } as const;

  it('dye the pictures of a part with exactly the colour of its row', () => {
    const picked = ['#203040', '#e0a010', '#10e0a0', '#a010e0', '#708090'];
    const params = Object.fromEntries(Object.keys(ROWS).map((key, i) => [key, picked[i]!]));
    const nodes = frame({ params });
    for (const [key, ids] of Object.entries(ROWS))
      for (const id of ids)
        expect(picture(nodes, id).tint, `${key}: ${id}`).toEqual(colour(params[key]!));
  });

  it('leave the face, the lashes and the whites of the eyes as they are drawn', () => {
    for (const id of ['eye-white', 'iris-fixed', 'face', 'lashes', 'body-fixed'])
      expect(
        picture(frame({ params: { hair: '#00ff00', eyes: '#0000ff' } }), id).tint ?? null,
        id,
      ).toBe(null);
  });

  it('draw the lines and the shades of a part apart from any colour picked', () => {
    const PICKED = ['#000000', '#16171c', '#465163', '#808080', '#c4ced9', '#ffffff', '#ff0000'];
    for (const hex of [...PICKED, '#00ff00', '#0000ff', '#ff00ff', '#f5c542', '#8040c0']) {
      const nodes = frame({
        params: Object.fromEntries(Object.keys(ROWS).map((key) => [key, hex])),
      });
      for (const line of [
        'back-inside-line',
        'back-hair-line',
        'body-jacket-line',
        'front-horn-line',
        'front-hair-light',
      ]) {
        // The light in white hair has nothing lighter to be.
        if (line === 'front-hair-light' && hex === '#ffffff') continue;
        const { tint } = picture(nodes, line);
        expect(contrast(tint as Colour, colour(hex)), `${line} of ${hex}`).toBeGreaterThan(1.1);
      }
      for (const shade of ['back-hair-shade', 'body-jacket-shade', 'front-horn-shade']) {
        const { tint } = picture(nodes, shade);
        expect(contrast(tint as Colour, colour(hex)), `${shade} of ${hex}`).toBeGreaterThan(1.05);
      }
    }
  });

  it('part dark hair from a dark background by a light edge, which light hair has no need of', () => {
    expect(byId(frame()).has('rim')).toBe(true);
    expect(byId(frame({ params: { hair: '#000000' } })).has('rim')).toBe(true);
    expect(byId(frame({ params: { hair: '#e0c080' } })).has('rim')).toBe(false);
  });

  it('dye the sleeves as the jacket and their hems as the inside of the hair', () => {
    const params = { jacket: '#208040', inside: '#4020c0' };
    const drawn = JSON.stringify(node(frame({ params }), 'pen-arm-sleeve'));
    expect(drawn).toContain(JSON.stringify(colour(params.jacket)));
    expect(drawn).toContain(JSON.stringify(colour(params.inside)));
  });
});

describe('how Horns moves', () => {
  const CORNERS = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
    [0.3, 0.7],
  ] as const;

  it('puts the pen tip on the cursor of the frame, in the hand, whatever the smoothed cursor says', () => {
    for (const [u, v] of CORNERS) {
      for (const smooth of [
        [-1, -1],
        [1, 1],
      ] as const) {
        const nodes = frame({ cursor: [u * 2 - 1, v * 2 - 1], smooth });
        const pen = node(nodes, 'pen');
        const [x, y] = character.tipOf(u, v, PLANE);
        expect(Math.hypot(pen.x - x, pen.y - y), `${u},${v}`).toBeLessThan(0.01);
      }
    }
  });

  it('keeps both bones of each arm the same length, wherever the hands are', () => {
    for (const [u, v] of CORNERS)
      for (const side of [-1, 1])
        for (const held of [[], [1], [2]] as const) {
          const presses = held.map((key): Press => ({ key, down: 0, up: 999 }));
          const nodes = frame({
            time: 300,
            cursor: [u * 2 - 1, v * 2 - 1],
            smooth: [side * (u * 2 - 1), side * (v * 2 - 1)],
            presses,
          });
          const pen = node(nodes, 'pen');
          const elbow = node(nodes, 'pen-arm-skin');
          const shoulder = node(nodes, 'pen-arm-sleeve');
          const where = `${u},${v} ${side} ${held}`;
          const fore = Math.hypot(pen.x - PEN_HOLD - elbow.x, pen.y - PEN_HOLD - elbow.y);
          expect(fore, where).toBeCloseTo(FORE, 4);
          for (const arm of ['pen', 'key']) {
            const [joint, top] = [node(nodes, `${arm}-arm-skin`), node(nodes, `${arm}-arm-sleeve`)];
            expect(Math.hypot(joint.x - top.x, joint.y - top.y), `${arm} ${where}`).toBeCloseTo(
              UPPER,
              4,
            );
          }
          expect(elbow.x, where).toBeLessThan(shoulder.x);
        }
  });

  it('looks where the cursor goes, the eyes before the head, as the cat does', () => {
    const at = (x: number, y: number) => {
      const nodes = frame({ cursor: [x, y] });
      return [node(nodes, 'irises').translate!, node(nodes, 'head-front').translate!] as const;
    };
    const [left, right, top, bottom] = [at(-1, 0), at(1, 0), at(0, -1), at(0, 1)];
    for (const part of [0, 1] as const) {
      expect(left[part][0], `${part}`).toBeGreaterThan(right[part][0] + 5);
      expect(top[part][1], `${part}`).toBeGreaterThan(bottom[part][1] + 5);
    }
    const behind = (limit: number) =>
      frame({ cursor: [1, 0], smooth: (axis, ms) => (axis === 'x' && ms < limit ? 1 : 0) });
    const [still, moving] = [behind(0), behind(300)];
    const of = (nodes: FrameNode[], id: string) => node(nodes, id).translate;
    expect(of(moving, 'irises')).not.toEqual(of(still, 'irises'));
    expect(of(moving, 'head-front')).toEqual(of(still, 'head-front'));
  });

  it('moves the hair behind the head and the hair in front of it as one', () => {
    const nodes = frame({ cursor: [-0.7, 0.9], presses: [{ key: 1, down: 0, up: 99 }], time: 20 });
    expect(own(node(nodes, 'head-back'))).toEqual(own(node(nodes, 'head-front')));
    expect(own(node(nodes, 'head-back-nod'))).toEqual(own(node(nodes, 'head-front-nod')));
    expect(own(node(nodes, 'body-behind'))).toEqual(own(node(nodes, 'body')));
  });

  it('draws a key down and pressed exactly on the frames it is held', () => {
    const presses: Press[] = [
      { key: 1, down: 100, up: 103 },
      { key: 2, down: 102, up: 140 },
    ];
    for (let time = 95; time < 150; time++) {
      const ids = byId(frame({ time, presses }));
      for (const { key, down, up } of presses)
        expect(ids.has(`key-${key}-down`), `key ${key} at ${time}`).toBe(down <= time && time < up);
    }
  });

  it('blinks by the clock alone: the lids are drawn in place of the lashes', () => {
    const shut = (stance: Stance): number[] => {
      const times: number[] = [];
      for (let time = 0; time < 2700; time += 5) {
        const ids = byId(frame({ ...stance, time }));
        expect(ids.has('lashes'), `${time}`).toBe(!ids.has('shut'));
        expect(ids.has('lashes-through-hair'), `${time}`).toBe(!ids.has('shut'));
        if (ids.has('shut')) times.push(time);
      }
      return times;
    };
    const plain = shut({});
    expect(plain.at(-1)! - plain[0]!).toBe(115);
    expect(plain).toHaveLength(24);
    expect(shut({ cursor: [0.9, -0.4], presses: [{ key: 1, down: 0, up: 5000 }] })).toEqual(plain);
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
      CHARACTER_HORNS,
      times.map((time) => character.inputOf(poseAt(time), play, CHARACTER_HORNS)),
    );
    for (const at of [times[23]!, times.at(-1)!])
      expect(played[times.indexOf(at)], `${at}`).toEqual(frame(poseAt(at)));
  });

  it('draws a whole girl with no cursor and no keys', () => {
    const nodes = frame({ cursor: null, presses: null });
    expect(everyNumberFinite(nodes)).toEqual([]);
    const ids = byId(nodes);
    for (const id of ['face', 'body', 'pen', 'pen-arm-lit', 'key-arm-lit', 'key-1', 'key-2'])
      expect(ids.has(id), id).toBe(true);
  });
});

describe('clips drawn by Horns', () => {
  const both = timeline({
    video: ['a', 'b'].map((id) =>
      videoTrack(`track-${id}`, [
        element(id, 'character', 0, 1000, { styleId: 'builtin:character.horns' }),
      ]),
    ),
  });
  const optionsOf = (line: EditTimeline, id: string) => (clipOf(line, id) as ElementClip).options;
  const drawn = (line: EditTimeline, id: string) =>
    frame({ params: optionsOf(line, id) as Record<string, string> });

  it('keep their own colours: editing one leaves the other, and its picture, as they were', () => {
    const option = { key: 'hair', value: '#3060c0' };
    const edited = ok(both, { op: 'setLook', clips: ['a'], option }).timeline;
    expect(clipOf(edited, 'b')).toEqual(clipOf(both, 'b'));
    expect(drawn(edited, 'b')).toEqual(drawn(both, 'b'));
    expect(picture(drawn(edited, 'a'), 'front-hair').tint).toEqual(colour(option.value));
  });

  it('have the defaults of the style they are given, as those of any element', () => {
    const option = { key: 'hair', value: '#3060c0' };
    const painted = ok(both, { op: 'setLook', clips: ['a'], option }).timeline;
    const change = (line: EditTimeline, styleId: string) =>
      ok(line, { op: 'setLook', clips: ['a'], styleId }).timeline;
    const cat = change(painted, 'builtin:character.ink');
    expect(optionsOf(cat, 'a')).toEqual(character.DEFAULTS);
    expect(optionsOf(change(cat, 'builtin:character.horns'), 'a')).toEqual(
      character.defaultsOf(CHARACTER_HORNS),
    );
    expect(clipOf(cat, 'b')).toEqual(clipOf(both, 'b'));
  });
});
