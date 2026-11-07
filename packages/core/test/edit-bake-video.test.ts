import { describe, expect, it } from 'vitest';
import type { ElementClip, GameplayClip, VideoGroup } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import {
  camScenario,
  clipIn,
  EXACT,
  expectSameLook,
  groupIn,
  keyed,
  lookOf,
  SAMPLED,
} from './edit-bake-fixtures.ts';
import { CTX, ok, refused } from './edit-ops-fixtures.ts';

const turned = { scale: { value: 1.5, keys: [] }, rotation: { value: 20, keys: [] } };
const ungroup: TimelineEdit = { op: 'ungroup', group: 'cam-group' };
const takeOut = (track: string): TimelineEdit => ({
  op: 'moveTracks',
  tracks: [track],
  index: 0,
  group: null,
});
const element = (timeline: ReturnType<typeof camScenario>, id: string) =>
  clipIn(timeline, id) as ElementClip;

describe('bake: exact cases', () => {
  it('multiplies a constant opacity into the keys and the value', () => {
    const before = camScenario({ opacity: { value: 0.5, keys: [] } });
    const result = ok(before, ungroup).timeline;
    expect(element(result, 'v1').transform.opacity).toStrictEqual({ value: 0.5, keys: [] });
    for (const id of ['e1', 'e2', 'v1']) expectSameLook(before, result, id, EXACT, [0, 0.25, 0.5]);
  });

  it('shifts positions by a constant move of the group', () => {
    const before = camScenario({ position: { value: [30, -12], keys: [] } });
    const result = ok(before, ungroup).timeline;
    expect(element(result, 'v1').transform.position.value).toStrictEqual([30, -12]);
    for (const id of ['e1', 'e2', 'v1']) expectSameLook(before, result, id, EXACT, [0, 0.5]);
  });

  it('applies a constant scale and turn about a pivot that does not move over the clip', () => {
    // e1 (5–8 s) is alone in the group then; v1 (30–38 s) is alone before 31 s and after 35 s only
    // for part of its span, so use e1 and a fixed pivot for v1.
    const before = camScenario({
      scale: { value: 1.5, keys: [] },
      rotation: { value: 20, keys: [] },
      position: { value: [7, -3], keys: [] },
    });
    const result = ok(before, ungroup).timeline;
    const e1 = element(result, 'e1');
    expect(e1.transform.scale.value).toBe(1.5);
    expect(e1.transform.rotation.value).toBe(20);
    expectSameLook(before, result, 'e1', EXACT, [0, 0.5]);
  });

  it('uses a fixed pivot for every clip, even where the members come and go', () => {
    const before = camScenario({
      pivot: [900, 300],
      scale: { value: 1.5, keys: [] },
      rotation: { value: 20, keys: [] },
      position: { value: [7, -3], keys: [] },
    });
    const result = ok(before, ungroup).timeline;
    expect(element(result, 'v1').transform.scale).toStrictEqual({ value: 1.5, keys: [] });
    for (const id of ['e1', 'e2', 'v1']) expectSameLook(before, result, id, EXACT, [0, 0.5]);
  });

  it('keeps the curve of the clip’s keys when the group is constant', () => {
    const before = camScenario({ pivot: [900, 300], scale: { value: 2, keys: [] } });
    const e2 = element(before, 'e2');
    e2.transform.position = keyed(
      [0, 0],
      [
        [0, [0, 0]],
        [2000, [80, 40]],
      ],
      [0.3, 0, 0.7, 1],
    );
    const result = ok(before, ungroup).timeline;
    const baked = element(result, 'e2').transform.position;
    expect(baked.keys.map((key) => key.curve)).toStrictEqual([
      [0.3, 0, 0.7, 1],
      [0.3, 0, 0.7, 1],
    ]);
    expect(baked.keys.map((key) => key.at)).toStrictEqual([0, 2000]);
    expectSameLook(before, result, 'e2', EXACT, [0, 0.3, 0.7]);
  });
});

