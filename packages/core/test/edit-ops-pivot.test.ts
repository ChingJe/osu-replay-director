import { describe, expect, it } from 'vitest';
import type { AudioGroup, EditTimeline, Vec2 } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { groupPivot } from '../src/edit/groups.ts';
import {
  camScenario,
  drawnLook,
  EXACT,
  expectSameDrawing,
  groupIn,
  keyed,
  RECTS,
  FRAME,
} from './edit-bake-fixtures.ts';
import type { Look } from './edit-bake-fixtures.ts';
import { ok, refused } from './edit-ops-fixtures.ts';

const AT = 33_000;
const MEMBERS = ['v1', 'e2'];
const turned = {
  scale: { value: 1.5, keys: [] },
  rotation: { value: 20, keys: [] },
  position: { value: [12, 7] as Vec2, keys: [] },
};

const pivot = (at: number, to: Vec2 | null, group = 'cam-group'): TimelineEdit => ({
  op: 'groupPivot',
  group,
  at,
  pivot: to,
});

const looks = (timeline: EditTimeline, at = AT): Look[] =>
  MEMBERS.map((id) => drawnLook(timeline, id, at)!);

function expectSame(a: readonly Look[], b: readonly Look[]): void {
  for (const [n, look] of a.entries()) {
    const other = b[n]!;
    expect(other.centre[0]).toBeCloseTo(look.centre[0], 6);
    expect(other.centre[1]).toBeCloseTo(look.centre[1], 6);
    expect(other.scale).toBeCloseTo(look.scale, 9);
    expect(other.rotation).toBeCloseTo(look.rotation, 9);
  }
}

const autoPivot = (timeline: EditTimeline, at = AT): Vec2 =>
  groupPivot(timeline, 'cam-group', at, RECTS, FRAME);

