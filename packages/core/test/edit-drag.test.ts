import { describe, expect, it } from 'vitest';
import type {
  EditTimeline,
  ElementClip,
  Vec2,
  VideoGroupAdjust,
} from '../src/edit/edit-timeline.ts';
import { solveGroupDrag } from '../src/edit/ops/drag-solve.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { turnOf } from '../src/edit/ops/similarity.ts';
import { camScenario, adjust, clipIn, keyed, lookOf } from './edit-bake-fixtures.ts';
import { element, timeline, videoGroup, videoTrack } from './edit-fixtures.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { CTX, LAYOUT, ok } from './edit-ops-fixtures.ts';

const turned = { scale: { value: 1.5, keys: [] }, rotation: { value: 20, keys: [] } };
type Drag = Extract<TimelineEdit, { op: 'monitorDrag' }>['drag'];
const drag = (clips: string[], how: Drag, at = 33_000): TimelineEdit => ({
  op: 'monitorDrag',
  clips,
  at,
  drag: how,
});
const move = (x: number, y: number): Drag => ({ kind: 'move', delta: [x, y] });
const near = (a: Vec2, b: Vec2, digits = 6) => {
  expect(a[0]).toBeCloseTo(b[0], digits);
  expect(a[1]).toBeCloseTo(b[1], digits);
};