describe('bake: a constant clip under an animated group copies the group’s keys', () => {
  it('gives opacity the group’s times and curves', () => {
    const group = keyed(
      1,
      [
        [30_000, 1],
        [34_000, 0.2],
        [38_000, 1],
      ],
      [0.3, 0, 0.7, 1],
    );
    const before = camScenario({ opacity: group });
    element(before, 'v1').transform.opacity = { value: 0.5, keys: [] };
    const result = ok(before, takeOut('cam')).timeline;
    const baked = element(result, 'v1').transform.opacity;
    expect(baked.keys.map((key) => [key.at, key.value])).toStrictEqual([
      [0, 0.5],
      [4000, 0.1],
      [8000, 0.5],
    ]);
    expect(baked.keys[0]!.curve).toStrictEqual([0.3, 0, 0.7, 1]);
    expectSameLook(before, result, 'v1', EXACT, [0, 0.25, 0.9]);
  });

  it('copies only the keys that matter over the clip', () => {
    const group = keyed(1, [
      [1000, 1],
      [2000, 0.5],
      [31_000, 0.4],
      [32_000, 0.9],
      [36_000, 0.1],
      [90_000, 0],
    ]);
    const before = camScenario({ opacity: group });
    const result = ok(before, takeOut('cam')).timeline;
    // v1 spans 30 s to 38 s: the key at 2 s (the last before it) through 90 s (the first after it).
    const baked = element(result, 'v1').transform.opacity;
    expect(baked.keys.map((key) => key.id)).toStrictEqual(['k2', 'k3', 'k4', 'k5', 'k6']);
    expectSameLook(before, result, 'v1', EXACT, [0, 0.5]);
  });

  it('adds a moving group’s position to a still clip', () => {
    const group = keyed<[number, number]>(
      [0, 0],
      [
        [30_000, [0, 0]],
        [38_000, [100, 50]],
      ],
    );
    const before = camScenario({ position: group });
    const result = ok(before, takeOut('cam')).timeline;
    expect(element(result, 'v1').transform.position.keys.map((key) => key.value)).toStrictEqual([
      [0, 0],
      [100, 50],
    ]);
    expectSameLook(before, result, 'v1', EXACT, [0, 0.5]);
  });

  it('adds an animated angle and multiplies an animated scale', () => {
    const before = camScenario({
      pivot: [900, 300],
      rotation: keyed(0, [
        [30_000, 0],
        [38_000, 90],
      ]),
      scale: keyed(1, [
        [30_000, 1],
        [38_000, 2],
      ]),
    });
    element(before, 'v1').transform.rotation = { value: 10, keys: [] };
    const result = ok(before, takeOut('cam')).timeline;
    const rotation = element(result, 'v1').transform.rotation;
    expect(rotation.keys.map((key) => key.value)).toStrictEqual([10, 100]);
    expect(element(result, 'v1').transform.scale.keys.map((key) => key.value)).toStrictEqual([
      1, 2,
    ]);
    // The position, moved by a turn and scale that change, is sampled; the rest is exact.
    expectSameLook(before, result, 'v1', { ...EXACT, centre: SAMPLED.centre });
  });

  it('moves a still clip with an animated position under a constant scale and fixed pivot', () => {
    const before = camScenario({
      pivot: [900, 300],
      scale: { value: 1.5, keys: [] },
      rotation: { value: -30, keys: [] },
      position: keyed<[number, number]>(
        [0, 0],
        [
          [30_000, [0, 0]],
          [38_000, [100, 50]],
        ],
      ),
    });
    const result = ok(before, takeOut('cam')).timeline;
    expect(element(result, 'v1').transform.position.keys).toHaveLength(2);
    expectSameLook(before, result, 'v1', EXACT, [0, 0.5]);
  });
});

