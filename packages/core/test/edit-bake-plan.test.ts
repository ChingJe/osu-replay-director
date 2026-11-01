// Baking compared through the real frame plan: what `framePlanAt` draws for each clip before a
// group's adjustment is baked and after it, at every frame (and at fractions of a frame).
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import {
  camScenario,
  drawnLook,
  EXACT,
  expectSameDrawing,
  keyed,
  lookOf,
  SAMPLED,
} from './edit-bake-fixtures.ts';
import type { Tolerance } from './edit-bake-fixtures.ts';
import { ok } from './edit-ops-fixtures.ts';

const ungroup: TimelineEdit = { op: 'ungroup', group: 'cam-group' };
const takeOut = (track: string): TimelineEdit => ({
  op: 'moveTracks',
  tracks: [track],
  index: 0,
  group: null,
});
const turned = {
  scale: { value: 1.5, keys: [] },
  rotation: { value: 20, keys: [] },
  position: { value: [7, -3] as [number, number], keys: [] },
};
const OFFSETS = [0, 0.25, 0.5, 0.9];
/** Worst gaps measured by the cases, written to the file named by ORD_PRINT_GAPS when set. */
const measured: [string, Tolerance][] = [];
const record = (name: string, worst: Tolerance) => measured.push([name, worst]);

describe('bake against the frame plan', () => {
  it('the plan and the test reference agree on a grouped clip', () => {
    const before = camScenario(turned);
    for (const t of [5000, 6000, 31_500, 36_000]) {
      for (const id of ['e1', 'e2', 'v1']) {
        const drawn = drawnLook(before, id, t);
        if (drawn === null) continue;
        const reference = lookOf(before, id, t);
        expect(drawn.centre[0]).toBeCloseTo(reference.centre[0], 9);
        expect(drawn.centre[1]).toBeCloseTo(reference.centre[1], 9);
        expect(drawn.scale).toBeCloseTo(reference.scale, 12);
        expect(drawn.rotation).toBeCloseTo(reference.rotation, 9);
      }
    }
  });

  it('ungrouping a static scale, turn and move is exact where the pivot holds (auto pivot)', () => {
    const before = camScenario(turned);
    const after = ok(before, ungroup).timeline;
    record('static e1', expectSameDrawing(before, after, 'e1', EXACT, OFFSETS));
  });

  it('ungrouping a static adjustment stays within the sampling tolerance where members overlap', () => {
    const before = camScenario(turned);
    const after = ok(before, ungroup).timeline;
    for (const id of ['e2', 'v1'])
      record(`static ${id}`, expectSameDrawing(before, after, id, SAMPLED, OFFSETS));
  });

  it('ungrouping with a fixed pivot is exact for every clip', () => {
    const before = camScenario({ ...turned, pivot: [900, 300] });
    const after = ok(before, ungroup).timeline;
    for (const id of ['e1', 'e2', 'v1'])
      record(`fixed ${id}`, expectSameDrawing(before, after, id, EXACT, OFFSETS));
  });

  it('ungrouping an animated group stays within the sampling tolerance', () => {
    const before = camScenario({
      opacity: keyed(1, [
        [5000, 1],
        [36_000, 0.4],
      ]),
      scale: keyed(1, [
        [5000, 1],
        [20_000, 1.4],
        [38_000, 0.8],
      ]),
      rotation: keyed(0, [
        [5000, 0],
        [38_000, 70],
      ]),
      position: keyed<[number, number]>(
        [0, 0],
        [
          [5000, [0, 0]],
          [38_000, [120, -60]],
        ],
      ),
    });
    const after = ok(before, ungroup).timeline;
    // On whole frames the sampling tolerance holds; between frames the straight line between two
    // samples may stray by up to a frame's movement of the animation (under 0.3 px here: the last part of a clip's span is held at its last sample).
    const SUBFRAME: Tolerance = { ...SAMPLED, centre: 0.4, rotation: 0.05 };
    for (const id of ['e1', 'e2', 'v1']) {
      record(`animated ${id} frames`, expectSameDrawing(before, after, id, SAMPLED));
      record(`animated ${id} subframes`, expectSameDrawing(before, after, id, SUBFRAME, OFFSETS));
    }
  });

  it('a track leaving a group keeps the others where they were drawn (compensation)', () => {
    const before = camScenario(turned);
    const after = ok(before, takeOut('cam')).timeline;
    // v1 leaves; e1 and e2 stay with a pivot that now ignores v1.
    for (const id of ['e1', 'e2', 'v1'])
      record(`leaving ${id}`, expectSameDrawing(before, after, id, SAMPLED, OFFSETS));
  });

  it('a track leaving a group with a fixed pivot changes nothing for anyone', () => {
    const before = camScenario({ ...turned, pivot: [900, 300] });
    const after = ok(before, takeOut('cam')).timeline;
    for (const id of ['e1', 'e2', 'v1'])
      record(`leaving fixed ${id}`, expectSameDrawing(before, after, id, EXACT, OFFSETS));
  });

  it("jumps where another member's position steps and so moves the auto pivot", () => {
    const before = camScenario({ scale: { value: 1.5, keys: [] } });
    // e1 (5–13 s) steps 200 px to the right at 10 s; v1 (8–14 s) is in the group too.
    const e1 = before.video[1]!.clips[0]! as ElementClip;
    e1.duration = 8000;
    e1.transform.position = {
      value: [0, 0],
      keys: [
        { id: 'a', at: 0, value: [0, 0], curve: 'hold' },
        { id: 'b', at: 5000, value: [200, 0], curve: [0, 0, 1, 1] },
      ],
    };
    const v1 = before.video[2]!.clips[0]! as ElementClip;
    v1.start = 8000;
    v1.duration = 6000;
    const after = ok(before, takeOut('cam')).timeline;
    const keys = after.video.flatMap((track) => track.clips).find((c) => c.id === 'v1')!.transform
      .position.keys;
    // The step is a jump (a `hold` into the key at 10 s), not a ramp over one frame.
    const jump = keys.findIndex((key) => key.at === 2000);
    expect(jump).toBeGreaterThan(0);
    expect(keys[jump - 1]!.curve).toBe('hold');
    for (const id of ['e1', 'v1'])
      record(`step ${id}`, expectSameDrawing(before, after, id, EXACT, OFFSETS));
  });

  it('notices a change that was not baked', () => {
    const before = camScenario(turned);
    const unbaked = structuredClone(before);
    unbaked.video[2]!.group = null;
    expect(() => expectSameDrawing(before, unbaked, 'v1', SAMPLED)).toThrow();
  });

  it('prints the worst gaps', () => {
    if (process.env['ORD_PRINT_GAPS'] !== undefined)
      writeFileSync(process.env['ORD_PRINT_GAPS'], JSON.stringify(measured));
    expect(measured.length).toBeGreaterThan(0);
  });
});