describe('drag through a group that scales and turns', () => {
  it('puts the dragged member where the pointer moved it (the pivot is the members’ centre)', () => {
    const before = camScenario(turned);
    const result = ok(before, drag(['v1'], move(40, -25)));
    const was = lookOf(before, 'v1', 33_000);
    const now = lookOf(result.timeline, 'v1', 33_000);
    near(now.centre, [was.centre[0] + 40, was.centre[1] - 25], 6);
    expect(now.scale).toBe(was.scale);
    expect(now.rotation).toBe(was.rotation);
    expect(result.label).toBe('Move ‘video’ on the picture');
  });

  it('does the same for the other member and at other times', () => {
    const before = camScenario({ ...turned, position: { value: [12, 7], keys: [] } });
    for (const [id, at] of [
      ['e2', 33_000],
      ['e2', 31_000],
      ['v1', 30_000],
      ['v1', 37_980],
    ] as const) {
      const result = ok(before, drag([id], move(-33, 61), at));
      const was = lookOf(before, id, at);
      near(lookOf(result.timeline, id, at).centre, [was.centre[0] - 33, was.centre[1] + 61]);
    }
  });

  it('holds when two members of the group are dragged together', () => {
    const before = camScenario(turned);
    const result = ok(before, drag(['v1', 'e2'], move(70, 20)));
    for (const id of ['v1', 'e2']) {
      const was = lookOf(before, id, 33_000);
      near(lookOf(result.timeline, id, 33_000).centre, [was.centre[0] + 70, was.centre[1] + 20]);
    }
    expect(result.label).toBe('Move 2 clips on the picture');
  });

  it('scales about an anchor: the centre follows and the own scale multiplies', () => {
    const before = camScenario(turned);
    const result = ok(before, drag(['v1'], { kind: 'scale', factor: 1.4, anchor: [300, 200] }));
    const was = lookOf(before, 'v1', 33_000);
    const now = lookOf(result.timeline, 'v1', 33_000);
    near(now.centre, [300 + 1.4 * (was.centre[0] - 300), 200 + 1.4 * (was.centre[1] - 200)]);
    expect(now.scale).toBeCloseTo(was.scale * 1.4, 12);
    expect((clipIn(result.timeline, 'v1') as ElementClip).transform.scale.value).toBeCloseTo(
      1.4,
      12,
    );
  });

  it('scales two members together about the anchor', () => {
    const before = camScenario(turned);
    const result = ok(
      before,
      drag(['v1', 'e2'], { kind: 'scale', factor: 0.7, anchor: [900, 500] }),
    );
    for (const id of ['v1', 'e2']) {
      const was = lookOf(before, id, 33_000);
      const now = lookOf(result.timeline, id, 33_000);
      near(now.centre, [900 + 0.7 * (was.centre[0] - 900), 500 + 0.7 * (was.centre[1] - 500)]);
      expect(now.scale).toBeCloseTo(was.scale * 0.7, 12);
    }
  });

  it('drags members of two groups at once, each through its own group', () => {
    const before = camScenario(turned);
    before.groups.push(
      videoGroup('other', {
        name: 'Other',
        adjust: adjust({
          scale: { value: 0.6, keys: [] },
          rotation: { value: -75, keys: [] },
          position: { value: [30, 30], keys: [] },
        }),
      }),
    );
    before.video[0]!.group = 'other';
    // g2 is a playfield clip on `main`, whose box is the play field.
    const result = ok(before, drag(['v1', 'g2'], move(25, -40)));
    for (const id of ['v1', 'g2']) {
      const was = lookOf(before, id, 33_000);
      near(lookOf(result.timeline, id, 33_000).centre, [was.centre[0] + 25, was.centre[1] - 40]);
    }
  });

  it('is exact with a fixed pivot', () => {
    const before = camScenario({ ...turned, pivot: [800, 450] });
    const result = ok(before, drag(['e2'], move(-90, 15)));
    const was = lookOf(before, 'e2', 33_000);
    near(lookOf(result.timeline, 'e2', 33_000).centre, [was.centre[0] - 90, was.centre[1] + 15], 9);
  });

  it('is exact where the group is animated, using the group’s values at that time', () => {
    const before = camScenario({
      scale: keyed(1, [
        [30_000, 1],
        [38_000, 2],
      ]),
      rotation: keyed(0, [
        [30_000, 0],
        [38_000, 90],
      ]),
      position: keyed<[number, number]>(
        [0, 0],
        [
          [30_000, [0, 0]],
          [38_000, [60, -20]],
        ],
      ),
    });
    for (const at of [30_000, 31_000, 33_000, 36_000]) {
      const result = ok(
        before,
        drag(
          ['v1', 'e2'].filter((id) => id !== 'e2' || (at >= 31_000 && at < 35_000)),
          move(10, 10),
          at,
        ),
      );
      const was = lookOf(before, 'v1', at);
      near(lookOf(result.timeline, 'v1', at).centre, [was.centre[0] + 10, was.centre[1] + 10]);
    }
  });

  it('counts a member that cannot be dragged (locked) in the pivot', () => {
    const before = camScenario(turned);
    before.video[1]!.locked = true;
    const result = ok(before, drag(['v1', 'e2'], move(30, 30)));
    expect(result.select).toStrictEqual(['v1']);
    const was = lookOf(before, 'v1', 33_000);
    near(lookOf(result.timeline, 'v1', 33_000).centre, [was.centre[0] + 30, was.centre[1] + 30]);
    // The locked member is where it was.
    expect((clipIn(result.timeline, 'e2') as ElementClip).transform.position.value).toStrictEqual([
      0, 0,
    ]);
  });

  it('keys a keyed position at the time of the drag', () => {
    const before = camScenario(turned);
    const v1 = clipIn(before, 'v1') as ElementClip;
    v1.transform.position = keyed<[number, number]>(
      [0, 0],
      [
        [0, [0, 0]],
        [8000, [100, 0]],
      ],
    );
    const result = ok(before, drag(['v1'], move(5, 5), 34_000));
    const keys = (clipIn(result.timeline, 'v1') as ElementClip).transform.position.keys;
    expect(keys.map((key) => key.at)).toStrictEqual([0, 4000, 8000]);
    const was = lookOf(before, 'v1', 34_000);
    near(lookOf(result.timeline, 'v1', 34_000).centre, [was.centre[0] + 5, was.centre[1] + 5]);
  });

  it('refuses a clip that has no place on the picture to drag from', () => {
    const before = camScenario(turned);
    const result = applyEdit(before, LAYOUT, drag(['v1'], move(1, 1)), {
      ...CTX,
      resolvedRects: new Map(),
    });
    expect(result).toStrictEqual({ ok: false, reason: '‘Cam’: No resolved box for custom-video' });
  });

  it('refuses a drag that would put the clip beyond the range of a position', () => {
    // The group shrinks to 2 %: a move on the picture is 50 times as large in the clip's own values.
    const before = camScenario({
      pivot: [900, 300],
      scale: { value: 0.02, keys: [] },
      rotation: { value: 10, keys: [] },
    });
    const result = applyEdit(before, LAYOUT, drag(['v1'], move(900, 0)), CTX);
    expect(result).toStrictEqual({ ok: false, reason: 'That would move ‘video’ out of range' });
  });

  it('keeps the simple result for a group that leaves its members where they are at that time', () => {
    const before = camScenario({
      position: keyed<[number, number]>(
        [0, 0],
        [
          [0, [0, 0]],
          [30_000, [0, 0]],
          [38_000, [50, 0]],
        ],
      ),
    });
    const result = ok(before, drag(['v1'], move(3, 4), 30_000));
    expect((clipIn(result.timeline, 'v1') as ElementClip).transform.position.value).toStrictEqual([
      3, 4,
    ]);
  });
});