describe('bake: sampling', () => {
  it('samples when both the group and the clip are animated', () => {
    const before = camScenario({
      opacity: keyed(1, [
        [30_000, 1],
        [38_000, 0.2],
      ]),
    });
    element(before, 'v1').transform.opacity = keyed(1, [
      [0, 1],
      [4000, 0.3],
      [8000, 1],
    ]);
    const result = ok(before, takeOut('cam')).timeline;
    const baked = element(result, 'v1').transform.opacity;
    expect(baked.keys.length).toBeGreaterThan(2);
    expect(baked.keys.length).toBeLessThan(40);
    expectSameLook(before, result, 'v1', SAMPLED);
  });

  it('samples a moving pivot (a member comes and goes) and holds across the jump', () => {
    const before = camScenario({
      scale: { value: 1.5, keys: [] },
      rotation: { value: 20, keys: [] },
    });
    const result = ok(before, takeOut('cam')).timeline;
    const position = element(result, 'v1').transform.position;
    const holds = position.keys.filter((key) => key.curve === 'hold');
    // e2 joins v1 at 31 s and leaves at 35 s: the union of boxes jumps at both.
    expect(holds.map((key) => key.at + 30_000)).toStrictEqual([30_980, 34_980]);
    expectSameLook(before, result, 'v1', SAMPLED);
  });

  it('samples a moving position under a group that only moves too', () => {
    const before = camScenario({
      position: keyed<[number, number]>(
        [0, 0],
        [
          [30_000, [0, 0]],
          [38_000, [100, 50]],
        ],
      ),
    });
    element(before, 'v1').transform.position = keyed<[number, number]>(
      [0, 0],
      [
        [0, [0, 0]],
        [8000, [0, 80]],
      ],
    );
    const result = ok(before, takeOut('cam')).timeline;
    expect(element(result, 'v1').transform.position.keys.length).toBeGreaterThanOrEqual(2);
    expectSameLook(before, result, 'v1', SAMPLED);
    // The two moves add up: halfway through, +50 in x and +65 in y.
    const mid = lookOf(result, 'v1', 34_000).centre;
    expect(mid[0] - 260).toBeCloseTo(50, 6);
    expect(mid[1] - 190).toBeCloseTo(65, 6);
  });

  it('samples a pivot that changes only in one direction', () => {
    // e2 has the same left and right as v1 but reaches lower: only the pivot's y changes.
    const before = camScenario(turned);
    element(before, 'e2').transform.rect = { x: 100, y: 600, width: 320, height: 180 };
    const result = ok(before, takeOut('cam')).timeline;
    expect(element(result, 'v1').transform.position.keys.length).toBeGreaterThan(1);
    expectSameLook(before, result, 'v1', SAMPLED);
  });

  it('holds across a step of the group that is composed with a moving clip', () => {
    // Only the first segment is a step: it ends (and the value jumps) at 34 s.
    const steps = keyed(1, [
      [30_000, 1],
      [34_000, 0.2],
      [38_000, 1],
    ]);
    steps.keys[0]!.curve = 'hold';
    const before = camScenario({ opacity: steps });
    element(before, 'v1').transform.opacity = keyed(1, [
      [0, 1],
      [8000, 0.9],
    ]);
    const result = ok(before, takeOut('cam')).timeline;
    const keys = element(result, 'v1').transform.opacity.keys;
    const held = keys.filter((key) => key.curve === 'hold').map((key) => key.at);
    expect(held).toStrictEqual([3980]);
    expectSameLook(before, result, 'v1', SAMPLED);
  });

  it('copies exactly the keys from the last one at the start to the first one at the end', () => {
    const group = keyed(1, [
      [20_000, 0.9],
      [30_000, 0.8],
      [34_000, 0.5],
      [38_000, 0.6],
      [50_000, 0.1],
    ]);
    const before = camScenario({ opacity: group });
    const result = ok(before, takeOut('cam')).timeline;
    expect(
      element(result, 'v1').transform.opacity.keys.map((key) => [key.at, key.value]),
    ).toStrictEqual([
      [0, 0.8],
      [4000, 0.5],
      [8000, 0.6],
    ]);
    expectSameLook(before, result, 'v1', EXACT, [0, 0.5]);
  });

  it('covers the window of a transition around a cut', () => {
    const steps = keyed(1, [
      [19_300, 1],
      [19_700, 0.3],
      [20_200, 0.2],
      [20_450, 0.9],
      [26_000, 0.5],
    ]);
    const before = camScenario({ opacity: steps });
    before.groups[0]!.id = 'main-group';
    before.video[1]!.group = null;
    before.video[2]!.group = null;
    before.video[0]!.group = 'main-group';
    (before.video[0]!.clips[1] as GameplayClip).transitionIn = {
      kind: 'crossfade',
      durationMs: 1000,
      align: 'center',
      fadeGameplaySound: false,
    };
    const result = ok(before, { op: 'ungroup', group: 'main-group' }).timeline;
    // g1 is on the picture until 20.5 s and g2 from 19.5 s, the window being 1 s around the cut.
    expectSameLook(before, result, 'g1', EXACT, [0, 0.5]);
    expectSameLook(before, result, 'g2', EXACT, [0, 0.5]);
    const keysOf = (id: string) => clipIn(result, id).transform.opacity.keys.map((key) => key.at);
    expect(keysOf('g1')).toStrictEqual([19_300, 19_700, 20_200, 20_450, 26_000]);
    expect(keysOf('g2')).toStrictEqual([-700, -300, 200, 450, 6000]);
  });

  it('gives the same keys every time', () => {
    const before = camScenario(turned);
    element(before, 'v1').transform.position = keyed<[number, number]>(
      [0, 0],
      [
        [0, [0, 0]],
        [8000, [90, 30]],
      ],
    );
    const first = ok(before, takeOut('cam')).timeline;
    const second = ok(before, takeOut('cam')).timeline;
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('leaves no keys when the composed value stays put', () => {
    const before = camScenario({
      opacity: keyed(1, [
        [30_000, 1],
        [38_000, 1],
      ]),
    });
    element(before, 'v1').transform.opacity = keyed(1, [
      [0, 1],
      [8000, 1],
    ]);
    const result = ok(before, takeOut('cam')).timeline;
    expect(element(result, 'v1').transform.opacity).toStrictEqual({ value: 1, keys: [] });
  });
});

describe('bake: a long clip', () => {
  it('samples tens of thousands of frames into a few keys', () => {
    // 29.5 minutes at 20 ms frames, the group and the clip both animated, the pivot moving at 31–35 s.
    const before = camScenario({
      scale: keyed(1, [
        [30_000, 1],
        [1_800_000, 1.8],
      ]),
      rotation: keyed(0, [
        [30_000, 0],
        [1_800_000, 720],
      ]),
      opacity: keyed(1, [
        [30_000, 1],
        [900_000, 0.2],
        [1_800_000, 1],
      ]),
    });
    const v1 = element(before, 'v1');
    v1.duration = 1_770_000;
    v1.transform.opacity = keyed(1, [
      [0, 1],
      [885_000, 0.5],
      [1_770_000, 1],
    ]);
    before.audio[1]!.clips = [];
    before.links = before.links.filter((link) => link.video !== 'v1');
    const result = ok(before, takeOut('cam')).timeline;
    expect(element(result, 'v1').transform.opacity.keys.length).toBeLessThan(60);
    expectSameLook(before, result, 'v1', SAMPLED);
  });
});

describe('bake: refusals', () => {
  it('refuses when the baked keys would be more than one property holds', () => {
    // Two triangle waves a frame apart: the product needs a key at almost every frame of 20 s.
    const wave = (shift: number) =>
      keyed(
        1,
        Array.from({ length: 500 }, (_, n): [number, number] => [
          shift + n * 40,
          n % 2 === 0 ? 1 : 0.2,
        ]),
      );
    const before = camScenario({ opacity: wave(30_000) });
    const v1 = element(before, 'v1');
    v1.duration = 20_000;
    v1.transform.opacity = wave(20);
    before.audio[1]!.clips = [];
    before.links = before.links.filter((link) => link.video !== 'v1');
    expect(refused(before, takeOut('cam'))).toBe(
      'Too many keyframes to bake ‘video’; simplify the group animation first',
    );
  });

  it('refuses when a member has no place on the picture to work the pivot out from', () => {
    const before = camScenario(turned);
    expect(refused(before, takeOut('cam'), { ...CTX, resolvedRects: new Map() })).toBe(
      '‘Cam’ cannot be baked: No resolved box for custom-video',
    );
    // A group that only moves and fades needs no box.
    const plain = camScenario({
      opacity: { value: 0.5, keys: [] },
      position: { value: [3, 4], keys: [] },
    });
    ok(plain, takeOut('cam'), { ...CTX, resolvedRects: new Map() });
  });

  it('refuses a locked track that the baking would change', () => {
    const before = camScenario({ opacity: { value: 0.5, keys: [] } });
    before.video[2]!.locked = true;
    expect(refused(before, takeOut('cam'))).toBe('V3 is locked');
  });

  it('refuses a span of too many frames', () => {
    const before = camScenario({
      opacity: keyed(1, [
        [0, 1],
        [2, 0.5],
      ]),
    });
    element(before, 'v1').transform.opacity = keyed(1, [
      [0, 1],
      [2, 0.5],
    ]);
    const v1 = element(before, 'v1');
    v1.duration = 3_600_000;
    before.video[2]!.clips = [v1];
    before.audio[1]!.clips = [];
    before.links = before.links.filter((link) => link.video !== 'v1');
    expect(refused(before, takeOut('cam'))).toContain('too long to bake');
  });
});

describe('bake: leaves unchanged what it should', () => {
  it('does nothing for a group at its defaults', () => {
    const before = camScenario();
    const result = ok(before, takeOut('cam')).timeline;
    expect(element(result, 'v1').transform).toStrictEqual(element(before, 'v1').transform);
    expect((groupIn(result) as VideoGroup).adjust).toStrictEqual(
      (groupIn(before) as VideoGroup).adjust,
    );
  });
});