describe('set the pivot of a group', () => {
  it('fixing the pivot at the auto value changes nothing at all', () => {
    const before = camScenario(turned);
    const result = ok(before, pivot(AT, autoPivot(before)));
    expect(groupIn(result.timeline).adjust.position.value).toEqual([12, 7]);
    expect(groupIn(result.timeline).adjust.pivot).toEqual(autoPivot(before));
    expect(result.label).toBe('Fix the pivot of ‘Cam’');
    expect(result.select).toEqual(['cam-group']);
    expect(result.history).toBe(true);
  });

  it('fixing it elsewhere moves the position and keeps every member where it is at that frame', () => {
    const before = camScenario(turned);
    const result = ok(before, pivot(AT, [300, 800]));
    expect(groupIn(result.timeline).adjust.pivot).toEqual([300, 800]);
    expect(groupIn(result.timeline).adjust.position.value).not.toEqual([12, 7]);
    expectSame(looks(before), looks(result.timeline));
  });

  it('moving a fixed pivot keeps the frame as it was, again and again', () => {
    let timeline = ok(camScenario(turned), pivot(AT, [300, 800])).timeline;
    for (const to of [
      [1500, 200],
      [960, 540],
      [-200, 1300],
    ] as Vec2[]) {
      const next = ok(timeline, pivot(AT, to));
      expectSame(looks(timeline), looks(next.timeline));
      expect(next.label).toBe('Move the pivot of ‘Cam’');
      timeline = next.timeline;
    }
  });

  it('going back to auto keeps the frame as it was', () => {
    const fixed = ok(camScenario(turned), pivot(AT, [300, 800])).timeline;
    const result = ok(fixed, pivot(AT, null));
    expect(groupIn(result.timeline).adjust.pivot).toBeNull();
    expect(result.label).toBe('Auto pivot for ‘Cam’');
    expectSame(looks(fixed), looks(result.timeline));
  });

  it('auto, fixed, auto brings the position back', () => {
    const before = camScenario(turned);
    const fixed = ok(before, pivot(AT, [300, 800])).timeline;
    const back = ok(fixed, pivot(AT, null)).timeline;
    const position = groupIn(back).adjust.position.value;
    expect(position[0]).toBeCloseTo(12, 9);
    expect(position[1]).toBeCloseTo(7, 9);
    expectSame(looks(before), looks(back));
  });

  it('moves every keyframe of the position by the same amount', () => {
    const before = camScenario({
      ...turned,
      position: keyed<Vec2>(
        [0, 0],
        [
          [20_000, [0, 0]],
          [40_000, [100, 50]],
        ],
      ),
    });
    const result = ok(before, pivot(AT, [300, 800]));
    const was = groupIn(before).adjust.position;
    const now = groupIn(result.timeline).adjust.position;
    const shift = [
      now.keys[0]!.value[0] - was.keys[0]!.value[0],
      now.keys[0]!.value[1] - was.keys[0]!.value[1],
    ];
    expect(Math.hypot(shift[0]!, shift[1]!)).toBeGreaterThan(1);
    for (const [n, key] of now.keys.entries()) {
      expect(key.value[0] - was.keys[n]!.value[0]).toBeCloseTo(shift[0]!, 9);
      expect(key.value[1] - was.keys[n]!.value[1]).toBeCloseTo(shift[1]!, 9);
      expect(key.at).toBe(was.keys[n]!.at);
    }
    expect(now.value[0] - was.value[0]).toBeCloseTo(shift[0]!, 9);
    expectSame(looks(before), looks(result.timeline));
  });

  it('keeps only the chosen frame when the scale has keyframes: the others change (expected)', () => {
    const before = camScenario({
      ...turned,
      scale: keyed(1, [
        [20_000, 1],
        [40_000, 2],
      ]),
    });
    const result = ok(before, pivot(AT, [300, 800]));
    expectSame(looks(before), looks(result.timeline));
    const other = looks(before, 36_000)[0]!;
    const changed = looks(result.timeline, 36_000)[0]!;
    expect(
      Math.hypot(other.centre[0] - changed.centre[0], other.centre[1] - changed.centre[1]),
    ).toBeGreaterThan(1);
  });

  it('does not touch the position of a group that does not scale or turn', () => {
    const before = camScenario({ position: { value: [12, 7], keys: [] } });
    const result = ok(before, pivot(AT, [300, 800]));
    expect(groupIn(result.timeline).adjust.position.value).toEqual([12, 7]);
    expectSame(looks(before), looks(result.timeline));
  });

  it('refuses a locked group, a sound group, an unknown group and a pivot out of range', () => {
    const lockedGroup = camScenario(turned, { locked: true });
    expect(refused(lockedGroup, pivot(AT, [1, 1]))).toContain('locked');
    const sound = camScenario(turned);
    const audio: AudioGroup = {
      id: 'sound',
      kind: 'audio',
      name: 'Sound',
      collapsed: false,
      locked: false,
      muted: false,
      adjust: { volumeDb: { value: 0, keys: [] } },
    };
    sound.groups.push(audio);
    expect(refused(sound, pivot(AT, [1, 1], 'sound'))).toContain('sound group');
    expect(refused(camScenario(turned), pivot(AT, [1, 1], 'nope'))).toContain(
      'There is no group nope',
    );
    expect(refused(camScenario(turned), pivot(AT, [1e9, 1]))).toContain('Not a valid pivot');
    expect(refused(camScenario(turned), pivot(Number.NaN, [1, 1]))).toContain('frame');
  });

  it('leaves the time line as it was, and no step of the history, when the pivot is already there', () => {
    const before = camScenario(turned);
    const same = ok(before, pivot(AT, null));
    expect(same.timeline).toEqual(before);
    expect(same.history).toBe(false);
    const fixed = ok(before, pivot(AT, [300, 800])).timeline;
    const again = ok(fixed, pivot(AT, [300, 800]));
    expect(again.timeline).toEqual(fixed);
    expect(again.history).toBe(false);
    // A real change is a step.
    expect(ok(fixed, pivot(AT, [301, 800])).history).toBe(true);
  });

  it('refuses to go to or from auto where no member is on the picture, and moves a fixed point there', () => {
    // 20 s: before every member of the group (v1 starts at 30 s, e2 at 31 s, e1 at 5 s is gone).
    const EMPTY = 20_000;
    const before = camScenario(turned);
    expect(refused(before, pivot(EMPTY, [300, 800]))).toBe(
      'No member of ‘Cam’ is on the picture at the playhead',
    );
    const fixed = ok(before, pivot(AT, [300, 800])).timeline;
    expect(refused(fixed, pivot(EMPTY, null))).toContain('No member');
    // A fixed point is moved there as anywhere.
    const moved = ok(fixed, pivot(EMPTY, [500, 500]));
    expect(groupIn(moved.timeline).adjust.pivot).toEqual([500, 500]);
    // A disabled group has no member on the picture either.
    const disabled = camScenario(turned, { disabled: true });
    expect(refused(disabled, pivot(AT, [300, 800]))).toContain('No member');
  });

  it('refuses a shift that would put the position out of range', () => {
    const before = camScenario({ ...turned, scale: { value: 20, keys: [] } });
    expect(refused(before, pivot(AT, [-19_000, 10_000]))).toContain('invalid');
  });

  it('ungrouping a group whose pivot was set this way still bakes exactly', () => {
    const fixed = ok(camScenario(turned), pivot(AT, [300, 800])).timeline;
    const after = ok(fixed, { op: 'ungroup', group: 'cam-group' }).timeline;
    for (const id of ['e1', 'e2', 'v1']) expectSameDrawing(fixed, after, id, EXACT, [0, 0.5]);
  });
});