describe('drag solving', () => {
  /** Many members of one group, all dragged, on their own tracks. */
  function crowd(count: number): EditTimeline {
    const tracks = Array.from({ length: count }, (_, n) => {
      const clip = element(`c${n}`, 'custom-text', 0, 10_000);
      clip.transform.rect = {
        x: 100 + n * 90,
        y: 80 + ((n * 37) % 300),
        width: 80 + n * 5,
        height: 60 + n * 3,
      };
      return videoTrack(`t${n}`, [clip], { group: 'g' });
    });
    return timeline({ video: tracks, groups: [videoGroup('g', { adjust: adjust(turned) })] });
  }

  it('is exact for as many dragged members as it solves for', () => {
    const before = crowd(8);
    const ids = before.video.map((track) => track.clips[0]!.id);
    const result = ok(before, drag(ids, move(14, -9), 5000));
    expect(result.label).toBe('Move 8 clips on the picture');
    for (const id of ids) {
      const was = lookOf(before, id, 5000);
      near(lookOf(result.timeline, id, 5000).centre, [was.centre[0] + 14, was.centre[1] - 9]);
    }
  });

  it('says it is approximate for more dragged members than it solves for', () => {
    const before = crowd(9);
    const ids = before.video.map((track) => track.clips[0]!.id);
    const result = ok(before, drag(ids, move(14, -9), 5000));
    expect(result.label).toBe(
      "Move 9 clips on the picture (approximate: the group's pivot moves with its members)",
    );
    // The pivot was kept where it was: the members come close, not exact.
    const was = lookOf(before, ids[0]!, 5000);
    const now = lookOf(result.timeline, ids[0]!, 5000).centre;
    expect(Math.hypot(now[0] - was.centre[0] - 14, now[1] - was.centre[1] + 9)).toBeLessThan(60);
  });

  it('keeps the pivot where it was when no choice of edges is consistent (a half turn, scale 1)', () => {
    const input = {
      members: [
        { target: [1369.9, 793.0], half: [266.6, 72.4], inUnion: true },
        { target: [805.7, 425.0], half: [300.2, 39.8], inUnion: true },
      ] satisfies { target: Vec2; half: Vec2; inUnion: boolean }[],
      others: [{ left: 790.1, right: 1452.5, top: 118.1, bottom: 594.5 }],
      fixed: null,
      start: [960, 540] as Vec2,
      shift: [0, 0] as Vec2,
      turn: turnOf(1, 180),
    };
    const solution = solveGroupDrag(input);
    expect(solution.exact).toBe(false);
    // With the pivot at `start`, c = P + R(−180°)(D − P): the point mirrored through the pivot.
    near(solution.centres[0]!, [2 * 960 - 1369.9, 2 * 540 - 793.0], 6);
    near(solution.centres[1]!, [2 * 960 - 805.7, 2 * 540 - 425.0], 6);
    // A fixed pivot never needs the choice.
    expect(solveGroupDrag({ ...input, fixed: [960, 540] }).exact).toBe(true);
  });

  it('takes the pivot nearest the one the drag began with when there are several', () => {
    // A group that turns by a half and shrinks has two pivots that are the centre of their own union.
    const input = {
      members: [{ target: [619, 816], half: [284, 190], inUnion: true }] satisfies {
        target: Vec2;
        half: Vec2;
        inUnion: boolean;
      }[],
      others: [{ left: 121, right: 1214, top: 307, bottom: 421 }],
      fixed: null,
      shift: [0, 0] as Vec2,
      turn: turnOf(0.4667217442765832, 180),
    };
    const left = solveGroupDrag({ ...input, start: [0, 0] });
    const right = solveGroupDrag({ ...input, start: [5000, 5000] });
    expect(left.exact && right.exact).toBe(true);
    near(left.centres[0]!, [-236.37045168141742, 1693.3735501169522], 6);
    near(right.centres[0]!, [1207.5828831505569, 1693.3735501169522], 6);
  });

  it('picks the solution nearest the pivot the drag began with', () => {
    // Without a turn there is one solution whatever the start.
    const solution = solveGroupDrag({
      members: [{ target: [700, 300], half: [50, 40], inUnion: true }],
      others: [{ left: 100, right: 200, top: 100, bottom: 200 }],
      fixed: null,
      start: [0, 0],
      shift: [0, 0],
      turn: turnOf(1, 0),
    });
    expect(solution).toStrictEqual({ centres: [[700, 300]], exact: true });
  });
});

