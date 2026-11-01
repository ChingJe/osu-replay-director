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
import { ok } from './edit-ops-fixtures.ts';

const turned = { scale: { value: 1.5, keys: [] }, rotation: { value: 20, keys: [] } };
/** `cam` leaves the group; `over` (e1, e2) stays. */
const camLeaves: TimelineEdit = { op: 'moveTracks', tracks: ['cam'], index: 0, group: null };
/** `over` leaves; `cam` (v1) stays. */
const overLeaves: TimelineEdit = { op: 'moveTracks', tracks: ['over'], index: 0, group: null };
const element = (timeline: ReturnType<typeof camScenario>, id: string) =>
  clipIn(timeline, id) as ElementClip;
const position = (timeline: ReturnType<typeof camScenario>) =>
  (groupIn(timeline) as VideoGroup).adjust.position;

describe('members that stay when a track leaves a group', () => {
  it('do not move: the group’s position steps where the pivot steps (a constant group)', () => {
    const before = camScenario({ ...turned, position: { value: [5, 5], keys: [] } });
    const result = ok(before, camLeaves).timeline;
    // v1 (30–38 s) and e2 (31–35 s) overlap, so e2's pivot was the middle of both boxes.
    const keys = position(result).keys;
    expect(keys.map((key) => [key.at, key.curve])).toStrictEqual([
      [5000, 'hold'],
      [31_000, 'hold'],
    ]);
    expect(keys[0]!.value).toStrictEqual([5, 5]);
    for (const id of ['e1', 'e2']) expectSameLook(before, result, id, EXACT, [0, 0.5]);
    expectSameLook(before, result, 'v1', EXACT, [0, 0.5]);
  });

  it('do not move for the other track either (the one that stays is v1)', () => {
    const before = camScenario(turned);
    const result = ok(before, overLeaves).timeline;
    expect(position(result).keys.length).toBeGreaterThan(0);
    for (const id of ['e1', 'e2', 'v1']) expectSameLook(before, result, id, EXACT, [0, 0.5]);
  });

  it('leave the group’s position alone when the pivot does not change', () => {
    // v1 is the only member from 36 s on; take out a track whose clips are never members with it.
    const before = camScenario(turned);
    before.video[1]!.clips = before.video[1]!.clips.slice(0, 1);
    const result = ok(before, overLeaves).timeline;
    expect(position(result)).toStrictEqual(position(before));
    expectSameLook(before, result, 'v1', EXACT, [0, 0.5]);
  });

  it('are left alone by a fixed pivot, a plain move or an opacity', () => {
    const fixed = camScenario({ ...turned, pivot: [900, 300] });
    expect(position(ok(fixed, camLeaves).timeline)).toStrictEqual(position(fixed));
    const moved = camScenario({ position: { value: [40, 40], keys: [] } });
    expect(position(ok(moved, camLeaves).timeline)).toStrictEqual(position(moved));
    const faded = camScenario({ opacity: { value: 0.5, keys: [] } });
    expect(position(ok(faded, camLeaves).timeline)).toStrictEqual(position(faded));
  });

  it('do not move when the group is animated: the position is sampled', () => {
    const before = camScenario({
      rotation: keyed(0, [
        [5000, 0],
        [35_000, 60],
      ]),
      scale: { value: 1.3, keys: [] },
    });
    const result = ok(before, camLeaves).timeline;
    expect(position(result).keys.length).toBeGreaterThan(2);
    for (const id of ['e1', 'e2']) expectSameLook(before, result, id, SAMPLED);
  });

  it('do not move when a member animates, so the pivot moves between the edges', () => {
    const before = camScenario(turned);
    element(before, 'v1').transform.position = keyed<[number, number]>(
      [0, 0],
      [
        [0, [0, 0]],
        [8000, [120, 60]],
      ],
    );
    const result = ok(before, camLeaves).timeline;
    expect(position(result).keys.length).toBeGreaterThan(2);
    expectSameLook(before, result, 'e2', SAMPLED);
  });

  it('are not touched when every track leaves (the group goes)', () => {
    const before = camScenario(turned);
    const result = ok(before, { op: 'ungroup', group: 'cam-group' }).timeline;
    expect(result.groups).toStrictEqual([]);
  });

  it('keep the group’s own keyframes when nothing needs making up for', () => {
    const before = camScenario({
      position: keyed<[number, number]>(
        [0, 0],
        [
          [5000, [0, 0]],
          [38_000, [90, 90]],
        ],
      ),
    });
    const result = ok(before, camLeaves).timeline;
    expect(position(result)).toStrictEqual(position(before));
  });
});
