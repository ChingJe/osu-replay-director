import { describe, expect, it } from 'vitest';
import type { ElementClip, VideoGroup } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import {
  camScenario,
  clipIn,
  EXACT,
  expectSameLook,
  groupIn,
  keyed,
  SAMPLED,
} from './edit-bake-fixtures.ts';
import { ok, refused } from './edit-ops-fixtures.ts';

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