/** A small deterministic generator (mulberry32). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('drag: random groups', () => {
  it('draws every dragged member where the pointer put it (1e-6 px), or says it is approximate', () => {
    const r = random(2024);
    let exact = 0;
    let approximate = 0;
    for (let round = 0; round < 300; round++) {
      const count = 1 + Math.floor(r() * 5);
      const tracks = Array.from({ length: count }, (_, n) => {
        const clip = element(`c${n}`, 'custom-text', 0, 10_000);
        clip.transform.rect = {
          x: Math.floor(r() * 1500),
          y: Math.floor(r() * 800),
          width: 40 + Math.floor(r() * 400),
          height: 30 + Math.floor(r() * 300),
        };
        if (r() < 0.3) clip.transform.scale = { value: 0.4 + r() * 2, keys: [] };
        if (r() < 0.3)
          clip.transform.position = {
            value: [Math.floor(r() * 200 - 100), Math.floor(r() * 200 - 100)],
            keys: [],
          };
        return videoTrack(`t${n}`, [clip], { group: 'g' });
      });
      const adjustment: VideoGroupAdjust = adjust({
        scale: { value: 0.3 + r() * 2.7, keys: [] },
        rotation: { value: Math.floor(r() * 720 - 360), keys: [] },
        position: { value: [Math.floor(r() * 400 - 200), Math.floor(r() * 400 - 200)], keys: [] },
        pivot: r() < 0.2 ? [Math.floor(r() * 1900), Math.floor(r() * 1000)] : null,
      });
      const before = timeline({ video: tracks, groups: [videoGroup('g', { adjust: adjustment })] });
      const ids = tracks.filter(() => r() < 0.6).map((track) => track.clips[0]!.id);
      if (ids.length === 0) ids.push('c0');
      const how: Drag =
        r() < 0.5
          ? move(Math.floor(r() * 300 - 150), Math.floor(r() * 300 - 150))
          : {
              kind: 'scale',
              factor: 0.5 + r() * 1.5,
              anchor: [Math.floor(r() * 1920), Math.floor(r() * 1080)],
            };
      const result = ok(before, drag(ids, how, 5000), CTX);
      if (result.label.includes('approximate')) {
        approximate++;
        continue;
      }
      exact++;
      for (const id of ids) {
        const was = lookOf(before, id, 5000);
        const target: Vec2 =
          how.kind === 'move'
            ? [was.centre[0] + how.delta[0], was.centre[1] + how.delta[1]]
            : [
                how.anchor[0] + how.factor * (was.centre[0] - how.anchor[0]),
                how.anchor[1] + how.factor * (was.centre[1] - how.anchor[1]),
              ];
        near(lookOf(result.timeline, id, 5000).centre, target, 6);
      }
    }
    expect(exact).toBeGreaterThan(250);
    expect(approximate).toBeLessThan(50);
  });
});
